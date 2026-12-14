import XCTest
@testable import WatchKitKit

/// Three kinds, one tap per event, quiet by night.
final class WatchKitHapticsTests: XCTestCase {
    private let zone = TimeZone(identifier: "Asia/Kuwait")!

    private func at(_ h: Int, _ m: Int = 0, day: Int = 8) -> Date {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c.date(from: DateComponents(year: 2026, month: 12, day: day, hour: h, minute: m))!
    }

    func testThereAreExactlyThreeKinds() {
        XCTAssertEqual(Set(WatchHapticKind.allCases.map(\.rawValue)), ["call", "reminder", "done"])
    }

    func testTheDefaultQuietHoursAreTenAtNightToSevenInTheMorning() {
        let q = WatchQuietHours.standard
        XCTAssertEqual(q.startMinute, 22 * 60)
        XCTAssertEqual(q.endMinute, 7 * 60)
        XCTAssertFalse(q.contains(at(21, 59), zone: zone))
        XCTAssertTrue(q.contains(at(22, 0), zone: zone))
        XCTAssertTrue(q.contains(at(23, 30), zone: zone))
        XCTAssertTrue(q.contains(at(0, 0), zone: zone))
        XCTAssertTrue(q.contains(at(6, 59), zone: zone))
        XCTAssertFalse(q.contains(at(7, 0), zone: zone))
        XCTAssertFalse(q.contains(at(12, 0), zone: zone))
    }

    func testQuietHoursFollowTheDaysOwnClockNotTheWatchs() {
        // 21:30 UTC is 00:30 in Kuwait: quiet there, awake in London in winter.
        let utc = Date(timeIntervalSince1970: 1_796_765_400)   // 2026-12-08 21:30:00 UTC
        XCTAssertTrue(WatchQuietHours.standard.contains(utc, zone: zone))
        XCTAssertFalse(WatchQuietHours.standard.contains(utc, zone: TimeZone(identifier: "UTC")!))
    }

    func testAWindowInsideOneDayAndADisabledOne() {
        let day = WatchQuietHours(enabled: true, startMinute: 13 * 60, endMinute: 15 * 60)
        XCTAssertTrue(day.contains(at(14), zone: zone))
        XCTAssertFalse(day.contains(at(15), zone: zone))
        XCTAssertFalse(WatchQuietHours(enabled: false).contains(at(23), zone: zone))
        XCTAssertFalse(WatchQuietHours(enabled: true, startMinute: 60, endMinute: 60).contains(at(1), zone: zone))
    }

    func testAnEventTapsOnceAndOnlyOnce() {
        var ledger = WatchHapticLedger()
        XCTAssertEqual(WatchHapticPolicy.take(eventID: "turn#42", at: at(10), zone: zone, ledger: &ledger), .play)
        XCTAssertEqual(WatchHapticPolicy.take(eventID: "turn#42", at: at(10, 1), zone: zone, ledger: &ledger), .alreadyPlayed)
        XCTAssertEqual(WatchHapticPolicy.take(eventID: "turn#43", at: at(10, 2), zone: zone, ledger: &ledger), .play)
    }

    func testQuietHoursAndFocusDoNotSpendTheEvent() {
        var ledger = WatchHapticLedger()
        XCTAssertEqual(WatchHapticPolicy.take(eventID: "e", at: at(23), zone: zone, ledger: &ledger), .quiet)
        XCTAssertFalse(ledger.has("e"), "a silenced tap is not a tap that happened")
        XCTAssertEqual(WatchHapticPolicy.take(eventID: "e", at: at(10), zone: zone, systemQuiet: true, ledger: &ledger), .quiet)
        XCTAssertEqual(WatchHapticPolicy.take(eventID: "e", at: at(10), zone: zone, ledger: &ledger), .play)
    }

    func testATapThatBelongsToNoEventIsNotAllowed() {
        var ledger = WatchHapticLedger()
        XCTAssertEqual(WatchHapticPolicy.take(eventID: "", at: at(10), zone: zone, ledger: &ledger), .noEvent)
        XCTAssertTrue(ledger.fired.isEmpty)
    }

    func testTheLedgerForgetsOldEventsAndStaysSmall() {
        var ledger = WatchHapticLedger()
        ledger.record("old", at: at(9, day: 1))
        ledger.record("recent", at: at(10, day: 8))
        XCTAssertFalse(ledger.has("old"), "older than a week is forgotten")
        XCTAssertTrue(ledger.has("recent"))
        for n in 0..<(WatchHapticLedger.cap + 50) { ledger.record("e\(n)", at: at(10, day: 8).addingTimeInterval(Double(n))) }
        XCTAssertEqual(ledger.fired.count, WatchHapticLedger.cap)
        XCTAssertTrue(ledger.has("e\(WatchHapticLedger.cap + 49)"), "the newest are kept")
        XCTAssertFalse(ledger.has("e0"))
    }

    func testTheLedgerSurvivesBeingStored() throws {
        var ledger = WatchHapticLedger()
        ledger.record("x", at: at(10))
        let back = try JSONDecoder().decode(WatchHapticLedger.self, from: JSONEncoder().encode(ledger))
        XCTAssertEqual(back, ledger)
    }
    func testThePersonsOwnQuietHoursAreKeptAndTheDefaultStandsUntilThen() {
        let defaults = UserDefaults(suiteName: "watchkit.quiet.test.\(UUID().uuidString)")!
        XCTAssertEqual(WatchQuietHours.chosen(in: defaults), .standard)
        WatchQuietHours.choose(WatchQuietHours(enabled: true, startMinute: 23 * 60, endMinute: 6 * 60), in: defaults)
        XCTAssertEqual(WatchQuietHours.chosen(in: defaults), WatchQuietHours(enabled: true, startMinute: 23 * 60, endMinute: 6 * 60))
        WatchQuietHours.choose(WatchQuietHours(enabled: false), in: defaults)
        XCTAssertFalse(WatchQuietHours.chosen(in: defaults).enabled)
        defaults.set(Data("not json".utf8), forKey: WatchQuietHours.choiceKey)
        XCTAssertEqual(WatchQuietHours.chosen(in: defaults), .standard)
    }

    func testAChoiceIsKeptInsideOneDayAndReadsAsAClock() {
        let q = WatchQuietHours(enabled: true, startMinute: 22 * 60 + 1440, endMinute: -60).kept
        XCTAssertEqual(q.startMinute, 22 * 60)
        XCTAssertEqual(q.endMinute, 23 * 60)
        XCTAssertEqual(WatchQuietHours.standard.span, "22:00–07:00")
    }
}
