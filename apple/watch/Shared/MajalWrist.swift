import Foundation

// MARK: - What Majal says on the wrist (the reading, both ends)
//
// The iPhone builds one `WatchSnapshot` (the shared kit's wire format) from readings the app already holds
// (`MajalWatchBuild` on the iPhone does the mapping):
//   • a consumer: when the launches of creators they follow open (times only, never a launch's name), how many of them are
//     open now, and the status of their own order as the server's order card says it («قيد التجهيز» / «تم التسليم»);
//   • a creator or a facility owner: how many decisions wait for them (the server's «decide» card), and for a creator how much
//     of their own launch's cap is sold, as a share (the «mine» card), never a number of units sold or any money;
//   • the operations, the chef and the support staff of a facility: how many paid orders wait to be handed over, and since when
//     the oldest has waited (the war room's own reading);
//   • a supervisor (an administrator): how many decisions wait in their queues (the widget's own count).
// Each launch opening is a `WatchItem` (`source` = "open"); everything else rides in `term` as `m1;r=c;d=2;h=4;...`.
// Foundation only, so the unit tests run it. Never on the wrist: a name, an amount, a recipe, a contract or an offer's terms,
// a launch's or product's title, an address, a phone, what is in an order.

/// Who the person is on the wrist. One letter on the wire.
enum MajalWristRole: String, CaseIterable, Equatable {
    /// A consumer (and anyone who is neither staff nor an administrator).
    case consumer = "c"
    /// A creator (صاحب الوصفة).
    case creator = "k"
    /// A facility's owner (مالك المنشأة).
    case owner = "o"
    /// A facility's operations, chef or support staff (التشغيل والشيف).
    case kitchen = "f"
    /// An administrator or super administrator (المشرف).
    case supervisor = "s"
    /// A facility's finance staff (المالية): nothing is sent yet, see `MajalWristFlags.settlementQueue`.
    case finance = "n"
    /// Any other facility staff (marketing): nothing on the wrist yet.
    case otherStaff = "x"

    /// The app's role names (the server's `role`), mapped once. Unknown or empty reads as a consumer.
    static func from(role: String?) -> MajalWristRole {
        switch role ?? "" {
        case "CREATOR": return .creator
        case "HOST_OWNER": return .owner
        case "HOST_OPERATIONS", "HOST_CHEF", "HOST_SUPPORT": return .kitchen
        case "HOST_FINANCE": return .finance
        case "ADMIN", "SUPER_ADMIN": return .supervisor
        case let r where r.hasPrefix("HOST_"): return .otherStaff
        default: return .consumer
        }
    }
}

/// Features that wait for the owner's decision or for a server change. Each is off; switching one on is a one-line change.
enum MajalWristFlags {
    /// «دفعات التسوية المنتظرة» for a supervisor or the finance staff. Off: the phone holds no such count (no endpoint is read
    /// for it), and settlement is a protected contract. Finance sees the plain «nothing for the wrist» card.
    static let settlementQueue = false
}

/// The status of a consumer's own order, as the server's order card says it.
enum MajalWristOrder: Int, Equatable {
    case none = 0
    /// «قيد التجهيز»: paid, not handed over yet.
    case preparing = 1
    /// «تم التسليم».
    case handedOver = 2
}

struct MajalWristFacts: Equatable {
    var role: MajalWristRole = .consumer
    /// Decisions waiting for this person (creator, owner: the «decide» card; supervisor: the queues). Nil: not known now.
    var decisions: Int?
    /// Paid orders waiting to be handed over (kitchen, owner). Nil: not known now.
    var handover: Int?
    /// When the oldest of those was paid (seconds since 1970, whole). Nil: not known.
    var oldestSince: Date?
    /// A creator's own launch: the share of its cap sold, 0...100. Nil: no capped launch of theirs is selling.
    var soldPercent: Int?
    /// A consumer's followed launches that are open now.
    var openNow = 0
    /// A consumer's own order.
    var order: MajalWristOrder = .none

    static let tag = "m1"

    private static func clamp(_ n: Int, _ hi: Int) -> Int { min(max(n, 0), hi) }

    var term: String {
        var parts = [Self.tag, "r=\(role.rawValue)"]
        if let d = decisions { parts.append("d=\(Self.clamp(d, 999))") }
        if let h = handover { parts.append("h=\(Self.clamp(h, 999))") }
        if let t = oldestSince { parts.append("t=\(Int(t.timeIntervalSince1970))") }
        if let p = soldPercent { parts.append("p=\(Self.clamp(p, 100))") }
        if openNow > 0 { parts.append("l=\(Self.clamp(openNow, 99))") }
        if order != .none { parts.append("o=\(order.rawValue)") }
        return parts.joined(separator: ";")
    }

    init(role: MajalWristRole = .consumer, decisions: Int? = nil, handover: Int? = nil, oldestSince: Date? = nil,
         soldPercent: Int? = nil, openNow: Int = 0, order: MajalWristOrder = .none) {
        self.role = role; self.decisions = decisions; self.handover = handover; self.oldestSince = oldestSince
        self.soldPercent = soldPercent; self.openNow = openNow; self.order = order
    }

    /// Anything that is not this version's term reads as «no facts», never as a guess.
    init?(term: String) {
        let parts = term.split(separator: ";").map(String.init)
        guard parts.first == Self.tag else { return nil }
        var f = MajalWristFacts()
        for p in parts.dropFirst() {
            let kv = p.split(separator: "=", maxSplits: 1).map(String.init)
            guard kv.count == 2 else { continue }
            if kv[0] == "r" { f.role = MajalWristRole(rawValue: kv[1]) ?? .consumer; continue }
            guard let n = Int(kv[1]) else { continue }
            switch kv[0] {
            case "d": f.decisions = Self.clamp(n, 999)
            case "h": f.handover = Self.clamp(n, 999)
            case "t": f.oldestSince = n > 0 ? Date(timeIntervalSince1970: TimeInterval(n)) : nil
            case "p": f.soldPercent = Self.clamp(n, 100)
            case "l": f.openNow = Self.clamp(n, 99)
            case "o": f.order = MajalWristOrder(rawValue: n) ?? .none
            default: break
            }
        }
        self = f
    }
}

// MARK: - The iPhone side

enum MajalWristBuilder {
    static let openSource = "open"
    /// How long an opening stays an item after its moment (the face says «مفتوح الآن» for this long, then forgets it).
    static let openWindow: TimeInterval = 60 * 60
    /// At most this many openings cross (the nearest first).
    static let maxOpenings = 6

    /// A signed-in reading. `openings` are the times followed launches open (a consumer only; empty for everyone else).
    static func snapshot(facts: MajalWristFacts, openings: [Date], readAt: Date, now: Date, zone: TimeZone) -> WatchSnapshot {
        let times = facts.role == .consumer ? Array(Set(openings.filter { $0.addingTimeInterval(openWindow) > now }).sorted().prefix(maxOpenings)) : []
        let items = times.map { t in
            WatchItem(id: "open-\(Int(t.timeIntervalSince1970))", source: openSource, title: "", code: "", place: "",
                      start: t, end: t.addingTimeInterval(openWindow))
        }
        return .make(readAt: readAt, sentAt: now, zone: zone, term: facts.term, weekend: false, all: items, badge: nil)
    }
}

// MARK: - The wrist side

enum MajalFace: Equatable {
    /// A consumer: a followed launch opens at this moment (a countdown).
    case opensAt(Date)
    /// A consumer: a followed launch opened (or several are open now).
    case openNow(Int)
    /// A consumer: their order.
    case order(MajalWristOrder)
    /// Creator, owner, supervisor: decisions waiting.
    case decisions(Int)
    /// Kitchen, owner: paid orders waiting to be handed over, with the oldest's time.
    case handover(Int, since: Date?)
    /// A creator: the share of their launch's cap sold.
    case sold(Int)
    /// Nothing waits for this person now.
    case clear(MajalWristRole)
    /// The kit's states: waiting for the first reading, signed out, an old reading.
    case state(WatchDay)
}

enum MajalWrist {
    /// A countdown is shown from this far ahead; a later opening is a quieter line.
    static let countdownWindow: TimeInterval = 24 * 3600
    /// A reading older than this is too old to count down from (the kit's `counterTrustFor`, twelve hours; a literal here because
    /// the iPhone target compiles this file without the kit's freshness file).
    static let trustFor: TimeInterval = 12 * 3600

    static func facts(of s: WatchSnapshot?) -> MajalWristFacts {
        s.flatMap { MajalWristFacts(term: $0.term) } ?? MajalWristFacts()
    }

    static func openings(of s: WatchSnapshot) -> [WatchItem] {
        s.items.filter { $0.source == MajalWristBuilder.openSource }.sorted { ($0.start, $0.id) < ($1.start, $1.id) }
    }

    static func isTrusted(_ s: WatchSnapshot, at now: Date) -> Bool {
        max(now.timeIntervalSince(s.readAt), 0) <= trustFor
    }

    /// The next opening still ahead, and how many openings are in their first hour.
    static func launches(_ s: WatchSnapshot, at now: Date) -> (next: Date?, justOpened: Int) {
        let list = openings(of: s)
        return (list.first { $0.start > now }?.start, list.filter { $0.start <= now && now < $0.end }.count)
    }

    /// The one thing the face shows for this person now.
    static func face(_ s: WatchSnapshot?, at now: Date) -> MajalFace {
        guard let s else { return .state(.waiting) }
        if s.status == .signedOut { return .state(.signedOut) }
        let f = facts(of: s)
        // A launch's moment is a time, valid after the day it was read on; only a reading too old to trust stops the count.
        if f.role == .consumer, isTrusted(s, at: now) {
            let l = launches(s, at: now)
            if let next = l.next, next.timeIntervalSince(now) <= countdownWindow { return .opensAt(next) }
            if l.justOpened > 0 { return .openNow(l.justOpened) }
        }
        // Counts belong to the day they were read on: an older one is not shown as today's.
        guard s.isCurrent(at: now) else { return .state(.stale(s.readAt)) }
        switch f.role {
        case .consumer:
            if f.order != .none { return .order(f.order) }
            if f.openNow > 0 { return .openNow(f.openNow) }
            if let next = launches(s, at: now).next, isTrusted(s, at: now) { return .opensAt(next) }
        case .creator:
            if let d = f.decisions, d > 0 { return .decisions(d) }
            if let p = f.soldPercent { return .sold(p) }
        case .owner:
            if let d = f.decisions, d > 0 { return .decisions(d) }
            if let h = f.handover, h > 0 { return .handover(h, since: f.oldestSince) }
        case .kitchen:
            if let h = f.handover, h > 0 { return .handover(h, since: f.oldestSince) }
        case .supervisor:
            if let d = f.decisions, d > 0 { return .decisions(d) }
        case .finance, .otherStaff:
            break
        }
        return .clear(f.role)
    }

    /// The one screen's second line, under the hero: what else this role waits for (a creator's launch under their decisions,
    /// an owner's orders to hand over under theirs). Never more than one; nothing for a stale or empty reading.
    static func extra(_ s: WatchSnapshot?, at now: Date) -> MajalFace? {
        guard let s, s.status == .signedIn, s.isCurrent(at: now) else { return nil }
        let f = facts(of: s)
        switch (f.role, face(s, at: now)) {
        case (.creator, .decisions): return f.soldPercent.map { .sold($0) }
        case (.owner, .decisions): return f.handover.flatMap { $0 > 0 ? .handover($0, since: f.oldestSince) : nil }
        default: return nil
        }
    }

    /// The screen name «افتح على الآيفون» hands over for a face (a word, never a record). Nil: no button.
    static func route(for face: MajalFace, role: MajalWristRole) -> String? {
        switch face {
        case .opensAt, .openNow, .order: return "market"
        case .handover: return "fulfil"
        case .sold: return "creator"
        case .decisions:
            switch role {
            case .creator: return "creator"
            case .owner: return "host"
            case .supervisor: return "approvals"
            default: return nil
            }
        case .clear(let r):
            switch r {
            case .consumer: return "market"
            case .kitchen: return "fulfil"
            case .supervisor: return "approvals"
            case .creator: return "creator"
            case .owner, .finance, .otherStaff: return "host"
            }
        case .state: return nil
        }
    }

    /// When what the faces say changes: each opening, an hour before it, its window's end, the heat steps of the oldest order,
    /// and midnight (a count of yesterday is not today's).
    static func timelineDates(_ s: WatchSnapshot?, from now: Date, limit: Int = 60) -> [Date] {
        guard let s else { return [now] }
        var dates: Set<Date> = [s.nextDay(after: now), s.readAt.addingTimeInterval(trustFor)]
        for i in openings(of: s) {
            dates.formUnion([i.start, i.end, i.start.addingTimeInterval(-3600), i.start.addingTimeInterval(-countdownWindow)])
        }
        if let since = facts(of: s).oldestSince { dates.formUnion([since.addingTimeInterval(15 * 60), since.addingTimeInterval(60 * 60)]) }
        return [now] + dates.filter { $0 > now }.sorted().prefix(max(limit - 1, 0))
    }

    /// How much the Smart Stack wants the card: high as a followed launch nears and while it opens, steady while orders wait to be
    /// handed over, low for decisions, nothing when nothing waits.
    static func relevance(_ s: WatchSnapshot?, at now: Date) -> Float {
        switch face(s, at: now) {
        case .opensAt(let t):
            let lead = t.timeIntervalSince(now)
            return lead <= 15 * 60 ? 1 : (lead <= 45 * 60 ? 0.8 : 0.3)
        case .openNow: return 0.7
        case .handover(let n, _): return n > 0 ? 0.6 : 0
        case .order(let o): return o == .preparing ? 0.4 : 0.1
        case .decisions: return 0.4
        case .sold: return 0.2
        case .clear, .state: return 0
        }
    }

    /// The spans the Smart Stack should consider: 45 minutes before each opening until its window ends.
    static func relevantSpans(_ s: WatchSnapshot?, from now: Date) -> [DateInterval] {
        guard let s, s.status == .signedIn, facts(of: s).role == .consumer else { return [] }
        return openings(of: s).filter { $0.end > now }.map { DateInterval(start: max($0.start.addingTimeInterval(-45 * 60), now), end: $0.end) }
    }
}
