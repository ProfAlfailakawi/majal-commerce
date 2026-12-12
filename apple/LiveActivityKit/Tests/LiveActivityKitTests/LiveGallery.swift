// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
// The screenshot gallery (charter 4.7): every pattern state on every surface, light and dark, Arabic and English.
// Run it with `LIVE_GALLERY_DIR=<scratch dir> swift test --filter LiveGalleryTests` (through heavy.sh). It writes PNGs and an
// index.html into that folder and nowhere else; the folder is never committed. See GALLERY.md.
#if canImport(SwiftUI)
import SwiftUI
import XCTest
import ImageIO
import UniformTypeIdentifiers
@testable import LiveActivityKit

/// One pattern state to photograph. `make` builds the card for a surface and a language.
struct LiveGalleryEntry {
    var pattern: String
    var state: String
    var make: @MainActor (LiveSurface, Bool) -> AnyView
    var id: String { "\(pattern)-\(state)" }
}

/// The reference moment every state is built around, so the gallery is the same on every run.
let liveGalleryNow = Date(timeIntervalSince1970: 1_800_000_000)

enum LiveGalleryCatalog {
    private static let now = liveGalleryNow
    private static func at(_ s: TimeInterval) -> Date { now.addingTimeInterval(s) }

    // Example identities, one per progress shape (charter 4.2). They are only for the gallery: each app injects its own theme.
    static let orders = LiveTheme(accent: .teal, symbol: "bag.fill", progress: .dotsTrail)
    static let admin = LiveTheme(accent: .indigo, symbol: "tray.full.fill", progress: .heatTiles)
    static let turn = LiveTheme(accent: .blue, symbol: "person.2.fill", progress: .giantRing)
    static let ops = LiveTheme(accent: .purple, symbol: "moon.stars.fill", progress: .orbitRing)
    static let severity = LiveTheme(accent: .orange, symbol: "exclamationmark.triangle.fill", progress: .severityBadge)
    static let stock = LiveTheme(accent: .green, symbol: "shippingbox.fill", progress: .drainGauge)
    static let academic = LiveTheme(accent: .blue, symbol: "calendar", progress: .timelineNow)
    static let sound = LiveTheme(accent: .pink, symbol: "headphones", progress: .audioWave)
    static let steps = LiveTheme(accent: .mint, symbol: "checklist", progress: .numberedSteps)

    @MainActor private static func card(_ summary: LivePatternSummary, _ theme: LiveTheme, _ surface: LiveSurface, _ english: Bool,
                             pick: LivePick? = nil) -> AnyView {
        AnyView(LivePatternView(summary: pick.map { summary.withChip(from: $0, english: english) } ?? summary,
                                theme: theme, surface: surface, english: english))
    }

    private static let twoOthers = LivePriorityEngine.pick([
        LiveCandidate(key: "a", kind: "x", priority: .endsSoonest, tiebreak: "1"),
        LiveCandidate(key: "b", kind: "x", priority: .needsYou, tiebreak: "2"),
        LiveCandidate(key: "c", kind: "x", priority: .followOnly, tiebreak: "3")])

    static var entries: [LiveGalleryEntry] {
        var out: [LiveGalleryEntry] = []
        func add(_ pattern: String, _ state: String, _ theme: LiveTheme, pick: LivePick? = nil,
                 _ summary: @escaping (Bool) -> LivePatternSummary) {
            out.append(LiveGalleryEntry(pattern: pattern, state: state) { surface, english in
                card(summary(english), theme, surface, english, pick: pick)
            })
        }
        let stages = { (en: Bool) in en ? ["Reading", "Matching", "Preview", "Saving"] : ["قراءة", "مطابقة", "معاينة", "حفظ"] }

        // 1 Long job
        add("longJob", "working", steps) { LiveLongJob(stages: stages($0), stage: 1, stageFraction: 0.4).summary(now: now, english: $0) }
        add("longJob", "working-with-priority-chip", steps, pick: twoOthers) {
            LiveLongJob(stages: stages($0), stage: 1, stageFraction: 0.4).summary(now: now, english: $0) }
        add("longJob", "first-stage-no-number", steps) { LiveLongJob(stages: stages($0), stage: 0).summary(now: now, english: $0) }
        add("longJob", "stale", steps) {
            LiveLongJob(stages: stages($0), stage: 2, stageFraction: 0.5, staleDate: at(-600)).summary(now: now, english: $0) }
        add("longJob", "ready", steps) { LiveLongJob(stages: stages($0), stage: 3, isReady: true).summary(now: now, english: $0) }
        add("longJob", "orbit-working", ops) { LiveLongJob(stages: stages($0), stage: 2, stageFraction: 0.5).summary(now: now, english: $0) }
        add("longJob", "orbit-stuck", ops) {
            var s = LiveLongJob(stages: stages($0), stage: 2, stageFraction: 0.5).summary(now: now, english: $0)
            s.progress.stuck = true; s.tone = .urgent
            return s }
        // 2 Shared card
        add("sharedCard", "filling", orders) { LiveSharedCard(participants: 5, completed: 3, status: .inProgress).summary(now: now, english: $0) }
        add("sharedCard", "head-count", orders) { LiveSharedCard(participants: 6, status: .open).summary(now: now, english: $0) }
        add("sharedCard", "complete", orders) { LiveSharedCard(participants: 5, completed: 5, status: .complete).summary(now: now, english: $0) }
        // 3 Queue
        add("queue", "calm", admin) { LiveQueue(count: 2, oldestSince: at(-120)).summary(now: now, english: $0) }
        add("queue", "warm", admin) { LiveQueue(count: 5, oldestSince: at(-14 * 60)).summary(now: now, english: $0) }
        add("queue", "hot", admin) { LiveQueue(count: 9, oldestSince: at(-47 * 60)).summary(now: now, english: $0) }
        add("queue", "hot-severity", severity) { LiveQueue(count: 3, oldestSince: at(-47 * 60)).summary(now: now, english: $0) }
        add("queue", "turn-giant-ring", turn) {
            var s = LiveQueue(count: 3, oldestSince: at(-120)).summary(now: now, english: $0)
            s.progress.fraction = 0.7
            return s }
        // 4 Approval path
        add("approvalPath", "in-progress", steps) {
            LiveApprovalPath(stations: $0 ? ["Signed", "Head", "Registrar", "Done"] : ["وقّعت", "رئيس القسم", "التسجيل", "مقبول"], current: 1)
                .summary(now: now, english: $0) }
        add("approvalPath", "returned", steps) {
            LiveApprovalPath(stations: $0 ? ["Signed", "Head", "Registrar", "Done"] : ["وقّعت", "رئيس القسم", "التسجيل", "مقبول"], current: 1, outcome: .returned)
                .summary(now: now, english: $0) }
        add("approvalPath", "approved", steps) {
            LiveApprovalPath(stations: ["a", "b", "c", "d"], current: 3, outcome: .approved).summary(now: now, english: $0) }
        // 5 Deadline
        add("deadline", "comfortable", academic) { LiveDeadline(since: at(-3 * 86_400), target: at(4 * 86_400)).summary(now: now, english: $0) }
        add("deadline", "near", academic) { LiveDeadline(since: at(-3 * 86_400), target: at(5 * 3600 + 20 * 60)).summary(now: now, english: $0) }
        add("deadline", "overdue", academic) { LiveDeadline(since: at(-3 * 86_400), target: at(-30)).summary(now: now, english: $0) }
        add("deadline", "near-drain", stock) { LiveDeadline(since: at(-3 * 86_400), target: at(5 * 3600 + 20 * 60)).summary(now: now, english: $0) }
        // 6 Audio (the controls are glyphs: an app supplies its own intents)
        for (state, playing) in [("playing", true), ("paused", false)] {
            out.append(LiveGalleryEntry(pattern: "audio", state: state) { surface, english in
                let model = LiveAudio(title: english ? "Episode 12" : "الحلقة 12", position: 600, duration: 1500, isPlaying: playing,
                                      hasNext: true, sleep: .after(minutes: 15, from: now), positionAsOf: now)
                return AnyView(LiveAudioView(model, theme: sound, surface: surface, english: english, now: now) { control in
                    LiveAudioGlyph(control: control, isPlaying: playing, color: .pink)
                })
            })
        }
        out.append(LiveGalleryEntry(pattern: "audio", state: "finished") { surface, english in
            let model = LiveAudio(title: english ? "Episode 12" : "الحلقة 12", position: 1500, duration: 1500, isPlaying: false, hasNext: true)
            return AnyView(LiveAudioView(model, theme: sound, surface: surface, english: english, now: now) { control in
                LiveAudioGlyph(control: control, isPlaying: false, color: .pink)
            })
        })

        // Phase 10: celebration, seasons, tinted/clear. Same cards, with the environment the kit's views read.
        func addEnv(_ pattern: String, _ state: String, _ theme: LiveTheme, style: LiveRenderStyle = .fullColor,
                    phase: LiveCelebrationPhase = .rest, _ summary: @escaping (Bool) -> LivePatternSummary) {
            out.append(LiveGalleryEntry(pattern: pattern, state: state) { surface, english in
                AnyView(card(summary(english), theme, surface, english)
                    .environment(\.liveRenderStyle, style).environment(\.liveCelebrationPhase, phase))
            })
        }
        func ending(_ e: LiveCelebrationEnding) -> (Bool) -> LivePatternSummary {
            { english in
                var s = LiveSharedCard(participants: 5, completed: 5, status: .complete).summary(now: now, english: english)
                s.hero = e.word(english: english); s.title = nil; s.footnote = nil; s.compactValue = ""
                s.tone = .done; s.compactGlyph = "checkmark"
                return s
            }
        }
        let endingThemes: [(LiveCelebrationEnding, LiveTheme)] = [(.delivered, orders), (.tested, academic), (.recovered, ops), (.handedIn, steps)]
        for (e, theme) in endingThemes {
            addEnv("celebration", "\(e.rawValue)-rest", theme, phase: .rest, ending(e))
            addEnv("celebration", "\(e.rawValue)-peak", theme, phase: .peak, ending(e))
        }
        // The ring and the severity badge celebrate too (not only the glyph disc).
        addEnv("celebration", "ring-peak", turn, phase: .peak, ending(.tested))
        addEnv("celebration", "severity-peak", severity, phase: .peak, ending(.recovered))
        // Seasons: the same card with the season off and on; only a symbol and a tint change.
        let seasonCard = { (english: Bool) in LiveQueue(count: 3, oldestSince: at(-120)).summary(now: now, english: english) }
        addEnv("season", "off", admin, seasonCard)
        addEnv("season", "ramadan", admin.seasoned(.ramadan), seasonCard)
        addEnv("season", "exams", admin.seasoned(.exams), seasonCard)
        addEnv("season", "competition", admin.seasoned(.competition), seasonCard)
        addEnv("season", "ramadan-on-ring", turn.seasoned(.ramadan)) {
            var s = LiveQueue(count: 3, oldestSince: at(-120)).summary(now: now, english: $0); s.progress.fraction = 0.7; return s }
        // Tinted and clear (best effort): everything white, tone carried by the word and the shape.
        for (name, style) in [("accented", LiveRenderStyle.accented), ("vibrant", .vibrant)] {
            addEnv("tinted", "\(name)-queue-hot", admin, style: style) { LiveQueue(count: 9, oldestSince: at(-47 * 60)).summary(now: now, english: $0) }
            addEnv("tinted", "\(name)-deadline-near", academic, style: style) {
                LiveDeadline(since: at(-3 * 86_400), target: at(5 * 3600 + 20 * 60)).summary(now: now, english: $0) }
            addEnv("tinted", "\(name)-shared-filling", orders, style: style) {
                LiveSharedCard(participants: 5, completed: 3, status: .inProgress).summary(now: now, english: $0) }
            addEnv("tinted", "\(name)-done", orders.seasoned(.ramadan), style: style, ending(.delivered))
        }
        return out
    }
}

/// The picture frame the gallery puts around a card: size, background, language, appearance and text size. This is harness
/// only; an app's card gets its width, background and environment from the system.
enum LiveGalleryChrome {
    /// The accessibility sizes the gallery also renders (the card caps text at accessibility1, so 3 shows the cap holds).
    static let accessibilitySizes: [(name: String, size: DynamicTypeSize)] = [("ax1", .accessibility1), ("ax3", .accessibility3)]
    static let accessibilitySurfaces: [LiveSurface] = [.lockScreen, .expanded, .small, .stand]
    /// How much the system may scale the Lock Screen card on a stand (Apple documents 2x; 1.8 and 2.4 bracket it).
    static let standScales: [Double] = [1.8, 2.4]

    @MainActor
    static func framed(_ card: AnyView, surface: LiveSurface, english: Bool, scheme: ColorScheme,
                       typeSize: DynamicTypeSize = .large) -> AnyView {
        let size = surface.designSize
        // At large text a banner is still at most 160 points tall (the system's cap), so the check uses that height.
        let height = typeSize.isAccessibilitySize && [.lockScreen, .expanded, .alwaysOn].contains(surface) ? 160 : size.height
        let background: Color = surface == .small ? Color(white: 0.09)
            : (surface.forcesDark ? .black : (scheme == .dark ? Color(white: 0.13) : Color(white: 0.95)))
        return AnyView(card
            .frame(width: size.width, height: height)
            .background(background)
            .liveCardLanguage(english: english)
            .environment(\.colorScheme, surface.forcesDark ? .dark : scheme)
            .environment(\.dynamicTypeSize, typeSize))
    }
}

enum LiveGalleryRenderer {
    /// PNG bytes of a view at its design size, or nil when the system cannot render it.
    @MainActor
    static func png(_ view: some View, scale: CGFloat = 2) -> Data? {
        let renderer = ImageRenderer(content: view)
        renderer.scale = scale
        guard let image = renderer.cgImage else { return nil }
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, nil)
        return CGImageDestinationFinalize(dest) ? data as Data : nil
    }

    /// Writes `<pattern>-<state>/<surface>-<light|dark>-<ar|en>.png` for every entry and `index.html`. Returns the PNG count.
    @MainActor
    static func writeAll(_ entries: [LiveGalleryEntry], to dir: URL, surfaces: [LiveSurface] = LiveSurface.allCases,
                         schemes: [ColorScheme] = [.light, .dark]) throws -> Int {
        let fm = FileManager.default
        var count = 0
        var html = "<!doctype html><meta charset=utf-8><title>Live Activity gallery</title><style>body{font:13px system-ui;margin:16px;background:#888}h2{margin:24px 0 4px}table{border-collapse:collapse}td,th{padding:4px;vertical-align:top}img{display:block;max-width:420px}</style><h1>Live Activity kit gallery</h1>"
        for entry in entries {
            let folder = dir.appendingPathComponent(entry.id)
            try fm.createDirectory(at: folder, withIntermediateDirectories: true)
            html += "<h2>\(entry.pattern) / \(entry.state)</h2><table><tr><th>surface</th><th>light ar</th><th>light en</th><th>dark ar</th><th>dark en</th></tr>"
            for surface in surfaces {
                html += "<tr><th>\(surface.rawValue)</th>"
                for scheme in [ColorScheme.light, .dark] where schemes.contains(scheme) {
                    for english in [false, true] {
                        let name = "\(surface.rawValue)-\(scheme == .dark ? "dark" : "light")-\(english ? "en" : "ar").png"
                        let view = LiveGalleryChrome.framed(entry.make(surface, english), surface: surface, english: english, scheme: scheme)
                        guard let data = png(view) else { throw CocoaError(.fileWriteUnknown) }
                        try data.write(to: folder.appendingPathComponent(name))
                        html += "<td><img src=\"\(entry.id)/\(name)\"></td>"
                        count += 1
                    }
                }
                html += "</tr>"
            }
            for (name, size) in LiveGalleryChrome.accessibilitySizes {
                for surface in LiveGalleryChrome.accessibilitySurfaces {
                    html += "<tr><th>\(surface.rawValue) \(name)</th>"
                    for english in [false, true] {
                        let file = "\(surface.rawValue)-light-\(english ? "en" : "ar")-\(name).png"
                        let view = LiveGalleryChrome.framed(entry.make(surface, english), surface: surface, english: english, scheme: .light, typeSize: size)
                        guard let data = png(view) else { throw CocoaError(.fileWriteUnknown) }
                        try data.write(to: folder.appendingPathComponent(file))
                        html += "<td><img src=\"\(entry.id)/\(file)\"></td>"
                        count += 1
                    }
                    html += "</tr>"
                }
            }
            // The stand: the system draws the Lock Screen card scaled up (Apple: 2x in StandBy). These two bracket it.
            for factor in LiveGalleryChrome.standScales {
                html += "<tr><th>lockScreen x\(factor)</th>"
                for english in [false, true] {
                    let file = "lockScreen-light-\(english ? "en" : "ar")-x\(factor).png"
                    let view = LiveGalleryChrome.framed(entry.make(.lockScreen, english), surface: .lockScreen, english: english, scheme: .light)
                    guard let data = png(view, scale: 2 * CGFloat(factor)) else { throw CocoaError(.fileWriteUnknown) }
                    try data.write(to: folder.appendingPathComponent(file))
                    html += "<td><img src=\"\(entry.id)/\(file)\"></td>"
                    count += 1
                }
                html += "</tr>"
            }
            html += "</table>"
        }
        try html.write(to: dir.appendingPathComponent("index.html"), atomically: true, encoding: .utf8)
        return count
    }
}

final class LiveGalleryTests: XCTestCase {
    /// The real gallery run: only when `LIVE_GALLERY_DIR` names a scratch folder.
    @MainActor
    func testWriteTheWholeGallery() throws {
        guard let path = ProcessInfo.processInfo.environment["LIVE_GALLERY_DIR"], !path.isEmpty else {
            throw XCTSkip("Set LIVE_GALLERY_DIR to a scratch folder to write the gallery.")
        }
        let n = try LiveGalleryRenderer.writeAll(LiveGalleryCatalog.entries, to: URL(fileURLWithPath: path, isDirectory: true))
        let perEntry = LiveSurface.allCases.count * 4 + LiveGalleryChrome.accessibilitySizes.count * LiveGalleryChrome.accessibilitySurfaces.count * 2
            + LiveGalleryChrome.standScales.count * 2
        XCTAssertEqual(n, LiveGalleryCatalog.entries.count * perEntry)
    }

    /// Smoke test: every state renders on every surface in Arabic and English, and the picture is not blank.
    @MainActor
    func testEveryStateRendersOnEverySurfaceInArabicAndEnglish() throws {
        for entry in LiveGalleryCatalog.entries {
            for surface in LiveSurface.allCases {
                var seen: [Bool: Data] = [:]
                for english in [false, true] {
                    let view = LiveGalleryChrome.framed(entry.make(surface, english), surface: surface, english: english, scheme: .light)
                    let data = try XCTUnwrap(LiveGalleryRenderer.png(view, scale: 1), "\(entry.id) \(surface) \(english)")
                    XCTAssertGreaterThan(data.count, 100, "\(entry.id) \(surface)")
                    XCTAssertEqual(Array(data.prefix(4)), [0x89, 0x50, 0x4E, 0x47])
                    XCTAssertGreaterThan(Self.distinctColours(data), 2, "blank picture: \(entry.id) \(surface) english=\(english)")
                    seen[english] = data
                }
                // The two languages differ on every surface that has text (the minimal and compact islands may be equal).
                if surface == .lockScreen || surface == .stand {
                    XCTAssertNotEqual(seen[true], seen[false], "\(entry.id) \(surface): Arabic and English look the same")
                }
            }
        }
    }

    /// The accessibility sizes render too, and the card still draws something in its frame.
    @MainActor
    func testAccessibilitySizesRenderOnTheSurfacesThatHaveRoom() throws {
        for entry in LiveGalleryCatalog.entries {
            for (name, size) in LiveGalleryChrome.accessibilitySizes {
                for surface in LiveGalleryChrome.accessibilitySurfaces {
                    for english in [false, true] {
                        let view = LiveGalleryChrome.framed(entry.make(surface, english), surface: surface, english: english, scheme: .light, typeSize: size)
                        let data = try XCTUnwrap(LiveGalleryRenderer.png(view, scale: 1), "\(entry.id) \(surface) \(name)")
                        XCTAssertGreaterThan(Self.distinctColours(data), 2, "blank picture: \(entry.id) \(surface) \(name)")
                    }
                }
            }
        }
    }

    private static func distinctColours(_ png: Data) -> Int {
        guard let src = CGImageSourceCreateWithData(png as CFData, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil),
              let bytes = img.dataProvider?.data as Data? else { return 0 }
        var seen = Set<UInt32>()
        let step = max(4, (bytes.count / 4000) * 4)
        var i = 0
        while i + 3 < bytes.count {
            seen.insert(UInt32(bytes[i]) << 16 | UInt32(bytes[i + 1]) << 8 | UInt32(bytes[i + 2]))
            i += step
            if seen.count > 8 { break }
        }
        return seen.count
    }

    func testCatalogCoversEveryPatternAndEveryProgressShape() {
        let entries = LiveGalleryCatalog.entries
        XCTAssertEqual(Set(entries.map(\.pattern)), ["longJob", "sharedCard", "queue", "approvalPath", "deadline", "audio",
                                                       "celebration", "season", "tinted"])
        XCTAssertEqual(Set(entries.map(\.id)).count, entries.count, "state ids must be unique")
        let themes = [LiveGalleryCatalog.orders, LiveGalleryCatalog.admin, LiveGalleryCatalog.turn, LiveGalleryCatalog.ops,
                      LiveGalleryCatalog.severity, LiveGalleryCatalog.stock, LiveGalleryCatalog.academic, LiveGalleryCatalog.sound,
                      LiveGalleryCatalog.steps]
        XCTAssertEqual(Set(themes.map(\.progress)), Set(LiveProgressStyle.allCases))
    }
}
#endif
