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
    let accessory: Accessory

    init(state: MajalLiveState, surface: LiveSurface, english: Bool = false, now: Date = Date(), @ViewBuilder accessory: () -> Accessory) {
        self.state = state; self.surface = surface; self.english = english; self.now = now; self.accessory = accessory()
    }

    var body: some View {
        let summary = MajalLiveCards.summary(state, now: now, english: english)
        LivePatternView(summary: summary, theme: MajalLiveTheme.theme(state.kind), surface: surface, english: english) { accessory }
            .environment(\.colorScheme, .dark)
    }
}

extension MajalPatternCard where Accessory == EmptyView {
    init(state: MajalLiveState, surface: LiveSurface, english: Bool = false, now: Date = Date()) {
        self.init(state: state, surface: surface, english: english, now: now) { EmptyView() }
    }
}

/// The island's compact and minimal regions are separate views.
struct MajalPatternCompact {
    static func leading(_ s: MajalLiveState, now: Date = Date()) -> some View {
        LiveCompactLeading(summary: MajalLiveCards.summary(s, now: now), theme: MajalLiveTheme.theme(s.kind))
    }
    static func trailing(_ s: MajalLiveState, now: Date = Date()) -> some View {
        LiveCompactTrailing(summary: MajalLiveCards.summary(s, now: now), theme: MajalLiveTheme.theme(s.kind))
    }
    static func minimal(_ s: MajalLiveState, now: Date = Date()) -> some View {
        LiveMinimal(summary: MajalLiveCards.summary(s, now: now), theme: MajalLiveTheme.theme(s.kind))
    }
}
