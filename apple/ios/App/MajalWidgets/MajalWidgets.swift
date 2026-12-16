import WidgetKit
import SwiftUI
import AppIntents

@main
struct MajalWidgetsBundle: WidgetBundle {
    var body: some Widget {
        if #available(iOS 17.0, *) { MajalQuickAccessWidget() }
        MajalNowWidget()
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
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Label(name, systemImage: "storefront").font(.caption.weight(.semibold)).foregroundStyle(MajalPalette.tint)
                    Spacer(minLength: 0)
                    if let b = entry.briefing {
                        Text(b.headline).font(.title3.weight(.bold)).foregroundStyle(.white).lineLimit(2)
                        if !b.detail.isEmpty { Text(b.detail).font(.caption).foregroundStyle(.white.opacity(0.85)).lineLimit(hasButtons ? 1 : 2) }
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
            if #available(iOS 17.0, *) { MajalWidgetButtons(briefing: entry.briefing, arabic: arabic) }
        }
    }

    private var hasButtons: Bool { if #available(iOS 17.0, *) { return true } else { return false } }

    private func stat(_ n: Int, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(verbatim: String(n)).font(.title2.weight(.bold).monospacedDigit()).foregroundStyle(n > 0 ? MajalPalette.tint : .white)
            Text(label).font(.caption2).foregroundStyle(.white.opacity(0.8)).lineLimit(2)
        }
    }
}

// MARK: - Interactive widget buttons (iOS 17) and Control Center controls (iOS 18)

/// «الآن» (the role's own place: orders to fulfil, approvals or launches) and «الإطلاقات». Each opens the app on that section;
/// none opens the cart, checkout or payment.
@available(iOS 17.0, *)
private struct MajalWidgetButtons: View {
    let briefing: MajalBriefing?
    let arabic: Bool
    var body: some View {
        HStack(spacing: 8) {
            Button(intent: OpenMajalNowIntent()) {
                Label(MajalQuickOpen.label(briefing, arabic: arabic), systemImage: MajalQuickOpen.symbol(briefing)).frame(maxWidth: .infinity)
            }
            if MajalQuickOpen.destination(briefing) != MajalQuickOpen.launches {
                Button(intent: OpenMajalLaunchesIntent()) {
                    Label(arabic ? "الإطلاقات" : "Launches", systemImage: "sparkles").frame(maxWidth: .infinity)
                }
            }
        }
        .font(.caption.weight(.semibold))
        .lineLimit(1)
        .buttonStyle(.bordered)
        .tint(MajalPalette.tint)
    }
}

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


// Home Screen shortcuts to existing, authenticated app destinations.
@available(iOS 17.0, *)
struct MajalQuickAccessWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MajalQuickAccess", provider: MajalQuickAccessProvider()) { _ in
            MajalQuickAccessPanel(title: "مجال", tint: Color(red: 0.2863, green: 0.2235, blue: 0.3412),
                first: ("الطلبات", "bag", MajalLink.url("orders")),
                second: ("الإطلاقات", "sparkles", MajalLink.url("launches")))
        }
        .configurationDisplayName("مجال · وصول سريع")
        .description("اختصارات للوجهات الموجودة في التطبيق.")
        .supportedFamilies([.systemMedium])
    }
}

@available(iOS 17.0, *)
private struct MajalQuickAccessProvider: TimelineProvider {
    func placeholder(in context: Context) -> DateEntry { DateEntry(date: .now) }
    func getSnapshot(in context: Context, completion: @escaping (DateEntry) -> Void) { completion(DateEntry(date: .now)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<DateEntry>) -> Void) {
        completion(Timeline(entries: [DateEntry(date: .now)], policy: .never))
    }
    struct DateEntry: TimelineEntry { let date: Date }
}

@available(iOS 17.0, *)
private struct MajalQuickAccessPanel: View {
    let title: String
    let tint: Color
    let first: (String, String, URL)
    let second: (String, String, URL)
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(title).font(.headline)
                Spacer()
                Image(systemName: "square.grid.2x2").font(.caption.weight(.semibold))
            }
            HStack(spacing: 10) {
                shortcut(first)
                shortcut(second)
            }
        }
        .foregroundStyle(.white)
        .environment(\.layoutDirection, .rightToLeft)
        .containerBackground(for: .widget) {
            LinearGradient(colors: [tint, tint.opacity(0.78), .black], startPoint: .topLeading, endPoint: .bottomTrailing)
        }
    }
    private func shortcut(_ item: (String, String, URL)) -> some View {
        Link(destination: item.2) {
            HStack(spacing: 8) {
                Image(systemName: item.1).font(.title3.weight(.semibold))
                Text(item.0).font(.subheadline.weight(.semibold)).lineLimit(2)
                Spacer(minLength: 0)
            }
            .padding(10)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 15))
        }
    }
}
