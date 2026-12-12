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
    @MainActor private static func card(_ s: MajalLiveState, _ surface: LiveSurface, _ english: Bool) -> AnyView {
        let view = MajalPatternCard(state: s, surface: surface, english: english, now: now)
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
        return out
    }
}

final class MajalLiveGalleryTests: XCTestCase {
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
