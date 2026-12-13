import XCTest
@testable import WatchKitKit

final class WatchKitFreshnessTests: XCTestCase {
    private let zone = TimeZone(identifier: "Asia/Kuwait")!
    private let words = WatchKitWords.plain(arabic: true, appName: "ميزان")

    private func at(_ h: Int, _ m: Int = 0) -> Date {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c.date(from: DateComponents(year: 2026, month: 12, day: 8, hour: h, minute: m))!
    }

    func testTheLevelsOfAge() {
        XCTAssertEqual(WatchKitFreshness.level(of: at(9, 10), at: at(9, 20)), .fresh)
        XCTAssertEqual(WatchKitFreshness.level(of: at(9, 10), at: at(9, 25)), .fresh)
        XCTAssertEqual(WatchKitFreshness.level(of: at(9, 10), at: at(9, 26)), .aging)
        XCTAssertEqual(WatchKitFreshness.level(of: at(9, 10), at: at(12, 10)), .aging)
        XCTAssertEqual(WatchKitFreshness.level(of: at(9, 10), at: at(12, 11)), .old)
    }

    func testAClockAheadOfTheReadingIsNotFromTheFuture() {
        XCTAssertEqual(WatchKitFreshness.age(of: at(10), at: at(9)), 0)
    }

    func testTheLastUpdateLineSaysWhenNotNow() {
        XCTAssertEqual(WatchKitFreshness.updatedClock(at(9, 10), zone: zone, words: words), "آخر تحديث 09:10")
        XCTAssertEqual(WatchKitFreshness.updatedLine(at(9, 10), now: at(11), zone: zone, words: words), "آخر تحديث اليوم 09:10")
        XCTAssertNil(WatchKitFreshness.line(for: at(9, 10), now: at(9, 15), zone: zone, words: words), "a fresh reading needs no line")
        XCTAssertEqual(WatchKitFreshness.line(for: at(9, 10), now: at(11), zone: zone, words: words), "آخر تحديث اليوم 09:10")
    }

    func testACounterNeverFreezesAtZero() {
        // Before the moment: count to it.
        XCTAssertEqual(WatchKitFreshness.counter(to: at(12), now: at(11), readAt: at(10)), .counting(at(11)...at(12)))
        // At and after the moment: words, never 0:00.
        XCTAssertEqual(WatchKitFreshness.counter(to: at(12), now: at(12), readAt: at(10)), .reached)
        XCTAssertEqual(WatchKitFreshness.counter(to: at(12), now: at(13), readAt: at(10)), .reached)
    }

    func testACounterIsNotDrawnFromAReadingTooOldToTrust() {
        let old = at(9).addingTimeInterval(-13 * 3600)
        XCTAssertEqual(WatchKitFreshness.counter(to: at(12), now: at(9), readAt: old), .unavailable)
    }

    func testAnOldReadingIsUnavailableEvenIfTheMomentPassed() {
        let old = at(9).addingTimeInterval(-13 * 3600)
        XCTAssertEqual(WatchKitFreshness.counter(to: at(8), now: at(9), readAt: old), .unavailable)
    }
}
