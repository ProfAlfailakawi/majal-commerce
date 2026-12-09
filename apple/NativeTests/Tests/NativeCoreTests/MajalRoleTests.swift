import XCTest
@testable import NativeKit
@testable import MajalLogic

final class MajalRoleTests: XCTestCase {
    func testStatementShapeReadsAndRoundTripsThroughTheSealedCache() throws {
        let raw = #"{"creatorId":"c1","currency":"KWD","lines":[{"productName":"كيكة","units":2,"creatorPayoutFils":4500,"stage":"PAID","orderedAt":"2026-12-01T10:00:00Z"},{"productName":"ملغى","stage":"REVERSED"}],"totals":{"paidFils":4500,"approvedFils":0,"pendingFils":1200}}"#
        let json = try JSONDecoder().decode(MJSON.self, from: Data(raw.utf8))
        XCTAssertEqual(json["totals"]["paidFils"].int, 4500)
        XCTAssertEqual(MMoney.kwd(fils: json["totals"]["pendingFils"].int ?? 0), "1.200 د.ك")
        XCTAssertEqual(json["lines"].array.filter { $0["stage"].string != "REVERSED" }.count, 1)
        XCTAssertNil(json["nothing"]["here"].string)

        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let store = KitStore(namespace: "role", directory: dir); store.identity = "creator-1"
        store.save(json, key: "role.creator")
        XCTAssertEqual(store.load(MJSON.self, key: "role.creator")?.value, json)
    }

    func testWhichHomeEachPersonGets() {
        XCTAssertTrue(MRoleHome.isCreator(role: "CREATOR"))
        XCTAssertFalse(MRoleHome.isCreator(role: "HOST_OWNER"))
        XCTAssertTrue(MRoleHome.isSupplier(accountType: "SUPPLIER"))
        XCTAssertFalse(MRoleHome.isSupplier(accountType: nil))
    }

    func testWords() {
        XCTAssertEqual(MRoleHome.stage("APPROVED"), "معتمد")
        XCTAssertEqual(MRoleHome.verification("NEEDS_ACTION"), "يحتاج استكمالاً")
        XCTAssertEqual(MRoleHome.verification(nil), "غير موثّق")
        // The page's words (SupplierPortal.tsx); PENDING_REVIEW used to reach the chip as a raw code.
        XCTAssertEqual(MRoleHome.jobStatus("APPROVED"), "معتمد")
        XCTAssertEqual(MRoleHome.jobStatus("PENDING_REVIEW"), "بانتظار الإدارة")
        XCTAssertEqual(MRoleHome.jobStatus("REJECTED"), "مرفوض")
        XCTAssertEqual(MRoleHome.jobStatus("CLOSED"), "مغلق")
    }
}
