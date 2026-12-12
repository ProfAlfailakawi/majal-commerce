// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
// Phase 10: celebration gate, seasons (Umm al-Qura table), tinted style and the "no sound, no logo" guards.
import XCTest
@testable import LiveActivityKit

private func utc(_ y: Int, _ m: Int, _ d: Int, _ h: Int = 12, _ min: Int = 0, tz: String = "Asia/Kuwait") -> Date {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: tz)!
    return c.date(from: DateComponents(year: y, month: m, day: d, hour: h, minute: min))!
}
private let kuwait = TimeZone(identifier: "Asia/Kuwait")!

final class LiveSeasonTests: XCTestCase {
    /// The five Ramadans published for the Umm al-Qura calendar (Wikipedia, "Ramadan (calendar month)", read 2026-12-12):
    /// 1445: 11 Mar 2024 to 9 Apr 2024; 1446: 1 to 29 Mar 2025; 1447: 18 Feb to 19 Mar 2026; 1448: 8 Feb to 8 Mar 2027;
    /// 1449: 28 Jan to 25 Feb 2028.
    func testTableMatchesThePublishedUmmAlQuraDates() {
        let published: [(Int, (Int, Int, Int), (Int, Int, Int))] = [
            (1445, (2024, 3, 11), (2024, 4, 9)), (1446, (2025, 3, 1), (2025, 3, 29)), (1447, (2026, 2, 18), (2026, 3, 19)),
            (1448, (2027, 2, 8), (2027, 3, 8)), (1449, (2028, 1, 28), (2028, 2, 25))]
        for (year, first, last) in published {
            let row = LiveSeasonCalendar.table.first { $0.hijriYear == year }
            XCTAssertNotNil(row, "\(year)")
            XCTAssertEqual(row?.firstDay, LiveCivilDay.number(year: first.0, month: first.1, day: first.2), "\(year) first day")
            XCTAssertEqual(row?.lastDay, LiveCivilDay.number(year: last.0, month: last.1, day: last.2), "\(year) last day")
        }
    }

    /// Every row also equals the platform's own Umm al-Qura calendar (first of Ramadan and first of Shawwal).
    func testTableEqualsThePlatformUmmAlQuraCalendarForEveryRow() throws {
        var hijri = Calendar(identifier: .islamicUmmAlQura)
        hijri.timeZone = TimeZone(identifier: "Asia/Riyadh")!
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = hijri.timeZone
        for row in LiveSeasonCalendar.table {
            let start = try XCTUnwrap(hijri.date(from: DateComponents(year: row.hijriYear, month: 9, day: 1)))
            let eid = try XCTUnwrap(hijri.date(from: DateComponents(year: row.hijriYear, month: 10, day: 1)))
            let s = gregorian.dateComponents([.year, .month, .day], from: start)
            XCTAssertEqual(LiveCivilDay.number(year: s.year!, month: s.month!, day: s.day!), row.firstDay, "\(row.hijriYear) start")
            XCTAssertEqual(gregorian.dateComponents([.day], from: start, to: eid).day, row.days, "\(row.hijriYear) length")
        }
    }

    func testTableIsContiguousByYearAndLengthsAreRealMonths() {
        let t = LiveSeasonCalendar.table
        XCTAssertEqual(t.first?.hijriYear, 1445)
        XCTAssertEqual(t.last?.hijriYear, 1465)
        for (a, b) in zip(t, t.dropFirst()) {
            XCTAssertEqual(b.hijriYear, a.hijriYear + 1)
            // A lunar year is 354 or 355 days, so the next Ramadan starts 354 or 355 days later (or 383-384 on a leap rule, never here).
            let gap = b.firstDay - a.firstDay
            XCTAssertTrue(gap == 354 || gap == 355, "\(a.hijriYear)->\(b.hijriYear): \(gap)")
        }
        XCTAssertTrue(t.allSatisfy { $0.days == 29 || $0.days == 30 })
    }

    func testBoundariesOfRamadan1447() {
        let w = LiveSeasonWindows()
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2026, 2, 17, 23, 59), timeZone: kuwait), .none)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2026, 2, 18, 0, 0), windows: w, timeZone: kuwait), .ramadan)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2026, 3, 19, 23, 59), timeZone: kuwait), .ramadan)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2026, 3, 20, 0, 0), timeZone: kuwait), .none)
    }

    /// Ramadan 1452 runs 26 Dec 2030 to 23 Jan 2031: across the new year.
    func testRamadanAcrossTheYearEdge() {
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2030, 12, 25), timeZone: kuwait), .none)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2030, 12, 26), timeZone: kuwait), .ramadan)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2030, 12, 31, 23, 59), timeZone: kuwait), .ramadan)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2031, 1, 1, 0, 0), timeZone: kuwait), .ramadan)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2031, 1, 23), timeZone: kuwait), .ramadan)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2031, 1, 24), timeZone: kuwait), .none)
    }

    func testOutsideTheTableIsNoneNeverAGuess() {
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2024, 3, 10), timeZone: kuwait), .none)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2024, 3, 11), timeZone: kuwait), .ramadan)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2043, 9, 4), timeZone: kuwait), .ramadan)   // 6 Aug + 29 days
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2043, 9, 5), timeZone: kuwait), .none)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2100, 2, 20), timeZone: kuwait), .none)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2000, 12, 20), timeZone: kuwait), .none)
        XCTAssertEqual(LiveSeasonCalendar.current(now: Date(timeIntervalSince1970: 0), timeZone: kuwait), .none)
        XCTAssertFalse(LiveSeasonCalendar.inTable(day: LiveCivilDay.number(year: 2100, month: 1, day: 1)))
        XCTAssertTrue(LiveSeasonCalendar.inTable(day: LiveCivilDay.number(year: 2026, month: 6, day: 1)))
    }

    func testTheDayIsThePersonsDayNotUTCs() {
        let instant = Date(timeIntervalSince1970: utc(2026, 2, 18, 0, 30).timeIntervalSince1970)   // 21:30 UTC on 17 Feb
        XCTAssertEqual(LiveSeasonCalendar.current(now: instant, timeZone: kuwait), .ramadan)
        XCTAssertEqual(LiveSeasonCalendar.current(now: instant, timeZone: TimeZone(identifier: "UTC")!), .none)
    }

    func testCivilDayArithmetic() {
        XCTAssertEqual(LiveCivilDay.number(year: 1970, month: 1, day: 1), 0)
        XCTAssertEqual(LiveCivilDay.number(year: 2000, month: 3, day: 1) - LiveCivilDay.number(year: 2000, month: 2, day: 28), 2)   // leap
        XCTAssertEqual(LiveCivilDay.number(year: 2100, month: 3, day: 1) - LiveCivilDay.number(year: 2100, month: 2, day: 28), 1)   // not leap
        XCTAssertEqual(LiveCivilDay.number(year: 2031, month: 1, day: 1) - LiveCivilDay.number(year: 2030, month: 12, day: 31), 1)
    }

    func testInjectedExamAndCompetitionWindows() {
        let exams = DateInterval(start: utc(2026, 12, 20, 0), end: utc(2027, 1, 5, 0))
        let comp = DateInterval(start: utc(2027, 1, 2, 0), end: utc(2027, 1, 3, 0))
        let w = LiveSeasonWindows(exams: [exams], competitions: [comp])
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2026, 12, 19, 23, 59), windows: w, timeZone: kuwait), .none)
        XCTAssertEqual(LiveSeasonCalendar.current(now: exams.start, windows: w, timeZone: kuwait), .exams)   // start included
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2027, 1, 2, 10), windows: w, timeZone: kuwait), .competition)   // most specific wins
        XCTAssertEqual(LiveSeasonCalendar.current(now: comp.end, windows: w, timeZone: kuwait), .exams)   // end excluded
        XCTAssertEqual(LiveSeasonCalendar.current(now: exams.end, windows: w, timeZone: kuwait), .none)   // end excluded
        // An exam window inside Ramadan shows the exams.
        let inRamadan = LiveSeasonWindows(exams: [DateInterval(start: utc(2027, 2, 10, 0), end: utc(2027, 2, 12, 0))])
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2027, 2, 11), windows: inRamadan, timeZone: kuwait), .exams)
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2027, 2, 13), windows: inRamadan, timeZone: kuwait), .ramadan)
        // No injected dates: exams and competitions never happen.
        XCTAssertEqual(LiveSeasonCalendar.current(now: utc(2026, 12, 25), timeZone: kuwait), .none)
    }

    func testSeasonColoursPassContrastOnEverySurface() {
        let surfaces: [(LiveSeasonVisual.RGB, Bool)] = [   // (surface, dark?)
            (.init(r: 0.95, g: 0.95, b: 0.95), false), (.init(r: 1, g: 1, b: 1), false),
            (.init(r: 0.13, g: 0.13, b: 0.13), true), (.init(r: 0, g: 0, b: 0), true)]
        for season in LiveSeason.allCases {
            guard let v = LiveSeasonVisual.of(season) else { XCTAssertEqual(season, .none); continue }
            for (surface, dark) in surfaces {
                let c = LiveSeasonVisual.contrast(dark ? v.dark : v.light, surface)
                XCTAssertGreaterThanOrEqual(c, 3.0, "\(season) \(dark ? "dark" : "light") \(c)")   // a graphic: 3:1 (WCAG 1.4.11)
            }
            XCTAssertFalse(v.symbol.isEmpty)
        }
    }

    func testSeasonSymbolsAreGenericSystemSymbolsNeverALogo() {
        for season in LiveSeason.allCases.filter({ $0 != .none }) {
            let symbol = LiveSeasonVisual.of(season)!.symbol
            XCTAssertTrue(["moon.stars.fill", "pencil", "flag.fill"].contains(symbol))
        }
        XCTAssertNil(LiveSeasonVisual.of(.none))
    }

    func testSeasonedThemeKeepsTheAppsIdentity() {
        let base = LiveTheme(accent: .teal, symbol: "bag.fill", progress: .dotsTrail)
        XCTAssertEqual(base.seasoned(.none), base)
        let r = base.seasoned(.ramadan)
        XCTAssertEqual(r.accent, base.accent)
        XCTAssertEqual(r.symbol, "bag.fill")
        XCTAssertEqual(r.progress, .dotsTrail)
        XCTAssertEqual(r.season?.symbol, "moon.stars.fill")
        XCTAssertEqual(r.seasoned(.none).season, nil)
        // Off means off, and on a Ramadan day with the app's switch off the theme is untouched.
        XCTAssertEqual(LiveSeasonedTheme(base, now: utc(2027, 2, 20), timeZone: kuwait, enabled: false), base)
        XCTAssertEqual(LiveSeasonedTheme(base, now: utc(2027, 2, 20), timeZone: kuwait).season?.symbol, "moon.stars.fill")
        XCTAssertEqual(LiveSeasonedTheme(base, now: utc(2027, 6, 20), timeZone: kuwait), base)
    }
}

final class LiveCelebrationTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func store(_ name: String = UUID().uuidString) -> LiveCalmStore {
        let d = UserDefaults(suiteName: name)!
        d.removePersistentDomain(forName: name)
        return LiveCalmStore(prefix: "t", defaults: d)
    }
    private func request(_ key: String = "order-1-delivered", ago: TimeInterval = 5, old: Bool = false) -> LiveCelebrationRequest {
        LiveCelebrationRequest(ending: .delivered, eventKey: key, finalAt: now.addingTimeInterval(-ago), isOld: old)
    }

    func testFourEndingsOnlyWithTheirWords() {
        XCTAssertEqual(LiveCelebrationEnding.allCases.count, 4)
        XCTAssertEqual(LiveCelebrationEnding.allCases.map { $0.word(english: false) }, ["تم التوصيل", "تم اختبارك", "رجع يعمل", "تم التسليم"])
        XCTAssertEqual(LiveCelebrationEnding.handedIn.word(english: true), "Handed in")
    }

    func testVerdictRules() {
        func v(_ r: LiveCelebrationRequest, played: Bool = false) -> LiveCelebrationVerdict { LiveCelebration.verdict(r, now: now, alreadyPlayed: played) }
        XCTAssertEqual(v(request()), .celebrate)
        XCTAssertEqual(v(request(ago: 90)), .celebrate)                       // the edge of the fresh window
        XCTAssertEqual(v(request(ago: 91)), .skip(.tooOld))
        XCTAssertEqual(v(request(ago: 3600)), .skip(.tooOld))
        XCTAssertEqual(v(request(ago: -30)), .celebrate)                      // a little clock skew
        XCTAssertEqual(v(request(ago: -61)), .skip(.finalInFuture))
        XCTAssertEqual(v(request(old: true)), .skip(.staleData))
        XCTAssertEqual(v(request(), played: true), .skip(.alreadyPlayed))
        XCTAssertEqual(v(request("")), .skip(.noEventKey))
        XCTAssertEqual(v(LiveCelebrationRequest(ending: .tested, eventKey: "k", finalAt: nil)), .skip(.noFinalTime))
    }

    func testGateFiresOnceAndRemembersAcrossRelaunch() {
        let name = UUID().uuidString
        let first = store(name)
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(request(), now: now, store: first))
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(request(), now: now, store: first), "second render of the same event")
        // A relaunch is a new LiveCalmStore over the same defaults.
        let relaunched = LiveCalmStore(prefix: "t", defaults: UserDefaults(suiteName: name)!)
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(request(), now: now, store: relaunched))
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(request("order-2-delivered"), now: now, store: relaunched), "another event plays")
    }

    func testNeverOnStaleOrOldDataAndAStaleSkipSpendsNothing() {
        let s = store()
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(request(old: true), now: now, store: s))
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(request(ago: 600), now: now, store: s), "a relaunch ten minutes later")
        XCTAssertFalse(LiveCelebrationGate.hasPlayed(LiveCelebrationGate.gateKey(request()), in: s), "skipped renders do not use the key")
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(request(), now: now, store: s), "the real fresh moment still plays")
    }

    func testEmptyKeyNeverClaimsAndMemoryIsBounded() {
        let s = store()
        XCTAssertFalse(LiveCelebrationGate.claim("", in: s))
        for i in 0..<(LiveCelebrationGate.capacity + 10) { XCTAssertTrue(LiveCelebrationGate.claim("k\(i)", in: s)) }
        XCTAssertEqual(LiveCelebrationGate.load(s).played.count, LiveCelebrationGate.capacity)
        XCTAssertFalse(LiveCelebrationGate.claim("k\(LiveCelebrationGate.capacity + 9)", in: s), "newest are kept")
        XCTAssertTrue(LiveCelebrationGate.claim("k0", in: s), "the oldest were forgotten")
        let long = LiveCelebrationGate.gateKey(eventKey: String(repeating: "x", count: 400), slot: "lock")
        XCTAssertTrue(LiveCelebrationGate.claim(long, in: s))
        XCTAssertFalse(LiveCelebrationGate.claim(long, in: s))
        XCTAssertLessThanOrEqual(long.count, LiveCelebrationGate.maxKeyLength)
        XCTAssertTrue(long.hasSuffix("#lock"), "the slot is never cut off")
    }

    /// The Lock Screen card and the expanded island are separate views with the same defaults: each plays once, neither starves the other.
    func testEachPresentationSlotPlaysOnceAndOneNeverStarvesTheOther() {
        let s = store()
        var lock = request(); lock.slot = "lock"
        var expanded = request(); expanded.slot = "expanded"
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(lock, now: now, store: s))
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(expanded, now: now, store: s))
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(lock, now: now, store: s))
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(expanded, now: now, store: s))
    }

    /// The view's lifecycle: appear on "on the way" (no celebration yet), then an update delivers the final state under the SAME view
    /// identity with a new event key: it must play. Re-driving the same key must not replay.
    func testRedrivingWithANewKeyPlaysAndTheSameKeyDoesNot() {
        let s = store()
        var a = LiveCelebrationAttempt()
        XCTAssertFalse(a.attempt(nil, reduceMotion: false, luminanceReduced: false, now: now, store: s), "on the way: no request")
        let one = request("order-1-delivered")
        XCTAssertTrue(a.attempt(one, reduceMotion: false, luminanceReduced: false, now: now, store: s))
        XCTAssertFalse(a.attempt(one, reduceMotion: false, luminanceReduced: false, now: now, store: s), "same key again")
        XCTAssertFalse(a.attempt(one, reduceMotion: false, luminanceReduced: false, now: now.addingTimeInterval(5), store: s))
        let two = request("order-2-delivered")
        XCTAssertTrue(a.attempt(two, reduceMotion: false, luminanceReduced: false, now: now, store: s), "a new key on the same view")
        XCTAssertFalse(a.attempt(two, reduceMotion: false, luminanceReduced: false, now: now, store: s))
        // A fresh view (the system rebuilt it) over the same defaults still cannot replay.
        var rebuilt = LiveCelebrationAttempt()
        XCTAssertFalse(rebuilt.attempt(one, reduceMotion: false, luminanceReduced: false, now: now, store: s))
    }

    func testDimmedWaitsWithoutSpendingTheKeyAndReduceMotionSpendsIt() {
        let s = store()
        var a = LiveCelebrationAttempt()
        XCTAssertFalse(a.attempt(request(), reduceMotion: false, luminanceReduced: true, now: now, store: s), "Always-On: nothing moves")
        XCTAssertFalse(LiveCelebrationGate.hasPlayed(LiveCelebrationGate.gateKey(request()), in: s), "and the key is not spent")
        XCTAssertTrue(a.attempt(request(), reduceMotion: false, luminanceReduced: false, now: now.addingTimeInterval(30), store: s), "screen woke inside 90 s")
        let r = store()
        var b = LiveCelebrationAttempt()
        XCTAssertFalse(b.attempt(request(), reduceMotion: true, luminanceReduced: false, now: now, store: r), "Reduce Motion: no motion")
        XCTAssertTrue(LiveCelebrationGate.hasPlayed(LiveCelebrationGate.gateKey(request()), in: r), "but the key is spent")
        XCTAssertFalse(b.attempt(request(), reduceMotion: false, luminanceReduced: false, now: now, store: r), "turning it off later cannot replay")
        // Woke too late: the fresh window passed, so it never plays.
        var c = LiveCelebrationAttempt()
        XCTAssertFalse(c.attempt(request(), reduceMotion: false, luminanceReduced: true, now: now, store: store()))
        XCTAssertFalse(c.attempt(request(), reduceMotion: false, luminanceReduced: false, now: now.addingTimeInterval(120), store: store()))
    }

    func testReduceMotionAndAlwaysOnDoNotAnimate() {
        XCTAssertTrue(LiveCelebration.animates(reduceMotion: false, luminanceReduced: false))
        XCTAssertFalse(LiveCelebration.animates(reduceMotion: true, luminanceReduced: false))
        XCTAssertFalse(LiveCelebration.animates(reduceMotion: false, luminanceReduced: true))
        XCTAssertFalse(LiveCelebration.animates(reduceMotion: true, luminanceReduced: true))
    }

    func testTheMomentIsShortAndWithinApplesTwoSecondCap() {
        XCTAssertLessThanOrEqual(LiveCelebration.duration, 2.0)
        XCTAssertGreaterThan(LiveCelebration.duration, 0)
    }

    /// Visual only: the kit imports no audio or speech framework and names no app icon or logo asset.
    func testKitHasNoSoundSpeechOrLogoAPI() throws {
        let dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Sources")
        let files = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil).filter { $0.pathExtension == "swift" }
        XCTAssertGreaterThanOrEqual(files.count, 12)
        for file in files {
            let text = try String(contentsOf: file, encoding: .utf8)
            let code = text.split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }.joined(separator: "\n")
            for banned in ["import AVFoundation", "import AudioToolbox", "AVSpeechSynthesizer", "AudioServicesPlay", "UIImage(named", "Image(\"", "AppIcon"] {
                XCTAssertFalse(code.contains(banned), "\(file.lastPathComponent) uses \(banned)")
            }
        }
    }
}

#if canImport(SwiftUI)
import SwiftUI
final class LivePhase10RenderTests: XCTestCase {
    @MainActor private func png(_ v: AnyView, _ surface: LiveSurface, english: Bool = false) throws -> Data {
        try XCTUnwrap(LiveGalleryRenderer.png(LiveGalleryChrome.framed(v, surface: surface, english: english, scheme: .light), scale: 1))
    }

    /// The peak frame differs from rest (so the moment is visible); rest equals a card that never heard of celebration.
    @MainActor func testPeakDiffersFromRestAndRestEqualsTheOldCard() throws {
        let rest = LiveGalleryCatalog.entries.first { $0.id == "celebration-delivered-rest" }!
        let peak = LiveGalleryCatalog.entries.first { $0.id == "celebration-delivered-peak" }!
        XCTAssertNotEqual(try png(rest.make(.lockScreen, false), .lockScreen), try png(peak.make(.lockScreen, false), .lockScreen))
        let plain = AnyView(LivePatternView(summary: {
            var s = LiveSharedCard(participants: 5, completed: 5, status: .complete).summary(now: liveGalleryNow, english: false)
            s.hero = LiveCelebrationEnding.delivered.word(english: false); s.title = nil; s.footnote = nil; s.compactValue = ""
            s.tone = .done; s.compactGlyph = "checkmark"; return s }(), theme: LiveGalleryCatalog.orders, surface: .lockScreen, english: false))
        XCTAssertEqual(try png(rest.make(.lockScreen, false), .lockScreen), try png(plain, .lockScreen))
    }

    /// A season changes the picture a little (one symbol, a tint) and never the language-independent layout size.
    @MainActor func testSeasonChangesThePictureAndOffEqualsTheOldCard() throws {
        let off = LiveGalleryCatalog.entries.first { $0.id == "season-off" }!
        let on = LiveGalleryCatalog.entries.first { $0.id == "season-ramadan" }!
        XCTAssertNotEqual(try png(off.make(.lockScreen, false), .lockScreen), try png(on.make(.lockScreen, false), .lockScreen))
        // The compact island and the minimal island never carry the season symbol: icon and one value only.
        for surface in [LiveSurface.compact, .minimal] {
            XCTAssertEqual(try png(off.make(surface, false), surface), try png(on.make(surface, false), surface), "\(surface)")
        }
    }

    /// Without colour a hot queue still differs from a calm one (a cue glyph), on the Lock Screen and on both islands.
    @MainActor func testTintedAlertIsToldWithoutColour() throws {
        func card(_ count: Int, _ minutes: Double, _ surface: LiveSurface) -> AnyView {
            AnyView(LivePatternView(summary: LiveQueue(count: count, oldestSince: liveGalleryNow.addingTimeInterval(-minutes * 60))
                .summary(now: liveGalleryNow, english: false), theme: LiveGalleryCatalog.admin, surface: surface, english: false)
                .environment(\.liveRenderStyle, .accented))
        }
        for surface in [LiveSurface.lockScreen, .compact, .minimal] {
            XCTAssertNotEqual(try png(card(2, 2, surface), surface), try png(card(9, 47, surface), surface), "\(surface)")
        }
        XCTAssertNil(LiveTone.calm.cueSymbol); XCTAssertNil(LiveTone.done.cueSymbol); XCTAssertNil(LiveTone.muted.cueSymbol)
        XCTAssertNotNil(LiveTone.attention.cueSymbol); XCTAssertNotNil(LiveTone.urgent.cueSymbol)
        XCTAssertNotEqual(LiveTone.attention.cueSymbol, LiveTone.urgent.cueSymbol)
    }

    @MainActor func testTintedDiffersFromFullColourAndDefaultIsFullColour() throws {
        let tinted = LiveGalleryCatalog.entries.first { $0.id == "tinted-accented-queue-hot" }!
        let full = AnyView(LivePatternView(summary: LiveQueue(count: 9, oldestSince: liveGalleryNow.addingTimeInterval(-47 * 60))
            .summary(now: liveGalleryNow, english: false), theme: LiveGalleryCatalog.admin, surface: .lockScreen, english: false))
        XCTAssertNotEqual(try png(tinted.make(.lockScreen, false), .lockScreen), try png(full, .lockScreen))
        XCTAssertEqual(LiveRenderStyle.fullColor, EnvironmentValues().liveRenderStyle)
        XCTAssertEqual(EnvironmentValues().liveCelebrationPhase, .rest)
    }
}
#endif
