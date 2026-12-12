import SwiftUI

// MARK: - Majal's identity on the shared Live Activity patterns
//
// The app's own colours (MajalPalette: midnight navy and brass) and system symbols. No image is drawn, so no logo can enter a card.
// Used by the widget extension and by the screenshot gallery (apple/MajalLiveGallery).

enum MajalLiveTheme {
    /// One theme per kind: the symbol and the progress shape change, the colours are the app's. (The kit's dots trail draws left to right
    /// in Arabic too, so the cards that read right to left use the numbered steps or the badge instead.)
    static func theme(_ kind: String) -> LiveTheme {
        let (symbol, progress): (String, LiveProgressStyle) = {
            switch kind {
            case "order": return ("bag.fill", .numberedSteps)
            case "decide": return ("tray.full.fill", .heatTiles)
            case "gates": return ("checklist", .numberedSteps)
            case "mine": return ("flame.fill", .drainGauge)
            case "review": return ("doc.text.magnifyingglass", .numberedSteps)
            case "verify": return ("checkmark.seal.fill", .numberedSteps)
            case "waitlist": return ("person.2.fill", .severityBadge)
            default: return ("sparkles", .drainGauge)
            }
        }()
        return LiveTheme(accent: MajalPalette.tint, symbol: symbol, progress: progress, warm: .orange, hot: .red, done: .green)
    }
}

/// One phase 7 card on one surface. Majal's cards are always midnight navy with white text, in light and dark mode alike (as the
/// Phase 1 cards are), so the card sets its own scheme and background; the island and the Always-On display are dark anyway.
struct MajalPatternCard<Accessory: View>: View {
    let state: MajalLiveState
    let surface: LiveSurface
    var english = false
    var now = Date()
    /// `context.isStale`: the system's word that this reading is old.
    var stale = false
    let accessory: Accessory

    init(state: MajalLiveState, surface: LiveSurface, english: Bool = false, now: Date = Date(), stale: Bool = false, @ViewBuilder accessory: () -> Accessory) {
        self.state = state; self.surface = surface; self.english = english; self.now = now; self.stale = stale; self.accessory = accessory()
    }

    /// The waiting list's countdown is the system's own timer, so it keeps counting between pushes (the kit's hero is a fixed string).
    private var ticking: Bool {
        guard state.kind == "waitlist", let t = state.opensAt, t > now, !stale else { return false }
        return surface == .lockScreen || surface == .expanded || surface == .small
    }

    var body: some View {
        let summary = MajalLiveCards.summary(state, now: now, english: english, stale: stale)
        Group {
            if ticking, let t = state.opensAt {
                VStack(alignment: .leading, spacing: 4) {
                    Label { Text(verbatim: summary.title ?? "") } icon: { Image(systemName: "person.2.fill") }
                        .font(.caption.weight(.semibold)).foregroundStyle(Color(white: 0.7))
                    Text(timerInterval: now...t, pauseTime: nil, countsDown: true, showsHours: t.timeIntervalSince(now) >= 3600)
                        .font(.system(size: surface == .small ? 28 : 40, weight: .heavy, design: .rounded)).monospacedDigit()
                        .foregroundStyle(summary.tone == .attention ? Color.orange : Color.white)
                    if surface != .small, let f = summary.footnote { Text(verbatim: f).font(.footnote).foregroundStyle(Color(white: 0.7)) }
                    if surface != .small { accessory }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, surface == .small ? 12 : 18)
                .padding(.vertical, surface == .small ? 4 : 12)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: summary.spoken(english: english)))
            } else {
                LivePatternView(summary: summary, theme: MajalLiveTheme.theme(state.kind), surface: surface, english: english) { accessory }
            }
        }
        .environment(\.colorScheme, .dark)
    }
}

extension MajalPatternCard where Accessory == EmptyView {
    init(state: MajalLiveState, surface: LiveSurface, english: Bool = false, now: Date = Date(), stale: Bool = false) {
        self.init(state: state, surface: surface, english: english, now: now, stale: stale) { EmptyView() }
    }
}

/// The island's compact and minimal regions are separate views.
struct MajalPatternCompact {
    static func leading(_ s: MajalLiveState, now: Date = Date(), stale: Bool = false) -> some View {
        LiveCompactLeading(summary: MajalLiveCards.summary(s, now: now, stale: stale), theme: MajalLiveTheme.theme(s.kind))
    }
    static func trailing(_ s: MajalLiveState, now: Date = Date(), stale: Bool = false) -> some View {
        LiveCompactTrailing(summary: MajalLiveCards.summary(s, now: now, stale: stale), theme: MajalLiveTheme.theme(s.kind))
    }
    static func minimal(_ s: MajalLiveState, now: Date = Date(), stale: Bool = false) -> some View {
        LiveMinimal(summary: MajalLiveCards.summary(s, now: now, stale: stale), theme: MajalLiveTheme.theme(s.kind))
    }
}
