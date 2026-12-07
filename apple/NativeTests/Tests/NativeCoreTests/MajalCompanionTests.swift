import XCTest
@testable import NativeKit
@testable import MajalLogic

/// The widget's reading, Spotlight entries, Handoff, notification buttons and Latin digits: the rules that leave the app's own screens.
final class MajalCompanionTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func market() throws -> [MMarketItem] {
        let json = """
        {"products":[{"id":"p1","creatorId":"c1","publicName":"كنافة","category":"حلويات","approvalStatus":"APPROVED"}],
         "creators":[{"id":"c1","displayName":"أم خالد"}],"organizations":[{"id":"o1","commercialName":"مطبخ الحي"}],
         "marketLaunches":[
           {"id":"l-open","productId":"p1","creatorId":"c1","organizationId":"o1","unitsSold":3,"startsAt":"2020-01-01T00:00:00Z","status":"PERMANENT"},
           {"id":"l-soon","productId":"p1","startsAt":"2099-01-01T00:00:00Z","status":"LIVE"}]}
        """
        return MMarket.build(from: try JSONDecoder().decode(MSnapshotRaw.self, from: Data(json.utf8)), now: now).items
    }

    private func room(waiting: Int, alerts: Int) throws -> MWarRoom {
        let a = (0..<alerts).map { #"{"launchId":"L","branchId":"b\#($0)","level":"WARNING","messageAr":"x"}"# }.joined(separator: ",")
        let json = #"{"launches":[{"launchId":"L","title":"t","status":"LIVE","paidAwaitingFulfilment":\#(waiting)}],"alerts":[\#(a)],"cannedReplies":[]}"#
        return try JSONDecoder().decode(MWarRoom.self, from: Data(json.utf8))
    }

    // MARK: Widget reading, by role

    func testHostSeesOrdersToHandOverAndCapacityAlerts() throws {
        let b = try XCTUnwrap(MajalBriefingBuild.warRoom(room(waiting: 4, alerts: 2), account: "u1", role: "HOST_OWNER", now: now))
        XCTAssertEqual(b.headline, "4 طلبات بانتظار التنفيذ")
        XCTAssertEqual(b.primary, 4); XCTAssertEqual(b.secondary, 2)
        XCTAssertEqual(b.detail, "\(2) تنبيهات طاقة")
        XCTAssertEqual(b.destination, "HOST:WAR_ROOM")
        XCTAssertNil(MajalBriefingBuild.warRoom(try room(waiting: 4, alerts: 0), account: "u1", role: "ADMIN", now: now), "only a host's reading")
        XCTAssertNil(MajalBriefingBuild.warRoom(try room(waiting: 4, alerts: 0), account: nil, role: "HOST_OWNER", now: now))
    }

    func testAdminSeesQueuesAndNothingElse() {
        let b = MajalBriefingBuild.approvals(products: 2, suppliers: 1, jobs: 0, reports: 1, deletions: 0, account: "a", role: "SUPER_ADMIN", now: now)
        XCTAssertEqual(b?.headline, "4 طلبات بانتظار قرارك")
        XCTAssertEqual(b?.primary, 3); XCTAssertEqual(b?.secondary, 1)
        XCTAssertEqual(b?.destination, "ADMIN:APPROVALS")
        XCTAssertEqual(MajalBriefingBuild.approvals(products: 0, suppliers: 0, jobs: 0, reports: 0, deletions: 0, account: "a", role: "ADMIN", now: now)?.detail, "كل الطوابير فارغة")
        XCTAssertNil(MajalBriefingBuild.approvals(products: 1, suppliers: 0, jobs: 0, reports: 0, deletions: 0, account: "a", role: "CONSUMER", now: now))
    }

    func testConsumerSeesTheOpenLaunchThenTheNextOne() throws {
        let items = try market()
        let b = try XCTUnwrap(MajalBriefingBuild.market(items, account: "c", role: "CONSUMER", now: now))
        XCTAssertEqual(b.headline, "متاح الآن: كنافة")
        XCTAssertEqual(b.primary, 1); XCTAssertEqual(b.secondary, 1)
        XCTAssertEqual(b.destination, "CONSUMER")
        let soonOnly = try XCTUnwrap(MajalBriefingBuild.market(items.filter { $0.id == "l-soon" }, account: "c", role: nil, now: now))
        XCTAssertEqual(soonOnly.headline, "قريبًا: كنافة")
        XCTAssertEqual(MajalBriefingBuild.market([], account: "c", role: nil, now: now)?.headline, "لا إطلاقات الآن")
        XCTAssertNil(MajalBriefingBuild.market(items, account: "c", role: "HOST_CHEF", now: now), "a host's widget is the war room's")
        XCTAssertNil(MajalBriefingBuild.market(items, account: "c", role: "ADMIN", now: now))
    }

    func testNoReadingCarriesACustomerPhoneOrAmount() throws {
        let b = try XCTUnwrap(MajalBriefingBuild.market(market(), account: "c", role: "CONSUMER", now: now))
        let json = String(decoding: try JSONEncoder().encode(b), as: UTF8.self)
        XCTAssertFalse(json.contains("fils")); XCTAssertFalse(json.contains("phone"))
        XCTAssertFalse(json.contains("أم خالد"), "the creator's name is in Spotlight (public), not on a lock screen")
    }

    func testPluralsUseLatinDigits() {
        XCTAssertEqual(MajalBriefingBuild.awaitingFulfilment(0), "لا طلبات بانتظار التنفيذ")
        XCTAssertEqual(MajalBriefingBuild.awaitingFulfilment(1), "طلب واحد بانتظار التنفيذ")
        XCTAssertEqual(MajalBriefingBuild.awaitingFulfilment(2), "طلبان بانتظار التنفيذ")
        XCTAssertEqual(MajalBriefingBuild.awaitingFulfilment(12), "12 طلبًا بانتظار التنفيذ")
        XCTAssertFalse(MajalBriefingBuild.awaitingDecision(7).contains(where: { "٠١٢٣٤٥٦٧٨٩".contains($0) }))
    }

    func testBriefingRoundTripsAndToleratesOldShapes() throws {
        let b = try XCTUnwrap(MajalBriefingBuild.approvals(products: 1, suppliers: 0, jobs: 0, reports: 0, deletions: 0, account: "a", role: "ADMIN", now: Date(timeIntervalSince1970: 5)))
        let e = JSONEncoder(); e.dateEncodingStrategy = .secondsSince1970
        let d = JSONDecoder(); d.dateDecodingStrategy = .secondsSince1970
        XCTAssertEqual(try d.decode(MajalBriefing.self, from: e.encode(b)), b)
        let old = try d.decode(MajalBriefing.self, from: Data(#"{"headline":"h","newField":true}"#.utf8))
        XCTAssertEqual(old.headline, "h"); XCTAssertTrue(old.arabic)
    }

    func testLinkRoundTripsDestinationsWithColons() {
        XCTAssertEqual(MajalLink.destination(from: MajalLink.url("HOST:WAR_ROOM")), "HOST:WAR_ROOM")
        XCTAssertEqual(MajalLink.destination(from: MajalLink.url("CONSUMER")), "CONSUMER")
        XCTAssertNil(MajalLink.destination(from: URL(string: "https://majal.web.app/open/CONSUMER")!))
        XCTAssertNil(MajalLink.allowed("ADMIN:APPROVALS", among: ["CONSUMER"]))
    }

    // MARK: Spotlight, Handoff, notification buttons

    func testSpotlightHoldsPublicLaunchesOnly() throws {
        let items = MajalSpot.items(from: try market())
        XCTAssertEqual(items.count, 2)
        XCTAssertTrue(items.allSatisfy { $0.uid.hasPrefix("majal:launch:") && $0.title.hasPrefix("مجال — ") })
        XCTAssertEqual(MajalSpot.target(forUID: "majal:launch:l-open"), MajalSpotTarget(destination: "CONSUMER"))
        XCTAssertNil(MajalSpot.target(forUID: "majal:launch:../x"))
        XCTAssertNil(MajalSpot.target(forUID: "shell:CONSUMER"))
        XCTAssertNil(MajalSpot.target(forUID: "majal:order:1"))
    }

    func testHandoffAddressIsASurfaceOnly() {
        let base = URL(string: "https://majal.web.app")!
        XCTAssertEqual(MajalHandoff.webURL(for: "HOST:WAR_ROOM", base: base)?.absoluteString, "https://majal.web.app/?surface=HOST")
        XCTAssertEqual(MajalHandoff.webURL(for: "CONSUMER", base: base)?.absoluteString, "https://majal.web.app/?surface=CONSUMER")
        XCTAssertNil(MajalHandoff.webURL(for: "evil", base: base))
        XCTAssertNil(MajalHandoff.webURL(for: "", base: base))
        XCTAssertEqual(MajalHandoff.activityType, "com.dralfailakawi.majal.section")
    }

    func testNotificationButtonsOnlyOpen() {
        let cats = MajalNotify.categories()
        XCTAssertEqual(cats.map(\.id), ["MAJAL_LAUNCH"])
        XCTAssertEqual(cats[0].actions.map(\.id), ["open", "market"])
        XCTAssertTrue(cats[0].actions.allSatisfy { !$0.title.isEmpty })
    }

    func testLocaleUsesLatinDigits() {
        let f = NumberFormatter(); f.locale = KitConfig.locale(english: false)
        XCTAssertEqual(f.string(from: 1234)?.filter(\.isNumber), "1234")
        XCTAssertEqual(KitConfig.locale(english: false).numberingSystem.identifier, "latn")
    }
}
