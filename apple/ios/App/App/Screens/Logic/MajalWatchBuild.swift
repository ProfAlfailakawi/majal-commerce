import Foundation

// MARK: - What the iPhone hands the Apple Watch, built from readings the app already holds
//
// Pure Foundation (the unit tests in apple/NativeTests run this very file). Three readers feed it, all of them already run
// by the app for the widget and the Lock Screen card; nothing new is asked of the server:
//   • the market (`GET /api/v1/domain/snapshot` + `/commerce/follows`): WHEN the launches of followed creators open. Never a
//     title, a creator, a price or a recipe;
//   • the server's one card (`GET /api/v1/live-activity/cards`): a «decide» count, a «mine» share of the cap, an «order» status.
//     It names one card at a time, so the wrist knows only what that card says (a kind not named now is «not known», never a guess);
//   • the war room (`/commerce/host/...`): how many paid orders wait to be handed over and since when the oldest has waited;
//   • an administrator's widget reading (`MajalBriefing`): how many decisions wait in the queues.
// Never: a name, a phone, an address, an amount, what is in an order, a launch's title, an offer's or a contract's terms.

/// What the phone keeps for the watch, per person. Each part carries the time it was read; an old part is dropped, not shown.
struct MajalWatchReading: Codable, Equatable {
    var account: String
    var openings: [Date] = []
    var openNow = 0
    var marketAt: Date?
    var decisions: Int?
    var soldPercent: Int?
    var order: Int = 0
    var cardsAt: Date?
    var handover: Int?
    var oldestSince: Date?
    var roomAt: Date?

    init(account: String) { self.account = account }
}

enum MajalWatchBuild {
    /// A part read longer ago than this is not sent: the wrist says «آخر تحديث» or nothing rather than an old count.
    static let keepFor: TimeInterval = 12 * 3600
    /// Openings further ahead than this do not cross.
    static let lookAhead: TimeInterval = 7 * 24 * 3600

    /// Followed launches: when each still-coming one opens, and how many are open now (still in stock, or uncapped and fresh).
    /// The same rules as the Lock Screen card (`MajalLiveBuild.launch`), times only.
    static func openings(items: [MMarketItem], follows: Set<String>, now: Date = Date()) -> (times: [Date], openNow: Int) {
        guard !follows.isEmpty else { return ([], 0) }
        let mine = items.filter { follows.contains($0.creatorId) && $0.launchType != "PERMANENT_MENU" && $0.status == "LIVE" }
        let times = mine.compactMap { i -> Date? in
            guard let t = i.startDate, t > now, t.timeIntervalSince(now) <= lookAhead else { return nil }
            return t
        }
        let open = mine.filter { i in
            guard !i.isUpcoming(now: now) else { return false }
            if i.isCapped { return (i.remaining ?? 0) > 0 }
            guard let started = i.startDate else { return false }
            return now.timeIntervalSince(started) <= MajalLiveBuild.freshWindow
        }.count
        return (Array(Set(times)).sorted().prefix(MajalWristBuilder.maxOpenings).map { $0 }, open)
    }

    /// The server's one card: what it says, and nothing about the kinds it does not name. No card at all means nothing waits.
    static func cards(_ reply: MajalLiveCardsReply) -> (decisions: Int?, soldPercent: Int?, order: MajalWristOrder) {
        guard let card = reply.card else { return (0, nil, .none) }
        let s = card.state
        switch card.kind {
        case "decide": return (s.phase == "clear" ? 0 : max(s.count, 0), nil, .none)
        case "mine":
            if s.phase == "soldout" { return (nil, 100, .none) }
            return (nil, s.cap > 0 ? Int((s.soldShare * 100).rounded()) : nil, .none)
        case "order": return (nil, nil, s.phase == "delivered" ? .handedOver : .preparing)
        default: return (nil, nil, .none)
        }
    }

    private static func fresh(_ at: Date?, _ now: Date) -> Bool {
        guard let at else { return false }
        return now.timeIntervalSince(at) <= keepFor && at <= now.addingTimeInterval(60)
    }

    /// The facts for this person and role. `adminDecisions` is the administrator's widget count (nil for anyone else).
    static func facts(role: String?, reading r: MajalWatchReading?, adminDecisions: Int?, now: Date = Date()) -> MajalWristFacts {
        let who = MajalWristRole.from(role: role)
        var f = MajalWristFacts(role: who)
        let cardsFresh = fresh(r?.cardsAt, now)
        let roomFresh = fresh(r?.roomAt, now)
        let marketFresh = fresh(r?.marketAt, now)
        switch who {
        case .consumer:
            if marketFresh { f.openNow = r?.openNow ?? 0 }
            if cardsFresh { f.order = MajalWristOrder(rawValue: r?.order ?? 0) ?? .none }
        case .creator:
            if cardsFresh { f.decisions = r?.decisions; f.soldPercent = r?.soldPercent }
        case .owner:
            if cardsFresh { f.decisions = r?.decisions }
            if roomFresh { f.handover = r?.handover; f.oldestSince = r?.oldestSince }
        case .kitchen:
            if roomFresh { f.handover = r?.handover; f.oldestSince = r?.oldestSince }
        case .supervisor:
            f.decisions = adminDecisions
        case .finance, .otherStaff:
            break
        }
        return f
    }

    /// The openings that cross (a consumer's, from a market reading young enough to trust).
    static func openingTimes(role: String?, reading r: MajalWatchReading?, now: Date = Date()) -> [Date] {
        guard MajalWristRole.from(role: role) == .consumer, let r, fresh(r.marketAt, now) else { return [] }
        return r.openings
    }

    /// When this reading was last refreshed from what the person's role uses (the wrist's «آخر تحديث»).
    static func readAt(role: String?, reading r: MajalWatchReading?, briefingAt: Date?, now: Date = Date()) -> Date {
        let times: [Date?]
        switch MajalWristRole.from(role: role) {
        case .consumer: times = [r?.marketAt, r?.cardsAt]
        case .creator: times = [r?.cardsAt]
        case .owner: times = [r?.cardsAt, r?.roomAt]
        case .kitchen: times = [r?.roomAt]
        case .supervisor: times = [briefingAt]
        case .finance, .otherStaff: times = [briefingAt, r?.roomAt]
        }
        return min(times.compactMap { $0 }.max() ?? now, now)
    }
}
