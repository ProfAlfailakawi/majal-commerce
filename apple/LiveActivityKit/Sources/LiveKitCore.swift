// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation

// MARK: - The rules of a Live Activity's life, without ActivityKit (so they run in tests)

/// ActivityKit's `ActivityState`, plus nothing. `stale` is a LIVE card: its content is old, it is not gone.
enum LivePhase: Equatable {
    case active, stale, ended, dismissed
    var isLive: Bool { self == .active || self == .stale }
}

struct LiveCard: Equatable {
    var id: String
    /// What the card is about (an order's number, a session's id). One live card per key.
    var key: String
    var phase: LivePhase
}

struct LivePlan: Equatable {
    /// The live card to update in place; nil means request a new one (when something is wanted).
    var keep: String?
    /// Live cards to end.
    var end: [String] = []
    /// Cards that already ended: only their push token is to be dropped. They are never ended again, so a final card
    /// keeps the time on the Lock Screen it was given.
    var forget: [String] = []
}

enum LiveReconcile {
    /// What to do when the app knows what should be showing (`desired` is nil when nothing should).
    static func plan(_ cards: [LiveCard], desired: String?) -> LivePlan {
        var plan = LivePlan()
        plan.forget = cards.filter { !$0.phase.isLive }.map(\.id)
        let live = cards.filter { $0.phase.isLive }
        if let desired {
            let mine = live.filter { $0.key == desired }
            // An up-to-date card wins over a stale duplicate.
            plan.keep = (mine.first { $0.phase == .active } ?? mine.first)?.id
        }
        plan.end = live.filter { $0.id != plan.keep }.map(\.id)
        return plan
    }

    /// At launch nothing is known yet: duplicates of one key are ended and finished cards forgotten; no key loses its card.
    static func atLaunch(_ cards: [LiveCard]) -> LivePlan {
        var plan = LivePlan()
        plan.forget = cards.filter { !$0.phase.isLive }.map(\.id)
        var seen: Set<String> = []
        let live = cards.filter { $0.phase.isLive }
        for card in live.filter({ $0.phase == .active }) + live.filter({ $0.phase == .stale }) where !seen.insert(card.key).inserted {
            plan.end.append(card.id)
        }
        return plan
    }

    /// Registered tokens whose card no longer exists as a live card (swiped away or removed while the app was not running).
    static func orphans(registered: [String], cards: [LiveCard]) -> [String] {
        let live = Set(cards.filter { $0.phase.isLive }.map(\.id))
        return registered.filter { !live.contains($0) }
    }
}

/// «Hide» covers one key only: another order or session shows again.
enum LiveHide {
    static func isHidden(key: String, stored: String?) -> Bool { !key.isEmpty && key == stored }
}

// MARK: - Push tokens kept across launches

/// The tokens the server took, by activity: hiding, ending or signing out after a cold launch can still name them.
struct LiveRegistry: Codable, Equatable {
    struct Entry: Codable, Equatable { var key: String; var token: String }
    var byActivity: [String: Entry] = [:]

    mutating func record(activityID: String, key: String, token: String) {
        guard !activityID.isEmpty, !key.isEmpty, !token.isEmpty else { return }
        // A new activity for the same key replaces the old one.
        byActivity = byActivity.filter { $0.value.key != key || $0.key == activityID }
        byActivity[activityID] = Entry(key: key, token: token)
    }
    @discardableResult
    mutating func remove(_ activityID: String) -> Entry? { byActivity.removeValue(forKey: activityID) }
    var activityIDs: [String] { Array(byActivity.keys) }

    static func load(key: String, _ defaults: UserDefaults = .standard) -> LiveRegistry {
        guard let data = defaults.data(forKey: key) else { return LiveRegistry() }
        return (try? JSONDecoder().decode(LiveRegistry.self, from: data)) ?? LiveRegistry()
    }
    func save(key: String, _ defaults: UserDefaults = .standard) {
        if byActivity.isEmpty { defaults.removeObject(forKey: key); return }
        if let data = try? JSONEncoder().encode(self) { defaults.set(data, forKey: key) }
    }
}

func liveHex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }

// MARK: - Retry

/// When to try a token registration again. Decided on the real HTTP status, never on an error's text.
enum LiveRetry {
    enum Verdict: Equatable {
        /// The server refused this request: the same request will be refused again.
        case rejected
        /// A passing failure (network, 408, 429 excluded, 5xx): try again after this many seconds.
        case retry(after: TimeInterval)
        /// Still failing after `maxAttempts`: stop until the cool-down has passed.
        case exhausted
        /// 429: the server's window is spent; wait the whole window out.
        case throttled
        /// 409: the server will take no more followers. Stop for good.
        case capped
    }

    static let maxAttempts = 6
    static let maxDelay: TimeInterval = 60
    static let rejectedCooldown: TimeInterval = 60
    static let exhaustedCooldown: TimeInterval = 5 * 60
    static let throttledCooldown: TimeInterval = 10 * 60

    /// Cooldowns that should resume automatically; rejected and capped requests need an external state change.
    static func deferredCooldown(for verdict: Verdict) -> TimeInterval? {
        switch verdict {
        case .throttled: return throttledCooldown
        case .exhausted: return exhaustedCooldown
        default: return nil
        }
    }

    /// `status` is nil when no answer came (offline, timeout). `attempt` counts failures so far, from 1.
    static func verdict(status: Int?, attempt: Int) -> Verdict {
        if status == 429 { return .throttled }
        if status == 409 { return .capped }
        if let status, (400..<500).contains(status), status != 408 { return .rejected }
        guard attempt < maxAttempts else { return .exhausted }
        return .retry(after: min(maxDelay, pow(2, Double(max(1, attempt) - 1))))
    }
}

/// One spoken sentence for a whole card, from its non-empty parts.
enum LiveSentence {
    static func join(_ parts: [String], english: Bool) -> String {
        let kept = parts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        return kept.joined(separator: english ? ". " : "، ")
    }
}
