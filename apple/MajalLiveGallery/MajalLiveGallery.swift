// Majal's Live Activity gallery catalog (phase 7). It is NOT part of the app or of apple/NativeTests: `apple/majal-live-gallery.sh`
// copies the kit and these sources into a scratch folder and runs it there, so the kit stays byte-identical to the other repositories.
// Nothing is written unless LIVE_GALLERY_DIR names a folder. The pictures are never committed.
#if canImport(SwiftUI)
import SwiftUI
import XCTest
@testable import LiveActivityKit

enum MajalLiveGalleryCatalog {
    private static let now = liveGalleryNow
    private static func at(_ s: TimeInterval) -> Date { now.addingTimeInterval(s) }

    private static func state(_ kind: String, _ phase: String, count: Int = 0, cap: Int = 0, sold: Int = 0, opens: TimeInterval? = nil, since: TimeInterval? = nil,
                              step: Int? = nil, steps: Int? = nil, others: Int? = nil) -> MajalLiveState {
        MajalLiveState(kind: kind, phase: phase, title: "", opensAt: opens.map(at), sold: sold, cap: cap, count: count, alerts: 0,
                       since: since.map(at), others: others, step: step, steps: steps)
    }

    /// The real widget draws on the app's midnight navy (activityBackgroundTint); the island and the Always-On display are black.
    @MainActor private static func card(_ s: MajalLiveState, _ surface: LiveSurface, _ english: Bool, stale: Bool = false) -> AnyView {
        let view = MajalPatternCard(state: s, surface: surface, english: english, now: now, stale: stale)
        switch surface {
        case .lockScreen, .stand, .small: return AnyView(view.background(MajalPalette.deep))
        default: return AnyView(view)
        }
    }

    /// Phase 10: the same card with the environment the kit's views read (the celebration's peak frame, a tinted style) and an optional season.
    @MainActor private static func envCard(_ s: MajalLiveState, _ surface: LiveSurface, _ english: Bool, season: LiveSeason? = nil, style: LiveRenderStyle = .fullColor,
                                           phase: LiveCelebrationPhase = .rest) -> AnyView {
        let view = MajalPatternCard(state: s, surface: surface, english: english, now: now, season: season)
            .environment(\.liveRenderStyle, style).environment(\.liveCelebrationPhase, phase)
        switch surface {
        case .lockScreen, .stand, .small: return AnyView(view.background(MajalPalette.deep))
        default: return AnyView(view)
        }
    }

    static var entries: [LiveGalleryEntry] {
        var out: [LiveGalleryEntry] = []
        func add(_ pattern: String, _ stateName: String, _ s: MajalLiveState) {
            out.append(LiveGalleryEntry(pattern: pattern, state: stateName) { surface, english in card(s, surface, english) })
        }
        add("order", "received", state("order", "received", since: -300))
        add("order", "delivered", state("order", "delivered"))
        add("decide", "calm", state("decide", "queue", count: 2, since: -600))
        add("decide", "warm", state("decide", "queue", count: 5, since: -5 * 3600))
        add("decide", "hot-with-two-others", state("decide", "queue", count: 9, since: -30 * 3600, others: 2))
        add("decide", "all-handled", state("decide", "clear"))
        add("gates", "five-of-seven", state("gates", "gates", count: 5, cap: 7))
        add("gates", "ready", state("gates", "ready", count: 7, cap: 7))
        add("mine", "selling", state("mine", "live", cap: 40, sold: 12))
        add("mine", "nearly-out", state("mine", "live", cap: 40, sold: 36))
        add("mine", "uncapped", state("mine", "live"))
        add("mine", "sold-out", state("mine", "soldout", cap: 40, sold: 40))
        add("review", "pending", state("review", "pending", step: 1, steps: 3))
        add("review", "approved", state("review", "approved", step: 2, steps: 3))
        add("review", "returned", state("review", "returned", step: 2, steps: 3))
        add("verify", "pending", state("verify", "pending", step: 1, steps: 3))
        add("verify", "verified", state("verify", "verified", step: 2, steps: 3))
        add("verify", "needs-action", state("verify", "action", step: 2, steps: 3))
        add("waitlist", "opens-in-ninety", state("waitlist", "waiting", count: 12, opens: 90 * 60))
        add("waitlist", "opens-in-twenty", state("waitlist", "waiting", count: 3, opens: 20 * 60))

        // Phase 10 (charter 4.4, 4.6, 4.5). The only celebration is the delivered order: its peak frame (the check bounces, a soft halo) and its rest frame.
        // Seasons: Ramadan only, shown on three cards (the card itself decides from the date). Tinted and clear are best effort and unverified on a device.
        func addEnv(_ pattern: String, _ stateName: String, _ s: MajalLiveState, season: LiveSeason? = nil, style: LiveRenderStyle = .fullColor, phase: LiveCelebrationPhase = .rest) {
            out.append(LiveGalleryEntry(pattern: pattern, state: stateName) { surface, english in envCard(s, surface, english, season: season, style: style, phase: phase) })
        }
        let delivered = MajalLiveState(kind: "order", phase: "delivered", title: "", opensAt: nil, sold: 0, cap: 0, count: 0, alerts: 0, since: nil, others: nil,
                                       step: nil, steps: nil, finalAt: at(-3))
        addEnv("celebration", "delivered-rest", delivered, phase: .rest)
        addEnv("celebration", "delivered-peak", delivered, phase: .peak)
        addEnv("season", "order-received-off", state("order", "received", since: -300))
        addEnv("season", "order-received-ramadan", state("order", "received", since: -300), season: .ramadan)
        addEnv("season", "decide-ramadan", state("decide", "queue", count: 5, since: -5 * 3600), season: .ramadan)
        addEnv("season", "delivered-ramadan", delivered, season: .ramadan)
        for (name, style) in [("accented", LiveRenderStyle.accented), ("vibrant", .vibrant)] {
            addEnv("tinted", "\(name)-order-received", state("order", "received", since: -300), style: style)
            addEnv("tinted", "\(name)-delivered", delivered, season: .ramadan, style: style)
            addEnv("tinted", "\(name)-decide-hot", state("decide", "queue", count: 9, since: -30 * 3600, others: 2), style: style)
            addEnv("tinted", "\(name)-mine-nearly-out", state("mine", "live", cap: 40, sold: 36), style: style)
        }
        for kind in ["order", "decide", "gates", "mine", "review", "verify", "waitlist"] {
            let sample = state(kind, "pending", count: 9, cap: 40, sold: 36, opens: 1200, since: -30 * 3600)
            out.append(LiveGalleryEntry(pattern: "stale", state: kind) { surface, english in
                card(sample, surface, english, stale: true)
            })
        }
        return out
    }
}

final class MajalLiveGalleryTests: XCTestCase {
    func testStaleCardsHideProgressForEveryKind() {
        for kind in ["order", "decide", "gates", "mine", "review", "verify", "waitlist"] {
            let theme = MajalLiveTheme.theme(kind, season: .ramadan, stale: true)
            XCTAssertEqual(theme.progress, .severityBadge, kind)
            XCTAssertEqual(theme.symbol, "clock", kind)
            XCTAssertNil(theme.season, kind)
        }
    }
    /// The real run: only when `LIVE_GALLERY_DIR` names a scratch folder.
    @MainActor
    func testWriteMajalsGallery() throws {
        guard let path = ProcessInfo.processInfo.environment["LIVE_GALLERY_DIR"], !path.isEmpty else {
            throw XCTSkip("Set LIVE_GALLERY_DIR to a scratch folder to write the gallery.")
        }
        let n = try LiveGalleryRenderer.writeAll(MajalLiveGalleryCatalog.entries, to: URL(fileURLWithPath: path, isDirectory: true))
        XCTAssertGreaterThan(n, 0)
    }

    /// Every state renders on every surface in both languages and is not blank (runs without LIVE_GALLERY_DIR).
    @MainActor
    func testEveryMajalStateRendersOnEverySurface() throws {
        for entry in MajalLiveGalleryCatalog.entries {
            for surface in LiveSurface.allCases {
                for english in [false, true] {
                    let view = LiveGalleryChrome.framed(entry.make(surface, english), surface: surface, english: english, scheme: .light)
                    let data = try XCTUnwrap(LiveGalleryRenderer.png(view, scale: 1), "\(entry.id) \(surface) \(english)")
                    XCTAssertGreaterThan(data.count, 100, "\(entry.id) \(surface)")
                }
            }
        }
    }
}
#endif
