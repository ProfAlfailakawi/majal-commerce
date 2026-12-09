import XCTest
@testable import MacLogic

/// The Mac web container's navigation rules (apple/macos/MacNavigationPolicy.swift).
final class MacPolicyTests: XCTestCase {
    private let policy = MacNavigationPolicy(firstPartyHosts: ["majal.web.app"])
    private func u(_ s: String) -> URL { URL(string: s)! }

    private func d(_ url: String, main: Bool = true, _ method: String = "GET", checkout: Bool = false, app: Bool = true) -> MacNavigationVerdict {
        policy.decide(url: u(url), isMainFrame: main, method: method, inCheckout: checkout, fromFirstParty: app)
    }

    func testTheSiteStaysAndOtherSitesOpenInTheBrowser() {
        XCTAssertEqual(d("https://majal.web.app/host"), .allow)
        XCTAssertEqual(d("https://example.com/"), .external)
        XCTAssertEqual(d("mailto:a@b.c"), .external)
        XCTAssertEqual(d("http://majal.web.app/"), .cancel)
        XCTAssertEqual(d("javascript:alert(1)"), .cancel)
        XCTAssertTrue(policy.isFirstPartyOrigin(scheme: "https", host: "MAJAL.web.app"))
        XCTAssertFalse(policy.isFirstPartyOrigin(scheme: "http", host: "majal.web.app"))
    }

    func testSubFramesAreNeverJudgedByTheAllowlist() {
        XCTAssertEqual(d("https://acs.somebank.example/3ds", main: false, "POST", app: false), .allow)
        XCTAssertEqual(d("about:blank", main: false), .allow)
    }

    func testACheckoutStartsOnlyFromTheAppsOwnPageToAKnownGateway() {
        XCTAssertEqual(d("https://portal.myfatoorah.com/pay"), .allowStartingCheckout)
        XCTAssertEqual(d("https://checkout.lemonsqueezy.com/x", "POST"), .allowStartingCheckout)
        // Another site sending the window to a gateway does not start one.
        XCTAssertEqual(d("https://portal.myfatoorah.com/pay", app: false), .external)
        XCTAssertEqual(d("https://myfatoorah.com.evil.example/pay"), .external)
        // A POST to an unknown host is a flow the browser cannot continue: dropped, never kept in the app.
        XCTAssertEqual(d("https://unknown.example/return", "POST"), .cancel)
        XCTAssertEqual(d("https://unknown.example/return", "POST", app: false), .cancel)
    }

    func testDuringACheckoutEveryStepStaysInTheAppUntilTheSiteIsBack() {
        XCTAssertEqual(d("https://acs.somebank.example/challenge", "POST", checkout: true, app: false), .allow)
        XCTAssertEqual(d("https://other.example/", checkout: true, app: false), .allow)
        XCTAssertEqual(d("tel:123", checkout: true), .cancel)
        XCTAssertTrue(policy.checkoutContinues(afterCommitting: u("https://acs.somebank.example/"), wasInCheckout: true))
        XCTAssertFalse(policy.checkoutContinues(afterCommitting: u("https://majal.web.app/orders?ref=1"), wasInCheckout: true))
        XCTAssertFalse(policy.checkoutContinues(afterCommitting: u("https://acs.somebank.example/"), wasInCheckout: false))
    }

    func testACheckoutEndsOnItsOwnAfterTheLimit() {
        let start = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertTrue(MacNavigationPolicy.checkoutAlive(startedAt: start, now: start.addingTimeInterval(60)))
        XCTAssertFalse(MacNavigationPolicy.checkoutAlive(startedAt: start, now: start.addingTimeInterval(MacNavigationPolicy.checkoutLimit + 1)))
        XCTAssertFalse(MacNavigationPolicy.checkoutAlive(startedAt: nil))
        XCTAssertFalse(MacNavigationPolicy.checkoutAlive(startedAt: start, now: start.addingTimeInterval(-5)))
    }

    func testPopupsOnlyFromTheAppsOwnPage() {
        XCTAssertEqual(policy.popup(url: u("https://majal.web.app/receipt"), method: "GET", fromFirstParty: true), .child)
        XCTAssertEqual(policy.popup(url: u("https://checkout.lemonsqueezy.com/x"), method: "GET", fromFirstParty: true), .childCheckout)
        XCTAssertEqual(policy.popup(url: u("https://example.com/"), method: "GET", fromFirstParty: true), .external)
        XCTAssertEqual(policy.popup(url: u("https://majal.web.app/receipt"), method: "GET", fromFirstParty: false), .external)
        XCTAssertEqual(policy.popup(url: u("https://checkout.lemonsqueezy.com/x"), method: "POST", fromFirstParty: false), .cancel)
        XCTAssertEqual(policy.popup(url: nil, method: nil, fromFirstParty: true), .child)
        XCTAssertEqual(policy.popup(url: u("about:blank"), method: nil, fromFirstParty: false), .cancel)
    }

    func testDownloadNamesAndSidebar() {
        XCTAssertEqual(MacDownloadName.sanitized("../../etc/passwd"), "passwd")
        XCTAssertEqual(MacDownloadName.sanitized("  "), "majal-download")
        XCTAssertEqual(MacDownloadName.sanitized("فاتورة.pdf"), "فاتورة.pdf")
        let s = MacSidebarLogic.sections([(id: "a", group: ""), (id: "b", group: "X"), (id: "c", group: "")])
        XCTAssertEqual(s, [MacSection(title: "", ids: ["a", "c"]), MacSection(title: "X", ids: ["b"])])
        XCTAssertEqual(MacSidebarLogic.shortcut(at: 0), "1")
        XCTAssertNil(MacSidebarLogic.shortcut(at: 9))
        XCTAssertEqual(MacSidebarLogic.restored("b", among: ["a", "b"], active: "a"), "b")
        XCTAssertEqual(MacSidebarLogic.restored("gone", among: ["a", "b"], active: "b"), "b")
        XCTAssertEqual(MacSidebarLogic.restored(nil, among: ["a"], active: nil), "a")
    }
}
