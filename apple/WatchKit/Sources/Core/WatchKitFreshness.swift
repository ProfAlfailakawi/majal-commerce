import Foundation

// MARK: - How old the watch's reading is, said honestly
//
// Every screen and face knows the age of its reading. An old one is written «آخر تحديث 9:10» and is never
// shown as if it were now; a counter whose moment has passed, or whose reading is too old to trust, never
// sits frozen at «0:00».

enum WatchKitFreshness {
    /// A reading this young needs no line of its own.
    static let freshFor: TimeInterval = 15 * 60
    /// A counter is only drawn from a reading younger than this (older: the last-update line instead).
    static let counterTrustFor: TimeInterval = 12 * 3600

    enum Level: String, Equatable { case fresh, aging, old }

    /// Seconds since the iPhone read the day; never negative (a clock a little ahead is not "from the future").
    static func age(of readAt: Date, at now: Date) -> TimeInterval { max(now.timeIntervalSince(readAt), 0) }

    /// Fresh for a quarter of an hour, aging until three hours, old after.
    static func level(of readAt: Date, at now: Date) -> Level {
        let a = age(of: readAt, at: now)
        if a <= freshFor { return .fresh }
        return a <= 3 * 3600 ? .aging : .old
    }

    /// «آخر تحديث 09:10» / "Updated 09:10": the clock only, on the day's own clock.
    static func updatedClock(_ readAt: Date, zone: TimeZone, words: WatchKitWords) -> String {
        words.lastUpdate(clock(readAt, zone: zone))
    }

    /// «آخر تحديث اليوم 09:10» / «آخر تحديث أمس 21:40»: with the day when it is not today.
    static func updatedLine(_ readAt: Date, now: Date, zone: TimeZone, words: WatchKitWords) -> String {
        words.lastUpdate(words.when(readAt, now: now, zone: zone))
    }

    /// The line to show under a reading: nil while it is fresh.
    static func line(for readAt: Date, now: Date, zone: TimeZone, words: WatchKitWords) -> String? {
        level(of: readAt, at: now) == .fresh ? nil : updatedLine(readAt, now: now, zone: zone, words: words)
    }

    static func clock(_ date: Date, zone: TimeZone) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = zone
        f.dateFormat = "HH:mm"
        return f.string(from: date)
    }

    // MARK: A counter that never freezes

    enum Counter: Equatable {
        /// Draw a live count to the deadline (`Text(timerInterval:)` over this range).
        case counting(ClosedRange<Date>)
        /// The moment has come (from a reading young enough to trust): say so in words, never «0:00».
        case reached
        /// The reading is too old to count from: show the last-update line.
        case unavailable
    }

    static func counter(to deadline: Date, now: Date, readAt: Date) -> Counter {
        if age(of: readAt, at: now) > counterTrustFor { return .unavailable }
        if deadline <= now { return .reached }
        return .counting(now...deadline)
    }
}
