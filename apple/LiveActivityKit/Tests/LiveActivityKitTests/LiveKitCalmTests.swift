// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import XCTest
@testable import LiveActivityKit
#if canImport(SwiftUI) && canImport(AppKit)
import SwiftUI
import AppKit
#endif

final class LiveKitCalmTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    private func at(_ s: TimeInterval) -> Date { t0.addingTimeInterval(s) }
    private var utc: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }
    private func clock(_ h: Int, _ m: Int) -> Date {
        utc.date(from: DateComponents(year: 2027, month: 1, day: 10, hour: h, minute: m))!
    }
    private func fresh(_ name: String) -> UserDefaults {
        let d = UserDefaults(suiteName: "livekit.calm.tests.\(name)")!
        d.removePersistentDomain(forName: "livekit.calm.tests.\(name)")
        return d
    }

    // MARK: (a) rules 1 and 2

    func testClassOrderEndsSoonestThenNeedsYouThenFollowOnly() {
        let follow = LiveCandidate(key: "f", kind: "a", priority: .followOnly)
        let needs = LiveCandidate(key: "n", kind: "a", priority: .needsYou)
        let ends = LiveCandidate(key: "e", kind: "a", priority: .endsSoonest)
        let pick = LivePriorityEngine.pick([follow, needs, ends])
        XCTAssertEqual(pick.primary?.key, "e")
        XCTAssertEqual(pick.others.map(\.key), ["n", "f"])
        XCTAssertEqual(pick.othersCount, 2)
    }

    func testInsideAClassTheEarlierEndWinsThenRankThenTiebreakThenKey() {
        let soon = LiveCandidate(key: "soon", kind: "a", priority: .endsSoonest, endsAt: at(60), rank: 5)
        let later = LiveCandidate(key: "later", kind: "a", priority: .endsSoonest, endsAt: at(600), rank: 0)
        let none = LiveCandidate(key: "none", kind: "a", priority: .endsSoonest, endsAt: nil, rank: 0)
        XCTAssertEqual(LivePriorityEngine.pick([none, later, soon]).others.map(\.key), ["later", "none"])
        let r1 = LiveCandidate(key: "x", kind: "a", priority: .needsYou, rank: 1, tiebreak: "b")
        let r0 = LiveCandidate(key: "y", kind: "a", priority: .needsYou, rank: 0, tiebreak: "z")
        XCTAssertEqual(LivePriorityEngine.pick([r1, r0]).primary?.key, "y")
        let tbA = LiveCandidate(key: "q", kind: "a", priority: .needsYou, tiebreak: "a")
        let tbB = LiveCandidate(key: "p", kind: "a", priority: .needsYou, tiebreak: "b")
        XCTAssertEqual(LivePriorityEngine.pick([tbB, tbA]).primary?.key, "q")
        let kA = LiveCandidate(key: "a", kind: "a", priority: .needsYou)
        let kB = LiveCandidate(key: "b", kind: "a", priority: .needsYou)
        XCTAssertEqual(LivePriorityEngine.pick([kB, kA]).primary?.key, "a")
    }

    func testPickIsTheSameInAnyInputOrder() {
        var cs: [LiveCandidate] = []
        for i in 0..<7 {
            cs.append(LiveCandidate(key: "k\(i)", kind: "a", priority: LivePriorityClass(rawValue: i % 3)!,
                                    endsAt: i % 2 == 0 ? at(Double(i) * 10) : nil, rank: i % 2, tiebreak: "t\(i % 3)"))
        }
        let want = LivePriorityEngine.pick(cs)
        var rng = SystemRandomNumberGenerator()
        for _ in 0..<50 { XCTAssertEqual(LivePriorityEngine.pick(cs.shuffled(using: &rng)), want) }
    }

    func testOneKeyCountsOnceAndAnEmptyKeyIsIgnored() {
        let worse = LiveCandidate(key: "1", kind: "a", priority: .followOnly)
        let better = LiveCandidate(key: "1", kind: "a", priority: .needsYou)
        let empty = LiveCandidate(key: "", kind: "a", priority: .endsSoonest)
        let pick = LivePriorityEngine.pick([worse, better, empty])
        XCTAssertEqual(pick.primary, better)
        XCTAssertEqual(pick.othersCount, 0)
        XCTAssertNil(pick.chip(english: false))
        XCTAssertNil(LivePriorityEngine.pick([]).primary)
    }

    func testTheChipIsLatinDigitsInBothLanguages() {
        let cs = (0..<3).map { LiveCandidate(key: "k\($0)", kind: "a", priority: .needsYou, rank: $0) }
        let pick = LivePriorityEngine.pick(cs)
        XCTAssertEqual(pick.chip(english: false), "و2 غيرها")
        XCTAssertEqual(pick.chip(english: true), "+2 more")
    }

    func testReconcileKeepsOneCardPerPersonForSeveralMoments() {
        let cs = [LiveCandidate(key: "1", kind: "a", priority: .followOnly),
                  LiveCandidate(key: "2", kind: "a", priority: .endsSoonest, endsAt: at(30)),
                  LiveCandidate(key: "3", kind: "a", priority: .needsYou)]
        let pick = LivePriorityEngine.pick(cs)
        // The three moments already have three live cards (an old build, or two devices): only the primary stays.
        let cards = [LiveCard(id: "A", key: "1", phase: .active), LiveCard(id: "B", key: "2", phase: .stale),
                     LiveCard(id: "C", key: "3", phase: .active), LiveCard(id: "D", key: "9", phase: .ended)]
        XCTAssertEqual(LiveReconcile.plan(cards, picking: pick), LivePlan(keep: "B", end: ["A", "C"], forget: ["D"]))
        XCTAssertEqual(LiveReconcile.plan([], picking: pick), LivePlan(keep: nil, end: [], forget: []))
        XCTAssertEqual(LiveReconcile.plan(cards, picking: LivePriorityEngine.pick([])).end, ["A", "B", "C"])
    }

    func testHiddenAndSwitchedOffMomentsDropOutOfThePick() {
        var hide = LiveHideMemory()
        var settings = LiveCalmSettings()
        let a = LiveCandidate(key: "1", kind: "queue", priority: .endsSoonest, eventKey: "e1")
        let b = LiveCandidate(key: "2", kind: "track", priority: .needsYou, eventKey: "e2")
        let c = LiveCandidate(key: "3", kind: "other", priority: .followOnly, eventKey: "e3")
        _ = hide.hide(eventKey: "e1", kind: "queue", now: t0)
        settings.setCard("track", on: false)
        let pick = LivePriorityEngine.pick([a, b, c], hide: hide, settings: settings)
        XCTAssertEqual(pick.primary, c)
        XCTAssertEqual(pick.othersCount, 0)
    }

    // MARK: (b) rules 5 and 13

    func testAFinalStateLingersThenIsDismissed() {
        let p = LiveLifetimePolicy(finalLinger: 5 * 60)
        XCTAssertEqual(LiveLifetime.state(isFinal: true, finalAt: t0, staleDate: nil, now: at(299), policy: p), .lingering(dismissAt: at(300)))
        XCTAssertEqual(LiveLifetime.state(isFinal: true, finalAt: t0, staleDate: nil, now: at(300), policy: p), .dismissed)
        XCTAssertEqual(LiveLifetime.dismissalDate(finalAt: t0, now: at(10), policy: p), at(300))
    }

    func testAFinalTimeInTheFutureNeverLingersLongerThanThePolicy() {
        let p = LiveLifetimePolicy(finalLinger: 10 * 60)
        let skewed = at(60)
        XCTAssertEqual(LiveLifetime.state(isFinal: true, finalAt: skewed, staleDate: nil, now: t0, policy: p), .lingering(dismissAt: at(600)))
        XCTAssertEqual(LiveLifetime.dismissalDate(finalAt: skewed, now: t0, policy: p), at(600))
        let future = at(24 * 3600)
        XCTAssertEqual(LiveLifetime.state(isFinal: true, finalAt: future, staleDate: nil, now: t0, policy: p), .dismissed)
        XCTAssertEqual(LiveLifetime.dismissalDate(finalAt: future, now: t0, policy: p), at(600))
    }

    func testALingerIsClampedAndAnUnknownFinalTimeDoesNotLingerForever() {
        XCTAssertEqual(LiveLifetimePolicy(finalLinger: 99 * 3600).linger, LiveLifetimePolicy.maxLinger)
        XCTAssertEqual(LiveLifetimePolicy(finalLinger: -5).linger, 0)
        XCTAssertEqual(LiveLifetime.state(isFinal: true, finalAt: nil, staleDate: nil, now: t0), .dismissed)
    }

    func testALiveCardGoesStaleAtItsStaleDateAndNeverBefore() {
        XCTAssertEqual(LiveLifetime.state(isFinal: false, finalAt: nil, staleDate: at(100), now: at(99)), .live)
        XCTAssertEqual(LiveLifetime.state(isFinal: false, finalAt: nil, staleDate: at(100), now: at(100)), .stale)
        XCTAssertEqual(LiveLifetime.state(isFinal: false, finalAt: nil, staleDate: nil, now: at(1e9)), .live)
    }

    func testANumberOlderThanItsStaleDateIsNeverFresh() {
        let p = LiveLifetimePolicy()
        XCTAssertEqual(LiveFreshness.display(staleDate: at(100), now: at(99), policy: p), .fresh)
        XCTAssertEqual(LiveFreshness.display(staleDate: at(100), now: at(100), policy: p), .old)
        XCTAssertEqual(LiveFreshness.display(staleDate: at(100), now: at(100 + 30 * 60 - 1), policy: p), .old)
        XCTAssertEqual(LiveFreshness.display(staleDate: at(100), now: at(100 + 30 * 60), policy: p), .hidden)
        XCTAssertEqual(LiveFreshness.display(staleDate: nil, now: at(5), policy: p), .fresh)
    }

    func testACountdownNeverShowsZero() {
        XCTAssertEqual(LiveCountdown.display(target: at(90), now: t0), .remaining(90))
        XCTAssertEqual(LiveCountdown.display(target: at(0.4), now: t0), .reached)
        XCTAssertEqual(LiveCountdown.display(target: t0, now: t0), .reached)
        XCTAssertEqual(LiveCountdown.display(target: at(-10), now: t0), .reached)
        XCTAssertEqual(LiveCountdown.display(target: nil, now: t0), .unknown)
        XCTAssertEqual(LiveCountdown.clock(90), "1:30")
        XCTAssertEqual(LiveCountdown.clock(3725), "1:02:05")
        XCTAssertEqual(LiveCountdown.clock(59.9), "0:59")
        XCTAssertNil(LiveCountdown.clock(0.9))
        XCTAssertNil(LiveCountdown.clock(0))
        XCTAssertNil(LiveCountdown.clock(.infinity))
        XCTAssertNil(LiveCountdown.clock(.nan))
        XCTAssertEqual(LiveCountdown.clock(1e30), "99:59:59")
        XCTAssertEqual(LiveCountdown.display(target: .distantFuture, now: .distantPast).self, LiveCountdown.display(target: .distantFuture, now: .distantPast))
        XCTAssertEqual(LiveCountdown.mustRewriteBy(target: t0), at(5))
    }

    // MARK: (c) rule 6

    func testAHiddenEventNeverComesBackAndANewEventShows() {
        var m = LiveHideMemory()
        XCTAssertTrue(m.allows(eventKey: "o1", kind: "order"))
        XCTAssertEqual(m.hide(eventKey: "o1", kind: "order", now: t0), .hidden)
        XCTAssertFalse(m.allows(eventKey: "o1", kind: "order"))
        XCTAssertTrue(m.isHidden(eventKey: "o1", kind: "order"))
        XCTAssertFalse(m.isHidden(eventKey: "o1", kind: "other"))   // another kind's event with the same key is not hidden
        XCTAssertTrue(m.allows(eventKey: "o1", kind: "other"))
        XCTAssertTrue(m.allows(eventKey: "o2", kind: "order"))
        XCTAssertEqual(m.hide(eventKey: "o1", kind: "order", now: at(10)), .alreadyHidden)
        XCTAssertEqual(m.hideCounts["order"], 1)
        XCTAssertEqual(m.hide(eventKey: "", kind: "order", now: t0), .ignored)
        XCTAssertEqual(m.hide(eventKey: "x", kind: "", now: t0), .ignored)
        XCTAssertFalse(m.isHidden(eventKey: "", kind: "order"))
    }

    func testThirdHiddenEventOfAKindAsksOnceOnly() {
        var m = LiveHideMemory()
        XCTAssertEqual(m.hide(eventKey: "1", kind: "q", now: t0), .hidden)
        XCTAssertEqual(m.hide(eventKey: "1", kind: "q", now: t0), .alreadyHidden)   // the same event does not count twice
        XCTAssertEqual(m.hide(eventKey: "2", kind: "q", now: t0), .hidden)
        XCTAssertEqual(m.hide(eventKey: "3", kind: "q", now: t0), .askToStop(kind: "q"))
        XCTAssertEqual(m.hide(eventKey: "4", kind: "q", now: t0), .hidden)           // asked once, never again
        XCTAssertEqual(m.hide(eventKey: "5", kind: "r", now: t0), .hidden)           // other kinds count apart
    }

    func testAnsweringStopTurnsTheKindOffAndResumeTurnsItOn() {
        var m = LiveHideMemory()
        for i in 1...3 { _ = m.hide(eventKey: "\(i)", kind: "q", now: t0) }
        m.answerStop(kind: "q", stop: true)
        XCTAssertFalse(m.allows(eventKey: "new", kind: "q"))
        XCTAssertTrue(m.allows(eventKey: "new", kind: "other"))
        m.resume(kind: "q")
        XCTAssertTrue(m.allows(eventKey: "new", kind: "q"))
        // A person who said «keep» is not asked again either.
        var k = LiveHideMemory()
        for i in 1...3 { _ = k.hide(eventKey: "\(i)", kind: "q", now: t0) }
        k.answerStop(kind: "q", stop: false)
        XCTAssertTrue(k.allows(eventKey: "new", kind: "q"))
        XCTAssertEqual(k.hide(eventKey: "9", kind: "q", now: t0), .hidden)
    }

    func testHideMemorySurvivesARelaunchAndStaysSmall() {
        let d = fresh("hide")
        let store = LiveCalmStore(prefix: "app", defaults: d)
        var m = LiveHideMemory()
        for i in 1...3 { _ = m.hide(eventKey: "e\(i)", kind: "q", now: t0) }
        m.answerStop(kind: "q", stop: true)
        store.save(m, "hide")
        let back: LiveHideMemory = store.load("hide", default: LiveHideMemory())
        XCTAssertEqual(back, m)
        XCTAssertFalse(back.allows(eventKey: "e1", kind: "q"))
        // Old events are forgotten, and the table is capped.
        var big = LiveHideMemory()
        for i in 0..<(LiveHideMemory.maxRemembered + 40) { _ = big.hide(eventKey: "e\(i)", kind: "k", now: at(Double(i))) }
        XCTAssertEqual(big.hiddenEvents.count, LiveHideMemory.maxRemembered)
        XCTAssertNil(big.hiddenEvents[LiveHideMemory.memoryKey(kind: "k", eventKey: "e0")])
        _ = big.hide(eventKey: "late", kind: "k", now: at(LiveHideMemory.rememberFor + 1e6))
        XCTAssertEqual(big.hiddenEvents.keys.sorted(), [LiveHideMemory.memoryKey(kind: "k", eventKey: "late")])
        // Bad data falls back to an empty memory instead of crashing.
        d.set(Data("nope".utf8), forKey: "app.calm.hide")
        XCTAssertEqual(store.load("hide", default: LiveHideMemory()), LiveHideMemory())
        // A stored value from an older shape still loads.
        d.set(Data("{\"hiddenEvents\":{}}".utf8), forKey: "app.calm.hide")
        XCTAssertEqual(store.load("hide", default: LiveHideMemory()), LiveHideMemory())
    }

    func testPruningLosesTheSameEntriesWhenTimesAreEqual() {
        var a = LiveHideMemory(), b = LiveHideMemory()
        for i in 0..<(LiveHideMemory.maxRemembered + 10) { a.hiddenEvents["k\u{1F}e\(i)"] = t0 }
        for i in (0..<(LiveHideMemory.maxRemembered + 10)).reversed() { b.hiddenEvents["k\u{1F}e\(i)"] = t0 }
        a.prune(now: t0); b.prune(now: t0)
        XCTAssertEqual(a, b)
        XCTAssertEqual(a.hiddenEvents.count, LiveHideMemory.maxRemembered)
    }

    func testTheEventKeyIsTheLastTiebreak() {
        let a = LiveCandidate(key: "k", kind: "q", priority: .needsYou, eventKey: "e2")
        let b = LiveCandidate(key: "k", kind: "q", priority: .needsYou, eventKey: "e1")
        XCTAssertEqual(LivePriorityEngine.pick([a, b]).primary, b)
        XCTAssertEqual(LivePriorityEngine.pick([b, a]).primary, b)
    }

    // MARK: (d) rule 8

    func testPermissionIsAskedAtTheFirstWorthyEventOnlyOnce() {
        var s = LivePermissionState()
        XCTAssertEqual(s.decide(worthyEvent: false, status: .notDetermined), .skip(.noWorthyEvent))   // first launch: nothing yet
        XCTAssertEqual(s.decide(worthyEvent: true, status: .notDetermined), .ask)
        s.recordAsked(now: t0)
        XCTAssertEqual(s.decide(worthyEvent: true, status: .notDetermined), .skip(.alreadyAsked))
        s.recordAnswer(yes: false)
        XCTAssertEqual(s.decide(worthyEvent: true, status: .notDetermined), .skip(.alreadyAsked))
        XCTAssertEqual(s.askedAt, t0)
        s.recordAsked(now: at(99))
        XCTAssertEqual(s.askedAt, t0)
    }

    func testPermissionIsNeverAskedWhenTheSystemAlreadyDecided() {
        let s = LivePermissionState()
        XCTAssertEqual(s.decide(worthyEvent: true, status: .allowed), .skip(.alreadyDecided))
        XCTAssertEqual(s.decide(worthyEvent: true, status: .denied), .skip(.alreadyDecided))
    }

    func testThePermissionQuestionIsShortAndBilingual() {
        let ar = LivePermissionCopy.question(english: false)
        let en = LivePermissionCopy.question(english: true)
        XCTAssertTrue(ar.text.hasSuffix("؟"))
        XCTAssertTrue(en.text.hasSuffix("?"))
        XCTAssertLessThan(ar.text.count, 70)
        XCTAssertLessThan(en.text.count, 70)
    }

    // MARK: (e) rule 9

    func testQuietHoursAreOffByDefault() {
        let q = LiveQuietHours()
        XCTAssertFalse(q.enabled)
        XCTAssertFalse(q.isQuiet(at: clock(23, 0), calendar: utc))
    }

    func testQuietHoursWrapPastMidnightAndEndExclusive() {
        let q = LiveQuietHours(enabled: true, startMinute: 22 * 60, endMinute: 7 * 60)
        XCTAssertTrue(q.isQuiet(at: clock(22, 0), calendar: utc))
        XCTAssertTrue(q.isQuiet(at: clock(23, 59), calendar: utc))
        XCTAssertTrue(q.isQuiet(at: clock(0, 0), calendar: utc))
        XCTAssertTrue(q.isQuiet(at: clock(6, 59), calendar: utc))
        XCTAssertFalse(q.isQuiet(at: clock(7, 0), calendar: utc))
        XCTAssertFalse(q.isQuiet(at: clock(12, 0), calendar: utc))
        XCTAssertFalse(q.isQuiet(at: clock(21, 59), calendar: utc))
    }

    func testQuietHoursInsideOneDayAndAnEmptyWindow() {
        let day = LiveQuietHours(enabled: true, startMinute: 13 * 60, endMinute: 15 * 60)
        XCTAssertTrue(day.isQuiet(at: clock(14, 0), calendar: utc))
        XCTAssertFalse(day.isQuiet(at: clock(15, 0), calendar: utc))
        XCTAssertFalse(day.isQuiet(at: clock(12, 59), calendar: utc))
        XCTAssertFalse(LiveQuietHours(enabled: true, startMinute: 300, endMinute: 300).isQuiet(at: clock(5, 0), calendar: utc))
        XCTAssertTrue(LiveQuietHours(enabled: true, startMinute: -60, endMinute: 60).isQuiet(at: clock(23, 30), calendar: utc))
    }

    func testOnlyADecisiveMomentMakesASoundAndQuietHoursTakeItAway() {
        let q = LiveQuietHours(enabled: true, startMinute: 22 * 60, endMinute: 7 * 60)
        let day = clock(12, 0), night = clock(23, 0)
        func v(_ decisive: Bool, _ on: Bool, _ now: Date, _ extra: [DateInterval] = []) -> LiveAlertVerdict {
            LiveAlertPolicy.verdict(decisive: decisive, kindAlertsOn: on, quiet: q, now: now, calendar: utc, extraQuiet: extra)
        }
        XCTAssertEqual(v(true, true, day), .alert)
        XCTAssertEqual(v(false, true, day), .silent(.notDecisive))
        XCTAssertEqual(v(true, false, day), .silent(.kindMuted))
        XCTAssertEqual(v(true, true, night), .silent(.quietHours))
        XCTAssertEqual(v(true, true, day, [DateInterval(start: clock(11, 55), end: clock(12, 15))]), .silent(.extraQuiet))
        XCTAssertEqual(v(true, true, day, [DateInterval(start: clock(13, 0), end: clock(13, 20))]), .alert)
    }

    // MARK: (f) rules 10 and 11

    func testNoOrdinaryNotificationWhileTheCardShows() {
        let f = LiveFallbackPolicy()
        XCTAssertEqual(f.delivery(cardVisible: true, alreadyNotified: false, verdict: .alert), .liveCard)
    }

    func testFallbackSendsOneOrdinaryNotificationAtTheDecisiveMomentOnly() {
        var f = LiveFallbackPolicy()
        XCTAssertTrue(f.enabled)
        XCTAssertEqual(f.delivery(cardVisible: false, alreadyNotified: false, verdict: .alert), .regularNotification(silent: false))
        XCTAssertEqual(f.delivery(cardVisible: false, alreadyNotified: true, verdict: .alert), .nothing)
        XCTAssertEqual(f.delivery(cardVisible: false, alreadyNotified: false, verdict: .silent(.notDecisive)), .nothing)
        XCTAssertEqual(f.delivery(cardVisible: false, alreadyNotified: false, verdict: .silent(.kindMuted)), .nothing)
        XCTAssertEqual(f.delivery(cardVisible: false, alreadyNotified: false, verdict: .silent(.quietHours)), .regularNotification(silent: true))
        XCTAssertEqual(f.delivery(cardVisible: false, alreadyNotified: false, verdict: .silent(.extraQuiet)), .regularNotification(silent: true))
        f.enabled = false
        XCTAssertEqual(f.delivery(cardVisible: false, alreadyNotified: false, verdict: .alert), .nothing)
    }

    // MARK: (g) rule 12

    func testCountersCountPerKindAndExportNoPersonalData() throws {
        var m = LiveMetrics()
        for _ in 0..<10 { m.record(.shown, kind: "order") }
        for _ in 0..<4 { m.record(.hidden, kind: "order") }
        for _ in 0..<5 { m.record(.tapped, kind: "order") }
        m.record(.shown, kind: "queue.admin")
        let e = m.export()
        XCTAssertEqual(e.schema, 1)
        XCTAssertEqual(e.kinds.map(\.kind), ["order", "queue.admin"])
        XCTAssertEqual(e.kinds[0].shown, 10)
        XCTAssertEqual(e.kinds[0].hideRate, 0.4)
        XCTAssertEqual(e.kinds[0].tapRate, 0.5)
        XCTAssertEqual(e.kinds[1].hideRate, 0)
        // The export has only these keys: no ids, times, event keys or text.
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: m.exportJSON()) as? [String: Any])
        XCTAssertEqual(Set(json.keys), ["schema", "kinds"])
        let rows = try XCTUnwrap(json["kinds"] as? [[String: Any]])
        for row in rows { XCTAssertTrue(Set(row.keys).isSubset(of: ["kind", "shown", "hidden", "tapped", "hideRate", "tapRate"])) }
    }

    func testAKindThatIsNotAShortCodeIsRefused() {
        var m = LiveMetrics()
        for bad in ["ahmad@example.com", "Order 123", "طلب", "A", "", String(repeating: "a", count: 41), "a/b",
                    "96550123456", "order.48213", "9order", "-order", "a123"] {
            XCTAssertFalse(m.record(.shown, kind: bad), bad)
        }
        XCTAssertTrue(m.kinds.isEmpty)
        XCTAssertTrue(m.record(.shown, kind: "a-b_c.9"))
        XCTAssertTrue(m.record(.shown, kind: "queue.v2"))
    }

    func testOnlyRegisteredKindsAreCountedWhenTheAppRegistersThem() {
        var m = LiveMetrics()
        XCTAssertTrue(m.record(.shown, kind: "order", allowed: ["order"]))
        XCTAssertFalse(m.record(.shown, kind: "ahmad", allowed: ["order"]))
        XCTAssertEqual(Array(m.kinds.keys), ["order"])
    }

    func testTheNumberOfDifferentKindsIsCapped() {
        var m = LiveMetrics()
        for i in 0..<LiveMetrics.maxKinds { XCTAssertTrue(m.record(.shown, kind: "k\(i % 10)-\(String(UnicodeScalar(UInt8(97 + i / 10))))\(String(UnicodeScalar(UInt8(97 + i % 10))))")) }
        XCTAssertEqual(m.kinds.count, LiveMetrics.maxKinds)
        XCTAssertFalse(m.record(.shown, kind: "one-more"))
        XCTAssertTrue(m.record(.hidden, kind: "k0-aa"))   // an existing kind still counts
        XCTAssertEqual(m.kinds.count, LiveMetrics.maxKinds)
    }

    func testRatesAreEmptyBeforeAnythingIsShownAndNeverAboveOne() {
        var m = LiveMetrics()
        m.record(.hidden, kind: "k")
        m.record(.hidden, kind: "k")
        m.record(.shown, kind: "k")
        let row = m.export().kinds[0]
        XCTAssertEqual(row.hideRate, 1)
        var n = LiveMetrics()
        n.record(.tapped, kind: "z")
        XCTAssertNil(n.export().kinds[0].hideRate)
        XCTAssertNil(n.export().kinds[0].tapRate)
    }

    func testAKindHiddenTooOftenNeedsAttention() {
        var m = LiveMetrics()
        for _ in 0..<20 { m.record(.shown, kind: "noisy") }
        for _ in 0..<12 { m.record(.hidden, kind: "noisy") }
        for _ in 0..<20 { m.record(.shown, kind: "fine") }
        for _ in 0..<2 { m.record(.hidden, kind: "fine") }
        for _ in 0..<5 { m.record(.shown, kind: "few") }
        for _ in 0..<5 { m.record(.hidden, kind: "few") }
        XCTAssertEqual(m.needsAttention(), ["noisy"])
    }

    func testCountersAndSettingsSurviveARelaunch() {
        let store = LiveCalmStore(prefix: "app", defaults: fresh("state"))
        var m = LiveMetrics()
        m.record(.shown, kind: "order")
        store.save(m, "metrics")
        XCTAssertEqual(store.load("metrics", default: LiveMetrics()), m)
        var s = LiveCalmSettings()
        s.setCard("order", on: false)
        s.setAlerts("queue", on: false)
        s.quiet = LiveQuietHours(enabled: true, startMinute: 60, endMinute: 120)
        s.fallback.enabled = false
        store.save(s, "settings")
        let back: LiveCalmSettings = store.load("settings", default: LiveCalmSettings())
        XCTAssertEqual(back, s)
        XCTAssertFalse(back.cardAllowed(kind: "order"))
        XCTAssertTrue(back.cardAllowed(kind: "queue"))
        XCTAssertFalse(back.alertsAllowed(kind: "queue"))
        var perm = LivePermissionState()
        perm.recordAsked(now: t0)
        store.save(perm, "permission")
        XCTAssertEqual(store.load("permission", default: LivePermissionState()), perm)
        store.remove("permission")
        XCTAssertEqual(store.load("permission", default: LivePermissionState()), LivePermissionState())
    }

    // MARK: (h) rule 7

    func testMinutesOfTheDayRoundTripThroughADate() {
        for minute in [0, 59, 60, 7 * 60, 22 * 60 + 30, 1439] {
            let d = LiveMinuteOfDay.date(minute, calendar: utc, reference: clock(12, 0))
            XCTAssertEqual(LiveMinuteOfDay.minute(of: d, calendar: utc), minute)
        }
        XCTAssertEqual(LiveMinuteOfDay.minute(of: LiveMinuteOfDay.date(1500, calendar: utc, reference: clock(12, 0)), calendar: utc), 60)
    }

    @MainActor
    func testTheControlModelWritesSettingsBackAndTellsTheApp() {
        var saved: [LiveCalmSettings] = []
        let model = LiveControlCenterModel(
            kinds: [LiveControlKind(kind: "order", title: "الطلب"), LiveControlKind(kind: "tip", title: "تلميح", hasAlert: false)],
            english: false, onChange: { saved.append($0) })
        model.cardBinding("order").wrappedValue = false
        model.alertBinding("order").wrappedValue = false
        model.quietEnabled.wrappedValue = true
        model.quietStart.wrappedValue = LiveMinuteOfDay.date(23 * 60 + 15)
        model.quietEnd.wrappedValue = LiveMinuteOfDay.date(5 * 60)
        model.fallbackEnabled.wrappedValue = false
        XCTAssertEqual(saved.count, 6)
        XCTAssertFalse(model.settings.cardAllowed(kind: "order"))
        XCTAssertFalse(model.settings.alertsAllowed(kind: "order"))
        XCTAssertEqual(model.settings.quiet, LiveQuietHours(enabled: true, startMinute: 23 * 60 + 15, endMinute: 5 * 60))
        XCTAssertFalse(model.settings.fallback.enabled)
        model.fallbackEnabled.wrappedValue = false   // no change, no save
        XCTAssertEqual(saved.count, 6)
        XCTAssertEqual(model.strings, .arabic)
        XCTAssertEqual(LiveControlCenterModel(kinds: [], english: true, onChange: { _ in }).strings, .english)
    }

#if canImport(SwiftUI) && canImport(AppKit)
    @MainActor
    func testTheControlCenterPageLaysOutInBothLanguagesAndDirections() {
        for english in [false, true] {
            let model = LiveControlCenterModel(
                kinds: [LiveControlKind(kind: "order", title: english ? "Order" : "الطلب", detail: "x", symbol: "bag"),
                        LiveControlKind(kind: "tip", title: "t", hasAlert: false)],
                settings: { var s = LiveCalmSettings(); s.quiet.enabled = true; return s }(),
                english: english, onChange: { _ in })
            let host = NSHostingView(rootView: LiveControlCenterView(model: model))
            host.frame = NSRect(x: 0, y: 0, width: 390, height: 800)
            host.layoutSubtreeIfNeeded()
            XCTAssertGreaterThan(host.fittingSize.height, 100)
        }
    }
#endif
}
