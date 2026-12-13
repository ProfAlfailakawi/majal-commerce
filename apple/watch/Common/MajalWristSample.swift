import Foundation

// MARK: - Sample readings for the gallery and for review on a simulator (never real data, never sent anywhere)

enum MajalWristSample {
    static let names = ["consumer", "open", "order", "creator", "owner", "kitchen", "supervisor", "finance", "waiting", "stale", "signedout"]

    static func snapshot(_ name: String, at now: Date) -> WatchSnapshot? {
        let zone = TimeZone.current
        func make(_ f: MajalWristFacts, _ openings: [Date] = [], readAt: Date? = nil) -> WatchSnapshot {
            MajalWristBuilder.snapshot(facts: f, openings: openings, readAt: readAt ?? now, now: readAt ?? now, zone: zone)
        }
        switch name {
        case "waiting": return nil
        case "signedout": return .signedOut(at: now, zone: zone)
        case "stale": return make(MajalWristFacts(role: .kitchen, handover: 3), readAt: now.addingTimeInterval(-26 * 3600))
        case "open": return make(MajalWristFacts(role: .consumer, openNow: 1), [now.addingTimeInterval(-5 * 60)])
        case "order": return make(MajalWristFacts(role: .consumer, order: .preparing))
        case "creator": return make(MajalWristFacts(role: .creator, decisions: 2, soldPercent: 64))
        case "owner": return make(MajalWristFacts(role: .owner, decisions: 0, handover: 5, oldestSince: now.addingTimeInterval(-25 * 60)))
        case "kitchen": return make(MajalWristFacts(role: .kitchen, handover: 4, oldestSince: now.addingTimeInterval(-12 * 60)))
        case "supervisor": return make(MajalWristFacts(role: .supervisor, decisions: 7))
        case "finance": return make(MajalWristFacts(role: .finance))
        default: return make(MajalWristFacts(role: .consumer), [now.addingTimeInterval(42 * 60), now.addingTimeInterval(26 * 3600)])
        }
    }
}
