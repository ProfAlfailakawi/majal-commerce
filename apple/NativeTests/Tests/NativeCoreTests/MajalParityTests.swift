import XCTest
@testable import MajalLogic

/// The native screens restored to the page's level (fix/hybrid-parity): war room numbers, the house art, approvals, supplier home.
final class MajalParityTests: XCTestCase {

    // MARK: War room

    private let hostSnapshot = #"""
    {"products":[{"id":"p1","publicName":"قرص عقيلي","category":"حلويات"}],
     "organizations":[{"id":"org1","commercialName":"مطبخ"}],
     "collaborations":[
       {"organizationId":"org1","productId":"p0","launch":{"id":"old","status":"ENDED","unitsSold":3,"grossSalesFils":9000,"branches":["b1"]}},
       {"organizationId":"org1","productId":"p1","launch":{"id":"lch_1","productId":"p1","organizationId":"org1","status":"LIVE","quantityCap":200,"unitsSold":"50","grossSalesFils":75000,"branches":["b1","b2"]}}
     ],
     "marketLaunches":[{"id":"lch_other","organizationId":"org2","status":"LIVE","unitsSold":9}]}
    """#

    func testWarRoomReadsTheFacilitysLiveLaunch() throws {
        let snap = try JSONDecoder().decode(MHostSnapshotRaw.self, from: Data(hostSnapshot.utf8))
        let k = try XCTUnwrap(MWarRoomKPI.build(from: snap, role: "HOST_OWNER").launch)
        XCTAssertEqual(k.launchId, "lch_1")
        XCTAssertEqual(k.productName, "قرص عقيلي")
        XCTAssertEqual(k.units, 50)
        XCTAssertEqual(k.cap, 200)
        XCTAssertEqual(k.sellThrough, 25)
        XCTAssertEqual(k.branchCount, 2)
        XCTAssertEqual(k.gmvFils, 75000)
    }

    func testSalesAreReadOnlyForFinanceRoles() throws {
        let snap = try JSONDecoder().decode(MHostSnapshotRaw.self, from: Data(hostSnapshot.utf8))
        XCTAssertEqual(MWarRoomKPI.build(from: snap, role: "HOST_FINANCE").launch?.gmvFils, 75000)
        for role in ["HOST_OPERATIONS", "HOST_CHEF", "HOST_MARKETING", "HOST_SUPPORT", "ADMIN", nil] as [String?] {
            XCTAssertNil(MWarRoomKPI.build(from: snap, role: role).launch?.gmvFils, "\(role ?? "nil") must not read sales")
            XCTAssertFalse(MWarRoomKPI.canSeeFinance(role))
        }
        // A bundle without money round-trips without it (the cache never holds sales for another role).
        let bundle = MWarRoomKPI.build(from: snap, role: "HOST_CHEF")
        let back = try JSONDecoder().decode(MWarKPIBundle.self, from: JSONEncoder().encode(bundle))
        XCTAssertNil(back.launch?.gmvFils)
    }

    func testNoLiveLaunchAndUncappedSellThrough() throws {
        XCTAssertNil(MWarRoomKPI.build(from: MHostSnapshotRaw(), role: "HOST_OWNER").launch)
        let uncapped = MHostSnapshotRaw(organizations: [MOrgRaw(id: "o")],
                                        collaborations: [MCollabRaw(organizationId: "o", launch: MHostLaunchRaw(id: "l", status: "PERMANENT", unitsSold: 0))])
        let k = try XCTUnwrap(MWarRoomKPI.build(from: uncapped, role: "HOST_OWNER").launch)
        // The page: cap = quantityCapUnits || max(units, 1).
        XCTAssertEqual(k.cap, 1)
        XCTAssertEqual(k.sellThrough, 0)
        // Another facility's market launch is never read.
        let other = MHostSnapshotRaw(organizations: [MOrgRaw(id: "o")], marketLaunches: [MLaunchRaw(id: "x", organizationId: "o2", status: "LIVE")])
        XCTAssertNil(MWarRoomKPI.build(from: other, role: "HOST_OWNER").launch)
    }

    func testSignalsAndLink() {
        let s = MWarRoomKPI.signals(sellThrough: 75, repeatIntent: nil)
        XCTAssertEqual(s.map(\.good), [true, false, false])
        XCTAssertEqual(s[1].text, "لا توجد تقييمات كافية لاستخراج إشارة إعادة شراء.")
        XCTAssertEqual(MWarRoomKPI.signals(sellThrough: 10, repeatIntent: 80).map(\.good), [false, true, true])
        XCTAssertEqual(MWarRoomKPI.launchLink(base: URL(string: "https://majal.web.app")!, launchId: "lch_1"), "https://majal.web.app/?drop=lch_1&src=HOST")
        XCTAssertNil(MWarRoomKPI.launchLink(base: URL(string: "https://majal.web.app")!, launchId: "a&b"))
        XCTAssertEqual(MWarRoomKPI.branchShare(0, of: [0, 10]), 0.06)
        XCTAssertEqual(MWarRoomKPI.branchShare(5, of: [5, 10]), 0.5)
    }

    // MARK: House art

    func testArtFamilyAndVariantFollowTheWeb() {
        XCTAssertEqual(MDishArt.family(name: "سوبيا باردة", category: ""), .drinks)
        XCTAssertEqual(MDishArt.family(name: "مجبوس دجاج", category: "حلويات"), .meals)
        XCTAssertEqual(MDishArt.family(name: "شيء", category: "مقبلات"), .starters)
        XCTAssertEqual(MDishArt.family(name: "شيء", category: "غير معروف"), .other)
        // hashOf: h = 7, then h*31 + code unit.
        XCTAssertEqual(MDishArt.hash(""), 7)
        XCTAssertEqual(MDishArt.hash("a"), 7 * 31 + 97)
        XCTAssertEqual(MDishArt.artVariant(name: "", category: ""), Int(MDishArt.hash("majal") % 6))
        XCTAssertEqual(MDishArt.artVariant(name: "", category: "حلويات"), Int(MDishArt.hash("حلويات") % 6))
    }

    // MARK: Market

    func testCreatorAvatarReachesTheMarket() throws {
        let raw = #"{"products":[{"id":"p","publicName":"كيك"}],"creators":[{"id":"c","displayName":"نورة","avatarUrl":"/media/a.jpg"}],"organizations":[],"marketLaunches":[{"id":"l","productId":"p","creatorId":"c","status":"LIVE"}]}"#
        let snap = try JSONDecoder().decode(MSnapshotRaw.self, from: Data(raw.utf8))
        XCTAssertEqual(MMarket.build(from: snap).items.first?.creatorAvatar, "/media/a.jpg")
        // An item cached by an older app (no avatar key) still reads.
        let old = #"{"items":[{"id":"l","title":"t","productId":"p","creatorId":"c","hostId":"h","unitsSold":0,"status":"LIVE","launchType":"LIMITED_DROP","category":"","blurb":"","story":"","ingredients":[],"allergens":[],"dietary":[],"serving":"","shelfLife":"","creatorName":"","creatorSpecialty":"","hostName":""}]}"#
        XCTAssertNil(try JSONDecoder().decode(MMarketBundle.self, from: Data(old.utf8)).items.first?.creatorAvatar)
        XCTAssertEqual(MMarket.keepVoteRefusal, "التقييم متاح من صفحة طلب مدفوع يخصّك.")
    }

    // MARK: Approvals: directory and listings

    func testShowcaseOverviewIgnoresCampaignsAndFolds() throws {
        let raw = #"{"campaigns":[{"id":"c1","billing":"PAID","priceKwd":40}],"suppliers":[{"id":"s1","name":"أ","category":"SPICES","status":"APPROVED","contactPublic":true},{"id":"s2","name":"ب","status":"PENDING_REVIEW"}],"listings":[{"id":"b1","title":"مقهى","sector":"CAFE","status":"PENDING_REVIEW"}]}"#
        let o = try JSONDecoder().decode(MShowcaseOverview.self, from: Data(raw.utf8))
        XCTAssertEqual(o.suppliers.count, 2)
        XCTAssertEqual(o.pendingSuppliers, 1)
        XCTAssertEqual(o.pendingListings, 1)
        XCTAssertTrue(o.suppliers[0].contactPublic)
        XCTAssertEqual(MShowcase.supplierCategory("SPICES"), "بهارات وتوابل")
        XCTAssertEqual(MShowcase.sector("CAFE"), "مقهى وكافيه")
        XCTAssertEqual(MShowcase.status("SOLD"), "تم البيع")

        let rows = ["APPROVED", "PENDING_REVIEW", "REJECTED", "APPROVED", "PENDING_REVIEW", "SOLD"]
        let folded = MShowcase.folded(rows, status: { $0 }, all: false)
        XCTAssertEqual(folded.shown, ["PENDING_REVIEW", "PENDING_REVIEW", "APPROVED"])
        XCTAssertEqual(folded.hidden, 3)
        XCTAssertEqual(MShowcase.folded(rows, status: { $0 }, all: true).hidden, 0)
    }

    // MARK: Supplier home

    func testVerificationPathAndRegistration() {
        XCTAssertEqual(MRoleHome.verificationSteps("UNVERIFIED").map(\.state), [.current, .pending, .pending])
        XCTAssertEqual(MRoleHome.verificationSteps("PENDING").map(\.state), [.done, .current, .pending])
        XCTAssertEqual(MRoleHome.verificationSteps("NEEDS_ACTION").map(\.state), [.done, .returned, .pending])
        XCTAssertEqual(MRoleHome.verificationSteps("NEEDS_ACTION")[1].label, "يحتاج إجراء")
        XCTAssertEqual(MRoleHome.verificationSteps("SUSPENDED").map(\.state), [.done, .blocked, .pending])
        XCTAssertEqual(MRoleHome.verificationSteps("VERIFIED").map(\.state), [.done, .done, .done])
        XCTAssertNotNil(MRoleHome.registrationProblem("  "))
        XCTAssertNotNil(MRoleHome.registrationProblem("12"))
        XCTAssertNil(MRoleHome.registrationProblem(" 123456 "))
        XCTAssertNotNil(MRoleHome.registrationProblem(String(repeating: "1", count: 81)))
    }
}
