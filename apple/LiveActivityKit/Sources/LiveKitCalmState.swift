// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation

// What the calm charter remembers between launches: hidden events, the person's switches, and the counters.
// All of it is small JSON in UserDefaults (standard, or a suite the app names, like `LiveOutbox`). Nothing here leaves the device.

/// A small Codable value in UserDefaults under `<prefix>.calm.<name>`. Each value is small enough to keep whole.
struct LiveCalmStore {
    let defaults: UserDefaults
    let prefix: String

    init(prefix: String, suite: String? = nil) {
        self.prefix = prefix
        self.defaults = suite.flatMap { UserDefaults(suiteName: $0) } ?? .standard
    }
    init(prefix: String, defaults: UserDefaults) {
        self.prefix = prefix
        self.defaults = defaults
    }

    private func key(_ name: String) -> String { "\(prefix).calm.\(name)" }

    // Not atomic across values: each `save` writes one JSON value, and a read-change-write from two places at once (the app
    // and an extension, two tasks) can lose one change. Keep one writer per name, on the main actor.

    func load<T: Codable>(_ name: String, as type: T.Type = T.self, default fallback: T) -> T {
        guard let data = defaults.data(forKey: key(name)) else { return fallback }
        return (try? JSONDecoder().decode(T.self, from: data)) ?? fallback
    }
    func save<T: Codable>(_ value: T, _ name: String) {
        if let data = try? JSONEncoder().encode(value) { defaults.set(data, forKey: key(name)) }
    }
    func remove(_ name: String) { defaults.removeObject(forKey: key(name)) }
}

// MARK: - Rule 6: «Hide» is remembered

enum LiveHideOutcome: Equatable {
    case hidden
    /// The same event was already hidden: nothing counted.
    case alreadyHidden
    /// This was the third hidden event of this kind: ask once whether to stop it. Never returned twice for a kind.
    case askToStop(kind: String)
    case ignored
}

struct LiveHideMemory: Codable, Equatable {
    static let askAfter = 3
    static let maxRemembered = 300
    static let rememberFor: TimeInterval = 60 * 24 * 3600

    /// `memoryKey(kind:eventKey:)` -> when it was hidden. A hidden event never shows again; a new event key shows.
    /// Keyed by kind too: two kinds that happen to share an event key do not hide each other.
    var hiddenEvents: [String: Date] = [:]
    /// kind -> how many different events of it were hidden.
    var hideCounts: [String: Int] = [:]
    /// Kinds the person was already asked about (one question per kind, ever).
    var asked: Set<String> = []
    /// Kinds the person chose to stop.
    var stopped: Set<String> = []

    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        hiddenEvents = try c.decodeIfPresent([String: Date].self, forKey: .hiddenEvents) ?? [:]
        hideCounts = try c.decodeIfPresent([String: Int].self, forKey: .hideCounts) ?? [:]
        asked = try c.decodeIfPresent(Set<String>.self, forKey: .asked) ?? []
        stopped = try c.decodeIfPresent(Set<String>.self, forKey: .stopped) ?? []
    }
    private enum Keys: String, CodingKey { case hiddenEvents, hideCounts, asked, stopped }

    static func memoryKey(kind: String, eventKey: String) -> String { "\(kind)\u{1F}\(eventKey)" }

    func isHidden(eventKey: String, kind: String) -> Bool {
        !eventKey.isEmpty && !kind.isEmpty && hiddenEvents[Self.memoryKey(kind: kind, eventKey: eventKey)] != nil
    }

    /// False for a hidden event and for a kind the person stopped.
    func allows(eventKey: String, kind: String) -> Bool { !isHidden(eventKey: eventKey, kind: kind) && !stopped.contains(kind) }

    mutating func hide(eventKey: String, kind: String, now: Date) -> LiveHideOutcome {
        guard !eventKey.isEmpty, !kind.isEmpty else { return .ignored }
        let memory = Self.memoryKey(kind: kind, eventKey: eventKey)
        guard hiddenEvents[memory] == nil else { return .alreadyHidden }
        hiddenEvents[memory] = now
        prune(now: now)
        let count = min((hideCounts[kind] ?? 0) + 1, 1_000_000)
        hideCounts[kind] = count
        // `asked` is written here, at the third hide, before the app has shown the question. If the app dies first, the question
        // is not asked again: at most one question per kind, ever, is the rule, and a missed one is cheaper than a repeated one.
        if count >= Self.askAfter, !asked.contains(kind), !stopped.contains(kind) {
            asked.insert(kind)
            return .askToStop(kind: kind)
        }
        return .hidden
    }

    /// The answer to the one question. «Stop» turns the kind off; «keep» leaves it on and the question is not asked again.
    mutating func answerStop(kind: String, stop: Bool) {
        asked.insert(kind)
        if stop { stopped.insert(kind) }
    }

    /// The control centre turning a kind back on.
    mutating func resume(kind: String) { stopped.remove(kind) }

    /// Old events go (an event is over long before 60 days), and the table stays small.
    mutating func prune(now: Date) {
        hiddenEvents = hiddenEvents.filter { now.timeIntervalSince($0.value) < Self.rememberFor }
        if hiddenEvents.count > Self.maxRemembered {
            // Oldest first; the key settles equal times, so the same table always loses the same entries.
            let drop = hiddenEvents.sorted { ($0.value, $0.key) < ($1.value, $1.key) }.prefix(hiddenEvents.count - Self.maxRemembered)
            for (k, _) in drop { hiddenEvents.removeValue(forKey: k) }
        }
    }
}

// MARK: - Rules 7 and 11: what the person switched

struct LiveCalmSettings: Codable, Equatable {
    /// Kinds whose cards the person turned off.
    var disabledCards: Set<String> = []
    /// Kinds whose alert (the one sound) the person turned off.
    var mutedAlerts: Set<String> = []
    var quiet = LiveQuietHours()
    var fallback = LiveFallbackPolicy()
    /// The page's one main switch. On top of the per-kind choices, which it keeps: switching back on restores them.
    var allOff = false

    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        disabledCards = try c.decodeIfPresent(Set<String>.self, forKey: .disabledCards) ?? []
        mutedAlerts = try c.decodeIfPresent(Set<String>.self, forKey: .mutedAlerts) ?? []
        quiet = try c.decodeIfPresent(LiveQuietHours.self, forKey: .quiet) ?? LiveQuietHours()
        fallback = try c.decodeIfPresent(LiveFallbackPolicy.self, forKey: .fallback) ?? LiveFallbackPolicy()
        allOff = try c.decodeIfPresent(Bool.self, forKey: .allOff) ?? false
    }
    private enum Keys: String, CodingKey { case disabledCards, mutedAlerts, quiet, fallback, allOff }

    func cardAllowed(kind: String) -> Bool { !allOff && !disabledCards.contains(kind) }
    func alertsAllowed(kind: String) -> Bool { !mutedAlerts.contains(kind) }

    /// The kinds whose sound switch the «شاشة القفل» page lists. `alerting`: the card kinds that make a sound. `cardless`: those
    /// with a sound but no card switch. `notificationKind`: the kind whose switch (with the quiet hours) also rules the app's
    /// ordinary notifications, so it is listed whatever the cards are.
    func soundRows(alerting: [String], cardless: Set<String> = [], notificationKind: String? = nil) -> [String] {
        let cards = alerting.filter { $0 != notificationKind && (cardless.contains($0) ? !allOff : cardAllowed(kind: $0)) }
        return (notificationKind.map { [$0] } ?? []) + cards
    }

    mutating func setCard(_ kind: String, on: Bool) {
        if on { disabledCards.remove(kind) } else { disabledCards.insert(kind) }
    }
    mutating func setAlerts(_ kind: String, on: Bool) {
        if on { mutedAlerts.remove(kind) } else { mutedAlerts.insert(kind) }
    }
}

extension LivePriorityEngine {
    /// The usual filter: not hidden, not stopped, not switched off.
    static func pick(_ candidates: [LiveCandidate], hide: LiveHideMemory, settings: LiveCalmSettings) -> LivePick {
        pick(candidates) { hide.allows(eventKey: $0.eventKey, kind: $0.kind) && settings.cardAllowed(kind: $0.kind) }
    }
}

// MARK: - Rule 12: measuring the nuisance, without a person in it

struct LiveKindCounters: Codable, Equatable {
    var shown = 0
    var hidden = 0
    var tapped = 0
}

/// What leaves the device if the owner asks for it: counts per kind of card, nothing else. No ids, no times, no event keys
/// (kinds are the app's static labels; see `LiveMetrics.cleanKind`).
struct LiveMetricsExport: Codable, Equatable {
    struct Row: Codable, Equatable {
        var kind: String
        var shown: Int
        var hidden: Int
        var tapped: Int
        /// hidden / shown, nil before anything was shown.
        var hideRate: Double?
        var tapRate: Double?
    }
    var schema = 1
    var kinds: [Row]
}

struct LiveMetrics: Codable, Equatable {
    enum Event { case shown, hidden, tapped }
    private static let cap = 1_000_000
    var kinds: [String: LiveKindCounters] = [:]

    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        kinds = try c.decodeIfPresent([String: LiveKindCounters].self, forKey: .kinds) ?? [:]
    }
    private enum Keys: String, CodingKey { case kinds }

    /// How many different kinds are counted. A new kind beyond this is dropped, so a mistake cannot grow the table.
    static let maxKinds = 32

    /// A kind is a static category label chosen by the app («order», «queue.admin»), never an id, a name or free text.
    /// The shape check is a safety net, not a guarantee: a letter first, then lower-case letters, digits, `.`, `-`, `_`, at
    /// most 40 in all, and no run of three digits (so ids and phone numbers are refused). A plain word that happens to be a
    /// name would still pass; apps register their kinds (`allowed`) to close that.
    static func cleanKind(_ raw: String) -> String? {
        guard !raw.isEmpty, raw.utf8.count <= 40 else { return nil }
        var digits = 0
        for (i, u) in raw.unicodeScalars.enumerated() {
            let letter = u.value >= 97 && u.value <= 122
            let digit = u.value >= 48 && u.value <= 57
            guard letter || digit || u == "." || u == "-" || u == "_" else { return nil }
            if i == 0 && !letter { return nil }
            digits = digit ? digits + 1 : 0
            if digits >= 3 { return nil }
        }
        return raw
    }

    /// `allowed`: the kinds the app registered. When given, any other kind is refused.
    @discardableResult
    mutating func record(_ event: Event, kind: String, allowed: Set<String>? = nil) -> Bool {
        guard let kind = Self.cleanKind(kind) else { return false }
        if let allowed, !allowed.contains(kind) { return false }
        guard kinds[kind] != nil || kinds.count < Self.maxKinds else { return false }
        var n = kinds[kind] ?? LiveKindCounters()
        switch event {
        case .shown: n.shown = min(n.shown + 1, Self.cap)
        case .hidden: n.hidden = min(n.hidden + 1, Self.cap)
        case .tapped: n.tapped = min(n.tapped + 1, Self.cap)
        }
        kinds[kind] = n
        return true
    }

    func export() -> LiveMetricsExport {
        func rate(_ part: Int, _ whole: Int) -> Double? { whole > 0 ? min(1, Double(part) / Double(whole)) : nil }
        let rows = kinds.keys.sorted().map { k -> LiveMetricsExport.Row in
            let n = kinds[k]!
            return .init(kind: k, shown: n.shown, hidden: n.hidden, tapped: n.tapped,
                         hideRate: rate(n.hidden, n.shown), tapRate: rate(n.tapped, n.shown))
        }
        return LiveMetricsExport(kinds: rows)
    }

    func exportJSON() -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return (try? encoder.encode(export())) ?? Data()
    }

    /// Kinds that are hidden too often to keep as they are (rule 12): change them or remove them.
    func needsAttention(minShown: Int = 20, hideRate: Double = 0.5) -> [String] {
        export().kinds.filter { $0.shown >= minShown && ($0.hideRate ?? 0) >= hideRate }.map(\.kind)
    }
}
