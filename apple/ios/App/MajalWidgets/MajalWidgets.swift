import WidgetKit
import SwiftUI

@main
struct MajalWidgetsBundle: WidgetBundle {
    var body: some Widget {
        MajalNowWidget()
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) { MajalLiveActivity() }
        #endif
    }
}

struct MajalEntry: TimelineEntry {
    let date: Date
    let briefing: MajalBriefing?
}

struct MajalProvider: TimelineProvider {
    func placeholder(in context: Context) -> MajalEntry { MajalEntry(date: Date(), briefing: Self.sample) }
    func getSnapshot(in context: Context, completion: @escaping (MajalEntry) -> Void) {
        completion(MajalEntry(date: Date(), briefing: MajalShared.readBriefing() ?? (context.isPreview ? Self.sample : nil)))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<MajalEntry>) -> Void) {
        let now = Date()
        completion(Timeline(entries: [MajalEntry(date: now, briefing: MajalShared.readBriefing())], policy: .after(now.addingTimeInterval(30 * 60))))
    }
    static let sample = MajalBriefing(account: "", role: "", updatedAt: Date(), headline: "3 طلبات بانتظار التنفيذ", detail: "إطلاق واحد مباشر",
                                    primary: 2, primaryLabel: "للتنفيذ", secondary: 3, secondaryLabel: "تنبيهات", destination: "", arabic: true)
}

struct MajalNowWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MajalNow", provider: MajalProvider()) { entry in
            MajalNowView(entry: entry).widgetURL(entry.briefing.flatMap { $0.destination.isEmpty ? nil : MajalLink.url($0.destination) })
        }
        .configurationDisplayName("مجال")
        .description("ما يهمّك الآن في مجال: الإطلاقات والطلبات والموافقات.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline, .accessoryCircular])
    }
}

private extension View {
    /// iOS 17+: containerBackground for every size (clear on the Lock Screen). iOS 16: a padded background on the Home Screen sizes only.
    @ViewBuilder func fieldBackground(_ family: WidgetFamily) -> some View {
        let isAccessory = family == .accessoryRectangular || family == .accessoryInline || family == .accessoryCircular
        if #available(iOS 17.0, *) {
            if isAccessory { self.containerBackground(for: .widget) { Color.clear } }
            else { self.containerBackground(for: .widget) { MajalPalette.field } }
        } else {
            if isAccessory { self } else { self.padding(14).background(MajalPalette.field) }
        }
    }
}

struct MajalNowView: View {
    let entry: MajalEntry
    @Environment(\.widgetFamily) private var family

    private var arabic: Bool { entry.briefing?.arabic ?? MajalShared.deviceIsArabic }
    private var openLabel: String { arabic ? "افتح مجال" : "Open Majal" }
    private var name: String { arabic ? "مجال" : "Majal" }

    var body: some View {
        Group {
            switch family {
            case .accessoryInline: inline
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .systemMedium: medium
            default: small
            }
        }
        .environment(\.layoutDirection, arabic ? .rightToLeft : .leftToRight)
        .fieldBackground(family)
    }

    private var inline: some View {
        if let b = entry.briefing { Text(b.headline) } else { Text(name) }
    }

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Text(verbatim: String(entry.briefing?.primary ?? 0)).font(.title3.weight(.bold).monospacedDigit())
                Image(systemName: "bell").font(.caption2)
            }
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let b = entry.briefing {
                Text(name).font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                Text(b.headline).font(.headline).lineLimit(2)
                if !b.detail.isEmpty { Text(b.detail).font(.caption).lineLimit(1) }
            } else { Text(openLabel).font(.headline) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var small: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(name, systemImage: "storefront").font(.caption.weight(.semibold)).foregroundStyle(MajalPalette.tint)
            Spacer(minLength: 0)
            if let b = entry.briefing {
                Text(b.headline).font(.headline).foregroundStyle(.white).lineLimit(3)
                if !b.detail.isEmpty { Text(b.detail).font(.caption).foregroundStyle(.white.opacity(0.85)).lineLimit(2) }
                if b.primary > 0 { Text(verbatim: "\(b.primary) \(b.primaryLabel)").font(.caption2.weight(.semibold)).foregroundStyle(MajalPalette.tint).lineLimit(1) }
            } else { Text(openLabel).font(.headline).foregroundStyle(.white) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var medium: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Label(name, systemImage: "storefront").font(.caption.weight(.semibold)).foregroundStyle(MajalPalette.tint)
                Spacer(minLength: 0)
                if let b = entry.briefing {
                    Text(b.headline).font(.title3.weight(.bold)).foregroundStyle(.white).lineLimit(2)
                    if !b.detail.isEmpty { Text(b.detail).font(.caption).foregroundStyle(.white.opacity(0.85)).lineLimit(2) }
                } else { Text(openLabel).font(.title3.weight(.bold)).foregroundStyle(.white) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let b = entry.briefing {
                VStack(alignment: .leading, spacing: 10) {
                    stat(b.primary, b.primaryLabel)
                    if !b.secondaryLabel.isEmpty { stat(b.secondary, b.secondaryLabel) }
                }
                .frame(width: 112, alignment: .leading)
            }
        }
    }

    private func stat(_ n: Int, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(verbatim: String(n)).font(.title2.weight(.bold).monospacedDigit()).foregroundStyle(n > 0 ? MajalPalette.tint : .white)
            Text(label).font(.caption2).foregroundStyle(.white.opacity(0.8)).lineLimit(2)
        }
    }
}
