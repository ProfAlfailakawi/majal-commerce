import XCTest
@testable import MajalLogic

/// Universal links: the app opens only the paths the site's apple-app-site-association claims.
final class MajalWebLinkTests: XCTestCase {
    private func accepts(_ s: String) -> Bool { MajalWebLink.accepts(URL(string: s)!) }

    func testClaimedPathsOpenInTheApp() {
        XCTAssertTrue(accepts("https://majal.web.app"))
        XCTAssertTrue(accepts("https://majal.web.app/"))
        XCTAssertTrue(accepts("https://majal.web.app/?drop=l1&src=share"))
        XCTAssertTrue(accepts("https://majal.web.app/terms"))
        XCTAssertTrue(accepts("https://majal.web.app/privacy/"))
        XCTAssertTrue(accepts("https://MAJAL.web.app/refund"))
        XCTAssertTrue(accepts("https://majal.web.app/compliance"))
    }

    func testPaymentApiFilesAndOtherHostsStayOut() {
        XCTAssertFalse(accepts("https://majal.web.app/payment/return?order=o1"))
        XCTAssertFalse(accepts("https://majal.web.app/api/v1/domain/snapshot"))
        XCTAssertFalse(accepts("https://majal.web.app/presentation/majal-deck.pdf"))
        XCTAssertFalse(accepts("https://majal.web.app/unknown"))
        XCTAssertFalse(accepts("http://majal.web.app/"))
        XCTAssertFalse(accepts("https://evil.example/terms"))
        XCTAssertFalse(accepts("majal://open/CONSUMER"))
    }

    /// The AASA file the site serves claims exactly these paths and excludes payment.
    func testSiteFileMatches() throws {
        let file = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("../../hosting/.well-known/apple-app-site-association").standardized
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any]
        let details = ((json?["applinks"] as? [String: Any])?["details"] as? [[String: Any]])?.first
        XCTAssertEqual(details?["appIDs"] as? [String], ["55V8UB9X3H.com.dralfailakawi.majal"])
        let components = details?["components"] as? [[String: Any]] ?? []
        let included = Set(components.filter { ($0["exclude"] as? Bool) != true }.compactMap { $0["/"] as? String })
        let excluded = Set(components.filter { ($0["exclude"] as? Bool) == true }.compactMap { $0["/"] as? String })
        XCTAssertEqual(included, MajalWebLink.paths)
        XCTAssertTrue(excluded.contains("/payment/*"))
    }
}
