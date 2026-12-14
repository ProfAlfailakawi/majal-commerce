import Foundation

// MARK: - Haptics: three kinds, one per event, never at night (the rules; the one call is in WatchKitHapticPlayer.swift)
//
// • Three kinds for the whole family: «نداء» (move now), «تذكير» (it is getting close), «تم» (it ended well).
// • One haptic per event: an event id is remembered, so a second arrival of the same fact is silent.
// • Quiet hours (default 22:00–07:00 on the day's own clock, the person may change them) and Focus/Sleep stay silent.
// • Periodic refreshes never tap.

enum WatchHapticKind: String, Codable, CaseIterable {
    case call, reminder, done
}

/// Quiet hours on the day's own clock. The window may cross midnight (22:00 to 07:00).
struct WatchQuietHours: Codable, Equatable {
    var enabled: Bool = true
    /// Minutes after midnight.
    var startMinute: Int = 22 * 60
    var endMinute: Int = 7 * 60

    static let standard = WatchQuietHours()

    func contains(_ date: Date, zone: TimeZone) -> Bool {
        guard enabled, startMinute != endMinute else { return false }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = zone
        let c = cal.dateComponents([.hour, .minute], from: date)
        let minute = (c.hour ?? 0) * 60 + (c.minute ?? 0)
        if startMinute < endMinute { return minute >= startMinute && minute < endMinute }
        return minute >= startMinute || minute < endMinute
    }
}

extension WatchQuietHours {
    /// Where the person's own choice is kept, in this watch app's own defaults (nothing leaves the watch).
    static let choiceKey = "watchkit.quietHours.v1"

    /// The person's own choice on this watch; the standard 22:00–07:00 until they choose.
    static func chosen(in defaults: UserDefaults = .standard) -> WatchQuietHours {
        guard let data = defaults.data(forKey: choiceKey),
              let q = try? JSONDecoder().decode(WatchQuietHours.self, from: data) else { return .standard }
        return q.kept
    }

    static func choose(_ q: WatchQuietHours, in defaults: UserDefaults = .standard) {
        if let data = try? JSONEncoder().encode(q.kept) { defaults.set(data, forKey: choiceKey) }
    }

    /// The same choice with both ends inside one day.
    var kept: WatchQuietHours {
        WatchQuietHours(enabled: enabled, startMinute: Self.day(startMinute), endMinute: Self.day(endMinute))
    }

    /// «22:00–07:00», in Latin digits like every clock on the wrist.
    var span: String { "\(Self.clock(startMinute))–\(Self.clock(endMinute))" }

    static func clock(_ minute: Int) -> String {
        let m = day(minute)
        return String(format: "%02d:%02d", m / 60, m % 60)
    }

    private static func day(_ minute: Int) -> Int { ((minute % 1440) + 1440) % 1440 }
}

/// Which events already tapped. Kept small: the newest `cap` events, none older than `keepFor`.
struct WatchHapticLedger: Codable, Equatable {
    var fired: [String: Date] = [:]
    static let cap = 200
    static let keepFor: TimeInterval = 7 * 24 * 3600

    func has(_ eventID: String) -> Bool { fired[eventID] != nil }

    mutating func record(_ eventID: String, at now: Date) {
        fired[eventID] = now
        prune(at: now)
    }

    mutating func prune(at now: Date) {
        fired = fired.filter { now.timeIntervalSince($0.value) <= Self.keepFor }
        if fired.count > Self.cap {
            let keep = fired.sorted { ($0.value, $0.key) > ($1.value, $1.key) }.prefix(Self.cap)
            fired = Dictionary(uniqueKeysWithValues: keep.map { ($0.key, $0.value) })
        }
    }
}

enum WatchHapticVerdict: String, Equatable {
    case play
    /// Quiet hours, or the system's Focus/Sleep.
    case quiet
    /// This event already tapped once.
    case alreadyPlayed
    /// No event id: a tap that belongs to no event is not allowed.
    case noEvent
}

enum WatchHapticPolicy {
    /// Whether `eventID` may tap at `now`. `systemQuiet` is the Focus/Sleep state the caller can read.
    static func decide(eventID: String, at now: Date, zone: TimeZone, quiet: WatchQuietHours = .standard,
                       systemQuiet: Bool = false, ledger: WatchHapticLedger) -> WatchHapticVerdict {
        guard !eventID.isEmpty else { return .noEvent }
        if ledger.has(eventID) { return .alreadyPlayed }
        if systemQuiet || quiet.contains(now, zone: zone) { return .quiet }
        return .play
    }

    /// Decides, and when it says play records the event so it never taps twice.
    static func take(eventID: String, at now: Date, zone: TimeZone, quiet: WatchQuietHours = .standard,
                     systemQuiet: Bool = false, ledger: inout WatchHapticLedger) -> WatchHapticVerdict {
        let verdict = decide(eventID: eventID, at: now, zone: zone, quiet: quiet, systemQuiet: systemQuiet, ledger: ledger)
        if verdict == .play { ledger.record(eventID, at: now) }
        return verdict
    }
}
