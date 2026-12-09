import XCTest
@testable import MacLogic

/// The Mac web container's navigation rules (apple/macos/MacNavigationPolicy.swift).
final class MacPolicyTests: XCTestCase {
    private let policy = MacNavigationPolicy(firstPartyHosts: ["majal.web.app"])
    private func u(_ s: String) -> URL { URL(string: s)! }

    func testTheSiteStaysAndOtherSitesOpenInTheBrowser() {
        XCTAssertEqual(policy.decide(url: u("https://majal.web.app/host"), isMainFrame: true, method: "GET", inCheckout: false), .allow)
        XCTAssertEqual(policy.decide(url: u("https://example.com/"), isMainFrame: true, method: "GET", inCheckout: false), .external)
        XCTAssertEqual(policy.decide(url: u("mailto:a@b.c"), isMainFrame: true, method: "GET", inCheckout: false), .external)
        XCTAssertEqual(policy.decide(url: u("http://majal.web.app/"), isMainFrame: true, method: "GET", inCheckout: false), .cancel)
        XCTAssertEqual(policy.decide(url: u("javascript:alert(1)"), isMainFrame: true, method: "GET", inCheckout: false), .cancel)
    }

    func testSubFramesAreNeverJudgedByTheAllowlist() {
        XCTAssertEqual(policy.decide(url: u("https://acs.somebank.example/3ds"), isMainFrame: false, method: "POST", inCheckout: false), .allow)
        XCTAssertEqual(policy.decide(url: u("about:blank"), isMainFrame: false, method: "GET", inCheckout: false), .allow)
    }

    func testACheckoutKeepsEveryStepInTheAppUntilTheSiteIsBack() {
        XCTAssertEqual(policy.decide(url: u("https://portal.myfatoorah.com/pay"), isMainFrame: true, method: "GET", inCheckout: false), .allowStartingCheckout)
        // Gateway → bank → 3-D Secure, GET or POST, any host: in the app.
        XCTAssertEqual(policy.decide(url: u("https://acs.somebank.example/challenge"), isMainFrame: true, method: "POST", inCheckout: true), .allow)
        XCTAssertEqual(policy.decide(url: u("https://other.example/"), isMainFrame: true, method: "GET", inCheckout: true), .allow)
        XCTAssertEqual(policy.decide(url: u("tel:123"), isMainFrame: true, method: "GET", inCheckout: true), .cancel)
        // A POST of the window to another site is a flow in progress, never handed to the browser.
        XCTAssertEqual(policy.decide(url: u("https://unknown.example/return"), isMainFrame: true, method: "POST", inCheckout: false), .allowStartingCheckout)
        XCTAssertTrue(policy.checkoutContinues(afterCommitting: u("https://acs.somebank.example/"), wasInCheckout: true))
        XCTAssertFalse(policy.checkoutContinues(afterCommitting: u("https://majal.web.app/orders?ref=1"), wasInCheckout: true))
        XCTAssertFalse(policy.checkoutContinues(afterCommitting: u("https://acs.somebank.example/"), wasInCheckout: false))
    }

    func testPopups() {
        XCTAssertEqual(policy.popup(url: u("https://majal.web.app/receipt"), method: "GET", inCheckout: false), .child)
        XCTAssertEqual(policy.popup(url: u("https://checkout.lemonsqueezy.com/x"), method: "GET", inCheckout: false), .childCheckout)
        XCTAssertEqual(policy.popup(url: u("https://example.com/"), method: "GET", inCheckout: false), .external)
        XCTAssertEqual(policy.popup(url: u("https://example.com/"), method: "GET", inCheckout: true), .childCheckout)
        XCTAssertEqual(policy.popup(url: nil, method: nil, inCheckout: false), .child)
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
