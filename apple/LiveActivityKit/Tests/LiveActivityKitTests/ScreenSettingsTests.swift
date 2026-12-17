import XCTest
@testable import LiveActivityKit

final class ScreenSettingsTests: XCTestCase {
    func testMainSwitchKeepsPerKindChoices() throws {
        var s = LiveCalmSettings()
        s.setCard("a", on: false)
        s.allOff = true
        XCTAssertFalse(s.cardAllowed(kind: "a"))
        XCTAssertFalse(s.cardAllowed(kind: "b"))
        let back = try JSONDecoder().decode(LiveCalmSettings.self, from: JSONEncoder().encode(s))
        XCTAssertTrue(back.allOff)
        s.allOff = false
        XCTAssertFalse(s.cardAllowed(kind: "a"))
        XCTAssertTrue(s.cardAllowed(kind: "b"))
    }

    func testSoundRowsFollowCardsUnlessTheyRuleNotifications() {
        var s = LiveCalmSettings()
        XCTAssertEqual(s.soundRows(alerting: ["a", "b"]), ["a", "b"])
        s.setCard("a", on: false)
        XCTAssertEqual(s.soundRows(alerting: ["a", "b"]), ["b"])
        XCTAssertEqual(s.soundRows(alerting: ["a", "b"], cardless: ["a"]), ["a", "b"])
        s.allOff = true
        XCTAssertEqual(s.soundRows(alerting: ["a", "b"], cardless: ["a"]), [])
        XCTAssertEqual(s.soundRows(alerting: ["a"], notificationKind: "a"), ["a"])
        XCTAssertEqual(s.soundRows(alerting: [], notificationKind: "n"), ["n"])
    }

    func testOldStoredSettingsStayOn() throws {
        let old = try JSONDecoder().decode(LiveCalmSettings.self, from: Data("{}".utf8))
        XCTAssertFalse(old.allOff)
        XCTAssertTrue(old.cardAllowed(kind: "a"))
    }
}
