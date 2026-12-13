import XCTest
@testable import WatchKitKit

/// The newest wins, whatever path and whatever order the iPhone's transfers arrive in.
final class WatchKitInboxTests: XCTestCase {
    private let zone = TimeZone(identifier: "Asia/Kuwait")!

    private func snap(sent: Double, read: Double? = nil, title: String = "T") -> WatchSnapshot {
        let start = Date(timeIntervalSince1970: 1_796_800_000)
        let item = WatchItem(id: "a", source: "a", title: title, code: "", place: "", start: start, end: start.addingTimeInterval(600))
        return .make(readAt: Date(timeIntervalSince1970: read ?? sent), sentAt: Date(timeIntervalSince1970: sent), zone: zone, term: "", weekend: false, all: [item], badge: nil)
    }

    func testTheFirstSnapshotIsKept() {
        let store = WatchKitMemoryStore()
        let r = WatchKitInbox.absorb(snap(sent: 100), into: store)
        XCTAssertTrue(r.kept)
        XCTAssertNil(r.before)
        XCTAssertTrue(r.changed)
        XCTAssertEqual(store.read()?.sentAt, Date(timeIntervalSince1970: 100))
    }

    func testAnOlderOneArrivingLateIsIgnored() {
        let store = WatchKitMemoryStore(snap(sent: 200))
        let r = WatchKitInbox.absorb(snap(sent: 100), into: store)
        XCTAssertFalse(r.kept)
        XCTAssertEqual(store.read()?.sentAt, Date(timeIntervalSince1970: 200))
    }

    func testSentAtTheSameMomentTheOneReadLaterWins() {
        let store = WatchKitMemoryStore(snap(sent: 200, read: 150))
        XCTAssertTrue(WatchKitInbox.absorb(snap(sent: 200, read: 160), into: store).kept)
        XCTAssertFalse(WatchKitInbox.absorb(snap(sent: 200, read: 155), into: store).kept)
    }

    func testTheSameContentSentLaterIsKeptButChangesNothing() {
        let store = WatchKitMemoryStore(snap(sent: 100))
        let r = WatchKitInbox.absorb(snap(sent: 200), into: store)
        XCTAssertTrue(r.kept)
        XCTAssertFalse(r.changed, "no reload of the faces for a day the watch already says")
    }

    func testNewContentIsReportedAsChanged() {
        let store = WatchKitMemoryStore(snap(sent: 100, title: "A"))
        XCTAssertTrue(WatchKitInbox.absorb(snap(sent: 200, title: "B"), into: store).changed)
    }

    func testARefusedWriteKeepsWhatTheWatchHad() {
        let store = WatchKitMemoryStore(snap(sent: 100))
        store.refusesWrites = true
        XCTAssertFalse(WatchKitInbox.absorb(snap(sent: 200), into: store).kept)
        XCTAssertEqual(store.read()?.sentAt, Date(timeIntervalSince1970: 100))
    }

    func testManyArrivalsInAnyOrderLeaveTheNewest() {
        let store = WatchKitMemoryStore()
        for sent in [300, 100, 500, 200, 400].map(Double.init) { _ = WatchKitInbox.absorb(snap(sent: sent), into: store) }
        XCTAssertEqual(store.read()?.sentAt, Date(timeIntervalSince1970: 500))
    }
}
