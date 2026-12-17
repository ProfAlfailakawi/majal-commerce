// GlanceKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation

// MARK: - How old a reading is

enum GlanceAge: Equatable, Sendable { case fresh, old, expired }

/// When a reading stops being shown as current, and when its numbers stop being shown at all.
struct GlanceLimits: Equatable, Sendable {
    var old: TimeInterval
    var expired: TimeInterval
    init(oldMinutes: Double, expiredMinutes: Double) {
        old = oldMinutes * 60
        expired = max(oldMinutes, expiredMinutes) * 60
    }

    /// A reading from the future (the phone's clock was moved) counts as just taken.
    func age(of updatedAt: Date, at now: Date) -> GlanceAge {
        let passed = now.timeIntervalSince(updatedAt)
        if passed >= expired { return .expired }
        return passed >= old ? .old : .fresh
    }
}

enum GlanceSchedule {
    /// The instants a timeline needs: now, the app's own moments, and the two at which the reading changes face by itself,
    /// so a widget that cannot reach the network still stops claiming to be current.
    static func dates(now: Date, updatedAt: Date?, limits: GlanceLimits, moments: [Date] = [], cap: Int = 40) -> [Date] {
        var all = moments
        if let updatedAt { all += [updatedAt.addingTimeInterval(limits.old), updatedAt.addingTimeInterval(limits.expired)] }
        let later = Set(all.filter { $0 > now }).sorted()
        return [now] + later.prefix(max(0, cap - 1))
    }

    /// When to ask the system for the next reading. It decides the real time; asking more often only spends the day's budget.
    static func reload(now: Date, active: Bool, failed: Bool = false) -> Date {
        now.addingTimeInterval(active || failed ? 30 * 60 : 4 * 60 * 60)
    }
}

// MARK: - The widget's own key

enum GlanceKey {
    /// 32 random bytes as hex. It opens one thing only: this device's words-only reading.
    static func make() -> String {
        var generator = SystemRandomNumberGenerator()
        return (0..<32).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max, using: &generator)) }.joined()
    }
    static func isValid(_ key: String) -> Bool {
        key.count == 64 && key.utf8.allSatisfy { ($0 >= 48 && $0 <= 57) || ($0 >= 97 && $0 <= 102) }
    }
}

// MARK: - The server's answer

private struct GlanceEnvelope<Reading: Decodable>: Decodable { var reading: Reading?; var hash: String?; var same: Bool? }

enum GlanceAnswer<Reading: Equatable>: Equatable {
    case reading(Reading, hash: String)
    /// Nothing changed since the hash the phone sent; the saved reading is current again.
    case same
    /// Signed in, with nothing to show.
    case empty
    /// The key was withdrawn or the person lost access: what is saved must go.
    case refused
    /// No answer, or one that says nothing about the reading: keep what is saved, with its age.
    case failed

    static func decode(status: Int?, data: Data?, decoder: JSONDecoder) -> GlanceAnswer where Reading: Decodable {
        guard let status else { return .failed }
        if status == 401 || status == 403 { return .refused }
        if status == 204 { return .empty }
        guard status == 200, let data, let e = try? decoder.decode(GlanceEnvelope<Reading>.self, from: data) else { return .failed }
        if e.same == true { return .same }
        guard let r = e.reading else { return .failed }
        return .reading(r, hash: e.hash ?? "")
    }
}

/// What is kept on the phone between two drawings.
struct GlanceSaved<Reading: Codable & Equatable>: Codable, Equatable {
    var reading: Reading
    var hash: String
    /// When the server last said this is the current reading.
    var checkedAt: Date
}
