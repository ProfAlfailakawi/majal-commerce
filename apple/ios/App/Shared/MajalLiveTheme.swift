import SwiftUI

// MARK: - Majal's identity on the shared Live Activity patterns
//
// The app's own colours (MajalPalette: midnight navy and brass) and system symbols. No image is drawn, so no logo can enter a card.
// Used by the widget extension and by the screenshot gallery (apple/MajalLiveGallery).

enum MajalLiveTheme {
    /// One theme per kind: the symbol and the progress shape change, the colours are the app's. (The kit's dots trail draws left to right
    /// in Arabic too, so the cards that read right to left use the numbered steps or the badge instead.)
    /// `season` is for the gallery; the card itself asks the clock (Ramadan only), and only while `MajalLiveBeauty.seasonsEnabled`.
    static func theme(_ kind: String, now: Date = Date(), season: LiveSeason? = nil, stale: Bool = false) -> LiveTheme {
        // An old reading has no confirmed progress. The badge keeps the clock visible without a progress bar.
        if stale { return LiveTheme(accent: .gray, symbol: "clock", progress: .severityBadge) }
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
        let theme = LiveTheme(accent: MajalPalette.tint, symbol: symbol, progress: progress, warm: .orange, hot: .red, done: .green)
        return theme.seasoned(season ?? MajalLiveBeauty.season(now: now))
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
    /// Phase 10: the activity's key (`order:<id>`) and which presentation this is («lock» or «expanded»). Without a key nothing celebrates.
    var identityKey = ""
    var slot = "lock"
    /// For the gallery only: a season shown whatever the date is.
    var season: LiveSeason?
    let accessory: Accessory

    init(state: MajalLiveState, surface: LiveSurface, english: Bool = false, now: Date = Date(), stale: Bool = false, identityKey: String = "", slot: String = "lock",
         season: LiveSeason? = nil, @ViewBuilder accessory: () -> Accessory) {
        self.state = state; self.surface = surface; self.english = english; self.now = now; self.stale = stale
        self.identityKey = identityKey; self.slot = slot; self.season = season; self.accessory = accessory()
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
                LivePatternView(summary: summary, theme: MajalLiveTheme.theme(state.kind, now: now, season: season, stale: stale), surface: surface, english: english) { accessory }
                    .liveCelebration(MajalLiveBeauty.celebration(state, key: identityKey, slot: slot, stale: stale), store: MajalLiveBeauty.store)
            }
        }
        .environment(\.colorScheme, .dark)
    }
}

extension MajalPatternCard where Accessory == EmptyView {
    init(state: MajalLiveState, surface: LiveSurface, english: Bool = false, now: Date = Date(), stale: Bool = false, identityKey: String = "", slot: String = "lock",
         season: LiveSeason? = nil) {
        self.init(state: state, surface: surface, english: english, now: now, stale: stale, identityKey: identityKey, slot: slot, season: season) { EmptyView() }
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
