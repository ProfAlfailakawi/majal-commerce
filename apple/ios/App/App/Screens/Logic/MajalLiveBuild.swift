import Foundation

// The app builds the Live Activity's reading from what the market and the war room screens already loaded.
// Pure Foundation: the unit tests in apple/NativeTests run this very file.
enum MajalLiveBuild {
    /// A launch opening within this window is worth a countdown on the Lock Screen.
    static let soonWindow: TimeInterval = 3 * 3600
    /// An uncapped launch counts as an event only for this long after it opened.
    static let freshWindow: TimeInterval = 6 * 3600

    struct Plan: Equatable {
        var identity: MajalLiveIdentity
        var state: MajalLiveState
    }

    /// A consumer: a launch by a creator they FOLLOW that is about to open or is open and still in stock.
    /// Nothing for a host or an administrator, for a permanent menu, or when nobody is followed.
    static func launch(items: [MMarketItem], follows: Set<String>, role: String?, now: Date = Date()) -> Plan? {
        guard !MRole.isHost(role), !MRole.isAdmin(role), !follows.isEmpty else { return nil }
        let mine = items.filter { follows.contains($0.creatorId) && $0.launchType != "PERMANENT_MENU" && $0.status == "LIVE" && !$0.title.isEmpty }
        let open = mine.filter { item in
            guard !item.isUpcoming(now: now) else { return false }
            if item.isCapped { return (item.remaining ?? 0) > 0 }
            guard let started = item.startDate else { return false }
            return now.timeIntervalSince(started) <= freshWindow
        }
        // The one nearest to selling out leads; an uncapped one comes after the capped ones.
        if let pick = open.min(by: { ($0.remaining ?? Int.max) < ($1.remaining ?? Int.max) }) {
            return Plan(identity: identity(pick), state: state(pick, phase: "live"))
        }
        let soon = mine.filter { $0.isUpcoming(now: now) && ($0.startDate ?? .distantFuture).timeIntervalSince(now) <= soonWindow }
            .sorted { ($0.startDate ?? .distantFuture) < ($1.startDate ?? .distantFuture) }
        if let pick = soon.first { return Plan(identity: identity(pick), state: state(pick, phase: "soon")) }
        return nil
    }

    /// The last word on a followed launch that sold out (the activity says so for a few minutes, then goes).
    static func launchFinal(key: String, items: [MMarketItem], now: Date = Date()) -> MajalLiveState? {
        guard let item = items.first(where: { identity($0).key == key }), item.isCapped, (item.remaining ?? 1) == 0 else { return nil }
        return state(item, phase: "soldout")
    }

    /// A host's staff: paid orders still to hand over. Nothing for anyone else, or when the queue is empty.
    static func fulfil(room: MWarRoom, role: String?) -> Plan? {
        guard MRole.isHost(role), room.paidAwaiting > 0 else { return nil }
        return Plan(identity: MajalLiveIdentity(key: "fulfil", kind: "fulfil"),
                    state: MajalLiveState(kind: "fulfil", phase: "queue", title: "", opensAt: nil, sold: 0, cap: 0,
                                          count: room.paidAwaiting, alerts: room.alerts.count))
    }

    /// The queue reached zero: say so for a few minutes.
    static func fulfilFinal(room: MWarRoom, role: String?) -> MajalLiveState? {
        guard MRole.isHost(role), room.paidAwaiting == 0 else { return nil }
        return MajalLiveState(kind: "fulfil", phase: "clear", title: "", opensAt: nil, sold: 0, cap: 0, count: 0, alerts: room.alerts.count)
    }

    private static func identity(_ i: MMarketItem) -> MajalLiveIdentity { MajalLiveIdentity(key: "launch:" + i.id, kind: "launch") }

    private static func state(_ i: MMarketItem, phase: String) -> MajalLiveState {
        MajalLiveState(kind: "launch", phase: phase, title: i.title, opensAt: phase == "soon" ? i.startDate : nil,
                       sold: i.isCapped ? i.unitsSold : 0, cap: i.isCapped ? (i.quantityCap ?? 0) : 0, count: 0, alerts: 0)
    }
}
