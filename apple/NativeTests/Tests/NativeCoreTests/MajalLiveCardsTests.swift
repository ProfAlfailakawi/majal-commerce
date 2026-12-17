import XCTest
@testable import MajalLogic

/// Phase 7: the cards a person waits for. The ranking and the relevance are the server's own tables (majal-live-contract.json);
/// the lock-screen strings are pinned so a name, an amount or a product title cannot slip in.
final class MajalLiveCardsTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func state(_ kind: String, _ phase: String, count: Int = 0, cap: Int = 0, sold: Int = 0, opens: TimeInterval? = nil, since: TimeInterval? = nil,
                       step: Int? = nil, steps: Int? = nil, others: Int? = nil) -> MajalLiveState {
        MajalLiveState(kind: kind, phase: phase, title: "", opensAt: opens.map { now.addingTimeInterval($0) }, sold: sold, cap: cap, count: count, alerts: 0,
                       since: since.map { now.addingTimeInterval($0) }, others: others, step: step, steps: steps)
    }

    func testStaleWaitlistDoesNotPresentAnUnconfirmedCountdown() {
        let card = state("waitlist", "waiting", count: 12, opens: 600)
        let summary = MajalLiveCards.summary(card, now: now, stale: true)
        XCTAssertTrue(summary.isOld)
        XCTAssertEqual(summary.hero, "افتح للتحديث")
        XCTAssertNil(summary.progress.resolvedFraction)
        XCTAssertEqual(summary.compactValue, "")
    }

    private func contract() throws -> [String: Any] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("majal-live-contract.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    }

    func testTheRankingTableIsTheServers() throws {
        let json = try contract()
        let server = try XCTUnwrap(json["rank"] as? [String: Int])
        XCTAssertEqual(MajalLiveCards.rank, server)
    }

    func testTheRelevanceTableIsTheServers() throws {
        let rows = try XCTUnwrap(try contract()["relevance"] as? [[Any]])
        XCTAssertGreaterThan(rows.count, 10)
        for row in rows {
            let kind = row[0] as? String ?? "?", phase = row[1] as? String ?? "?", score = (row[2] as? NSNumber)?.doubleValue
            XCTAssertEqual(MajalLiveBuild.relevance(state(kind, phase)), score, "\(kind)/\(phase)")
        }
    }

    func testKeysMapToKinds() {
        XCTAssertEqual(MajalLiveCards.kind(ofKey: "launch:L1"), "launch")
        XCTAssertEqual(MajalLiveCards.kind(ofKey: "order:o_1"), "order")
        XCTAssertEqual(MajalLiveCards.kind(ofKey: "mine:L2"), "mine")
        for k in ["decide", "gates", "review", "verify", "waitlist", "fulfil"] { XCTAssertEqual(MajalLiveCards.kind(ofKey: k), k) }
        XCTAssertEqual(MajalLiveCards.kind(ofKey: "something-else"), "fulfil", "an unknown key is the old default, never a Phase 7 kind")
        XCTAssertFalse(MajalLiveCards.isNew("launch")); XCTAssertFalse(MajalLiveCards.isNew("fulfil"))
        for k in MajalLiveCards.newKinds { XCTAssertTrue(MajalLiveCards.isNew(k)) }
    }

    func testOneCardPerPersonByTheKitsEngine() {
        let order = (key: "order:o1", eventKey: "order:o1", state: state("order", "received"))
        let decide = (key: "decide", eventKey: "decide:5", state: state("decide", "queue", count: 3))
        let launchLive = (key: "launch:L1", state: state("launch", "live", cap: 10, sold: 2))
        // A decision outranks a launch you only follow, and the order and the launch become «others».
        var pick = MajalLiveCards.arbitrate(server: decide, held: [launchLive], hidden: [:])
        XCTAssertEqual(pick.primary?.key, "decide"); XCTAssertEqual(pick.othersCount, 1)
        XCTAssertEqual(pick.chip(english: false), "و1 غيرها")
        // An order against a followed live launch: the order (rank 34 before 36).
        pick = MajalLiveCards.arbitrate(server: order, held: [launchLive], hidden: [:])
        XCTAssertEqual(pick.primary?.key, "order:o1")
        // Hidden: the same event is not offered again, a new event of the same kind is.
        pick = MajalLiveCards.arbitrate(server: decide, held: [], hidden: ["decide": "decide:5"])
        XCTAssertNil(pick.primary)
        pick = MajalLiveCards.arbitrate(server: (key: "decide", eventKey: "decide:9", state: decide.state), held: [], hidden: ["decide": "decide:5"])
        XCTAssertEqual(pick.primary?.key, "decide")
        // A launch about to open ends soonest, before a decision.
        let soon = (key: "launch:L2", state: state("launch", "soon", opens: 600))
        XCTAssertEqual(MajalLiveCards.arbitrate(server: decide, held: [soon], hidden: [:]).primary?.key, "launch:L2")
        // The same answer in any order.
        let a = MajalLiveCards.arbitrate(server: order, held: [launchLive, soon], hidden: [:]).primary?.key
        let b = MajalLiveCards.arbitrate(server: order, held: [soon, launchLive], hidden: [:]).primary?.key
        XCTAssertEqual(a, b)
    }

    func testTheServersCardsAnswerDecodes() throws {
        let json = #"{"card":{"key":"gates","kind":"gates","eventKey":"gates:col_1","state":{"kind":"gates","phase":"gates","title":"","sold":0,"cap":7,"count":5,"alerts":0,"others":1}}}"#
        let reply = try JSONDecoder().decode(MajalLiveCardsReply.self, from: Data(json.utf8))
        XCTAssertEqual(reply.card?.state.count, 5); XCTAssertEqual(reply.card?.state.cap, 7); XCTAssertEqual(reply.card?.state.others, 1)
        XCTAssertNil(try JSONDecoder().decode(MajalLiveCardsReply.self, from: Data(#"{"card":null}"#.utf8)).card)
        // An older push (Phase 1) has none of the new fields and still decodes.
        let old = try JSONDecoder().decode(MajalLiveState.self, from: Data(#"{"kind":"launch","phase":"live","title":"x","sold":1,"cap":2,"count":0,"alerts":0}"#.utf8))
        XCTAssertNil(old.others); XCTAssertNil(old.step)
    }

    func testEachCardSaysItsOneThing() {
        let s = { (st: MajalLiveState, en: Bool) in MajalLiveCards.summary(st, now: self.now, english: en) }
        XCTAssertEqual(s(state("order", "received"), false).hero, "قيد التجهيز")
        XCTAssertEqual(s(state("order", "delivered"), false).hero, "تم التسليم")
        XCTAssertEqual(s(state("order", "delivered"), false).compactGlyph, "checkmark")
        XCTAssertEqual(s(state("decide", "queue", count: 4, since: -3 * 3600), false).hero, "4")
        XCTAssertEqual(s(state("decide", "clear"), false).hero, "لا شيء ينتظرك")
        XCTAssertEqual(s(state("gates", "gates", count: 5, cap: 7), false).hero, "5/7")
        XCTAssertEqual(s(state("gates", "ready", count: 7, cap: 7), false).hero, "جاهز للإطلاق")
        XCTAssertEqual(s(state("mine", "live", cap: 40, sold: 12), false).hero, "28")
        XCTAssertEqual(s(state("mine", "soldout", cap: 40, sold: 40), false).hero, "نفدت الكمية")
        XCTAssertEqual(s(state("review", "pending", step: 1, steps: 3), false).hero, "قيد المراجعة")
        XCTAssertEqual(s(state("verify", "pending", step: 1, steps: 3), false).hero, "قيد التحقق")
        XCTAssertEqual(s(state("review", "returned", step: 2, steps: 3), false).hero, "أُعيد بملاحظات")
        XCTAssertEqual(s(state("verify", "verified", step: 2, steps: 3), false).compactGlyph, "checkmark")
        let wait = s(state("waitlist", "waiting", count: 12, opens: 90 * 60), false)
        XCTAssertEqual(wait.title, "يفتح بعد"); XCTAssertEqual(wait.footnote, "12 ينتظرون"); XCTAssertTrue(wait.hero.contains("1"))
        XCTAssertEqual(s(state("decide", "queue", count: 2, others: 2), false).chip, "و2 غيرها")
        XCTAssertEqual(s(state("decide", "queue", count: 2, others: 2), true).chip, "+2 more")
        // English reads English.
        XCTAssertEqual(s(state("order", "received"), true).hero, "Being prepared")
        // Never «0:00», never a frozen 0%: a waitlist that already opened shows «past due» words, not a clock at zero.
        XCTAssertFalse(s(state("waitlist", "waiting", count: 1, opens: -5), false).hero.contains("0:00"))
    }

    /// The privacy review, pinned: every string a phase 7 card can put on the Lock Screen, in both languages.
    func testEveryLockScreenStringIsAStatusACountOrATime() {
        let all = MajalLiveCards.everyLockScreenString(now: now)
        XCTAssertEqual(all, MajalLiveCardsTests.pinnedStrings, "a new string on the Lock Screen needs a privacy review: update the list and say why in the PR")
        let forbidden = ["@", "+965", "KWD", "د.ك", "فلس", "$", "http", "order:", "lch_", "prod_", "org_", "usr_"]
        for text in all { for bad in forbidden { XCTAssertFalse(text.contains(bad), "\(text) has \(bad)") } }
        for text in all { XCTAssertLessThanOrEqual(text.count, 40, text) }
    }

    func testAStaleCardIsMarkedOldAndTheWordsAreWholePhrases() {
        let q = state("decide", "queue", count: 3, since: -3600)
        XCTAssertFalse(MajalLiveCards.summary(q, now: now).isOld)
        XCTAssertTrue(MajalLiveCards.summary(q, now: now, stale: true).isOld)
        for kind in ["review", "verify"] {
            let m = MajalLiveCards.summary(state(kind, "pending", step: 1, steps: 3), now: now)
            XCTAssertEqual(m.title, "الحالة الآن")
            XCTAssertNotEqual(m.title, "عند")
        }
        // a waiting list whose time has come never says «past due» and never shows 0:00
        let past = MajalLiveCards.summary(state("waitlist", "waiting", count: 4, opens: -5), now: now)
        XCTAssertEqual(past.hero, "حان الموعد")
        XCTAssertFalse(past.hero.contains("0:00"))
    }

    func testTheCompactIslandHasNoWords() {
        for st in [state("order", "received"), state("decide", "queue", count: 4, since: -60), state("gates", "gates", count: 5, cap: 7), state("mine", "live", cap: 40, sold: 12),
                   state("review", "pending", step: 1, steps: 3), state("waitlist", "waiting", count: 3, opens: 1200)] {
            let m = MajalLiveCards.summary(st, now: now)
            XCTAssertLessThanOrEqual(m.compactValue.count, 6, m.compactValue)
            XCTAssertFalse(m.compactValue.contains(" "), m.compactValue)
        }
    }

    static let pinnedStrings: [String] = [
        "طلبك",
        "قيد التجهيز",
        "بانتظار التسليم",
        "تم التسليم",
        "بانتظارك",
        "4",
        "الأقدم منذ 3 س",
        "2",
        "الأقدم منذ 1 ي",
        "عاجل",
        "و2 غيرها",
        "لا شيء ينتظرك",
        "جاهزية الإطلاق",
        "5/7",
        "متبقي 2",
        "جاهز للإطلاق",
        "المتبقي من 40",
        "28",
        "إطلاقك مفتوح الآن",
        "إطلاقك",
        "البيع جارٍ",
        "نفدت الكمية",
        "الحالة الآن",
        "قيد المراجعة",
        "المحطة 2 من 3",
        "2/3",
        "تم الاعتماد",
        "القرار",
        "أُعيد بملاحظات",
        "المحطة 3 من 3",
        "قيد التحقق",
        "يفتح بعد",
        "1س 30د",
        "12 ينتظرون",
        "20:00",
        "3 ينتظرون",
        "قريب",
        "حان الموعد",
        "Your order",
        "Being prepared",
        "Waiting to be handed over",
        "Delivered",
        "Waiting for you",
        "Oldest 3 h",
        "Oldest 1 d",
        "Urgent",
        "+2 more",
        "All handled",
        "Launch readiness",
        "2 left",
        "Ready to launch",
        "Left of 40",
        "Your launch is open",
        "Your launch",
        "On sale",
        "Sold out",
        "Status now",
        "Under review",
        "Station 2 of 3",
        "Approved",
        "Decision",
        "Returned",
        "Station 3 of 3",
        "Opens in",
        "1h 30m",
        "12 waiting",
        "3 waiting",
        "Near",
        "It is time"
    ]
}

/// «شاشة القفل»: the switch is on until the person says otherwise, stays off across launches, and comes back on.
final class MajalLiveSwitchTests: XCTestCase {
    func testOffPersistsAndOnRestores() throws {
        let suite = "majal.live.test.switch"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite)); defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        XCTAssertTrue(MajalLiveSwitch.isOn(defaults))
        MajalLiveSwitch.set(false, defaults)
        XCTAssertFalse(MajalLiveSwitch.isOn(try XCTUnwrap(UserDefaults(suiteName: suite))))
        MajalLiveSwitch.set(true, defaults)
        XCTAssertTrue(MajalLiveSwitch.isOn(defaults))
    }
}
