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

    func testOldStoredSettingsStayOn() throws {
        let old = try JSONDecoder().decode(LiveCalmSettings.self, from: Data("{}".utf8))
        XCTAssertFalse(old.allOff)
        XCTAssertTrue(old.cardAllowed(kind: "a"))
    }
}
