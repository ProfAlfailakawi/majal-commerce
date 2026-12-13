import Foundation

// MARK: - When Majal's wrist taps (pure rules; the tap itself is the kit's `WatchKitHaptic.play`)
//
// One moment only, from section 6.10 of the wrist charter: «نداء» when a launch by a creator the consumer follows opens.
// One event id per opening, so the same opening arriving twice, or read again after a refresh, never taps twice.
// A cue that passed more than `staleAfter` ago is consumed, never played. No tap for a count, a decision, an order status
// or any periodic refresh. The reminder before a held order expires is NOT here (see apple/watch/README.md, gaps).

struct MajalWristCue: Equatable {
    let id: String
    let at: Date
    let kind: WatchHapticKind
}

enum MajalWristCues {
    static let staleAfter: TimeInterval = WatchTimerCues.staleAfter

    /// Only a consumer's followed openings call; nothing for any other role.
    static func cues(for s: WatchSnapshot?) -> [MajalWristCue] {
        guard let s, s.status == .signedIn, MajalWrist.facts(of: s).role == .consumer else { return [] }
        return MajalWrist.openings(of: s).map { o in
            MajalWristCue(id: "mjopen.\(Int(o.start.timeIntervalSince1970))", at: o.start, kind: .call)
        }
    }

    /// `play`: the one current cue (the latest due one, if it is fresh). `consume`: every due cue, never to be played later.
    static func resume(_ cues: [MajalWristCue], at now: Date, taken: Set<String>) -> (play: MajalWristCue?, consume: [MajalWristCue]) {
        let due = cues.filter { $0.at <= now && !taken.contains($0.id) }.sorted { $0.at < $1.at }
        let current = due.last.flatMap { now.timeIntervalSince($0.at) <= staleAfter ? $0 : nil }
        return (current, due)
    }

    /// The next moment the watch should be woken for (a background refresh asks for it).
    static func nextWake(_ cues: [MajalWristCue], after now: Date, taken: Set<String>) -> Date? {
        cues.filter { $0.at > now && !taken.contains($0.id) }.map(\.at).min()
    }
}
