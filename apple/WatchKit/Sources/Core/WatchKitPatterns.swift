import Foundation

// MARK: - The patterns every watch app builds from (pure rules; WatchKitPatternViews.swift draws them)
//
// One hero per screen: a number, a counter, or a word. Nothing here moves each second: the live count is drawn
// by the system (`Text(timerInterval:)`), and everything else is a still value that changes with the data.

// MARK: Deadline counter (three colours)

enum WatchTone: String, Equatable, CaseIterable {
    /// Plenty of time.
    case comfortable
    /// Close.
    case near
    /// Past the moment.
    case late
}

enum WatchDeadline {
    /// «مريح» until `near` before the moment, «قريب» from there to it, «متأخر» after it.
    static func tone(remaining: TimeInterval, near: TimeInterval = 24 * 3600) -> WatchTone {
        if remaining < 0 { return .late }
        return remaining <= near ? .near : .comfortable
    }

    static func tone(deadline: Date, now: Date, near: TimeInterval = 24 * 3600) -> WatchTone {
        tone(remaining: deadline.timeIntervalSince(now), near: near)
    }

    /// The count's own words for a coarse face: «5 ساعات» / "5 h"; days when it is more than two days away.
    static func coarse(_ remaining: TimeInterval, words: WatchKitWords) -> String {
        let r = max(remaining, 0)
        if r >= 2 * 24 * 3600 {
            let d = Int(r / (24 * 3600))
            return words.arabic ? (d <= 10 ? "\(d) أيام" : "\(d) يوماً") : "\(d) d"
        }
        if r >= 3600 {
            let h = Int(r / 3600)
            return words.arabic ? (h == 1 ? "ساعة" : h == 2 ? "ساعتان" : h <= 10 ? "\(h) ساعات" : "\(h) ساعة") : "\(h) h"
        }
        let m = max(Int((r / 60).rounded(.up)), 1)
        return words.arabic ? (m == 1 ? "دقيقة" : m == 2 ? "دقيقتان" : m <= 10 ? "\(m) دقائق" : "\(m) دقيقة") : "\(m) min"
    }
}

// MARK: «Count waiting» badge

enum WatchHeat: String, Equatable { case cool, warm, hot }

enum WatchWaiting {
    /// A number shows up to 99, then «99+».
    static func shown(_ n: Int) -> String { n > 99 ? "99+" : String(max(n, 0)) }

    /// The colour warms with the oldest item's age: cool under `warm`, hot from `hot`. No count, no heat.
    static func heat(count: Int, oldestAge: TimeInterval?, warm: TimeInterval = 15 * 60, hot: TimeInterval = 60 * 60) -> WatchHeat {
        guard count > 0, let age = oldestAge else { return .cool }
        if age >= hot { return .hot }
        return age >= warm ? .warm : .cool
    }
}

// MARK: Queue position arc

struct WatchQueuePosition: Equatable {
    /// How many are ahead (0: it is the person's turn).
    let ahead: Int
    /// How many were ahead when the person joined; the arc fills as this shrinks.
    let startedWith: Int

    init(ahead: Int, startedWith: Int) {
        self.ahead = max(ahead, 0)
        self.startedWith = max(startedWith, max(ahead, 1))
    }

    var isTurn: Bool { ahead == 0 }

    /// 0 when they joined, 1 on their turn.
    var fraction: Double { min(max(1 - Double(ahead) / Double(startedWith), 0), 1) }

    /// The turn is near: two or fewer ahead (the reminder moment); the call moment is `isTurn`.
    var isNear: Bool { ahead > 0 && ahead <= 2 }
}

// MARK: Numbered steps

struct WatchSteps: Equatable {
    /// 1-based.
    let current: Int
    let total: Int

    init(current: Int, total: Int) {
        self.total = max(total, 0)
        self.current = self.total == 0 ? 0 : min(max(current, 1), self.total)
    }

    var isLast: Bool { total > 0 && current == total }
    var hasNext: Bool { total > 0 && current < total }
    var next: Int? { hasNext ? current + 1 : nil }
    /// 0 to 1, the share of steps begun.
    var fraction: Double { total == 0 ? 0 : Double(current) / Double(total) }
}

// MARK: Approval track

struct WatchApprovalTrack: Equatable {
    enum Station: String, Equatable { case done, current, upcoming, returned }

    let count: Int
    /// 0-based index of the lit station.
    let current: Int
    /// The track was sent back at the current station.
    let returned: Bool
    /// Every station is done.
    let finished: Bool

    init(count: Int, current: Int, returned: Bool = false, finished: Bool = false) {
        self.count = max(count, 0)
        self.current = self.count == 0 ? 0 : min(max(current, 0), self.count - 1)
        self.returned = returned && !finished
        self.finished = finished
    }

    var stations: [Station] {
        (0..<count).map { i in
            if finished { return .done }
            if i < current { return .done }
            if i == current { return returned ? .returned : .current }
            return .upcoming
        }
    }
}

// MARK: Timer with silent haptics

/// A talk or a task with a target time. It taps three times at most, at fixed moments, one event id each.
struct WatchTimerCues: Equatable {
    struct Cue: Equatable {
        let id: String
        let at: TimeInterval
        let kind: WatchHapticKind
    }

    let target: TimeInterval
    let cues: [Cue]

    init(target: TimeInterval, session: String) {
        self.target = max(target, 0)
        var list: [Cue] = []
        if target > 0 {
            list.append(Cue(id: "\(session)#half", at: target / 2, kind: .reminder))
            if target > 120 { list.append(Cue(id: "\(session)#minute", at: target - 60, kind: .reminder)) }
            list.append(Cue(id: "\(session)#over", at: target, kind: .call))
        }
        self.cues = list.sorted { $0.at < $1.at }
    }

    /// The cues whose moment has come at `elapsed` and have not been taken yet.
    func due(at elapsed: TimeInterval, taken: Set<String>) -> [Cue] {
        cues.filter { elapsed >= $0.at && !taken.contains($0.id) }
    }

    /// A cue older than this when the app wakes is not played: a resumed timer never taps for a moment that passed long ago.
    static let staleAfter: TimeInterval = 30

    /// What to do when the timer is looked at again at `elapsed`: `play` is the one current cue (the latest due one,
    /// and only if its moment is within `staleAfter`), `consume` is every due cue, which must never be played later.
    func resume(at elapsed: TimeInterval, taken: Set<String>) -> (play: Cue?, consume: [Cue]) {
        let due = due(at: elapsed, taken: taken)
        let current = due.last.flatMap { elapsed - $0.at <= Self.staleAfter ? $0 : nil }
        return (current, due)
    }

    /// Elapsed over target, from 0 to 1 (the ring stops at 1; going over is the «over» cue's job).
    func fraction(at elapsed: TimeInterval) -> Double { target == 0 ? 0 : min(max(elapsed / target, 0), 1) }
}

// MARK: Group progress «س من ص»

struct WatchGroupProgress: Equatable {
    let done: Int
    let total: Int

    init(done: Int, total: Int) {
        self.total = max(total, 0)
        self.done = min(max(done, 0), self.total)
    }

    var fraction: Double { total == 0 ? 0 : Double(done) / Double(total) }
    var isComplete: Bool { total > 0 && done == total }
    func text(_ words: WatchKitWords) -> String { words.group(done, of: total) }
}

// MARK: Open on phone

/// A route is a short path such as `queue` or `exam/room`: letters, digits, `-`, `_`, `/`. It names a screen, never a person or a record.
enum WatchHandoff {
    static let maxLength = 64

    static func route(_ raw: String) -> String? {
        let t = raw.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard !t.isEmpty, t.count <= maxLength, !t.contains("//"), !t.contains("..") else { return nil }
        let ok = t.unicodeScalars.allSatisfy { ($0.value >= 97 && $0.value <= 122) || ($0.value >= 48 && $0.value <= 57) || $0 == "-" || $0 == "_" || $0 == "/" }
        return ok ? t : nil
    }

    /// The `NSUserActivity` type of an app's handoff: `<iPhone bundle id>.watch.open`.
    static func activityType(bundleID: String) -> String { "\(bundleID).watch.open" }

    static let routeKey = "route"
}
