import XCTest
@testable import WatchKitKit

final class WatchKitPatternsTests: XCTestCase {
    private let ar = WatchKitWords.plain(arabic: true, appName: "x")

    func testTheDeadlineHasThreeTones() {
        XCTAssertEqual(WatchDeadline.tone(remaining: 5 * 3600), .near)
        XCTAssertEqual(WatchDeadline.tone(remaining: 3 * 24 * 3600), .comfortable)
        XCTAssertEqual(WatchDeadline.tone(remaining: 0), .near)
        XCTAssertEqual(WatchDeadline.tone(remaining: -1), .late)
        XCTAssertEqual(WatchTone.allCases.count, 3)
    }

    func testTheCoarseCountIsAWordNotAClock() {
        XCTAssertEqual(WatchDeadline.coarse(5 * 3600, words: ar), "5 ساعات")
        XCTAssertEqual(WatchDeadline.coarse(2 * 3600 + 5, words: ar), "ساعتان")
        XCTAssertEqual(WatchDeadline.coarse(20 * 60, words: ar), "20 دقيقة")
        XCTAssertEqual(WatchDeadline.coarse(3 * 24 * 3600, words: ar), "3 أيام")
        XCTAssertEqual(WatchDeadline.coarse(-50, words: ar), "دقيقة", "never negative, never 0")
    }

    func testTheWaitingBadgeCapsAndWarms() {
        XCTAssertEqual(WatchWaiting.shown(8), "8")
        XCTAssertEqual(WatchWaiting.shown(140), "99+")
        XCTAssertEqual(WatchWaiting.shown(-3), "0")
        XCTAssertEqual(WatchWaiting.heat(count: 3, oldestAge: 60), .cool)
        XCTAssertEqual(WatchWaiting.heat(count: 3, oldestAge: 20 * 60), .warm)
        XCTAssertEqual(WatchWaiting.heat(count: 3, oldestAge: 2 * 3600), .hot)
        XCTAssertEqual(WatchWaiting.heat(count: 0, oldestAge: 2 * 3600), .cool, "nothing waiting, nothing warm")
        XCTAssertEqual(WatchWaiting.heat(count: 3, oldestAge: nil), .cool)
    }

    func testTheQueueArcFillsAsThePersonMovesUp() {
        XCTAssertEqual(WatchQueuePosition(ahead: 8, startedWith: 8).fraction, 0)
        XCTAssertEqual(WatchQueuePosition(ahead: 4, startedWith: 8).fraction, 0.5)
        XCTAssertEqual(WatchQueuePosition(ahead: 0, startedWith: 8).fraction, 1)
        XCTAssertTrue(WatchQueuePosition(ahead: 0, startedWith: 8).isTurn)
        XCTAssertTrue(WatchQueuePosition(ahead: 2, startedWith: 8).isNear)
        XCTAssertFalse(WatchQueuePosition(ahead: 3, startedWith: 8).isNear)
        XCTAssertFalse(WatchQueuePosition(ahead: 0, startedWith: 8).isNear)
    }

    func testAQueueThatGrewNeverOverfillsOrDividesByZero() {
        XCTAssertEqual(WatchQueuePosition(ahead: 10, startedWith: 4).fraction, 0, "started with at least what is ahead now")
        XCTAssertEqual(WatchQueuePosition(ahead: 0, startedWith: 0).fraction, 1)
        XCTAssertEqual(WatchQueuePosition(ahead: -2, startedWith: 3).ahead, 0)
    }

    func testStepsClampAndKnowTheNext() {
        let s = WatchSteps(current: 4, total: 12)
        XCTAssertEqual(s.next, 5)
        XCTAssertFalse(s.isLast)
        XCTAssertEqual(WatchSteps(current: 12, total: 12).next, nil)
        XCTAssertTrue(WatchSteps(current: 12, total: 12).isLast)
        XCTAssertEqual(WatchSteps(current: 99, total: 12).current, 12)
        XCTAssertEqual(WatchSteps(current: 0, total: 12).current, 1)
        XCTAssertEqual(WatchSteps(current: 3, total: 0).current, 0)
        XCTAssertEqual(WatchSteps(current: 3, total: 0).fraction, 0)
    }

    func testTheApprovalTrackLightsOneStation() {
        XCTAssertEqual(WatchApprovalTrack(count: 4, current: 2).stations, [.done, .done, .current, .upcoming])
        XCTAssertEqual(WatchApprovalTrack(count: 4, current: 2, returned: true).stations, [.done, .done, .returned, .upcoming])
        XCTAssertEqual(WatchApprovalTrack(count: 3, current: 1, finished: true).stations, [.done, .done, .done])
        XCTAssertEqual(WatchApprovalTrack(count: 3, current: 9).stations, [.done, .done, .current])
        XCTAssertEqual(WatchApprovalTrack(count: 0, current: 0).stations, [])
    }

    func testTheTimerCuesAreThreeAtMostAndEachOnce() {
        let t = WatchTimerCues(target: 600, session: "talk-1")
        XCTAssertEqual(t.cues.map(\.id), ["talk-1#half", "talk-1#minute", "talk-1#over"])
        XCTAssertEqual(t.cues.map(\.at), [300, 540, 600])
        XCTAssertEqual(t.cues.map(\.kind), [.reminder, .reminder, .call])
        XCTAssertEqual(t.due(at: 299, taken: []).count, 0)
        XCTAssertEqual(t.due(at: 300, taken: []).map(\.id), ["talk-1#half"])
        XCTAssertEqual(t.due(at: 700, taken: ["talk-1#half"]).map(\.id), ["talk-1#minute", "talk-1#over"])
        XCTAssertEqual(t.due(at: 700, taken: Set(t.cues.map(\.id))).count, 0)
    }

    func testAShortTimerSkipsTheMinuteCueAndAZeroOneHasNone() {
        XCTAssertEqual(WatchTimerCues(target: 90, session: "s").cues.map(\.id), ["s#half", "s#over"])
        XCTAssertEqual(WatchTimerCues(target: 0, session: "s").cues.count, 0)
        XCTAssertEqual(WatchTimerCues(target: 600, session: "s").fraction(at: 900), 1)
        XCTAssertEqual(WatchTimerCues(target: 600, session: "s").fraction(at: 150), 0.25)
    }

    func testTheGroupProgressLineAndBounds() {
        let p = WatchGroupProgress(done: 3, total: 5)
        XCTAssertEqual(p.text(ar), "3 من 5")
        XCTAssertEqual(p.fraction, 0.6)
        XCTAssertFalse(p.isComplete)
        XCTAssertTrue(WatchGroupProgress(done: 9, total: 5).isComplete)
        XCTAssertEqual(WatchGroupProgress(done: 9, total: 5).done, 5)
        XCTAssertEqual(WatchGroupProgress(done: 1, total: 0).fraction, 0)
    }

    func testTheHandoffRouteNamesAScreenNeverARecord() {
        XCTAssertEqual(WatchHandoff.route("queue"), "queue")
        XCTAssertEqual(WatchHandoff.route("/exam/room/"), "exam/room")
        XCTAssertNil(WatchHandoff.route(""))
        XCTAssertNil(WatchHandoff.route("a/../b"))
        XCTAssertNil(WatchHandoff.route("a//b"))
        XCTAssertNil(WatchHandoff.route("order?id=5"), "no query: nothing about a record crosses")
        XCTAssertNil(WatchHandoff.route("Ahmad"), "no capitals, no names")
        XCTAssertNil(WatchHandoff.route("جدول"))
        XCTAssertNil(WatchHandoff.route(String(repeating: "a", count: 65)))
        XCTAssertEqual(WatchHandoff.activityType(bundleID: "com.example.app"), "com.example.app.watch.open")
    }
}

final class WatchKitTimerResumeTests: XCTestCase {
    private let t = WatchTimerCues(target: 600, session: "s")

    func testOnTimeOnlyTheCurrentCuePlays() {
        let r = t.resume(at: 300.5, taken: [])
        XCTAssertEqual(r.play?.id, "s#half")
        XCTAssertEqual(r.consume.map(\.id), ["s#half"])
    }

    func testAResumedAppPlaysAtMostOneAndNeverAStaleOver() {
        // Woken at 20 minutes: all three are past; none is current, none may play later.
        let r = t.resume(at: 1200, taken: [])
        XCTAssertNil(r.play)
        XCTAssertEqual(r.consume.count, 3)
    }

    func testSeveralDueJustNowPlayOnlyTheLatest() {
        let r = t.resume(at: 545, taken: [])
        XCTAssertEqual(r.play?.id, "s#minute")
        XCTAssertEqual(r.consume.map(\.id), ["s#half", "s#minute"])
    }

    func testTakenCuesAreNotPlayedAgain() {
        XCTAssertNil(t.resume(at: 301, taken: ["s#half"]).play)
    }
}
