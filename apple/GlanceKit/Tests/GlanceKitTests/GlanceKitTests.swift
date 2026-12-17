import XCTest
@testable import GlanceKit

private struct R: Codable, Equatable, Sendable { var n: Int }
private final class Wire: @unchecked Sendable {
    let lock = NSLock(); var requests: [URLRequest] = []; var replies: [(Int, String)?]
    init(_ replies: [(Int, String)?]) { self.replies = replies }
    func next(_ r: URLRequest) -> (Int, Data)? {
        lock.lock(); defer { lock.unlock() }
        requests.append(r)
        guard !replies.isEmpty, let x = replies.removeFirst() else { return nil }
        return (x.0, Data(x.1.utf8))
    }
    var actions: [String] { requests.map { $0.url!.lastPathComponent } }
}

final class GlanceKitTests: XCTestCase {
    private var vault: GlanceVault!
    private var defaults: UserDefaults!
    private var suite = ""
    override func setUp() { suite = "glance." + UUID().uuidString; vault = GlanceVault(service: suite, accessGroup: nil); defaults = UserDefaults(suiteName: suite) }
    override func tearDown() { for s in [GlanceVault.Slot.key, .reading, .push] { vault.set(s, nil) }; defaults.removePersistentDomain(forName: suite) }
    private func source(_ w: Wire) -> GlanceSource<R> {
        GlanceSource(vault: vault, baseURL: URL(string: "https://example.test")!, path: "/api/widget", send: { w.next($0) })
    }
    private let key = String(repeating: "ab", count: 32)

    func testAgeBoundaries() {
        let l = GlanceLimits(oldMinutes: 45, expiredMinutes: 180), t = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertEqual(l.age(of: t, at: t.addingTimeInterval(45 * 60 - 1)), .fresh)
        XCTAssertEqual(l.age(of: t, at: t.addingTimeInterval(45 * 60)), .old)
        XCTAssertEqual(l.age(of: t, at: t.addingTimeInterval(180 * 60)), .expired)
        XCTAssertEqual(l.age(of: t.addingTimeInterval(999), at: t), .fresh)
    }
    func testTimelineTurnsOldWithoutTheNetwork() {
        let l = GlanceLimits(oldMinutes: 10, expiredMinutes: 30), t = Date(timeIntervalSince1970: 0)
        XCTAssertEqual(GlanceSchedule.dates(now: t, updatedAt: t, limits: l), [t, t.addingTimeInterval(600), t.addingTimeInterval(1800)])
        XCTAssertEqual(GlanceSchedule.dates(now: t.addingTimeInterval(700), updatedAt: t, limits: l).count, 2)
        XCTAssertEqual(GlanceSchedule.dates(now: t, updatedAt: nil, limits: l), [t])
    }
    func testKeyShape() {
        XCTAssertTrue(GlanceKey.isValid(GlanceKey.make())); XCTAssertNotEqual(GlanceKey.make(), GlanceKey.make())
        XCTAssertFalse(GlanceKey.isValid("AB" + String(key.dropFirst(2)))); XCTAssertFalse(GlanceKey.isValid("ab"))
    }
    func testNoKeyAsksNothing() async {
        let w = Wire([]); let a = await source(w).refresh(); XCTAssertNil(a); XCTAssertTrue(w.requests.isEmpty)
    }
    func testReadingThenSameThenFailureKeepsIt() async {
        vault.set(.key, text: key); vault.set(.push, text: "0a0b")
        let w = Wire([(200, #"{"reading":{"n":3},"hash":"h1"}"#), (200, #"{"same":true}"#), nil]); let s = source(w)
        let t = Date(timeIntervalSince1970: 100)
        _ = await s.refresh(now: t); XCTAssertEqual(s.saved, GlanceSaved(reading: R(n: 3), hash: "h1", checkedAt: t))
        _ = await s.refresh(now: t.addingTimeInterval(50)); XCTAssertEqual(s.saved?.checkedAt, t.addingTimeInterval(50))
        let last = await s.refresh(now: t.addingTimeInterval(90)); XCTAssertEqual(last, .failed)
        XCTAssertEqual(s.saved?.checkedAt, t.addingTimeInterval(50))
        let body = try! JSONSerialization.jsonObject(with: w.requests[1].httpBody!) as! [String: String]
        XCTAssertEqual(body, ["known": "h1", "push": "0a0b"])
        XCTAssertEqual(w.requests[0].value(forHTTPHeaderField: "Authorization"), "Bearer " + key)
    }
    func testRefusedWipesReadingAndKey() async {
        vault.set(.key, text: key)
        let s = source(Wire([(200, #"{"reading":{"n":1},"hash":"h"}"#), (401, "")]))
        _ = await s.refresh(); _ = await s.refresh()
        XCTAssertNil(s.saved); XCTAssertNil(vault.text(.key))
    }
    func testServerErrorIsNotARefusal() async {
        vault.set(.key, text: key)
        let s = source(Wire([(200, #"{"reading":{"n":1},"hash":"h"}"#), (503, ""), (200, "<html>")]))
        _ = await s.refresh(); _ = await s.refresh(); _ = await s.refresh(); XCTAssertEqual(s.saved?.reading, R(n: 1))
    }
    func testAnAnswerForAnEarlierAccountIsDropped() async {
        vault.set(.key, text: key); let v = vault!
        let s = GlanceSource<R>(vault: vault, baseURL: URL(string: "https://example.test")!, path: "/w", send: { _ in
            v.set(.key, nil); return (200, Data(#"{"reading":{"n":9},"hash":"h"}"#.utf8)) })
        let a = await s.refresh(); XCTAssertNil(a); XCTAssertNil(s.saved)
    }
    func testPlainHTTPIsRefused() {
        let s = GlanceSource<R>(vault: vault, baseURL: URL(string: "http://example.test")!, path: "/w")
        XCTAssertNil(s.request("snapshot", key: key, body: [:]))
    }
    func testEnrollOnceThenWeekly() async {
        let w = Wire([(200, "{}"), (200, "{}")]); let e = GlanceEnrollment(source: source(w), prefix: "t", defaults: defaults)
        let t = Date()
        let a = await e.enroll(owner: "a", proof: ["p": "1"], now: t), b = await e.enroll(owner: "a", proof: ["p": "1"], now: t.addingTimeInterval(60))
        let c = await e.enroll(owner: "a", proof: ["p": "1"], now: t.addingTimeInterval(8 * 86_400))
        XCTAssertEqual([a, b, c], [true, false, true]); XCTAssertEqual(w.actions, ["enroll", "enroll"])
    }
    func testRejectedEnrollmentKeepsNoKey() async {
        let e = GlanceEnrollment(source: source(Wire([(403, "")])), prefix: "t", defaults: defaults)
        let ok = await e.enroll(owner: "a", proof: [:]); XCTAssertFalse(ok); XCTAssertNil(vault.text(.key))
    }
    func testAnotherAccountRevokesTheFirstKey() async {
        let w = Wire([(200, "{}"), (200, "{}"), (200, "{}")]); let e = GlanceEnrollment(source: source(w), prefix: "t", defaults: defaults)
        _ = await e.enroll(owner: "a", proof: [:]); let first = vault.text(.key)
        _ = await e.enroll(owner: "b", proof: [:])
        XCTAssertNotEqual(vault.text(.key), first); XCTAssertEqual(w.actions, ["enroll", "revoke", "enroll"])
    }
    func testWithdrawOfflineIsRetried() async {
        let w = Wire([(200, "{}"), nil, (200, "{}"), (200, "{}")]); let s = source(w)
        let e = GlanceEnrollment(source: s, prefix: "t", defaults: defaults)
        _ = await e.enroll(owner: "a", proof: [:]); await e.withdraw()
        XCTAssertNil(vault.text(.key)); XCTAssertNil(s.saved)
        _ = await e.enroll(owner: "a", proof: [:]); XCTAssertEqual(w.actions, ["enroll", "revoke", "revoke", "enroll"])
    }
    func testTheAppsOwnReadingIsReplacedByTheNextAnswer() async {
        vault.set(.key, text: key); let w = Wire([(200, #"{"reading":{"n":2},"hash":"h2"}"#)]); let s = source(w)
        XCTAssertTrue(s.store(R(n: 1))); XCTAssertFalse(s.store(R(n: 1)))
        _ = await s.refresh(); XCTAssertEqual(s.saved?.reading, R(n: 2))
        XCTAssertEqual(String(data: w.requests[0].httpBody!, encoding: .utf8), "{}")
    }
    func testAnOlderPageCopyNeverReplacesAReading() {
        let s = source(Wire([])); _ = s.store(R(n: 5)); XCTAssertFalse(s.store(R(n: 1), fresh: false)); XCTAssertEqual(s.saved?.reading, R(n: 5))
    }
    func testChangedProofEnrollsAgain() async {
        let w = Wire([(200, "{}"), (200, "{}")]); let e = GlanceEnrollment(source: source(w), prefix: "t", defaults: defaults)
        _ = await e.enroll(owner: "a", proof: ["device": "1"]); let first = vault.text(.key)
        _ = await e.enroll(owner: "a", proof: ["device": "2"]); XCTAssertEqual(w.requests.count, 2); XCTAssertEqual(vault.text(.key), first)
    }
    func testTwoEnrollsTogetherKeepTheKeyAlive() async {
        let w = Wire([(200, "{}"), (200, "{}")]); let e = GlanceEnrollment(source: source(w), prefix: "t", defaults: defaults)
        async let a = e.enroll(owner: "a", proof: ["o": "1"]), b = e.enroll(owner: "a", proof: ["o": "2"])
        _ = await (a, b)
        XCTAssertFalse(w.actions.contains("revoke")); XCTAssertNotNil(vault.text(.key))
    }
}
