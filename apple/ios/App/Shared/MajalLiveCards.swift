import Foundation

// MARK: - Phase 7 cards: what a person WAITS for, drawn with the shared patterns (apple/LiveActivityKit)
//
// Pure Foundation + the kit's pure files (LiveKitPatterns, LiveKitCalm), so apple/NativeTests runs this very file.
// The words and the pattern of every card are decided here; the widget only draws a `LivePatternSummary`.
//
// What may reach the Lock Screen: a status word, a count, a time. Never a name, an address, an amount, the title of a person's own
// product, or what is in an order, an offer or a contract. Anything payment-adjacent is a read-only status («قيد التجهيز»,
// «تم التسليم»): no button, no link, no amount, and no settlement or loyalty card exists at all.

enum MajalLiveCards {
    /// The kinds this file draws. `launch` and `fulfil` (Phase 1) keep their own widget.
    static let newKinds: Set<String> = ["order", "decide", "gates", "mine", "review", "verify", "waitlist"]
    /// The static labels the kit's metrics may count (a kind is never an id).
    static let metricKinds: [String] = ["launch", "fulfil"] + newKinds.sorted()

    static func isNew(_ kind: String) -> Bool { newKinds.contains(kind) }

    /// The kind of a card key: «launch:<id>», «order:<id>», «mine:<id>», or one of the fixed words.
    static func kind(ofKey key: String) -> String {
        if let colon = key.firstIndex(of: ":") {
            let head = String(key[..<colon])
            if head == "launch" || head == "order" || head == "mine" { return head }
            return "fulfil"
        }
        return (newKinds.contains(key) || key == "fulfil") ? key : "fulfil"
    }

    // MARK: The written order (the server holds the same table: server/live-activity-cards.ts RANK; majal-live-contract.json pins both)

    static let rank: [String: Int] = [
        "launchSoon": 10, "mineSoon": 12, "waitlist": 14, "fulfil": 18, "decide": 20, "gates": 22, "review": 30, "verify": 32,
        "order": 34, "launch": 36, "mine": 38, "final": 90
    ]

    /// Where a state sits in the calm charter's order: what ends soonest, what needs the person, what they only follow.
    static func classify(_ s: MajalLiveState) -> (priority: LivePriorityClass, rank: Int, endsAt: Date?) {
        switch s.kind {
        case "launch": return s.phase == "soon" ? (.endsSoonest, rank["launchSoon"]!, s.opensAt) : (.followOnly, rank["launch"]!, nil)
        case "waitlist": return (.endsSoonest, rank["waitlist"]!, s.opensAt)
        case "fulfil": return (.needsYou, rank["fulfil"]!, nil)
        case "decide": return (.needsYou, rank["decide"]!, nil)
        case "gates": return (.needsYou, rank["gates"]!, nil)
        case "review": return (.followOnly, rank["review"]!, nil)
        case "verify": return (.followOnly, rank["verify"]!, nil)
        case "mine": return (.followOnly, rank["mine"]!, nil)
        default: return (.followOnly, rank["order"]!, nil)
        }
    }

    static func candidate(key: String, state: MajalLiveState, eventKey: String? = nil) -> LiveCandidate {
        let c = classify(state)
        return LiveCandidate(key: key, kind: state.kind, priority: c.priority, endsAt: c.endsAt, rank: c.rank, tiebreak: key, eventKey: eventKey)
    }

    /// One card per person: the server's pick (`/live-activity/cards`) against the Phase 1 cards this device already holds,
    /// by the kit's own engine. A moment the person hid (its event key is remembered) is not offered again until it is a new event.
    static func arbitrate(server: (key: String, eventKey: String, state: MajalLiveState)?, held: [(key: String, state: MajalLiveState)],
                          hidden: [String: String]) -> LivePick {
        var all: [LiveCandidate] = held.map { candidate(key: $0.key, state: $0.state) }
        if let server { all.append(candidate(key: server.key, state: server.state, eventKey: server.eventKey)) }
        return LivePriorityEngine.pick(all) { hidden[$0.kind] != $0.eventKey }
    }

    // MARK: Words and patterns

    /// The staff members, fixed for every card of a kind. Arabic first; the English is used when the person's language is English.
    private static func stations(_ kind: String, english: Bool) -> [String] {
        switch kind {
        case "verify": return english ? ["Sent", "Under review", "Decision"] : ["أُرسل", "قيد التحقق", "القرار"]
        default: return english ? ["Sent", "Under review", "Decision"] : ["أُرسل", "قيد المراجعة", "القرار"]
        }
    }

    /// Every card's reading as one summary of the kit: one hero, a title, a footnote, one compact value, a tone and a shape.
    static func summary(_ s: MajalLiveState, now: Date = Date(), english: Bool = false, stale: Bool = false) -> LivePatternSummary {
        // Do not present an old count, status or deadline as a current reading.
        if stale {
            var out = LivePatternSummary(pattern: .deadline, hero: english ? "Open to refresh" : "افتح للتحديث",
                                        title: nil, footnote: nil, compactValue: "", compactGlyph: "clock",
                                        tone: .muted, progress: LiveProgressData())
            out.isOld = true
            return out
        }
        var out = base(s, now: now, english: english)
        if let n = s.others, n > 0 {
            out.chip = LivePick(primary: nil, others: [LiveCandidate](repeating: LiveCandidate(key: "x", kind: s.kind, priority: .followOnly), count: n)).chip(english: english)
        }
        return out
    }

    private static func base(_ s: MajalLiveState, now: Date, english: Bool) -> LivePatternSummary {
        let w = LiveWords.pick
        switch s.kind {
        case "decide":
            if s.phase == "clear" || s.count == 0 {
                return LivePatternSummary(pattern: .queue, hero: w(english, "لا شيء ينتظرك", "All handled"), title: nil, footnote: nil, compactValue: "",
                                          compactGlyph: "checkmark", tone: .done, progress: LiveProgressData())
            }
            let queue = LiveQueue(count: s.count, oldestSince: s.since, policy: LiveHeatPolicy(warmAfter: 4 * 3600, hotAfter: 24 * 3600),
                                  staleDate: nil)
            return queue.summary(now: now, english: english)
        case "order":
            if s.phase == "delivered" {
                return LivePatternSummary(pattern: .approvalPath, hero: w(english, "تم التسليم", "Delivered"), title: w(english, "طلبك", "Your order"), footnote: nil,
                                          compactValue: "", compactGlyph: "checkmark", tone: .done, progress: LiveProgressData(steps: 2, step: 1))
            }
            return LivePatternSummary(pattern: .approvalPath, hero: w(english, "قيد التجهيز", "Being prepared"), title: w(english, "طلبك", "Your order"),
                                      footnote: w(english, "بانتظار التسليم", "Waiting to be handed over"),
                                      compactValue: "", compactGlyph: "bag.fill", tone: .calm, progress: LiveProgressData(steps: 2, step: 0))
        case "gates":
            let total = max(1, s.cap), done = min(max(0, s.count), total)
            if s.phase == "ready" || done >= total {
                return LivePatternSummary(pattern: .longJob, hero: w(english, "جاهز للإطلاق", "Ready to launch"), title: w(english, "جاهزية الإطلاق", "Launch readiness"),
                                          footnote: nil, compactValue: "", compactGlyph: "checkmark", tone: .done,
                                          progress: LiveProgressData(steps: total, step: total - 1))
            }
            return LivePatternSummary(pattern: .longJob, hero: "\(done)/\(total)", title: w(english, "جاهزية الإطلاق", "Launch readiness"),
                                      footnote: w(english, "متبقي \(total - done)", "\(total - done) left"), compactValue: "\(done)/\(total)", tone: .calm,
                                      progress: LiveProgressData(fraction: Double(done) / Double(total), steps: total, step: min(done, total - 1)))
        case "mine":
            if s.phase == "soldout" || (s.cap > 0 && s.sold >= s.cap) {
                return LivePatternSummary(pattern: .sharedCard, hero: w(english, "نفدت الكمية", "Sold out"), title: nil, footnote: nil, compactValue: "",
                                          compactGlyph: "flame.fill", tone: .done, progress: LiveProgressData(fraction: 0))
            }
            guard s.cap > 0 else {
                return LivePatternSummary(pattern: .sharedCard, hero: w(english, "البيع جارٍ", "On sale"), title: w(english, "إطلاقك", "Your launch"), footnote: nil,
                                          compactValue: "", compactGlyph: "bolt.fill", tone: .calm, progress: LiveProgressData(fraction: nil))
            }
            let left = max(0, s.cap - s.sold)
            return LivePatternSummary(pattern: .sharedCard, hero: "\(left)", title: w(english, "المتبقي من \(s.cap)", "Left of \(s.cap)"),
                                      footnote: w(english, "إطلاقك مفتوح الآن", "Your launch is open"), compactValue: "\(left)",
                                      tone: Double(left) / Double(s.cap) <= 0.2 ? .attention : .calm, progress: LiveProgressData(fraction: Double(left) / Double(s.cap)))
        case "review", "verify":
            let names = stations(s.kind, english: english)
            let outcome: LiveApprovalPath.Outcome = (s.phase == "approved" || s.phase == "verified") ? .approved : ((s.phase == "returned" || s.phase == "action") ? .returned : .inProgress)
            var path = LiveApprovalPath(stations: names, current: max(0, s.step ?? 1), outcome: outcome).summary(now: now, english: english)
            // The kit's «عند» / «At» reads as a dangling preposition above a station name: a full phrase instead.
            if outcome == .inProgress { path.title = w(english, "الحالة الآن", "Status now") }
            return path
        case "waitlist":
            var line = LiveDeadline(since: nil, target: s.opensAt, policy: LiveDeadlinePolicy(nearWithin: 30 * 60)).summary(now: now, english: english)
            line.title = w(english, "يفتح بعد", "Opens in")
            // The compact and minimal islands never show a static clock (it would sit frozen between pushes): an icon.
            if line.compactGlyph == nil { line.compactValue = ""; line.compactGlyph = "person.2.fill" }
            // Past the opening is not «past due» for a waiting list: the sale is simply open (and the card is ending).
            if let t = s.opensAt, t <= now { line.hero = w(english, "حان الموعد", "It is time"); line.title = nil }
            line.footnote = w(english, "\(s.count) ينتظرون", "\(s.count) waiting")
            return line
        default:
            return LivePatternSummary(pattern: .queue, hero: "—", title: nil, footnote: nil, compactValue: "—", tone: .muted, progress: LiveProgressData())
        }
    }

    /// Every Lock Screen string a phase 7 card can show, in both languages, for the privacy review and the test that guards it.
    static func everyLockScreenString(now: Date = Date(timeIntervalSince1970: 1_800_000_000)) -> [String] {
        func st(_ kind: String, _ phase: String, count: Int = 3, cap: Int = 0, sold: Int = 0, opens: TimeInterval? = nil, since: TimeInterval? = nil,
                step: Int? = nil, steps: Int? = nil, others: Int? = nil) -> MajalLiveState {
            MajalLiveState(kind: kind, phase: phase, title: "", opensAt: opens.map { now.addingTimeInterval($0) }, sold: sold, cap: cap, count: count, alerts: 0,
                           since: since.map { now.addingTimeInterval($0) }, others: others, step: step, steps: steps)
        }
        let states: [MajalLiveState] = [
            st("order", "received", since: -300), st("order", "delivered"),
            st("decide", "queue", count: 4, since: -3 * 3600), st("decide", "queue", count: 2, since: -30 * 3600, others: 2), st("decide", "clear", count: 0),
            st("gates", "gates", count: 5, cap: 7), st("gates", "ready", count: 7, cap: 7),
            st("mine", "live", cap: 40, sold: 12), st("mine", "live", cap: 40, sold: 36), st("mine", "live"), st("mine", "soldout", cap: 40, sold: 40),
            st("review", "pending", step: 1, steps: 3), st("review", "approved", step: 2, steps: 3), st("review", "returned", step: 2, steps: 3),
            st("verify", "pending", step: 1, steps: 3), st("verify", "verified", step: 2, steps: 3), st("verify", "action", step: 2, steps: 3),
            st("waitlist", "waiting", count: 12, opens: 90 * 60), st("waitlist", "waiting", count: 3, opens: 20 * 60), st("waitlist", "waiting", count: 3, opens: -5)
        ]
        var seen: [String] = []
        for english in [false, true] {
            for s in states {
                let m = summary(s, now: now, english: english)
                for text in [m.title, m.hero, m.footnote, m.compactValue, m.stateWord, m.chip] {
                    if let text, !text.isEmpty, !seen.contains(text) { seen.append(text) }
                }
            }
        }
        return seen
    }
}

/// The person's «شاشة القفل» switch (`LiveCalmSettings.allOff`, under `majal.live.calm.*`). Off means no card starts and the
/// server holds no start token for this phone. It belongs to the device, so signing out keeps it.
enum MajalLiveSwitch {
    static func isOn(_ defaults: UserDefaults) -> Bool {
        !LiveCalmStore(prefix: "majal.live", defaults: defaults).load("settings", default: LiveCalmSettings()).allOff
    }
    static func set(_ on: Bool, _ defaults: UserDefaults) {
        let store = LiveCalmStore(prefix: "majal.live", defaults: defaults)
        var settings = store.load("settings", default: LiveCalmSettings())
        settings.allOff = !on
        store.save(settings, "settings")
    }
    static var isOn: Bool { isOn(.standard) }
}

// MARK: - Phase 10: the one celebration and the season touch (apple/LiveActivityKit/BEAUTY.md)
//
// Only ONE ending of Majal celebrates (charter 4.4 «تم التوصيل»): a customer's own order that was handed over, as a read-only status.
// Never a launch, a decision, a review, a verification, a gate or a stock card, and never any payment, refund or dispute state (none of
// those has a card at all). Visual only: no sound and no speech. Nothing here knows an amount, a name or a payment.
//
// There is no per-person switch: a widget extension cannot read the app's settings without an App Group (none exists, and none is
// added). The two switches below are compile-time kill flags; turning one off is a one-line revert and ships with the next build.

enum MajalLiveBeauty {
    /// Kill flag: false and no card ever celebrates.
    static let celebrationEnabled = true
    /// Kill flag: false and no card ever carries a season symbol.
    static let seasonsEnabled = true

    /// Where the extension (and the app) remember which endings already played. The extension keeps its own copy: no App Groups.
    static var store: LiveCalmStore { LiveCalmStore(prefix: "majal.live") }

    /// The request a card passes to `liveCelebration`, or nil when it must stay still.
    /// Needs a delivered order card with a real `finalAt` from the server, data that is not old, and the app's key for the order.
    static func celebration(_ s: MajalLiveState, key: String, slot: String = "lock", stale: Bool = false, enabled: Bool = celebrationEnabled) -> LiveCelebrationRequest? {
        guard enabled, s.kind == "order", s.phase == "delivered", let finalAt = s.finalAt, !key.isEmpty else { return nil }
        return LiveCelebrationRequest(ending: .delivered, eventKey: key + ":delivered", finalAt: finalAt, isOld: stale, slot: slot)
    }

    /// The season now. Ramadan only (computed on the device by the kit); Majal knows no exam or competition dates, so it injects none.
    static func season(now: Date, enabled: Bool = seasonsEnabled) -> LiveSeason {
        enabled ? LiveSeasonCalendar.current(now: now) : .none
    }
}

/// What `GET /api/v1/live-activity/cards` answers: the one card this person should hold, or none.
struct MajalLiveCardsReply: Decodable, Equatable {
    struct Card: Decodable, Equatable {
        var key: String
        var kind: String
        var eventKey: String
        var state: MajalLiveState
    }
    var card: Card?
}
