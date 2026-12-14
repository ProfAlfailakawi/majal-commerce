// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import XCTest
@testable import LiveActivityKit

final class LiveKitTests: XCTestCase {
    private func card(_ id: String, _ key: String, _ phase: LivePhase) -> LiveCard { LiveCard(id: id, key: key, phase: phase) }

    func testAnEndedCardIsForgottenNeverEndedAgain() {
        let plan = LiveReconcile.plan([card("a", "1", .ended), card("b", "2", .dismissed)], desired: nil)
        XCTAssertEqual(plan, LivePlan(keep: nil, end: [], forget: ["a", "b"]))
    }

    func testAStaleCardIsUpdatedNotRebuilt() {
        XCTAssertEqual(LiveReconcile.plan([card("a", "1", .stale)], desired: "1"), LivePlan(keep: "a"))
    }

    func testOneCardPerKeyAndOtherKeysEnd() {
        let cards = [card("a", "1", .stale), card("b", "1", .active), card("c", "2", .active), card("d", "1", .ended)]
        XCTAssertEqual(LiveReconcile.plan(cards, desired: "1"), LivePlan(keep: "b", end: ["a", "c"], forget: ["d"]))
        XCTAssertEqual(LiveReconcile.plan(cards, desired: "9"), LivePlan(keep: nil, end: ["a", "b", "c"], forget: ["d"]))
        XCTAssertEqual(LiveReconcile.plan(cards, desired: nil).end, ["a", "b", "c"])
    }

    func testLaunchKeepsEveryLiveKeyAndDropsDuplicatesAndOrphans() {
        let cards = [card("a", "1", .stale), card("b", "1", .active), card("c", "2", .active), card("d", "3", .ended)]
        XCTAssertEqual(LiveReconcile.atLaunch(cards), LivePlan(keep: nil, end: ["a"], forget: ["d"]))
        XCTAssertEqual(LiveReconcile.orphans(registered: ["b", "c", "d", "gone"], cards: cards), ["d", "gone"])
    }

    func testHideCoversOnlyThatKey() {
        XCTAssertTrue(LiveHide.isHidden(key: "7", stored: "7"))
        XCTAssertFalse(LiveHide.isHidden(key: "8", stored: "7"))
        XCTAssertFalse(LiveHide.isHidden(key: "", stored: ""))
    }

    func testTokensSurviveARelaunch() {
        let defaults = UserDefaults(suiteName: "livekit.tests.tokens")!
        defaults.removePersistentDomain(forName: "livekit.tests.tokens")
        var r = LiveRegistry()
        r.record(activityID: "A", key: "7", token: "aa")
        r.record(activityID: "B", key: "8", token: "bb")
        r.record(activityID: "C", key: "7", token: "cc")
        r.record(activityID: "D", key: "", token: "dd")
        r.save(key: "k", defaults)
        var back = LiveRegistry.load(key: "k", defaults)
        XCTAssertEqual(back, r)
        XCTAssertEqual(Set(back.activityIDs), ["B", "C"])
        back.remove("B"); back.remove("C"); back.save(key: "k", defaults)
        XCTAssertNil(defaults.data(forKey: "k"))
    }

    func testRetryRejectsClientErrorsAndBacksOffOnPassingFailures() {
        for status in [400, 401, 403, 404, 422] { XCTAssertEqual(LiveRetry.verdict(status: status, attempt: 1), .rejected) }
        XCTAssertEqual(LiveRetry.verdict(status: 429, attempt: 99), .throttled)
        XCTAssertEqual(LiveRetry.verdict(status: 409, attempt: 1), .capped)
        XCTAssertEqual(LiveRetry.deferredCooldown(for: .throttled), LiveRetry.throttledCooldown)
        XCTAssertEqual(LiveRetry.deferredCooldown(for: .exhausted), LiveRetry.exhaustedCooldown)
        XCTAssertNil(LiveRetry.deferredCooldown(for: .rejected))
        XCTAssertNil(LiveRetry.deferredCooldown(for: .capped))
        for status in [nil, 408, 500, 503] as [Int?] {
            XCTAssertEqual(LiveRetry.verdict(status: status, attempt: 1), .retry(after: 1))
            XCTAssertEqual(LiveRetry.verdict(status: status, attempt: 3), .retry(after: 4))
            XCTAssertEqual(LiveRetry.verdict(status: status, attempt: LiveRetry.maxAttempts), .exhausted)
        }
        XCTAssertNil(LiveRetry.deferredCooldown(for: .retry(after: 1)))
        XCTAssertGreaterThanOrEqual(LiveRetry.throttledCooldown, 10 * 60)
    }

    private final class Answers: @unchecked Sendable {
        var statuses: [Int?]
        var sent: [String] = []
        init(_ statuses: [Int?]) { self.statuses = statuses }
        func next(_ request: URLRequest) -> Int? {
            sent.append(request.url!.absoluteString)
            return statuses.isEmpty ? 200 : statuses.removeFirst()
        }
    }

    private func outbox(_ answers: Answers, suite: String) -> LiveOutbox {
        var transport = LiveTransport(baseURL: URL(string: "https://example.invalid")!)
        transport.send = { answers.next($0) }
        return LiveOutbox(transport: transport, key: "outbox", suite: suite, pause: { _ in })
    }

    func testUnregisterSurvivesFailureAndRelaunch() async {
        let suite = "livekit.tests.outbox"
        UserDefaults(suiteName: suite)!.removePersistentDomain(forName: suite)
        let offline = Answers([nil, nil, nil, nil])
        let first = outbox(offline, suite: suite)
        await first.enqueue("/u", ["token": "aa"])
        await first.enqueue("/u", ["token": "aa"])   // the same request is kept once
        await first.flush()
        XCTAssertEqual(offline.sent.count, 4)
        let kept = await first.pending.count
        XCTAssertEqual(kept, 1)

        let online = Answers([503, 200])
        let relaunched = outbox(online, suite: suite)
        await relaunched.flush()
        XCTAssertEqual(online.sent, ["https://example.invalid/u", "https://example.invalid/u"])
        let left = await relaunched.pending
        XCTAssertTrue(left.isEmpty)
    }

    func testASecondFlushWaitsForTheOneUnderWay() async {
        let suite = "livekit.tests.concurrent"
        UserDefaults(suiteName: suite)!.removePersistentDomain(forName: suite)
        var transport = LiveTransport(baseURL: URL(string: "https://example.invalid")!)
        transport.send = { _ in try? await Task.sleep(nanoseconds: 100_000_000); return 200 }
        let box = LiveOutbox(transport: transport, key: "outbox", suite: suite)
        await box.enqueue("/u", ["token": "aa"])
        let first = Task { await box.flush() }
        try? await Task.sleep(nanoseconds: 20_000_000)
        await box.flush()
        let left = await box.pending.count
        XCTAssertEqual(left, 0)
        await first.value
    }

    func testARefusedUnregisterIsNotRepeatedForever() async {
        let suite = "livekit.tests.refused"
        UserDefaults(suiteName: suite)!.removePersistentDomain(forName: suite)
        let answers = Answers([404, 200])
        let box = outbox(answers, suite: suite)
        await box.enqueue("/u", ["token": "a"])
        await box.enqueue("/u", ["token": "b"])
        await box.flush()
        XCTAssertEqual(answers.sent.count, 2)
        let left = await box.pending
        XCTAssertTrue(left.isEmpty)
    }

    func testSentence() {
        XCTAssertEqual(LiveSentence.join(["Order", "", " On the way "], english: true), "Order. On the way")
        XCTAssertEqual(LiveSentence.join(["طلبك", "في الطريق"], english: false), "طلبك، في الطريق")
    }
}
