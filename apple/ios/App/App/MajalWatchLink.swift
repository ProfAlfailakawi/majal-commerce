import Foundation

// MARK: - The Apple Watch: what the iPhone tells it
//
// What crosses (a `WatchSnapshot`, built by `MajalWristBuilder` from `MajalWatchBuild`): the person's role on the wrist, and per
// role the few counts, shares and times their own readings already hold (see MajalWatchBuild.swift). Never: an account, a cookie,
// a token, a name, a phone, an address, an amount, a launch's or product's title, what is in an order, a recipe, an offer's or a
// contract's terms. How it crosses is the kit's `WatchKitPhoneLink` (application context, complication transfer, answer to the
// watch's request). The watch makes no network calls and holds no sign-in. See apple/watch/README.md.

@MainActor
final class MajalWatchLink {
    static let shared = MajalWatchLink()
    static let handoffType = "com.dralfailakawi.majal.watch.open"

    private static let forgottenKey = "majal.watch.forgotten"
    private static let readingKey = "majal.watch.reading"

    private init() {
        WatchKitPhoneLink.shared.source = { [unowned self] now in self.snapshot(at: now) }
    }

    /// At launch, before anything else: the app may have been started in the background only to answer the watch.
    func activate() { WatchKitPhoneLink.shared.activate() }

    // MARK: What the app tells it (each from a reading the app already made)

    private func update(_ change: (inout MajalWatchReading) -> Void) {
        guard let account = MajalNative.shared.account else { return }
        var r = load(account: account) ?? MajalWatchReading(account: account)
        change(&r)
        if let data = try? JSONEncoder().encode(r) { UserDefaults.standard.set(data, forKey: Self.readingKey) }
        UserDefaults.standard.removeObject(forKey: Self.forgottenKey)
        WatchKitPhoneLink.shared.schedulePush()
    }

    /// The market and the follows were read from the network: when followed launches open, and how many are open now. Times only.
    func marketRead(items: [MMarketItem], follows: Set<String>) {
        let o = MajalWatchBuild.openings(items: items, follows: follows)
        update { $0.openings = o.times; $0.openNow = o.openNow; $0.marketAt = Date() }
    }

    /// The server named this person's one card (or none).
    func cardsRead(_ reply: MajalLiveCardsReply) {
        let c = MajalWatchBuild.cards(reply)
        update { $0.decisions = c.decisions; $0.soldPercent = c.soldPercent; $0.order = c.order.rawValue; $0.cardsAt = Date() }
    }

    /// The war room was read from the network: paid orders waiting to be handed over, and the oldest's time.
    func roomRead(_ room: MWarRoom) {
        update { $0.handover = room.paidAwaiting; $0.oldestSince = room.oldestPaidAwaiting; $0.roomAt = Date() }
    }

    /// The widget's reading changed (an administrator's queues).
    func briefingChanged() { WatchKitPhoneLink.shared.schedulePush() }

    /// Signed out, or another account or role: nothing of the last person stays on the watch either.
    func signedOut() {
        UserDefaults.standard.set(true, forKey: Self.forgottenKey)
        UserDefaults.standard.removeObject(forKey: Self.readingKey)
        WatchKitPhoneLink.shared.schedulePush()
    }

    // MARK: Building the snapshot

    private func load(account: String) -> MajalWatchReading? {
        UserDefaults.standard.data(forKey: Self.readingKey)
            .flatMap { try? JSONDecoder().decode(MajalWatchReading.self, from: $0) }
            .flatMap { $0.account == account ? $0 : nil }
    }

    func snapshot(at now: Date) -> WatchSnapshot? {
        let forgotten = UserDefaults.standard.bool(forKey: Self.forgottenKey)
        let native = MajalNative.shared
        guard let account = native.account, !native.demo else {
            return WatchSnapshot.outgoing(reading: nil, forgotten: forgotten, at: now, zone: .current)
        }
        let role = native.role
        let reading = load(account: account)
        let briefing = MajalShared.readBriefing().flatMap { $0.account == account && $0.role == (role ?? "") ? $0 : nil }
        let admin = MRole.isAdmin(role) ? briefing.map { $0.primary + $0.secondary } : nil
        let facts = MajalWatchBuild.facts(role: role, reading: reading, adminDecisions: admin, now: now)
        let readAt = MajalWatchBuild.readAt(role: role, reading: reading, briefingAt: briefing?.updatedAt, now: now)
        let snap = MajalWristBuilder.snapshot(facts: facts, openings: MajalWatchBuild.openingTimes(role: role, reading: reading, now: now),
                                              readAt: readAt, now: now, zone: .current)
        return WatchSnapshot.outgoing(reading: snap, forgotten: false, at: now, zone: .current)
    }

    // MARK: «افتح على الآيفون»

    /// The watch's screen names and the section each opens. A record never travels, only one of these words.
    static let routes: [String: String] = [
        "market": MajalDestination.market,
        "fulfil": MajalDestination.warRoom,
        "approvals": MajalDestination.approvals,
        "creator": "CREATOR",
        "host": "HOST",
    ]

    /// The watch's handoff: a screen name, never a record. Anything else is ignored (the link checks the person may open it).
    static func open(activity: NSUserActivity) -> Bool {
        guard activity.activityType == handoffType else { return false }
        let route = (activity.userInfo?["route"] as? String) ?? ""
        if let id = routes[route] { _ = MajalCompanion.shared.handle(url: MajalLink.url(id)) }
        return true
    }
}
