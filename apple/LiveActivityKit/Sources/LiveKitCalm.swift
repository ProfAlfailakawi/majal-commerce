// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation

// The calm charter (ميثاق الهدوء), pure rules. No ActivityKit, no UI, no network: everything here runs in `swift test`.
// Rule numbers refer to the charter in CALM.md.

// MARK: - Rules 1 and 2: one card per person, ordered by a written priority

/// The general order of the charter: what ends soonest, then what needs the person, then what they only follow.
/// A smaller `rawValue` is more important.
enum LivePriorityClass: Int, Equatable, Codable, CaseIterable {
    case endsSoonest = 0, needsYou = 1, followOnly = 2
}

/// One moment that could be a person's card in this app right now.
struct LiveCandidate: Equatable {
    /// The card's key (see `LiveCard.key`). One live card per key, and, after `LivePriorityEngine`, one per person.
    var key: String
    /// The kind of card, a short code (`"order"`, `"queue"`). Used for the settings, the hide memory and the counters.
    var kind: String
    var priority: LivePriorityClass
    /// When the moment ends, if it has a time. Earlier first inside a class; none goes last.
    var endsAt: Date?
    /// The role's written order inside a class (the table of charter section 6). Lower first.
    var rank: Int
    /// Stable text (an event id, a creation time) that settles any remaining tie, so the pick never depends on input order.
    var tiebreak: String
    /// What «Hide» remembers. A new event of the same card has a new event key and shows again.
    var eventKey: String

    init(key: String, kind: String, priority: LivePriorityClass, endsAt: Date? = nil, rank: Int = 0,
         tiebreak: String = "", eventKey: String? = nil) {
        self.key = key
        self.kind = kind
        self.priority = priority
        self.endsAt = endsAt
        self.rank = rank
        self.tiebreak = tiebreak
        self.eventKey = eventKey ?? key
    }
}

struct LivePick: Equatable {
    var primary: LiveCandidate?
    /// The other moments (best first), one per key. They are not cards: they are the number in the chip.
    var others: [LiveCandidate]
    var othersCount: Int { others.count }

    /// «و2 غيرها» / «+2 more». Latin digits in both languages. nil when there is nothing else.
    func chip(english: Bool) -> String? {
        guard othersCount > 0 else { return nil }
        return english ? "+\(othersCount) more" : "و\(othersCount) غيرها"
    }
}

enum LivePriorityEngine {
    /// A total order: the same candidates give the same answer in any input order.
    static func isBefore(_ a: LiveCandidate, _ b: LiveCandidate) -> Bool {
        if a.priority.rawValue != b.priority.rawValue { return a.priority.rawValue < b.priority.rawValue }
        switch (a.endsAt, b.endsAt) {
        case let (x?, y?) where x != y: return x < y
        case (.some, .none): return true
        case (.none, .some): return false
        default: break
        }
        if a.rank != b.rank { return a.rank < b.rank }
        if a.tiebreak != b.tiebreak { return a.tiebreak < b.tiebreak }
        if a.key != b.key { return a.key < b.key }
        if a.kind != b.kind { return a.kind < b.kind }
        return a.eventKey < b.eventKey
    }

    /// Picks exactly one primary. `allowing` drops what the person hid or switched off (see `LiveHideMemory`,
    /// `LiveCalmSettings`). Candidates with an empty key are ignored; two candidates with one key count once (the better).
    static func pick(_ candidates: [LiveCandidate], allowing: (LiveCandidate) -> Bool = { _ in true }) -> LivePick {
        var best: [String: LiveCandidate] = [:]
        for c in candidates where !c.key.isEmpty && allowing(c) {
            if let have = best[c.key], !isBefore(c, have) { continue }
            best[c.key] = c
        }
        let ordered = best.values.sorted(by: isBefore)
        return LivePick(primary: ordered.first, others: Array(ordered.dropFirst()))
    }
}

extension LiveReconcile {
    /// Reconcile against the one picked moment: the primary's key stays, every other live card ends.
    static func plan(_ cards: [LiveCard], picking pick: LivePick) -> LivePlan {
        plan(cards, desired: pick.primary?.key)
    }
}

// MARK: - Rules 5 and 13: a card ends in its time and never lies

struct LiveLifetimePolicy: Equatable {
    /// How long a final state («delivered», «done») stays after it happened.
    var finalLinger: TimeInterval = 10 * 60
    /// A linger is never longer than this, whatever an app asks.
    static let maxLinger: TimeInterval = 30 * 60
    /// A number this long past its stale date is no longer shown at all (before that it is shown as old).
    var hideNumberAfterStale: TimeInterval = 30 * 60
    var linger: TimeInterval { min(max(0, finalLinger), Self.maxLinger) }
}

enum LiveLifetime {
    static let maxSkew: TimeInterval = 5 * 60

    enum State: Equatable {
        case live
        /// Its content is old: show it as old, never as fresh (and update it if possible).
        case stale
        /// A final state, still on screen until `dismissAt`.
        case lingering(dismissAt: Date)
        case dismissed
    }

    /// `finalAt` is when the final state happened. A final card without it is dismissed: unknown time must not keep a card forever.
    /// A `finalAt` a little in the future (clock skew, up to `maxSkew`) counts as `now`, so a linger is never longer than the
    /// policy's; one further ahead is a bad payload or a wrong clock, and the card is dismissed.
    static func state(isFinal: Bool, finalAt: Date?, staleDate: Date?, now: Date,
                      policy: LiveLifetimePolicy = LiveLifetimePolicy()) -> State {
        if isFinal {
            guard let finalAt, finalAt <= now.addingTimeInterval(maxSkew) else { return .dismissed }
            let at = min(finalAt, now).addingTimeInterval(policy.linger)
            return now >= at ? .dismissed : .lingering(dismissAt: at)
        }
        if let staleDate, now >= staleDate { return .stale }
        return .live
    }

    /// The date to give `ActivityUIDismissalPolicy.after(_:)` when ending a card on its final state.
    static func dismissalDate(finalAt: Date, now: Date = Date(), policy: LiveLifetimePolicy = LiveLifetimePolicy()) -> Date {
        min(finalAt, now).addingTimeInterval(policy.linger)
    }
}

enum LiveNumberDisplay: Equatable {
    case fresh
    /// Show the number marked as old (for example «آخر تحديث قبل ...»), never as current.
    case old
    case hidden
}

enum LiveFreshness {
    /// A number older than its stale date is never `fresh`. Without a stale date the card makes no promise either way.
    static func display(staleDate: Date?, now: Date, policy: LiveLifetimePolicy = LiveLifetimePolicy()) -> LiveNumberDisplay {
        guard let staleDate, now >= staleDate else { return .fresh }
        return now >= staleDate.addingTimeInterval(policy.hideNumberAfterStale) ? .hidden : .old
    }
}

enum LiveCountdown {
    enum Display: Equatable {
        case remaining(TimeInterval)
        /// The time came. Show a word (or end the card), never `0:00`.
        case reached
        case unknown
    }

    static func display(target: Date?, now: Date) -> Display {
        guard let target else { return .unknown }
        let left = target.timeIntervalSince(now)
        guard left.isFinite else { return .unknown }
        return left < 1 ? .reached : .remaining(left)
    }

    /// The system's timer text freezes at `0:00` when its date passes. The app or the server must have rewritten or ended
    /// the card by this date.
    static func mustRewriteBy(target: Date, grace: TimeInterval = 5) -> Date { target.addingTimeInterval(grace) }

    /// `m:ss`, or `h:mm:ss` from an hour. Latin digits. A value under one second (or not a number) is `nil`: that is `.reached`, not `0:00`.
    static func clock(_ seconds: TimeInterval) -> String? {
        guard seconds.isFinite, seconds >= 1 else { return nil }
        let s = Int(min(seconds, 359_999).rounded(.down))   // the display stops at 99:59:59
        let (h, m, r) = (s / 3600, (s % 3600) / 60, s % 60)
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, r) : String(format: "%d:%02d", m, r)
    }
}

// MARK: - Rule 9: quiet hours, and what a quiet hour does to a sound

struct LiveQuietHours: Codable, Equatable {
    /// Off by default: a window the person never chose silences nothing.
    var enabled = false
    /// Minutes since midnight. The window may wrap past midnight (22:00 to 07:00).
    var startMinute = 22 * 60
    var endMinute = 7 * 60

    private static func normal(_ m: Int) -> Int { ((m % 1440) + 1440) % 1440 }

    func isQuiet(at date: Date, calendar: Calendar = .current) -> Bool {
        guard enabled else { return false }
        let (s, e) = (Self.normal(startMinute), Self.normal(endMinute))
        guard s != e else { return false }
        let parts = calendar.dateComponents([.hour, .minute], from: date)
        let m = (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
        return s < e ? (m >= s && m < e) : (m >= s || m < e)
    }
}

enum LiveSilenceReason: Equatable { case notDecisive, kindMuted, quietHours, extraQuiet }

enum LiveAlertVerdict: Equatable {
    case alert
    /// The card still updates; it makes no sound.
    case silent(LiveSilenceReason)
}

enum LiveAlertPolicy {
    /// Rule 3: one sound, at a decisive moment only. Quiet hours and the person's switches take that sound away.
    /// `extraQuiet` is where an app can inject other windows (for example prayer times; see CALM.md).
    static func verdict(decisive: Bool, kindAlertsOn: Bool, quiet: LiveQuietHours, now: Date,
                        calendar: Calendar = .current, extraQuiet: [DateInterval] = []) -> LiveAlertVerdict {
        guard decisive else { return .silent(.notDecisive) }
        guard kindAlertsOn else { return .silent(.kindMuted) }
        if quiet.isQuiet(at: now, calendar: calendar) { return .silent(.quietHours) }
        if extraQuiet.contains(where: { $0.contains(now) }) { return .silent(.extraQuiet) }
        return .alert
    }
}

// MARK: - Rules 10 and 11: no double news, and a fallback for whoever switched the feature off

enum LiveDelivery: Equatable {
    case liveCard
    /// One ordinary notification, `silent` when quiet hours say so.
    case regularNotification(silent: Bool)
    case nothing
}

struct LiveFallbackPolicy: Codable, Equatable {
    /// The flag. Off: nobody gets a notification in place of a card.
    var enabled = true

    /// - `cardVisible`: a card for this event is on screen (rule 10: then no ordinary notification for the same news).
    /// - `alreadyNotified`: an ordinary notification for this event was already sent (one only).
    func delivery(cardVisible: Bool, alreadyNotified: Bool, verdict: LiveAlertVerdict) -> LiveDelivery {
        if cardVisible { return .liveCard }
        guard enabled, !alreadyNotified else { return .nothing }
        switch verdict {
        case .alert: return .regularNotification(silent: false)
        case .silent(.quietHours), .silent(.extraQuiet): return .regularNotification(silent: true)
        case .silent(.notDecisive), .silent(.kindMuted): return .nothing
        }
    }
}

// MARK: - Rule 8: ask for permission at the moment it matters

enum LivePermissionStatus: Equatable { case notDetermined, allowed, denied }

enum LivePermissionDecision: Equatable {
    case ask
    case skip(Reason)
    enum Reason: Equatable { case noWorthyEvent, alreadyDecided, alreadyAsked }
}

struct LivePermissionState: Codable, Equatable {
    var askedAt: Date?
    var answeredYes: Bool?

    /// Ask only when a first event that deserves it happens (`worthyEvent`), never at launch, and only once: the person
    /// who said «not now» changes their mind in the control centre, not through a second question.
    func decide(worthyEvent: Bool, status: LivePermissionStatus) -> LivePermissionDecision {
        guard status == .notDetermined else { return .skip(.alreadyDecided) }
        guard worthyEvent else { return .skip(.noWorthyEvent) }
        guard askedAt == nil else { return .skip(.alreadyAsked) }
        return .ask
    }
    mutating func recordAsked(now: Date) { if askedAt == nil { askedAt = now } }
    mutating func recordAnswer(yes: Bool) { answeredYes = yes }
}

/// One short question, with its two answers. Generic: the app puts its own subject in front if it wants.
enum LivePermissionCopy {
    static func question(english: Bool) -> (text: String, yes: String, notNow: String) {
        english
            ? ("Show updates like this on your Lock Screen?", "Yes", "Not now")
            : ("هل تريد أن تظهر لك تحديثات كهذه على شاشة القفل؟", "نعم", "ليس الآن")
    }
}
