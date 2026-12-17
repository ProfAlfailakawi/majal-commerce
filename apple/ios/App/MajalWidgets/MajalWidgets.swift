import WidgetKit
import SwiftUI
import AppIntents

@main
struct MajalWidgetsBundle: WidgetBundle {
    var body: some Widget {
        if #available(iOS 17.0, *) { MajalQuickAccessWidget() }
        MajalNowWidget()
        if #available(iOS 17.0, *) { MajalLaunchWidget() }
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) { MajalLiveActivity() }
        #endif
        if #available(iOS 18.0, *) {
            MajalNowControl()
            MajalLaunchesControl()
        }
    }
}

struct MajalEntry: TimelineEntry {
    let date: Date
    let state: MajalGlanceState
    var chosen: String? = nil
    var relevance: TimelineEntryRelevance? {
        guard case .reading(let g, .fresh, _) = state else { return nil }
        if g.kind == "fulfil" || g.kind == "decide", g.count > 0 { return TimelineEntryRelevance(score: 50) }
        if g.launches.contains(where: { $0.followed && $0.state == "live" }) { return TimelineEntryRelevance(score: 70) }
        let soon = g.launches.contains { l in l.followed && l.opensAt.map { Double($0) - date.timeIntervalSince1970 < 3600 && Double($0) > date.timeIntervalSince1970 } == true }
        return TimelineEntryRelevance(score: soon ? 60 : 0)
    }
}

/// One source for every widget: the server's reading (renewed here), or the app's own briefing until there is one.
enum MajalTimeline {
    static func current() -> (reading: MajalGlance, checkedAt: Date)? {
        MajalGlance.current(saved: GlanceSource<MajalGlance>.majal.saved, briefing: MajalShared.readBriefing())
    }

    static var sample: MajalGlance {
        let soon = Int(Date().timeIntervalSince1970) + 5400
        return MajalGlance(role: "buyer", kind: "order", phase: "received", title: "", count: 1, launches: [
            .init(id: "a", name: "إطلاق تجريبي", state: "live", left: 24, cap: 40, followed: true),
            .init(id: "b", name: "إطلاق قادم", state: "soon", opensAt: soon, followed: true)])
    }

    static func entry(now: Date = Date(), preview: Bool = false, chosen: String? = nil) -> MajalEntry {
        var found = current()
        if found == nil, preview { found = (sample, now) }
        return MajalEntry(date: now, state: .of(found, now: now), chosen: chosen)
    }

    static func timeline(chosen: String? = nil) async -> Timeline<MajalEntry> {
        let answer = await GlanceSource<MajalGlance>.majal.renew()
        let now = Date(), found = current()
        let limits = found?.reading.limits ?? GlanceLimits(oldMinutes: 360, expiredMinutes: 1440)
        let dates = GlanceSchedule.dates(now: now, updatedAt: found?.checkedAt, limits: limits, moments: found?.reading.moments ?? [])
        let entries = dates.map { MajalEntry(date: $0, state: .of(found, now: $0), chosen: chosen) }
        let open = found?.reading.launches.contains { $0.state == "live" } ?? false
        return Timeline(entries: entries, policy: .after(GlanceSchedule.reload(now: now, active: open, failed: answer == .failed)))
    }
}

struct MajalProvider: TimelineProvider {
    func placeholder(in context: Context) -> MajalEntry { MajalEntry(date: Date(), state: .reading(MajalTimeline.sample, age: .fresh, checkedAt: Date())) }
    func getSnapshot(in context: Context, completion: @escaping (MajalEntry) -> Void) { completion(MajalTimeline.entry(preview: context.isPreview)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<MajalEntry>) -> Void) {
        Task { completion(await MajalTimeline.timeline()) }
    }
}

/// iOS 26 and later: the system hands the widgets their own push token; the next reading carries it to the server.
@available(iOS 26.0, *)
struct MajalWidgetPush: WidgetPushHandler {
    func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
        let source = GlanceSource<MajalGlance>.majal
        source.vault.set(.push, text: pushInfo.token.map { String(format: "%02x", $0) }.joined())
        Task { _ = await source.renew() }
    }
}

extension WidgetConfiguration {
    func majalPush() -> some WidgetConfiguration {
        if #available(iOS 26.0, *) { return pushHandler(MajalWidgetPush.self) }
        return self
    }
}

private extension View {
    /// iOS 17+: containerBackground for every size (clear on the Lock Screen). iOS 16: a padded background on the Home Screen sizes only.
    @ViewBuilder func fieldBackground(_ family: WidgetFamily, _ ink: MajalInk) -> some View {
        let isAccessory = family == .accessoryRectangular || family == .accessoryInline || family == .accessoryCircular
        let field = LinearGradient(colors: [ink.ground, ink.groundDeep], startPoint: .top, endPoint: .bottom)
        if #available(iOS 17.0, *) {
            if isAccessory { self.containerBackground(for: .widget) { Color.clear } }
            else { self.containerBackground(for: .widget) { field } }
        } else {
            if isAccessory { self } else { self.padding(14).background(field) }
        }
    }
}

/// Light or dark, and whether the system has taken the colours away (tinted, clear, StandBy at night).
private struct MajalInked<Content: View>: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var mode
    @ViewBuilder let content: (MajalInk, WidgetFamily) -> Content
    var body: some View {
        let ink = MajalInk(light: scheme == .light && mode == .fullColor, plain: mode != .fullColor)
        content(ink, family)
            .environment(\.layoutDirection, .rightToLeft)
            .fieldBackground(family, ink)
    }
}

private func faceSize(_ family: WidgetFamily) -> MajalFaceSize {
    switch family {
    case .systemMedium: return .medium
    case .systemLarge: return .large
    default: return .small
    }
}

private struct MajalPill: View {
    let title: String
    let symbol: String
    let destination: String
    let ink: MajalInk
    var body: some View {
        Link(destination: MajalLink.url(destination)) {
            Label(title, systemImage: symbol).font(.caption.weight(.semibold)).lineLimit(1).foregroundStyle(ink.ink)
                .padding(.horizontal, 10).padding(.vertical, 5)
                .overlay(Capsule().strokeBorder(ink.accent.opacity(0.55), lineWidth: 1))
        }
    }
}

struct MajalNowWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MajalNow", provider: MajalProvider()) { entry in
            MajalNowView(entry: entry)
        }
        .configurationDisplayName("مجال · الآن")
        .description("ما يخصّ دورك الآن: طلبك، أو ما تبقّى من إطلاقك، أو ما ينتظر التسليم.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline, .accessoryCircular])
        .accountCarPlayPolicy()
        .majalPush()
    }
}

struct MajalNowView: View {
    let entry: MajalEntry

    /// Fresh only: the Lock Screen never repeats an old count. Words and counts, never a name.
    private var words: (line: String, number: String?, symbol: String)? {
        guard case .reading(let g, .fresh, _) = entry.state else { return nil }
        return MajalGlanceWords.now(g)
    }
    private var destination: String {
        guard case .reading(let g, _, _) = entry.state else { return MajalQuickOpen.launches }
        return g.role == "host" ? MajalQuickOpen.fulfil : g.role == "admin" ? MajalQuickOpen.approvals : MajalQuickOpen.launches
    }

    var body: some View {
        MajalInked { ink, family in
            Group {
                switch family {
                case .accessoryInline:
                    Label(words.map { [$0.number, $0.line].compactMap { $0 }.joined(separator: " ") } ?? "افتح مجال", systemImage: words?.symbol ?? "sparkles")
                        .privacySensitive()
                case .accessoryCircular:
                    ZStack {
                        AccessoryWidgetBackground()
                        VStack(spacing: 0) {
                            Image(systemName: words?.symbol ?? "sparkles").font(.caption)
                            if let n = words?.number { Text(verbatim: n.components(separatedBy: " ").first ?? n).font(.title3.weight(.bold).monospacedDigit()).minimumScaleFactor(0.5).lineLimit(1) }
                        }
                        .widgetAccentable().privacySensitive()
                    }
                    .accessibilityElement(children: .ignore).accessibilityLabel(words?.line ?? "افتح مجال")
                case .accessoryRectangular:
                    VStack(alignment: .leading, spacing: 2) {
                        Text("مجال").font(.caption2.weight(.semibold))
                        Text(verbatim: words.map { [$0.number, $0.line].compactMap { $0 }.joined(separator: " ") } ?? "افتح مجال")
                            .font(.headline).lineLimit(2).minimumScaleFactor(0.8).privacySensitive()
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                default:
                    MajalNowFace(state: entry.state, now: entry.date, size: faceSize(family), ink: ink,
                                 action: AnyView(MajalPill(title: MajalQuickOpen.destination(nil) == destination ? "الإطلاقات" : destination == MajalQuickOpen.fulfil ? "للتنفيذ" : "الموافقات",
                                                           symbol: destination == MajalQuickOpen.fulfil ? "shippingbox" : destination == MajalQuickOpen.approvals ? "checkmark.seal" : "sparkles",
                                                           destination: destination, ink: ink)))
                        .privacySensitive(entry.state != .signedOut)
                }
            }
            .widgetURL(MajalLink.url(destination))
        }
    }
}

/// «ما الإطلاق القادم؟» (the kind stays, so a widget already on a Home Screen stays too).
@available(iOS 17.0, *)
struct MajalQuickAccessWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MajalQuickAccess", provider: MajalProvider()) { entry in
            MajalLaunchView(entry: entry)
        }
        .configurationDisplayName("مجال · الإطلاق القادم")
        .description("العدّ التنازلي، ثم «متاح الآن»، ثم «نفدت الكمية».")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .accountCarPlayPolicy()
        .majalPush()
    }
}

struct MajalLaunchView: View {
    let entry: MajalEntry
    var body: some View {
        MajalInked { ink, family in
            MajalLaunchFace(state: entry.state, now: entry.date, size: faceSize(family), ink: ink, chosen: entry.chosen,
                            actions: AnyView(HStack(spacing: 8) {
                                MajalPill(title: "الإطلاقات", symbol: "sparkles", destination: MajalQuickOpen.launches, ink: ink)
                                if case .reading(let g, _, _) = entry.state, g.role == "host" {
                                    MajalPill(title: "للتنفيذ", symbol: "shippingbox", destination: MajalQuickOpen.fulfil, ink: ink)
                                }
                            }))
                .privacySensitive(entry.state != .signedOut)
                .widgetURL(MajalLink.url(MajalQuickOpen.launches))
        }
    }
}

// MARK: - «إطلاق محدد»

@available(iOS 17.0, *)
struct MajalLaunchChoice: AppEntity {
    var id: String
    var name: String
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "إطلاق"
    static let defaultQuery = MajalLaunchChoiceQuery()
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
    static let automatic = MajalLaunchChoice(id: MajalGlance.automatic, name: "تلقائي (الأقرب)")
}

@available(iOS 17.0, *)
struct MajalLaunchChoiceQuery: EntityQuery {
    private func all() -> [MajalLaunchChoice] {
        [.automatic] + (MajalTimeline.current()?.reading.launches ?? []).map { MajalLaunchChoice(id: $0.id, name: $0.name) }
    }
    /// A saved choice stays chosen even when its launch is gone: the widget then says so and shows the automatic one.
    func entities(for identifiers: [String]) async throws -> [MajalLaunchChoice] {
        let known = all()
        return identifiers.map { id in known.first { $0.id == id } ?? MajalLaunchChoice(id: id, name: "إطلاق سابق") }
    }
    func suggestedEntities() async throws -> [MajalLaunchChoice] { all() }
    func defaultResult() async -> MajalLaunchChoice? { .automatic }
}

@available(iOS 17.0, *)
struct MajalLaunchIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "اختر الإطلاق"
    @Parameter(title: "الإطلاق") var launch: MajalLaunchChoice?
}

@available(iOS 17.0, *)
struct MajalLaunchProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> MajalEntry { MajalEntry(date: Date(), state: .reading(MajalTimeline.sample, age: .fresh, checkedAt: Date())) }
    func snapshot(for configuration: MajalLaunchIntent, in context: Context) async -> MajalEntry {
        MajalTimeline.entry(preview: context.isPreview, chosen: configuration.launch?.id)
    }
    func timeline(for configuration: MajalLaunchIntent, in context: Context) async -> Timeline<MajalEntry> {
        await MajalTimeline.timeline(chosen: configuration.launch?.id)
    }
}

@available(iOS 17.0, *)
struct MajalLaunchWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "MajalLaunch", intent: MajalLaunchIntent.self, provider: MajalLaunchProvider()) { entry in
            MajalLaunchView(entry: entry)
        }
        .configurationDisplayName("إطلاق محدد")
        .description("تابع إطلاقاً تختاره.")
        .supportedFamilies([.systemSmall, .systemMedium])
        .accountCarPlayPolicy()
        .majalPush()
    }
}

// MARK: - Control Center controls (iOS 18)

/// Control Center, Lock Screen and Action button: opens where the account stands now.
@available(iOS 18.0, *)
struct MajalNowControl: ControlWidget {
    static let kind = "com.dralfailakawi.majal.now-control"
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: Self.kind) {
            ControlWidgetButton(action: OpenMajalNowIntent()) {
                Label("مجال الآن", systemImage: "storefront")
            }
        }
        .displayName("مجال الآن")
        .description("يفتح مجال على الطلبات للتنفيذ أو الموافقات أو الإطلاقات.")
    }
}

/// Control Center: opens the launches.
@available(iOS 18.0, *)
struct MajalLaunchesControl: ControlWidget {
    static let kind = "com.dralfailakawi.majal.launches-control"
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: Self.kind) {
            ControlWidgetButton(action: OpenMajalLaunchesIntent()) {
                Label("إطلاقات مجال", systemImage: "sparkles")
            }
        }
        .displayName("إطلاقات مجال")
        .description("يفتح الإطلاقات المتاحة الآن والقادمة.")
    }
}


/// CarPlay displays small widgets in a shared vehicle. Keep account-specific screens disfavored there.
extension WidgetConfiguration {
    func accountCarPlayPolicy() -> some WidgetConfiguration {
        if #available(iOS 17.0, *) {
            return disfavoredLocations(carPlayAccountLocations, for: [.systemSmall])
        }
        return self
    }
}

@available(iOS 17.0, *)
private var carPlayAccountLocations: [WidgetLocation] {
    if #available(iOS 26.0, *) { return [.carPlay] }
    return []
}
