import XCTest
@testable import NativeKit
@testable import MajalLogic

/// The Live Activity's reading: only on a real event, only for the right person, and never a customer, phone or amount.
final class MajalLiveTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)   // 2027-01-15T08:00:00Z

    private func items(_ launches: String) throws -> [MMarketItem] {
        let json = """
        {"products":[{"id":"p1","creatorId":"c1","publicName":"كنافة","approvalStatus":"APPROVED"}],
         "creators":[{"id":"c1","displayName":"أم خالد"}],"organizations":[{"id":"o1","commercialName":"مطبخ الحي"}],
         "marketLaunches":[\(launches)]}
        """
        return MMarket.build(from: try JSONDecoder().decode(MSnapshotRaw.self, from: Data(json.utf8)), now: now).items
    }

    private func room(waiting: Int, alerts: Int) throws -> MWarRoom {
        let a = (0..<alerts).map { #"{"launchId":"L","branchId":"b\#($0)","level":"WARNING","messageAr":"x"}"# }.joined(separator: ",")
        let json = #"{"launches":[{"launchId":"L","title":"t","status":"LIVE","paidAwaitingFulfilment":\#(waiting)}],"alerts":[\#(a)],"cannedReplies":[]}"#
        return try JSONDecoder().decode(MWarRoom.self, from: Data(json.utf8))
    }

    func testAFollowedCappedLaunchGoesLiveWithItsStockAndNothingPrivate() throws {
        let list = try items(#"{"id":"L1","productId":"p1","creatorId":"c1","organizationId":"o1","launchType":"LIMITED_DROP","quantityCap":40,"unitsSold":31,"sellingPriceFils":4500,"startsAt":"2027-01-15T06:00:00Z","status":"LIVE"}"#)
        let plan = try XCTUnwrap(MajalLiveBuild.launch(items: list, follows: ["c1"], role: "CONSUMER", now: now))
        XCTAssertEqual(plan.identity.key, "launch:L1")
        XCTAssertEqual(plan.state.phase, "live"); XCTAssertEqual(plan.state.remaining, 9)
        XCTAssertEqual(plan.state.soldShare, 31.0 / 40.0, accuracy: 0.001)
        let json = String(decoding: try JSONEncoder().encode(plan.state), as: UTF8.self)
        for secret in ["أم خالد", "مطبخ الحي", "4500", "phone", "price"] { XCTAssertFalse(json.contains(secret), secret) }
    }

    func testAFollowedLaunchOpeningWithinThreeHoursCountsDownOtherwiseNothing() throws {
        let soon = try items(#"{"id":"L2","productId":"p1","creatorId":"c1","launchType":"LIMITED_DROP","quantityCap":10,"unitsSold":0,"startsAt":"2027-01-15T09:00:00Z","status":"LIVE"}"#)
        let plan = try XCTUnwrap(MajalLiveBuild.launch(items: soon, follows: ["c1"], role: nil, now: now))
        XCTAssertEqual(plan.state.phase, "soon"); XCTAssertEqual(plan.state.opensAt, Date(timeIntervalSince1970: 1_800_003_600))
        let far = try items(#"{"id":"L3","productId":"p1","creatorId":"c1","launchType":"LIMITED_DROP","quantityCap":10,"unitsSold":0,"startsAt":"2027-01-16T09:00:00Z","status":"LIVE"}"#)
        XCTAssertNil(MajalLiveBuild.launch(items: far, follows: ["c1"], role: nil, now: now), "a day away is not an event")
    }

    func testNotFollowedPermanentSoldOutHostAndAdminNeverStartOne() throws {
        let list = try items("""
        {"id":"A","productId":"p1","creatorId":"c1","launchType":"LIMITED_DROP","quantityCap":10,"unitsSold":3,"startsAt":"2027-01-15T07:00:00Z","status":"LIVE"},
        {"id":"B","productId":"p1","creatorId":"c1","launchType":"PERMANENT_MENU","unitsSold":3,"startsAt":"2020-01-01T00:00:00Z","status":"PERMANENT"},
        {"id":"C","productId":"p1","creatorId":"c1","launchType":"LIMITED_DROP","quantityCap":5,"unitsSold":5,"startsAt":"2027-01-15T07:00:00Z","status":"LIVE"}
        """)
        XCTAssertNil(MajalLiveBuild.launch(items: list, follows: ["someone-else"], role: nil, now: now), "only a creator the person follows")
        XCTAssertNil(MajalLiveBuild.launch(items: list, follows: [], role: nil, now: now))
        XCTAssertNil(MajalLiveBuild.launch(items: list, follows: ["c1"], role: "HOST_OWNER", now: now))
        XCTAssertNil(MajalLiveBuild.launch(items: list, follows: ["c1"], role: "ADMIN", now: now))
        let onlyBad = list.filter { $0.id != "A" }
        XCTAssertNil(MajalLiveBuild.launch(items: onlyBad, follows: ["c1"], role: nil, now: now), "a permanent menu and a sold-out launch are no event")
        XCTAssertEqual(MajalLiveBuild.launchFinal(key: "launch:C", items: list)?.phase, "soldout")
        XCTAssertNil(MajalLiveBuild.launchFinal(key: "launch:A", items: list))
    }

    func testAHostsQueueIsAnActivityOnlyWhileOrdersWaitAndCarriesCountsOnly() throws {
        let plan = try XCTUnwrap(MajalLiveBuild.fulfil(room: room(waiting: 4, alerts: 2), role: "HOST_CHEF"))
        XCTAssertEqual(plan.identity.key, "fulfil"); XCTAssertEqual(plan.state.count, 4); XCTAssertEqual(plan.state.alerts, 2)
        XCTAssertNil(MajalLiveBuild.fulfil(room: try room(waiting: 0, alerts: 1), role: "HOST_CHEF"))
        XCTAssertNil(MajalLiveBuild.fulfil(room: try room(waiting: 4, alerts: 0), role: "CONSUMER"))
        XCTAssertNil(MajalLiveBuild.fulfil(room: try room(waiting: 4, alerts: 0), role: "ADMIN"))
        XCTAssertEqual(MajalLiveBuild.fulfilFinal(room: try room(waiting: 0, alerts: 0), role: "HOST_OWNER")?.phase, "clear")
        XCTAssertNil(MajalLiveBuild.fulfilFinal(room: try room(waiting: 2, alerts: 0), role: "HOST_OWNER"))
    }
}
