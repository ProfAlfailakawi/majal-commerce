import RelevanceKit
import SwiftUI
import WidgetKit

// MARK: - Complications and the Smart Stack
//
// Both widgets read the reading the watch app keeps in the shared keychain item (WatchVault): no network, no App Group.
// The face says one thing per role: the countdown to a followed launch, «ينتظر قرارك: 2», «بانتظار التسليم: 4», the share of a
// creator's cap sold, or the state. The timeline has an entry at each moment the meaning changes; each carries its relevance.

@main
struct MajalWatchWidgets: WidgetBundle {
    var body: some Widget {
        MajalFaceComplication()
        MajalStackWidget()
    }
}

struct MajalEntry: TimelineEntry {
    let date: Date
    let snapshot: WatchSnapshot?
    let relevance: TimelineEntryRelevance?
}

struct MajalProvider: TimelineProvider {
    func placeholder(in context: Context) -> MajalEntry {
        MajalEntry(date: Date(), snapshot: MajalWristSample.snapshot("consumer", at: Date()), relevance: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (MajalEntry) -> Void) {
        let now = Date()
        let kept = WatchVault.read()
        completion(MajalEntry(date: now, snapshot: context.isPreview && kept == nil ? MajalWristSample.snapshot("consumer", at: now) : kept, relevance: nil))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<MajalEntry>) -> Void) {
        let now = Date()
        guard let s = WatchVault.read() else {
            completion(Timeline(entries: [MajalEntry(date: now, snapshot: nil, relevance: nil)], policy: .never))
            return
        }
        let entries = MajalWrist.timelineDates(s, from: now).map { date in
            MajalEntry(date: date, snapshot: s, relevance: TimelineEntryRelevance(score: MajalWrist.relevance(s, at: date)))
        }
        completion(Timeline(entries: entries, policy: .atEnd))
    }

    func relevance() async -> WidgetRelevance<Void> {
        WidgetRelevance(MajalWrist.relevantSpans(WatchVault.read(), from: Date()).map { span in
            if #available(watchOS 26.0, *) { return WidgetRelevanceAttribute(context: .date(interval: span, kind: .scheduled)) }
            return WidgetRelevanceAttribute(context: .date(from: span.start, to: span.end))
        })
    }
}

struct MajalFaceComplication: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: MajalWristKinds.face, provider: MajalProvider()) { entry in
            FaceView(entry: entry)
        }
        .configurationDisplayName(MajalWristText.current.faceName)
        .description(MajalWristText.current.faceDescription)
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
    }
}

struct MajalStackWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: MajalWristKinds.stack, provider: MajalProvider()) { entry in
            StackView(entry: entry)
        }
        .configurationDisplayName(MajalWristText.current.stackName)
        .description(MajalWristText.current.stackDescription)
        .supportedFamilies([.accessoryRectangular])
    }
}

// MARK: - What an entry says

private struct Glance {
    let face: MajalFace
    let snapshot: WatchSnapshot?
    let date: Date
    let text = MajalWristText.current

    init(_ entry: MajalEntry) {
        face = MajalWrist.face(entry.snapshot, at: entry.date)
        snapshot = entry.snapshot
        date = entry.date
    }

    var symbol: String { MajalWristStyle.symbol(for: face) }
    var line: String { text.line(face) }

    /// A big short value for the circle and the corner: a count or a share. Nil for a countdown (drawn by the system) or a state.
    var number: String? {
        switch face {
        case .decisions(let n), .handover(let n, _), .openNow(let n): return WatchWaiting.shown(n)
        case .sold(let p): return text.percent(min(p, 100))
        default: return nil
        }
    }

    /// The count to draw, only while the reading is trusted and the moment is ahead.
    var countdown: ClosedRange<Date>? {
        guard case .opensAt(let t) = face, t > date, let s = snapshot, MajalWrist.isTrusted(s, at: date) else { return nil }
        return date...t
    }
}

struct FaceView: View {
    let entry: MajalEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let g = Glance(entry)
        content(g)
            .watchLanguage(arabic: g.text.arabic)
            .containerBackground(for: .widget) { MajalWristStyle.field }
    }

    @ViewBuilder
    private func content(_ g: Glance) -> some View {
        switch family {
        case .accessoryCircular:
            ZStack {
                if case .sold(let p) = g.face {
                    ProgressView(value: Double(min(max(p, 0), 100)) / 100).progressViewStyle(.circular).tint(MajalWristStyle.brass)
                } else {
                    AccessoryWidgetBackground()
                }
                VStack(spacing: 0) {
                    Image(systemName: g.symbol).font(.system(size: 10)).widgetAccentable()
                    if let r = g.countdown {
                        Text(timerInterval: r, countsDown: true).font(.system(.caption2, design: .rounded).monospacedDigit())
                            .minimumScaleFactor(0.5).lineLimit(1).clockDirection()
                    } else if let n = g.number {
                        Text(verbatim: n).font(.system(.body, design: .rounded).weight(.semibold).monospacedDigit()).minimumScaleFactor(0.6).lineLimit(1)
                    }
                }
            }
        case .accessoryCorner:
            Group {
                if let r = g.countdown {
                    Text(timerInterval: r, countsDown: true).font(.system(.title3, design: .rounded).weight(.semibold).monospacedDigit()).clockDirection()
                } else {
                    Text(verbatim: g.number ?? "·").font(.system(.title3, design: .rounded).weight(.semibold).monospacedDigit())
                }
            }
            .widgetCurvesContent()
            .widgetLabel { Text(g.line) }
        case .accessoryInline:
            if let r = g.countdown {
                Text(timerInterval: r, countsDown: true)
            } else {
                Text(g.line)
            }
        default:
            RectLines(g: g)
        }
    }
}

struct StackView: View {
    let entry: MajalEntry

    var body: some View {
        let g = Glance(entry)
        RectLines(g: g)
            .watchLanguage(arabic: g.text.arabic)
            .containerBackground(for: .widget) { MajalWristStyle.field }
    }
}

/// Three lines: what it is, the one value, and the live count or the last update.
private struct RectLines: View {
    let g: Glance

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Label(g.text.appName, systemImage: g.symbol)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(MajalWristStyle.brass)
                .widgetAccentable()
                .lineLimit(1)
            if case .opensAt = g.face {
                Text(g.text.opensIn).font(.headline).lineLimit(1)
            } else {
                Text(g.line).font(.headline).lineLimit(2)
            }
            if let r = g.countdown {
                Text(timerInterval: r, countsDown: true).font(.caption2).monospacedDigit().foregroundStyle(MajalWristStyle.lightBrass).clockDirection().fixedSize()
            } else if case .state(.stale(let read)) = g.face {
                Text(g.text.lastUpdate(g.text.kit.when(read, now: g.date, zone: g.snapshot?.timeZone ?? .current))).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
