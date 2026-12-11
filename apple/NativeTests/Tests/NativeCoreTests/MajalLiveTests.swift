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

    // MARK: - The server's push, the card the server started, and the queue's age

    private let waitlisted = #"{"id":"W1","productId":"p1","creatorId":"someone-else","launchType":"LIMITED_DROP","quantityCap":10,"unitsSold":2,"startsAt":"2027-01-15T08:30:00Z","status":"LIVE"}"#

    func testACardTheServerStartedForAWaitlistedLaunchIsKeptEvenThoughItsCreatorIsNotFollowed() throws {
        let list = try items(waitlisted)
        XCTAssertNil(MajalLiveBuild.launch(items: list, follows: [], role: "CONSUMER", now: now), "nothing running, nothing followed: no card")
        let plan = try XCTUnwrap(MajalLiveBuild.launch(items: list, follows: [], role: "CONSUMER", running: ["launch:W1"], now: now))
        XCTAssertEqual(plan.identity.key, "launch:W1"); XCTAssertEqual(plan.state.phase, "soon")
        // The kept card is still subject to every other rule.
        XCTAssertNil(MajalLiveBuild.launch(items: list, follows: [], role: "HOST_OWNER", running: ["launch:W1"], now: now))
        XCTAssertNil(MajalLiveBuild.launch(items: list, follows: [], role: "ADMIN", running: ["launch:W1"], now: now))
        XCTAssertNil(MajalLiveBuild.launch(items: list, follows: [], role: "CONSUMER", running: ["launch:OTHER"], now: now), "only a launch that is really there")
    }

    func testWhenTwoLaunchesAreOpenTheOneNearestToSellingOutLeadsAndARunningCardWinsATie() throws {
        let list = try items("""
        {"id":"A","productId":"p1","creatorId":"c1","launchType":"LIMITED_DROP","quantityCap":10,"unitsSold":5,"startsAt":"2027-01-15T07:00:00Z","status":"LIVE"},
        {"id":"B","productId":"p1","creatorId":"c1","launchType":"LIMITED_DROP","quantityCap":10,"unitsSold":5,"startsAt":"2027-01-15T07:00:00Z","status":"LIVE"},
        {"id":"C","productId":"p1","creatorId":"c1","launchType":"LIMITED_DROP","quantityCap":10,"unitsSold":8,"startsAt":"2027-01-15T07:00:00Z","status":"LIVE"}
        """)
        XCTAssertEqual(MajalLiveBuild.launch(items: list, follows: ["c1"], role: nil, now: now)?.identity.key, "launch:C")
        let tie = list.filter { $0.id != "C" }
        XCTAssertEqual(MajalLiveBuild.launch(items: tie, follows: ["c1"], role: nil, running: ["launch:B"], now: now)?.identity.key, "launch:B", "a card already up keeps its place on a tie")
    }

    func testTheQueueCarriesHowLongTheOldestPaidOrderHasWaited() throws {
        let json = #"{"launches":[{"launchId":"L","title":"t","status":"LIVE","paidAwaitingFulfilment":3,"oldestPaidAt":"2027-01-15T07:20:00.000Z"},{"launchId":"M","title":"u","status":"LIVE","paidAwaitingFulfilment":1,"oldestPaidAt":"2027-01-15T07:50:00.000Z"},{"launchId":"N","title":"v","status":"LIVE","paidAwaitingFulfilment":0,"oldestPaidAt":null}],"alerts":[],"cannedReplies":[]}"#
        let r = try JSONDecoder().decode(MWarRoom.self, from: Data(json.utf8))
        XCTAssertEqual(r.oldestPaidAwaiting, Date(timeIntervalSince1970: 1_800_000_000 - 40 * 60), "the oldest across launches that still have orders waiting")
        XCTAssertEqual(MajalLiveBuild.fulfil(room: r, role: "HOST_OWNER")?.state.since, r.oldestPaidAwaiting)
        // An older server sends no age: the card simply has no timer.
        let old = try room(waiting: 2, alerts: 0)
        XCTAssertNil(MajalLiveBuild.fulfil(room: old, role: "HOST_OWNER")?.state.since)
        let text = String(decoding: try JSONEncoder().encode(try XCTUnwrap(MajalLiveBuild.fulfil(room: r, role: "HOST_OWNER")?.state)), as: UTF8.self)
        for secret in ["phone", "customer", "total", "price"] { XCTAssertFalse(text.contains(secret), secret) }
    }

    /// The same JSON file the server's test pins (server/live-activity.test.ts): what the server pushes decodes here.
    func testWhatTheServerPushesDecodesAndRanksTheSameWay() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("majal-live-contract.json")
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let cases = try XCTUnwrap(root["cases"] as? [[String: Any]])
        XCTAssertEqual(cases.count, 5)
        for c in cases {
            let name = c["name"] as? String ?? "?"
            let data = try JSONSerialization.data(withJSONObject: try XCTUnwrap(c["state"]))
            let state = try JSONDecoder().decode(MajalLiveState.self, from: data)   // the same decoder ActivityKit uses: dates are seconds since 2001
            XCTAssertEqual(MajalLiveBuild.relevance(state), (c["relevance"] as? NSNumber)?.doubleValue, name)
            switch state.phase {
            case "soon": XCTAssertEqual(state.opensAt, Date(timeIntervalSince1970: 1_797_001_200), name)
            case "queue": XCTAssertEqual(state.since, Date(timeIntervalSince1970: 1_796_999_400), name); XCTAssertEqual(state.count, 4)
            default: XCTAssertNil(state.opensAt, name)
            }
        }
        let start = try XCTUnwrap(root["start"] as? [String: Any])
        let attrs = try XCTUnwrap(start["attributes"] as? [String: Any])
        let identity = try JSONDecoder().decode(MajalLiveIdentity.self, from: JSONSerialization.data(withJSONObject: try XCTUnwrap(attrs["identity"])))
        XCTAssertEqual(identity.key, "launch:lch_l"); XCTAssertEqual(identity.kind, "launch"); XCTAssertEqual(identity.ticket, "TICKET-TICKET-TICKET-TICKET-1")
        // A card the app started itself has no ticket and still decodes (and encodes without one).
        let own = try JSONDecoder().decode(MajalLiveIdentity.self, from: Data(#"{"key":"fulfil","kind":"fulfil"}"#.utf8))
        XCTAssertNil(own.ticket)
    }

    func testTheHiddenChoiceIsPerKindAndEndsWithTheEvent() {
        let suite = UserDefaults(suiteName: "majal.live.test.\(UUID().uuidString)")!
        suite.set("launch:W1", forKey: MajalLiveDismissal.key(kind: "launch"))
        XCTAssertFalse(MajalLiveDismissal.decide(planKey: "launch:W1", hidden: "launch:W1").show)
        XCTAssertTrue(MajalLiveDismissal.decide(planKey: "launch:W2", hidden: "launch:W1").show, "another launch shows again")
        XCTAssertNil(MajalLiveDismissal.decide(planKey: nil, hidden: "launch:W1").hidden, "the event is over: forgotten")
        MajalLiveDismissal.clear(suite)
        XCTAssertNil(suite.string(forKey: MajalLiveDismissal.key(kind: "launch")))
    }
}
