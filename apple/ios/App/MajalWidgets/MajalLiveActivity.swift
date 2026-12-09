import WidgetKit
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit

// MARK: - Live Activity: a followed launch, or the orders waiting to be handed over (Lock Screen + Dynamic Island)
//
// Drawn from `MajalLiveState` only: a launch's public name, counts and times. No customer, phone, address or amount ever reaches
// the Lock Screen. Colours are the app's own midnight navy and brass (MajalPalette); no logo is drawn. Digits are Latin; Arabic, RTL.

@available(iOS 16.2, *)
struct MajalLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: MajalLiveAttributes.self) { context in
            MajalLockScreen(state: context.state, stale: context.isStale, key: context.attributes.identity.key)
                .activityBackgroundTint(MajalPalette.deep)
                .activitySystemActionForegroundColor(MajalPalette.tint)
                .widgetURL(MajalLink.url(MajalLiveLink.destination(context.state)))
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    MajalGlyph(state: s).font(.title2).padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    MajalBigValue(state: s, stale: context.isStale).font(.system(.title3, design: .rounded).weight(.heavy)).padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(MajalLiveText.headline(s)).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack(spacing: 8) {
                        MajalMeter(state: s, compact: true)
                        if #available(iOS 17.0, *) { MajalLiveHideButton(key: context.attributes.identity.key) }
                    }
                    .environment(\.layoutDirection, .rightToLeft)
                }
            } compactLeading: {
                MajalGlyph(state: s)
            } compactTrailing: {
                MajalBigValue(state: s, stale: context.isStale)
                    .font(.system(.caption, design: .rounded).weight(.bold))
                    .frame(maxWidth: 52)
            } minimal: {
                MajalGlyph(state: s)
            }
            .keylineTint(MajalPalette.tint)
            .widgetURL(MajalLink.url(MajalLiveLink.destination(s)))
        }
    }
}

/// «إخفاء»: ends this card and keeps this launch (or queue) hidden until it ends (HideMajalLiveCardIntent).
@available(iOS 17.0, *)
private struct MajalLiveHideButton: View {
    let key: String
    var body: some View {
        Button(intent: HideMajalLiveCardIntent(key: key)) {
            Label("إخفاء", systemImage: "eye.slash")
        }
        .font(.caption2.weight(.semibold))
        .buttonStyle(.bordered)
        .tint(MajalPalette.tint)
    }
}

/// Where a tap opens: the destinations the app's own dock already has.
enum MajalLiveLink {
    static func destination(_ s: MajalLiveState) -> String { s.kind == "fulfil" ? "HOST:WAR_ROOM" : "CONSUMER" }
}

/// Arabic words, Latin digits (a number goes through String, never a localized formatter).
enum MajalLiveText {
    static func headline(_ s: MajalLiveState) -> String {
        switch (s.kind, s.phase) {
        case ("fulfil", "clear"): return "كل الطلبات سُلّمت"
        case ("fulfil", _):
            switch s.count {
            case 1: return "طلب واحد بانتظار التسليم"
            case 2: return "طلبان بانتظار التسليم"
            case 3...10: return "\(s.count) طلبات بانتظار التسليم"
            default: return "\(s.count) طلبًا بانتظار التسليم"
            }
        case (_, "soon"): return s.title
        case (_, "soldout"): return s.title
        default: return s.title
        }
    }
    static func eyebrow(_ s: MajalLiveState) -> String {
        switch (s.kind, s.phase) {
        case ("fulfil", _): return "غرفة العمليات"
        case (_, "soon"): return "إطلاق ستتابعه يفتح قريبًا"
        case (_, "soldout"): return "نفدت الكمية"
        default: return "إطلاق ستتابعه متاح الآن"
        }
    }
}

@available(iOS 16.2, *)
private struct MajalGlyph: View {
    let state: MajalLiveState
    var body: some View {
        Image(systemName: symbol).foregroundStyle(MajalPalette.tint)
    }
    private var symbol: String {
        switch (state.kind, state.phase) {
        case ("fulfil", "clear"): return "checkmark.circle.fill"
        case ("fulfil", _): return "shippingbox.fill"
        case (_, "soon"): return "clock.fill"
        case (_, "soldout"): return "flame.fill"
        default: return "bolt.fill"
        }
    }
}

/// The one number that matters: a countdown to opening, the units left, or the orders waiting.
@available(iOS 16.2, *)
private struct MajalBigValue: View {
    let state: MajalLiveState
    let stale: Bool
    var body: some View {
        Group {
            switch (state.kind, state.phase) {
            case ("fulfil", "clear"): Text(verbatim: "0")
            case ("fulfil", _): Text(verbatim: String(state.count))
            case (_, "soon"):
                if let opens = state.opensAt, opens > Date(), !stale { Text(timerInterval: Date()...opens, countsDown: true).multilineTextAlignment(.trailing) }
                else { Text(verbatim: "—") }
            case (_, "soldout"): Text(verbatim: "0")
            default: if let r = state.remaining { Text(verbatim: String(r)) } else { Image(systemName: "bolt.fill") }
            }
        }
        .monospacedDigit()
        .foregroundStyle(MajalPalette.tint)
        .environment(\.layoutDirection, .leftToRight)
        .environment(\.locale, Locale(identifier: "en"))
    }
}

/// A launch's stock as a capsule meter (sold share); a queue's alerts as a small line. Nothing for the rest.
@available(iOS 16.2, *)
private struct MajalMeter: View {
    let state: MajalLiveState
    var compact = false
    var body: some View {
        if state.kind == "launch", state.cap > 0 {
            VStack(alignment: .leading, spacing: 4) {
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(0.22))
                        Capsule().fill(MajalPalette.tint).frame(width: max(6, g.size.width * state.soldShare))
                    }
                }
                .frame(height: compact ? 5 : 7)
                .accessibilityElement()
                .accessibilityLabel(Text(verbatim: "بِيع \(state.sold) من \(state.cap)"))
                Text(verbatim: state.phase == "soldout" ? "نفدت الكمية" : "المتبقي \(state.remaining ?? 0) من \(state.cap)")
                    .font(.caption2.weight(.medium)).foregroundStyle(.white.opacity(0.85))
            }
        } else if state.kind == "fulfil", state.alerts > 0 {
            Label { Text(verbatim: state.alerts == 1 ? "تنبيه طاقة واحد" : "\(state.alerts) تنبيهات طاقة") } icon: { Image(systemName: "exclamationmark.triangle.fill") }
                .font(.caption.weight(.medium)).foregroundStyle(.white.opacity(0.9))
        }
    }
}

@available(iOS 16.2, *)
private struct MajalLockScreen: View {
    let state: MajalLiveState
    let stale: Bool
    let key: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Label(MajalLiveText.eyebrow(state), systemImage: state.kind == "fulfil" ? "storefront" : "sparkles")
                    .font(.system(.footnote, design: .rounded).weight(.bold)).foregroundStyle(MajalPalette.tint).lineLimit(1)
                Spacer(minLength: 0)
                if #available(iOS 17.0, *) { MajalLiveHideButton(key: key) }
            }
            HStack(alignment: .center, spacing: 12) {
                MajalGlyph(state: state).font(.title)
                Text(MajalLiveText.headline(state))
                    .font(.system(.title3, design: .rounded).weight(.bold)).foregroundStyle(.white).lineLimit(2).minimumScaleFactor(0.8)
                Spacer(minLength: 0)
                MajalBigValue(state: state, stale: stale).font(.system(size: 30, weight: .heavy, design: .rounded)).frame(maxWidth: 120)
            }
            MajalMeter(state: state)
            if stale {
                Text(state.phase == "soon" ? "حان موعد الفتح. افتح التطبيق لتراه." : "قد لا تكون الأرقام محدّثة. افتح التطبيق لتحديثها.")
                    .font(.caption2).foregroundStyle(.white.opacity(0.75)).lineLimit(2)
            }
        }
        .padding(16)
        .environment(\.layoutDirection, .rightToLeft)
    }
}
#endif
