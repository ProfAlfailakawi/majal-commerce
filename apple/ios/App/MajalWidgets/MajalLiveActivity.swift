import WidgetKit
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit

// MARK: - Live Activity: a followed launch, or the orders waiting to be handed over (Lock Screen + Dynamic Island + Watch Smart Stack)
//
// Drawn from `MajalLiveState` only: a launch's public name, counts and times. No customer, phone, address or amount ever reaches
// the Lock Screen. Colours are the app's own midnight navy and brass (MajalPalette); no logo is drawn. Digits are Latin; Arabic, RTL.
// Helpers (numeric transition, type cap, direction, VoiceOver sentence, Always-On colours, small family) come from apple/LiveActivityKit.

@available(iOS 16.2, *)
struct MajalLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: MajalLiveAttributes.self) { context in
            // Phase 10: tinted/clear styles reach the shared cards through the kit's reader (a no-op until the system sets a mode).
            LiveRenderStyleReader { Group {
                if MajalLiveCards.isNew(context.state.kind) {
                    // Phase 7: the shared patterns drawn with Majal's identity (MajalLiveTheme).
                    LiveFamily {
                        MajalPatternCard(state: context.state, surface: .small, stale: context.isStale).padding(8)
                    } full: {
                        MajalPatternLock(state: context.state, stale: context.isStale, key: context.attributes.identity.key)
                    }
                } else {
                    LiveFamily {
                        MajalSmall(state: context.state, stale: context.isStale)
                    } full: {
                        MajalLockScreen(state: context.state, stale: context.isStale, key: context.attributes.identity.key)
                    }
                }
            }
            }
            .widgetURL(MajalLink.url(MajalLiveLink.destination(context.state)))
        } dynamicIsland: { context in
            let s = context.state
            let stale = context.isStale
            let destination = MajalLink.url(MajalLiveLink.destination(s))
            return DynamicIsland {
                // Every expanded region opens the screen the card is about (the launch, or the war room).
                DynamicIslandExpandedRegion(.leading) {
                    if !MajalLiveCards.isNew(s.kind) {
                        Link(destination: destination) { MajalGlyph(state: s).font(.title2).padding(.leading, 4) }
                            .liveDirection(english: false).accessibilityLabel(Text(verbatim: MajalLiveText.openLabel(s)))
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if !MajalLiveCards.isNew(s.kind) {
                        Link(destination: destination) { MajalBigValue(state: s, stale: stale).font(.system(.title3, design: .rounded).weight(.heavy)).padding(.trailing, 4) }
                    }
                }
                DynamicIslandExpandedRegion(.center) {
                    if !MajalLiveCards.isNew(s.kind) {
                        Link(destination: destination) {
                            Text(MajalLiveText.headline(s)).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                        }
                        .liveDirection(english: false).liveTypeCap()
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    if MajalLiveCards.isNew(s.kind) {
                        // One card, one hide button (in the accessory slot), the pattern's own words and shape.
                        LiveRenderStyleReader {
                            MajalPatternCard(state: s, surface: .expanded, stale: stale, identityKey: context.attributes.identity.key, slot: "expanded") { MajalPatternHide(key: context.attributes.identity.key) }
                                .liveCardLanguage(english: false)
                        }
                    } else {
                        VStack(spacing: 6) {
                            MajalMeter(state: s, compact: true, reduced: false)
                            MajalWaiting(state: s, reduced: false)
                            if stale { MajalStaleLine(state: s, reduced: false) }
                            if #available(iOS 17.0, *) { MajalLiveHideButton(key: context.attributes.identity.key) }
                        }
                        .liveDirection(english: false).liveTypeCap()
                    }
                }
            } compactLeading: {
                if MajalLiveCards.isNew(s.kind) { LiveRenderStyleReader { MajalPatternCompact.leading(s, stale: stale) } }
                else { MajalGlyph(state: s).accessibilityLabel(Text(verbatim: MajalLiveText.spoken(s, stale: stale))) }
            } compactTrailing: {
                if MajalLiveCards.isNew(s.kind) { LiveRenderStyleReader { MajalPatternCompact.trailing(s, stale: stale) }.frame(maxWidth: 52) }
                else {
                    MajalBigValue(state: s, stale: stale)
                        .font(.system(.caption, design: .rounded).weight(.bold))
                        .frame(maxWidth: 52)
                }
            } minimal: {
                if MajalLiveCards.isNew(s.kind) { LiveRenderStyleReader { MajalPatternCompact.minimal(s, stale: stale) } }
                else { MajalGlyph(state: s).accessibilityLabel(Text(verbatim: MajalLiveText.spoken(s, stale: stale))) }
            }
            .keylineTint(MajalPalette.tint)
            .widgetURL(MajalLink.url(MajalLiveLink.destination(s)))
        }
        .liveSmallFamily()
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

/// The Phase 7 hide button (the same intent as Phase 1), in the pattern card's accessory slot.
@available(iOS 16.2, *)
private struct MajalPatternHide: View {
    let key: String
    var body: some View {
        if #available(iOS 17.0, *) { MajalLiveHideButton(key: key) }
    }
}

/// The Phase 7 Lock Screen card: the shared pattern on Majal's midnight navy. The Always-On display dims it (the kit does the dimming).
@available(iOS 16.2, *)
private struct MajalPatternLock: View {
    let state: MajalLiveState
    var stale = false
    let key: String
    @Environment(\.isLuminanceReduced) private var reduced
    var body: some View {
        MajalPatternCard(state: state, surface: reduced ? .alwaysOn : .lockScreen, stale: stale, identityKey: key) { if !reduced { MajalPatternHide(key: key) } }
            .liveCardLanguage(english: false)
            .activityBackgroundTint(LiveDim.background(MajalPalette.deep, reduced))
            .activitySystemActionForegroundColor(LiveDim.color(MajalPalette.tint, reduced))
    }
}

/// Where a tap opens: the destinations the app's own dock already has.
enum MajalLiveLink {
    /// A tap opens the app where the card's subject lives: the war room, the market, or the person's own surface (a role id the app already knows).
    static func destination(_ s: MajalLiveState) -> String {
        switch s.kind {
        case "fulfil": return "HOST:WAR_ROOM"
        case "gates", "waitlist": return "HOST"
        case "mine", "review": return "CREATOR"
        case "verify": return "SUPPLIER"
        case "decide": return ""
        default: return "CONSUMER"
        }
    }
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
    /// What a tap on the card does, for VoiceOver.
    static func openLabel(_ s: MajalLiveState) -> String { s.kind == "fulfil" ? "افتح غرفة العمليات" : "افتح الإطلاق" }
    /// The line shown when the card may be out of date.
    static func staleLine(_ s: MajalLiveState) -> String {
        s.phase == "soon" ? "حان موعد الفتح. افتح التطبيق لتراه." : "قد لا تكون الأرقام محدّثة. افتح التطبيق لتحديثها."
    }
    /// One sentence for VoiceOver: the whole card, not its pieces. Words and counts only.
    static func spoken(_ s: MajalLiveState, stale: Bool) -> String {
        var parts = [eyebrow(s), headline(s)]
        if s.kind == "launch", s.cap > 0 {
            parts.append(s.phase == "soldout" ? "نفدت الكمية" : "المتبقي \(s.remaining ?? 0) من \(s.cap)")
        }
        if s.kind == "fulfil", s.alerts > 0 { parts.append(s.alerts == 1 ? "تنبيه طاقة واحد" : "\(s.alerts) تنبيهات طاقة") }
        if stale { parts.append(staleLine(s)) }
        return LiveSentence.join(parts, english: false)
    }
}

@available(iOS 16.2, *)
private struct MajalGlyph: View {
    let state: MajalLiveState
    var reduced = false
    var body: some View {
        Image(systemName: symbol).foregroundStyle(LiveDim.color(MajalPalette.tint, reduced))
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
    var reduced = false
    var body: some View {
        Group {
            switch (state.kind, state.phase) {
            case ("fulfil", "clear"): Text(verbatim: "0")
            case ("fulfil", _): Text(verbatim: String(state.count)).privacySensitive()
            case (_, "soon"):
                if let opens = state.opensAt, opens > Date(), !stale { Text(timerInterval: Date()...opens, countsDown: true).multilineTextAlignment(.trailing) }
                else { Text(verbatim: "—") }
            case (_, "soldout"): Text(verbatim: "0")
            default: if let r = state.remaining { Text(verbatim: String(r)) } else { Image(systemName: "bolt.fill") }
            }
        }
        .liveNumeric()
        .foregroundStyle(LiveDim.color(MajalPalette.tint, reduced))
        .environment(\.layoutDirection, .leftToRight)
        .environment(\.locale, Locale(identifier: "en"))
    }
}

/// A launch's stock as a capsule meter (sold share); a queue's alerts as a small line. Nothing for the rest.
@available(iOS 16.2, *)
private struct MajalMeter: View {
    let state: MajalLiveState
    var compact = false
    var reduced = false
    var body: some View {
        if state.kind == "launch", state.cap > 0 {
            VStack(alignment: .leading, spacing: 4) {
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(reduced ? 0.12 : 0.22))
                        Capsule().fill(LiveDim.color(MajalPalette.tint, reduced)).frame(width: max(6, g.size.width * state.soldShare))
                    }
                }
                .frame(height: compact ? 5 : 7)
                .accessibilityHidden(true)
                Text(verbatim: state.phase == "soldout" ? "نفدت الكمية" : "المتبقي \(state.remaining ?? 0) من \(state.cap)")
                    .font(.caption2.weight(.medium)).foregroundStyle(.white.opacity(reduced ? 0.6 : 0.85))
            }
        } else if state.kind == "fulfil", state.alerts > 0 {
            Label { Text(verbatim: state.alerts == 1 ? "تنبيه طاقة واحد" : "\(state.alerts) تنبيهات طاقة") } icon: { Image(systemName: "exclamationmark.triangle.fill") }
                .font(.caption.weight(.medium)).foregroundStyle(.white.opacity(reduced ? 0.6 : 0.9))
        }
    }
}

/// Staff: how long the oldest paid order has been waiting, counting up on its own (no push needed to keep it moving).
@available(iOS 16.2, *)
private struct MajalWaiting: View {
    let state: MajalLiveState
    var reduced = false
    var body: some View {
        if state.kind == "fulfil", state.phase == "queue", let since = state.since, since <= Date() {
            HStack(spacing: 6) {
                Image(systemName: "hourglass")
                Text(verbatim: "أقدم طلب ينتظر منذ")
                Text(since, style: .timer).liveNumeric().environment(\.layoutDirection, .leftToRight).environment(\.locale, Locale(identifier: "en"))
            }
            .font(.caption.weight(.medium)).foregroundStyle(.white.opacity(reduced ? 0.6 : 0.9))
            .privacySensitive()
        }
    }
}

@available(iOS 16.2, *)
private struct MajalStaleLine: View {
    let state: MajalLiveState
    var reduced = false
    var body: some View {
        Text(MajalLiveText.staleLine(state)).font(.caption2).foregroundStyle(.white.opacity(reduced ? 0.55 : 0.75)).lineLimit(2)
    }
}

/// The Lock Screen card. The Always-On display gets quieter colours and no saturated fill.
@available(iOS 16.2, *)
private struct MajalLockScreen: View {
    let state: MajalLiveState
    let stale: Bool
    let key: String
    @Environment(\.isLuminanceReduced) private var reduced

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Label(MajalLiveText.eyebrow(state), systemImage: state.kind == "fulfil" ? "storefront" : "sparkles")
                    .font(.system(.footnote, design: .rounded).weight(.bold)).foregroundStyle(LiveDim.color(MajalPalette.tint, reduced)).lineLimit(1)
                Spacer(minLength: 0)
                if #available(iOS 17.0, *), !reduced { MajalLiveHideButton(key: key) }
            }
            // One sentence for VoiceOver covers the content; the hide button above stays its own control.
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .center, spacing: 12) {
                    MajalGlyph(state: state, reduced: reduced).font(.title)
                    Text(MajalLiveText.headline(state))
                        .font(.system(.title3, design: .rounded).weight(.bold)).foregroundStyle(LiveDim.color(.white, reduced)).lineLimit(2).minimumScaleFactor(0.8)
                    Spacer(minLength: 0)
                    MajalBigValue(state: state, stale: stale, reduced: reduced).font(.system(size: 30, weight: .heavy, design: .rounded)).frame(maxWidth: 120)
                }
                MajalMeter(state: state, reduced: reduced)
                MajalWaiting(state: state, reduced: reduced)
                if stale { MajalStaleLine(state: state, reduced: reduced) }
            }
            .liveSpoken(MajalLiveText.spoken(state, stale: stale))
        }
        .padding(16)
        .liveDirection(english: false)
        .liveTypeCap()
        .activityBackgroundTint(LiveDim.background(MajalPalette.deep, reduced))
        .activitySystemActionForegroundColor(LiveDim.color(MajalPalette.tint, reduced))
    }
}

/// The designed small view (Apple Watch Smart Stack, CarPlay): the glyph, the one number, a few words.
@available(iOS 16.2, *)
private struct MajalSmall: View {
    let state: MajalLiveState
    let stale: Bool
    @Environment(\.isLuminanceReduced) private var reduced

    var body: some View {
        HStack(spacing: 8) {
            MajalGlyph(state: state, reduced: reduced).font(.title3)
            Text(MajalLiveText.headline(state)).font(.footnote.weight(.semibold)).lineLimit(2).minimumScaleFactor(0.7)
                .foregroundStyle(LiveDim.color(.white, reduced))
            Spacer(minLength: 0)
            MajalBigValue(state: state, stale: stale, reduced: reduced).font(.system(.title3, design: .rounded).weight(.heavy))
        }
        .padding(8)
        .liveDirection(english: false)
        .liveSpoken(MajalLiveText.spoken(state, stale: stale))
        .activityBackgroundTint(LiveDim.background(MajalPalette.deep, reduced))
    }
}
#endif
