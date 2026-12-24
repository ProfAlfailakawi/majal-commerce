import XCTest
@testable import MajalLogic

/// The rail's magnetic lens (iPhone Duo open): where it stands and what it picks.
final class DuoLensTests: XCTestCase {
    func testTheCapsuleKeepsItsMeasures() {
        XCTAssertEqual(DuoLayoutRules.railTabsHeight(count: 5), 274)
        XCTAssertEqual(DuoLayoutRules.railTabsHeight(count: 0), 0)
        XCTAssertEqual(DuoLayoutRules.railRowCentre(0), 29)
        XCTAssertEqual(DuoLayoutRules.railRowCentre(1), 83)
    }

    func testAFingerPicksTheNearestRowAndNeverNothing() {
        for row in 0..<5 { XCTAssertEqual(DuoLayoutRules.railRow(at: DuoLayoutRules.railRowCentre(row), count: 5), row) }
        XCTAssertEqual(DuoLayoutRules.railRow(at: -4000, count: 5), 0)
        XCTAssertEqual(DuoLayoutRules.railRow(at: 1e9, count: 5), 4)
        XCTAssertNil(DuoLayoutRules.railRow(at: 40, count: 0))
        XCTAssertNil(DuoLayoutRules.railRow(at: .nan, count: 3))
    }

    func testTheLensClingsToItsRowAndNeverLeavesTheCapsule() {
        let first = DuoLayoutRules.railRowCentre(0), last = DuoLayoutRules.railRowCentre(4)
        XCTAssertEqual(DuoLayoutRules.lensCentre(at: -50, count: 5), first)
        XCTAssertEqual(DuoLayoutRules.lensCentre(at: 900, count: 5), last)
        // A quarter of the way to the next row, the name is still whole under it.
        XCTAssertEqual(DuoLayoutRules.lensCentre(at: 83 + 13.5, count: 5), 83, accuracy: 4)
        // It always moves with the finger, never against it, and never jumps.
        var before = first
        for y in stride(from: first, through: last, by: 0.5) {
            let now = DuoLayoutRules.lensCentre(at: y, count: 5)
            XCTAssertGreaterThanOrEqual(now, before - 0.0001)
            XCTAssertLessThan(now - before, 3)
            before = now
        }
    }
}

/// What a failed page load means: only a real outage may show the outage page.
final class LaunchGuardTests: XCTestCase {
    private func verdict(_ code: Int, online: Bool = true, attempt: Int = 0, domain: String = NSURLErrorDomain) -> LaunchGuard.Verdict {
        LaunchGuard.verdict(domain: domain, code: code, online: online, attempt: attempt)
    }

    func testAReplacedLoadIsNotAnOutage() {
        XCTAssertEqual(verdict(NSURLErrorCancelled), .ignore)
        XCTAssertEqual(verdict(NSURLErrorCancelled, online: false), .ignore)
        XCTAssertEqual(verdict(102, domain: "WebKitErrorDomain"), .ignore)
        XCTAssertEqual(verdict(204, domain: "WebKitErrorDomain"), .ignore)
    }

    func testAPassingFailureIsRetriedQuietlyThenTold() {
        for code in [NSURLErrorTimedOut, NSURLErrorNetworkConnectionLost, NSURLErrorCannotConnectToHost] {
            XCTAssertEqual(verdict(code), .retry(after: LaunchGuard.quietRetries[0]))
            XCTAssertEqual(verdict(code, attempt: LaunchGuard.quietRetries.count), .outage)
        }
    }

    func testARealOutageIsToldAtOnce() {
        XCTAssertEqual(verdict(NSURLErrorNotConnectedToInternet, online: false), .outage)
        XCTAssertEqual(verdict(NSURLErrorBadURL), .outage)
        XCTAssertEqual(verdict(101, domain: "WebKitErrorDomain"), .outage)
    }
}
