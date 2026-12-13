import XCTest
@testable import MajalLogic

/// What Majal says on the wrist: per role, the face and the one screen; the seven states; the one haptic; what the iPhone sends.
final class MajalWristTests: XCTestCase {
    private let zone = TimeZone(identifier: "Asia/Kuwait")!
    private let now = Date(timeIntervalSince1970: 1_800_000_000)   // 2027-01-15 11:00 in Kuwait

    private func snap(_ f: MajalWristFacts, _ openings: [Date] = [], readAt: Date? = nil) -> WatchSnapshot {
        MajalWristBuilder.snapshot(facts: f, openings: openings, readAt: readAt ?? now, now: readAt ?? now, zone: zone)
    }

    private func items(_ launches: String) throws -> [MMarketItem] {
        let json = """
        {"products":[{"id":"p1","creatorId":"c1","publicName":"كنافة","approvalStatus":"APPROVED"}],
         "creators":[{"id":"c1","displayName":"أم خالد"}],"organizations":[{"id":"o1","commercialName":"مطبخ الحي"}],
         "marketLaunches":[\(launches)]}
        """
        return MMarket.build(from: try JSONDecoder().decode(MSnapshotRaw.self, from: Data(json.utf8)), now: now).items
    }

    private func state(_ kind: String, _ phase: String, count: Int = 0, sold: Int = 0, cap: Int = 0) -> MajalLiveState {
        MajalLiveState(kind: kind, phase: phase, title: "كنافة", opensAt: nil, sold: sold, cap: cap, count: count, alerts: 0)
    }

    // MARK: Roles

    func testEveryAppRoleMapsToOneWristRole() {
        XCTAssertEqual(MajalWristRole.from(role: "CONSUMER"), .consumer)
        XCTAssertEqual(MajalWristRole.from(role: nil), .consumer)
        XCTAssertEqual(MajalWristRole.from(role: "CREATOR"), .creator)
        XCTAssertEqual(MajalWristRole.from(role: "HOST_OWNER"), .owner)
        for r in ["HOST_OPERATIONS", "HOST_CHEF", "HOST_SUPPORT"] { XCTAssertEqual(MajalWristRole.from(role: r), .kitchen) }
        XCTAssertEqual(MajalWristRole.from(role: "HOST_FINANCE"), .finance)
        XCTAssertEqual(MajalWristRole.from(role: "HOST_MARKETING"), .otherStaff)
        XCTAssertEqual(MajalWristRole.from(role: "ADMIN"), .supervisor)
        XCTAssertEqual(MajalWristRole.from(role: "SUPER_ADMIN"), .supervisor)
    }

    // MARK: Facts on the wire

    func testFactsRoundTripStayShortAndForeignTermsReadAsNothing() {
        let f = MajalWristFacts(role: .owner, decisions: 2, handover: 4, oldestSince: Date(timeIntervalSince1970: 1_799_999_000), soldPercent: 64, openNow: 1, order: .preparing)
        XCTAssertEqual(MajalWristFacts(term: f.term), f)
        XCTAssertLessThanOrEqual(f.term.count, 60, "the kit clips the term at 60")
        XCTAssertEqual(MajalWristFacts(role: .kitchen, handover: 5000).term, "m1;r=f;h=999")
        XCTAssertEqual(MajalWristFacts(role: .creator, soldPercent: 140).term, "m1;r=k;p=100")
        XCTAssertNil(MajalWristFacts(term: "w1;d=1"))
        XCTAssertNil(MajalWristFacts(term: ""))
        XCTAssertEqual(MajalWrist.facts(of: nil), MajalWristFacts())
    }

    func testOpeningsCrossOnlyForAConsumerWithoutATitle() {
        let t = now.addingTimeInterval(3600)
        let c = snap(MajalWristFacts(role: .consumer), [t, t, now.addingTimeInterval(-2 * 3600)])
        XCTAssertEqual(MajalWrist.openings(of: c).map(\.start), [t], "duplicates merge, a past window is dropped")
        XCTAssertTrue(c.items.allSatisfy { $0.title.isEmpty && $0.place.isEmpty && $0.code.isEmpty })
        XCTAssertTrue(snap(MajalWristFacts(role: .kitchen), [t]).items.isEmpty)
    }

    // MARK: Faces per role

    func testConsumerCountsDownToTheFollowedLaunchThenSaysOpen() {
        let t = now.addingTimeInterval(40 * 60)
        let s = snap(MajalWristFacts(role: .consumer), [t])
        XCTAssertEqual(MajalWrist.face(s, at: now), .opensAt(t))
        XCTAssertEqual(MajalWrist.face(s, at: t.addingTimeInterval(60)), .openNow(1))
        XCTAssertEqual(MajalWrist.face(s, at: t.addingTimeInterval(2 * 3600)), .clear(.consumer))
        XCTAssertEqual(MajalWrist.relevance(s, at: t.addingTimeInterval(-10 * 60)), 1)
        XCTAssertEqual(MajalWrist.relevantSpans(s, from: now).first?.start, t.addingTimeInterval(-40 * 60))
    }

    func testConsumerOrderStatusWhenNoLaunchIsNear() {
        let s = snap(MajalWristFacts(role: .consumer, order: .preparing), [now.addingTimeInterval(3 * 24 * 3600)])
        XCTAssertEqual(MajalWrist.face(s, at: now), .order(.preparing))
        XCTAssertEqual(MajalWristText(arabic: true).line(.order(.preparing)), "قيد التجهيز")
        XCTAssertEqual(MajalWristText(arabic: false).line(.order(.handedOver)), "Handed over")
    }

    func testCreatorDecisionsThenTheLaunchShare() {
        let s = snap(MajalWristFacts(role: .creator, decisions: 2, soldPercent: 64))
        XCTAssertEqual(MajalWrist.face(s, at: now), .decisions(2))
        XCTAssertEqual(MajalWrist.extra(s, at: now), .sold(64))
        XCTAssertEqual(MajalWristText(arabic: true).line(.decisions(2)), "ينتظر قرارك: 2")
        XCTAssertEqual(MajalWrist.face(snap(MajalWristFacts(role: .creator, decisions: 0, soldPercent: 64)), at: now), .sold(64))
        XCTAssertEqual(MajalWristText(arabic: true).line(.sold(100)), "نفدت الكمية")
        XCTAssertEqual(MajalWrist.route(for: .decisions(2), role: .creator), "creator")
    }

    func testOwnerDecisionsThenOrdersToHandOver() {
        let since = now.addingTimeInterval(-20 * 60)
        let s = snap(MajalWristFacts(role: .owner, decisions: 1, handover: 5, oldestSince: since))
        XCTAssertEqual(MajalWrist.face(s, at: now), .decisions(1))
        XCTAssertEqual(MajalWrist.extra(s, at: now), .handover(5, since: since))
        XCTAssertEqual(MajalWrist.face(snap(MajalWristFacts(role: .owner, decisions: 0, handover: 5)), at: now), .handover(5, since: nil))
        XCTAssertEqual(MajalWrist.route(for: .decisions(1), role: .owner), "host")
    }

    func testKitchenSeesOrdersToHandOverAndTheOldestWait() {
        let since = now.addingTimeInterval(-12 * 60)
        let s = snap(MajalWristFacts(role: .kitchen, decisions: 9, handover: 4, oldestSince: since))
        XCTAssertEqual(MajalWrist.face(s, at: now), .handover(4, since: since), "a decision count never shows for the kitchen")
        XCTAssertEqual(MajalWristText(arabic: true).line(.handover(4, since: since)), "بانتظار التسليم: 4")
        XCTAssertTrue(MajalWrist.timelineDates(s, from: now).contains(since.addingTimeInterval(15 * 60)), "the badge warms at 15 minutes")
        XCTAssertEqual(MajalWrist.face(snap(MajalWristFacts(role: .kitchen, handover: 0)), at: now), .clear(.kitchen))
        XCTAssertEqual(MajalWrist.route(for: .handover(4, since: since), role: .kitchen), "fulfil")
    }

    func testSupervisorSeesTheQueuesAndFinanceSeesNothingYet() {
        XCTAssertEqual(MajalWrist.face(snap(MajalWristFacts(role: .supervisor, decisions: 7)), at: now), .decisions(7))
        XCTAssertEqual(MajalWrist.route(for: .decisions(7), role: .supervisor), "approvals")
        XCTAssertFalse(MajalWristFlags.settlementQueue, "settlement batches wait for the owner and a server count")
        XCTAssertEqual(MajalWrist.face(snap(MajalWristFacts(role: .finance, decisions: 3, handover: 2)), at: now), .clear(.finance))
        XCTAssertEqual(MajalWrist.face(snap(MajalWristFacts(role: .otherStaff, handover: 2)), at: now), .clear(.otherStaff))
    }

    // MARK: The seven states and the mandatory scenarios

    func testFirstRunSignOutAndYesterdaysReading() {
        XCTAssertEqual(MajalWrist.face(nil, at: now), .state(.waiting))
        XCTAssertEqual(MajalWrist.face(.signedOut(at: now, zone: zone), at: now), .state(.signedOut))
        let y = now.addingTimeInterval(-26 * 3600)
        let old = snap(MajalWristFacts(role: .kitchen, handover: 3), readAt: y)
        XCTAssertEqual(MajalWrist.face(old, at: now), .state(.stale(y)), "yesterday's count is not today's")
        XCTAssertNil(MajalWrist.extra(old, at: now))
        XCTAssertEqual(MajalWrist.relevance(old, at: now), 0)
        let t = MajalWristText(arabic: true)
        XCTAssertEqual(t.card(for: .stale(y), now: now, zone: zone)?.footnote, "آخر تحديث أمس 09:00")
    }

    func testAnOldReadingNeverCountsDownOrFreezesAtZero() {
        let t = now.addingTimeInterval(2 * 3600)
        let old = snap(MajalWristFacts(role: .consumer), [t], readAt: now.addingTimeInterval(-13 * 3600))
        XCTAssertNotEqual(MajalWrist.face(old, at: now), .opensAt(t))
        XCTAssertEqual(WatchKitFreshness.counter(to: t, now: now, readAt: old.readAt), .unavailable)
        XCTAssertEqual(WatchKitFreshness.counter(to: now, now: now, readAt: now), .reached)
    }

    func testTwoLaunchesAtOnceAndASwitchedRole() {
        let t = now.addingTimeInterval(-5 * 60)
        let s = snap(MajalWristFacts(role: .consumer), [t, t.addingTimeInterval(1)])
        XCTAssertEqual(MajalWrist.face(s, at: now), .openNow(2))
        XCTAssertEqual(MajalWristText(arabic: true).line(.openNow(2)), "2 إطلاقات تتابعها مفتوحة")
        // The same account becomes a kitchen member: the iPhone forgets the last role's reading, the new one has no openings.
        let switched = snap(MajalWristFacts(role: .kitchen, handover: 1), [t])
        XCTAssertTrue(MajalWrist.openings(of: switched).isEmpty)
        XCTAssertEqual(MajalWrist.face(switched, at: now), .handover(1, since: nil))
    }

    func testAtMostSixOpeningsCross() {
        let many = (1...80).map { now.addingTimeInterval(TimeInterval($0) * 3600) }
        let s = snap(MajalWristFacts(role: .consumer), many)
        XCTAssertEqual(s.items.count, MajalWristBuilder.maxOpenings)
        XCTAssertEqual(MajalWrist.openings(of: s).first?.start, many[0])
        XCTAssertLessThanOrEqual(MajalWrist.timelineDates(s, from: now).count, 60)
    }

    // MARK: Haptics

    func testOnlyAFollowedOpeningCallsOnceAndALateCueIsConsumed() {
        let t = now.addingTimeInterval(600)
        let s = snap(MajalWristFacts(role: .consumer, order: .preparing), [t])
        let cues = MajalWristCues.cues(for: s)
        XCTAssertEqual(cues.map(\.kind), [.call])
        XCTAssertEqual(MajalWristCues.nextWake(cues, after: now, taken: []), t)
        let onTime = MajalWristCues.resume(cues, at: t.addingTimeInterval(5), taken: [])
        XCTAssertEqual(onTime.play?.id, cues[0].id)
        XCTAssertTrue(MajalWristCues.resume(cues, at: t.addingTimeInterval(5), taken: [cues[0].id]).consume.isEmpty)
        let late = MajalWristCues.resume(cues, at: t.addingTimeInterval(120), taken: [])
        XCTAssertNil(late.play); XCTAssertEqual(late.consume.count, 1)
        for role in [MajalWristRole.creator, .owner, .kitchen, .supervisor, .finance] {
            XCTAssertTrue(MajalWristCues.cues(for: snap(MajalWristFacts(role: role, decisions: 3, handover: 3))).isEmpty, "\(role) never taps")
        }
        XCTAssertTrue(MajalWristCues.cues(for: .signedOut(at: now, zone: zone)).isEmpty)
    }

    // MARK: What the iPhone builds from the readings it already holds

    func testFollowedOpeningsAreTimesOnly() throws {
        let list = try items("""
        {"id":"L1","productId":"p1","creatorId":"c1","organizationId":"o1","launchType":"LIMITED_DROP","quantityCap":40,"unitsSold":0,"startsAt":"2027-01-15T09:00:00Z","status":"LIVE"},
        {"id":"L2","productId":"p1","creatorId":"c1","organizationId":"o1","launchType":"LIMITED_DROP","quantityCap":40,"unitsSold":31,"startsAt":"2027-01-15T06:00:00Z","status":"LIVE"}
        """)
        let o = MajalWatchBuild.openings(items: list, follows: ["c1"], now: now)
        XCTAssertEqual(o.times, [Date(timeIntervalSince1970: 1_800_003_600)])
        XCTAssertEqual(o.openNow, 1)
        XCTAssertEqual(MajalWatchBuild.openings(items: list, follows: [], now: now).times, [])
    }

    func testTheServersOneCardSaysOnlyWhatItNames() {
        XCTAssertEqual(MajalWatchBuild.cards(MajalLiveCardsReply(card: nil)).decisions, 0)
        let decide = MajalWatchBuild.cards(MajalLiveCardsReply(card: .init(key: "decide", kind: "decide", eventKey: "e", state: state("decide", "queue", count: 3))))
        XCTAssertEqual(decide.decisions, 3); XCTAssertNil(decide.soldPercent)
        let mine = MajalWatchBuild.cards(MajalLiveCardsReply(card: .init(key: "mine:L", kind: "mine", eventKey: "e", state: state("mine", "live", sold: 12, cap: 40))))
        XCTAssertEqual(mine.soldPercent, 30); XCTAssertNil(mine.decisions, "a mine card says nothing about decisions")
        let order = MajalWatchBuild.cards(MajalLiveCardsReply(card: .init(key: "order:o", kind: "order", eventKey: "e", state: state("order", "delivered"))))
        XCTAssertEqual(order.order, .handedOver)
    }

    func testOldPartsAreDroppedAndEachRoleGetsOnlyItsOwn() {
        var r = MajalWatchReading(account: "a")
        r.decisions = 2; r.soldPercent = 50; r.cardsAt = now.addingTimeInterval(-600)
        r.handover = 4; r.roomAt = now.addingTimeInterval(-13 * 3600)
        r.openings = [now.addingTimeInterval(3600)]; r.openNow = 1; r.order = 1; r.marketAt = now
        XCTAssertEqual(MajalWatchBuild.facts(role: "HOST_OWNER", reading: r, adminDecisions: nil, now: now),
                       MajalWristFacts(role: .owner, decisions: 2), "a room read 13 hours ago is not sent")
        XCTAssertEqual(MajalWatchBuild.facts(role: "CREATOR", reading: r, adminDecisions: nil, now: now),
                       MajalWristFacts(role: .creator, decisions: 2, soldPercent: 50))
        XCTAssertEqual(MajalWatchBuild.facts(role: "CONSUMER", reading: r, adminDecisions: nil, now: now),
                       MajalWristFacts(role: .consumer, openNow: 1, order: .preparing))
        XCTAssertEqual(MajalWatchBuild.facts(role: "ADMIN", reading: r, adminDecisions: 6, now: now), MajalWristFacts(role: .supervisor, decisions: 6))
        XCTAssertEqual(MajalWatchBuild.facts(role: "HOST_FINANCE", reading: r, adminDecisions: nil, now: now), MajalWristFacts(role: .finance))
        XCTAssertEqual(MajalWatchBuild.openingTimes(role: "HOST_CHEF", reading: r, now: now), [])
        XCTAssertEqual(MajalWatchBuild.openingTimes(role: "CONSUMER", reading: r, now: now).count, 1)
        XCTAssertEqual(MajalWatchBuild.readAt(role: "CREATOR", reading: r, briefingAt: nil, now: now), r.cardsAt)
    }
}
