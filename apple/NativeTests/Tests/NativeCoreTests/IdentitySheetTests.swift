import XCTest
@testable import MajalLogic

/// «حسابٌ واحد» sheet rules (apple/ios/App/App/Screens/Logic/IdentitySheetLogic.swift).
final class IdentitySheetTests: XCTestCase {
    private let challenge = String(repeating: "A", count: 21) + "_-" + String(repeating: "z", count: 20)

    func testChallengeShape() {
        XCTAssertEqual(IdentitySheetLogic.validChallenge(from: ["challenge": challenge]), challenge)
        XCTAssertNil(IdentitySheetLogic.validChallenge(from: ["challenge": "short"]))
        XCTAssertNil(IdentitySheetLogic.validChallenge(from: ["challenge": challenge + "x"]))
        XCTAssertNil(IdentitySheetLogic.validChallenge(from: ["challenge": String(repeating: "/", count: 43)]))
        XCTAssertNil(IdentitySheetLogic.validChallenge(from: "not a dict"))
    }

    func testOnlyOurPageInTheMainFrame() {
        XCTAssertTrue(IdentitySheetLogic.isTrustedSender(scheme: "https", host: "majal.web.app", isMainFrame: true))
        XCTAssertFalse(IdentitySheetLogic.isTrustedSender(scheme: "https", host: "majal.web.app", isMainFrame: false))
        XCTAssertFalse(IdentitySheetLogic.isTrustedSender(scheme: "http", host: "majal.web.app", isMainFrame: true))
        XCTAssertFalse(IdentitySheetLogic.isTrustedSender(scheme: "https", host: "evil.example", isMainFrame: true))
    }

    func testStartURL() {
        XCTAssertEqual(IdentitySheetLogic.startURL(challenge: challenge)?.absoluteString,
                       "https://majal.web.app/api/v1/auth/identity/app/start?challenge=\(challenge)")
        XCTAssertNil(IdentitySheetLogic.startURL(challenge: "bad"))
    }

    func testCallbackIsOurExactHttpsPath() {
        XCTAssertTrue(IdentitySheetLogic.isCallback(URL(string: "https://majal.web.app/app-handoff/done#code=x")))
        XCTAssertFalse(IdentitySheetLogic.isCallback(URL(string: "https://majal.web.app/app-handoff/done/x")))
        XCTAssertFalse(IdentitySheetLogic.isCallback(URL(string: "https://evil.example/app-handoff/done")))
        XCTAssertFalse(IdentitySheetLogic.isCallback(URL(string: "majal://app-handoff/done")))
    }

    func testOutcomeFromFragment() {
        let code = String(repeating: "c", count: 43)
        XCTAssertEqual(IdentitySheetLogic.outcome(callbackURL: URL(string: "https://majal.web.app/app-handoff/done#code=\(code)"), failed: false, cancelled: false), .code(code))
        XCTAssertEqual(IdentitySheetLogic.outcome(callbackURL: URL(string: "https://majal.web.app/app-handoff/done#error=not-linked&code=\(code)"), failed: false, cancelled: false), .error("not-linked"))
        // A code in the query (it would reach access logs) is not accepted.
        XCTAssertEqual(IdentitySheetLogic.outcome(callbackURL: URL(string: "https://majal.web.app/app-handoff/done?code=\(code)"), failed: false, cancelled: false), .error("failed"))
        XCTAssertEqual(IdentitySheetLogic.outcome(callbackURL: URL(string: "https://evil.example/app-handoff/done#code=\(code)"), failed: false, cancelled: false), .error("failed"))
        XCTAssertEqual(IdentitySheetLogic.outcome(callbackURL: URL(string: "https://majal.web.app/app-handoff/done#code=short"), failed: false, cancelled: false), .error("failed"))
        XCTAssertEqual(IdentitySheetLogic.outcome(callbackURL: URL(string: "https://majal.web.app/app-handoff/done#error=%3Cscript%3E"), failed: false, cancelled: false), .error("failed"))
        XCTAssertEqual(IdentitySheetLogic.outcome(callbackURL: nil, failed: true, cancelled: true), .error("cancelled"))
        XCTAssertEqual(IdentitySheetLogic.outcome(callbackURL: nil, failed: true, cancelled: false), .error("failed"))
    }

    func testScriptIsJSONEncoded() {
        let script = IdentitySheetLogic.script(for: .error("not-linked"), challenge: challenge)
        XCTAssertEqual(script, "window.dispatchEvent(new CustomEvent('majal-identity',{detail:{\"challenge\":\"\(challenge)\",\"error\":\"not-linked\"}}))")
        XCTAssertTrue(IdentitySheetLogic.script(for: .code("x'\u{2028}"), challenge: "bad").contains("\\u2028"))
        XCTAssertTrue(IdentitySheetLogic.script(for: .code("x"), challenge: "bad").contains("\"challenge\":\"\""))
    }
}
