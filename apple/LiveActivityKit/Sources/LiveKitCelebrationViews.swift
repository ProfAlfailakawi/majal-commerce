// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
#if canImport(SwiftUI)
import SwiftUI

// Phase 10: the drawing side of celebration, seasons and the tinted/clear look. Compiles on iOS 16 and macOS 13 (no ActivityKit, no
// WidgetKit), so the gallery renders every state on the Mac. Pure rules live in LiveKitCelebration.swift and LiveKitSeasons.swift.
//
// Rules: VISUAL only (no audio or speech API anywhere); one short check bounce and a soft halo, 1.2 seconds, then still; nothing
// repeats; off under Reduce Motion and on the dimmed Always-On display; no confetti; no logo (SF Symbols only).

// MARK: - Render style: full colour, tinted/clear (accented) or vibrant

/// How the system draws the card. Apple documents `widgetRenderingMode` for widgets (`fullColor`, `accented`, `vibrant`) and says a tinted
/// or clear Home Screen appearance uses `accented` (all content white). Whether a Live Activity ever sees a non-full-colour mode is NOT
/// confirmed by the documentation, so this is a best-effort: the default `.fullColor` draws exactly as before, and `.accented` and
/// `.vibrant` draw white content with no saturated fills.
enum LiveRenderStyle: Equatable, Sendable {
    case fullColor, accented, vibrant
    var isFullColor: Bool { self == .fullColor }
}

extension LiveRenderStyle {
    /// A tone colour in this style: itself in full colour, the plain text colour (legible on any background) otherwise.
    func color(_ c: Color, level: Double = 1) -> Color { isFullColor ? c : Color.primary.opacity(level) }
}

private struct LiveRenderStyleKey: EnvironmentKey { static let defaultValue: LiveRenderStyle = .fullColor }

extension EnvironmentValues {
    var liveRenderStyle: LiveRenderStyle {
        get { self[LiveRenderStyleKey.self] }
        set { self[LiveRenderStyleKey.self] = newValue }
    }
}

// MARK: - Celebration phase

enum LiveCelebrationPhase: Equatable, Sendable { case rest, peak }

private struct LiveCelebrationPhaseKey: EnvironmentKey { static let defaultValue: LiveCelebrationPhase = .rest }

extension EnvironmentValues {
    /// `.peak` for the one moment of the bounce, `.rest` always otherwise. The card reads it; `liveCelebration(_:store:)` sets it.
    var liveCelebrationPhase: LiveCelebrationPhase {
        get { self[LiveCelebrationPhaseKey.self] }
        set { self[LiveCelebrationPhaseKey.self] = newValue }
    }
}

/// Plays the one celebration for `request`, once per event key AND presentation slot on this device, never for old data, never
/// under Reduce Motion or on a dimmed Always-On display. Put it around the card. With `request == nil` it does nothing.
///
/// It starts when the view appears and again whenever the event key changes (an update that turns "on the way" into the final state
/// keeps the view's identity, so `onAppear` alone would miss it). It also retries when the screen leaves the dimmed state. The stored
/// gate, not view state, guarantees "once": re-driving the same key never replays.
struct LiveCelebrationDriver: ViewModifier {
    let request: LiveCelebrationRequest?
    let store: LiveCalmStore
    var now: () -> Date = Date.init

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.isLuminanceReduced) private var dimmed
    @State private var phase: LiveCelebrationPhase = .rest
    /// The gate key this view already decided on (played or refused), so a re-render cannot decide twice.
    @State private var attempt = LiveCelebrationAttempt()

    func body(content: Content) -> some View {
        content
            .environment(\.liveCelebrationPhase, phase)
            .onAppear { start() }
            .onChange(of: request?.eventKey) { _ in start() }
            .onChange(of: dimmed) { _ in start() }
    }

    private func start() {
        var next = attempt
        let play = next.attempt(request, reduceMotion: reduceMotion, luminanceReduced: dimmed, now: now(), store: store)
        attempt = next
        guard play else { return }
        withAnimation(.spring(response: 0.35, dampingFraction: 0.55)) { phase = .peak }
        DispatchQueue.main.asyncAfter(deadline: .now() + LiveCelebration.duration * 0.5) {
            withAnimation(.easeOut(duration: LiveCelebration.duration * 0.5)) { phase = .rest }
        }
    }
}

extension View {
    func liveCelebration(_ request: LiveCelebrationRequest?, store: LiveCalmStore) -> some View {
        modifier(LiveCelebrationDriver(request: request, store: store))
    }

    func liveRenderStyle(_ style: LiveRenderStyle) -> some View { environment(\.liveRenderStyle, style) }
}

// MARK: - Seasons on the theme

extension LiveSeasonVisual.RGB {
    var color: Color { Color(.sRGB, red: r, green: g, blue: b, opacity: 1) }
}

extension LiveTheme {
    /// The theme with a season's touch: one small symbol on the card and a tint on the leading glyph. Structure, text and the app's
    /// own accent and symbol are unchanged. `.none` returns the theme as it is. The apps call it only when their own switch is on.
    func seasoned(_ season: LiveSeason) -> LiveTheme {
        var copy = self
        copy.season = LiveSeasonVisual.of(season)
        return copy
    }
}

/// Applies a season for the clock `now`: the theme itself when no season is on.
func LiveSeasonedTheme(_ theme: LiveTheme, now: Date, windows: LiveSeasonWindows = LiveSeasonWindows(),
                       timeZone: TimeZone = .current, enabled: Bool = true) -> LiveTheme {
    enabled ? theme.seasoned(LiveSeasonCalendar.current(now: now, windows: windows, timeZone: timeZone)) : theme
}
#endif
