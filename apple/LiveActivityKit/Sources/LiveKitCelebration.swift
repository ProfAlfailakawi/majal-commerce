// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation

// Phase 10 (charter 4.4): one short moment at a happy ending, once, then stillness. This file is the pure part: may this ending
// celebrate, and has it already? The drawing is in LiveKitCelebrationViews.swift. There is no sound and no speech here or anywhere
// in the kit: the one allowed sound is the system's alert (charter 3.3), decided by `LiveAlertPolicy`.
//
// A celebration never plays for old news: only when the final state itself happened a moment ago (`freshWindow`), the card's
// numbers are not marked old, and this event key has not played before on this device.

/// The only endings that celebrate (charter 4.4 and 6.1 item 6). Everything else, including every other `.done` card, stays still.
enum LiveCelebrationEnding: String, CaseIterable, Codable, Sendable {
    /// «تم التوصيل»
    case delivered
    /// «تم اختبارك»
    case tested
    /// «رجع يعمل»
    case recovered
    /// «تم التسليم»
    case handedIn

    func word(english: Bool) -> String {
        switch self {
        case .delivered: return english ? "Delivered" : "تم التوصيل"
        case .tested: return english ? "You were tested" : "تم اختبارك"
        case .recovered: return english ? "Working again" : "رجع يعمل"
        case .handedIn: return english ? "Handed in" : "تم التسليم"
        }
    }
}

enum LiveCelebrationSkip: Equatable, Sendable {
    case noEventKey
    case noFinalTime
    /// The final state is from the future beyond clock skew: a bad payload or clock.
    case finalInFuture
    /// The final state happened longer ago than `freshWindow`: a relaunch or a late render, not the moment.
    case tooOld
    /// The card's content is marked old (stale data).
    case staleData
    case alreadyPlayed
}

enum LiveCelebrationVerdict: Equatable, Sendable {
    case celebrate
    case skip(LiveCelebrationSkip)
}

/// What the app passes for a card that reached a happy ending.
struct LiveCelebrationRequest: Equatable, Sendable {
    var ending: LiveCelebrationEnding
    /// One value per ending event, the same on every device and every render (the push's event key, hashed or not).
    var eventKey: String
    /// When the final state happened (the server's time in the push, not the render time).
    var finalAt: Date?
    /// The card's `LivePatternSummary.isOld`.
    var isOld: Bool = false
    /// Which presentation this card is: the Lock Screen, the expanded island... Each slot plays the moment once, so whichever draws
    /// first never starves the other. The compact and minimal islands do not celebrate. Default is the Lock Screen.
    var slot: String = "lock"
}

enum LiveCelebration {
    /// The final state must have happened this recently for the celebration to play.
    static let freshWindow: TimeInterval = 90
    /// A final time this far ahead of the clock is treated as now (skew); further ahead is refused.
    static let maxSkew: TimeInterval = 60
    /// The whole moment lasts at most this long (Apple caps Live Activity animations at two seconds). Then stillness.
    static let duration: TimeInterval = 1.2

    /// Whether the bounce may move: never under Reduce Motion, never on the dimmed Always-On display (Apple: no animation there).
    /// Whether the view may decide now. A dimmed Always-On screen waits (it must not spend the key), Reduce Motion decides and spends.
    static func mayDecide(reduceMotion: Bool, luminanceReduced: Bool) -> Bool { reduceMotion || !luminanceReduced }

    static func animates(reduceMotion: Bool, luminanceReduced: Bool) -> Bool { !reduceMotion && !luminanceReduced }

    /// The rules, without touching memory. `alreadyPlayed` comes from `LiveCelebrationGate.hasPlayed`.
    static func verdict(_ request: LiveCelebrationRequest, now: Date, alreadyPlayed: Bool) -> LiveCelebrationVerdict {
        if request.eventKey.isEmpty { return .skip(.noEventKey) }
        guard let finalAt = request.finalAt else { return .skip(.noFinalTime) }
        if finalAt > now.addingTimeInterval(maxSkew) { return .skip(.finalInFuture) }
        if now.timeIntervalSince(finalAt) > freshWindow { return .skip(.tooOld) }
        if request.isOld { return .skip(.staleData) }
        if alreadyPlayed { return .skip(.alreadyPlayed) }
        return .celebrate
    }
}

/// The device's memory of which endings already celebrated. Small JSON in the app's own defaults through `LiveCalmStore` (an
/// extension keeps its own copy: there are no App Groups, so a card rendered by the extension remembers in the extension).
/// Keeps the newest `capacity` keys.
struct LiveCelebrationGate: Codable, Equatable {
    var played: [String] = []
    static let capacity = 64
    static let storeName = "celebrated"
    static let maxKeyLength = 160

    private static func normalized(_ key: String) -> String { String(key.prefix(maxKeyLength - 25)) }

    /// The key kept per event and slot. The event key is cut first so the slot is never cut off.
    static func gateKey(eventKey: String, slot: String) -> String { normalized(eventKey) + "#" + String(slot.prefix(24)) }
    static func gateKey(_ request: LiveCelebrationRequest) -> String { gateKey(eventKey: request.eventKey, slot: request.slot) }

    static func load(_ store: LiveCalmStore) -> LiveCelebrationGate { store.load(storeName, default: LiveCelebrationGate()) }

    /// `key` is a `gateKey`.
    static func hasPlayed(_ key: String, in store: LiveCalmStore) -> Bool { load(store).played.contains(key) }

    /// Remembers `key` and returns true the first time only. An empty key never claims.
    @discardableResult
    static func claim(_ key: String, in store: LiveCalmStore) -> Bool {
        guard !key.isEmpty else { return false }
        var gate = load(store)
        if gate.played.contains(key) { return false }
        gate.played.append(key)
        if gate.played.count > capacity { gate.played.removeFirst(gate.played.count - capacity) }
        store.save(gate, storeName)
        return true
    }

    /// The whole decision for one render: checks the rules, and only when they pass, claims the key. True means play now.
    static func shouldPlay(_ request: LiveCelebrationRequest, now: Date, store: LiveCalmStore) -> Bool {
        let key = gateKey(request)
        let verdict = LiveCelebration.verdict(request, now: now, alreadyPlayed: hasPlayed(key, in: store))
        guard verdict == .celebrate else { return false }
        return claim(key, in: store)
    }
}

/// What a view remembers between renders: the gate key it already decided on. The decision itself is pure, so tests drive it with
/// a first key, the same key again, a new key, a dimmed screen and Reduce Motion exactly as the view's lifecycle would.
struct LiveCelebrationAttempt: Equatable {
    var lastTried: String?

    /// True when the card should play its moment now. Call it on appear, on a change of event key and on a change of the dimmed state.
    mutating func attempt(_ request: LiveCelebrationRequest?, reduceMotion: Bool, luminanceReduced: Bool, now: Date,
                          store: LiveCalmStore) -> Bool {
        guard let request else { return false }
        let key = LiveCelebrationGate.gateKey(request)
        guard lastTried != key else { return false }
        // Dimmed (Always-On) but not Reduce Motion: wait without spending the key, so waking inside the fresh window still plays.
        guard LiveCelebration.mayDecide(reduceMotion: reduceMotion, luminanceReduced: luminanceReduced) else { return false }
        lastTried = key
        // The gate decides and remembers in one step. Under Reduce Motion the key is still spent, but nothing moves.
        guard LiveCelebrationGate.shouldPlay(request, now: now, store: store) else { return false }
        return LiveCelebration.animates(reduceMotion: reduceMotion, luminanceReduced: luminanceReduced)
    }
}
