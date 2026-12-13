import XCTest
@testable import WatchKitKit

/// The generic snapshot: items, the sixty-item cap with its "phone only" overflow, the lenient wire format.
final class WatchKitSnapshotTests: XCTestCase {
    private let zone = TimeZone(identifier: "Asia/Kuwait")!

    private var cal: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c
    }

    /// 2026-12-08 in Kuwait at hh:mm.
    func at(_ h: Int, _ m: Int = 0, day: Int = 8) -> Date {
        cal.date(from: DateComponents(year: 2026, month: 12, day: day, hour: h, minute: m))!
    }

    func item(_ n: Int, start: Date, minutes: Double = 10) -> WatchItem {
        WatchItem(id: "i\(n)", source: "s\(n)", title: "عنصر \(n)", code: "C\(n)", place: "", start: start, end: start.addingTimeInterval(minutes * 60))
    }

    func testItemSymbolStateAndCountSurviveTheWire() throws {
        var i = item(1, start: at(9))
        i.symbol = "bell.fill"
        i.state = "waiting"
        i.count = 4
        let s = WatchSnapshot.make(readAt: at(8), sentAt: at(8), zone: zone, term: "", weekend: false, all: [i], badge: nil)
        let back = try XCTUnwrap(WatchSnapshot.from(payload: try XCTUnwrap(s.payload)))
        XCTAssertEqual(back.items.first?.symbol, "bell.fill")
        XCTAssertEqual(back.items.first?.state, "waiting")
        XCTAssertEqual(back.items.first?.count, 4)
        XCTAssertEqual(back, s)
    }

    func testAnAppThatDoesNotUseTheNewFieldsSendsExactlyWhatItAlwaysSent() throws {
        let s = WatchSnapshot.make(readAt: at(8), sentAt: at(8), zone: zone, term: "", weekend: false, all: [item(1, start: at(9))], badge: nil)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(s.encoded())) as? [String: Any])
        let first = try XCTUnwrap((json["items"] as? [[String: Any]])?.first)
        XCTAssertEqual(Set(first.keys), ["id", "source", "title", "code", "place", "start", "end"])
    }

    func testAnOlderPayloadWithoutTheNewFieldsStillReads() throws {
        // An item as the first watch build wrote it: no symbol, state or count.
        let json = #"{"id":"a","source":"1","title":"T","code":"C","place":"P","start":1000,"end":2000}"#
        let d = JSONDecoder()
        let i = try d.decode(WatchItem.self, from: Data(json.utf8))
        XCTAssertEqual(i.symbol, "")
        XCTAssertEqual(i.state, "")
        XCTAssertEqual(i.count, 0)
        XCTAssertEqual(i.name, "T")
    }

    func testANegativeCountOnTheWireIsReadAsNone() throws {
        let json = #"{"id":"a","source":"1","title":"T","code":"C","place":"P","start":1000,"end":2000,"count":-5}"#
        XCTAssertEqual(try JSONDecoder().decode(WatchItem.self, from: Data(json.utf8)).count, 0)
    }

    func testTheCapIsSixtyAndTheRestIsPhoneOnly() {
        let all = (0..<75).map { item($0, start: at(8).addingTimeInterval(Double($0) * 900)) }
        let s = WatchSnapshot.make(readAt: at(7), sentAt: at(7), zone: zone, term: "", weekend: false, all: all, badge: nil)
        XCTAssertEqual(WatchSnapshot.limit, 60)
        XCTAssertEqual(s.items.count, 60)
        XCTAssertEqual(s.total, 75)
        XCTAssertEqual(s.phoneOnly, 15)
        XCTAssertTrue(s.hasPhoneOnly)
        XCTAssertEqual(s.beyond, 15, "sent early in the day: the tail is what stays on the phone")
    }

    func testTheWindowFollowsTheMomentOfSending() {
        let all = (0..<75).map { item($0, start: at(0).addingTimeInterval(Double($0) * 900)) }
        // 16:00 is item 64's start: the open ones are always in, with up to two finished before them.
        let s = WatchSnapshot.make(readAt: at(16), sentAt: at(16), zone: zone, term: "", weekend: false, all: all, badge: nil)
        XCTAssertEqual(s.items.count, 60)
        XCTAssertEqual(s.items.last?.id, "i74")
        XCTAssertEqual(s.beyond, 0)
        XCTAssertEqual(s.phoneOnly, 15, "the early ones are not on the watch")
    }

    func testADayWithinTheCapHasNothingPhoneOnly() {
        let all = (0..<60).map { item($0, start: at(8).addingTimeInterval(Double($0) * 600)) }
        let s = WatchSnapshot.make(readAt: at(7), sentAt: at(7), zone: zone, term: "", weekend: false, all: all, badge: nil)
        XCTAssertEqual(s.items.count, 60)
        XCTAssertFalse(s.hasPhoneOnly)
    }

    func testTextIsClippedBeforeItCrossesTheWire() {
        var i = item(1, start: at(9))
        i.title = String(repeating: "ا", count: 200)
        i.symbol = String(repeating: "s", count: 200)
        i.state = String(repeating: "t", count: 200)
        let s = WatchSnapshot.make(readAt: at(8), sentAt: at(8), zone: zone, term: "", weekend: false, all: [i], badge: nil)
        XCTAssertLessThanOrEqual(s.items[0].title.count, 80)
        XCTAssertLessThanOrEqual(s.items[0].symbol.count, 48)
        XCTAssertLessThanOrEqual(s.items[0].state.count, 24)
    }

    func testAnItemThatDoesNotEndAfterItStartsIsDropped() {
        let bad = WatchItem(id: "x", source: "x", title: "x", code: "", place: "", start: at(9), end: at(9))
        let s = WatchSnapshot.make(readAt: at(8), sentAt: at(8), zone: zone, term: "", weekend: false, all: [bad, item(1, start: at(10))], badge: nil)
        XCTAssertEqual(s.items.map(\.id), ["i1"])
    }
}
