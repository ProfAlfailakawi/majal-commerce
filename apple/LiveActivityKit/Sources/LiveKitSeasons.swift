// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation

// Phase 10 (charter 4.6): seasons are a colour touch and one small symbol, never a new structure. This file is the pure part: which
// season is it now? Everything is computed on the device, offline, with no network and no server field. Nothing here draws.
//
// - Ramadan comes from an embedded Umm al-Qura table (below). Outside the table's range the answer is `.none`, never a guess.
// - Exam and competition days are NOT known to the kit: the app injects them as `DateInterval`s (from its own data or the owner's
//   list). With no intervals injected, those two seasons never happen.
// - A season only chooses a tint and a symbol (`LiveSeasonVisual`). It never changes text, order, layout or any logo.

enum LiveSeason: String, CaseIterable, Codable, Sendable {
    case none, ramadan, exams, competition

    /// The most specific season wins: a competition day inside Ramadan shows the competition, not the moon.
    fileprivate var rank: Int {
        switch self {
        case .none: return 0
        case .ramadan: return 1
        case .exams: return 2
        case .competition: return 3
        }
    }
}

/// The colours (sRGB, 0...1) and the SF Symbol a season adds. System symbols only: never an image, never a logo.
struct LiveSeasonVisual: Equatable, Sendable {
    struct RGB: Equatable, Sendable { var r: Double; var g: Double; var b: Double }
    var symbol: String
    /// Used on light surfaces / dark surfaces. Both are chosen to be at least 3:1 against the surfaces the cards sit on
    /// (checked in the tests), because they colour a graphic and not body text.
    var light: RGB
    var dark: RGB

    static func of(_ season: LiveSeason) -> LiveSeasonVisual? {
        switch season {
        case .none: return nil
        case .ramadan: return LiveSeasonVisual(symbol: "moon.stars.fill", light: .init(r: 0.58, g: 0.40, b: 0.0), dark: .init(r: 0.96, g: 0.80, b: 0.36))
        case .exams: return LiveSeasonVisual(symbol: "pencil", light: .init(r: 0.22, g: 0.27, b: 0.72), dark: .init(r: 0.62, g: 0.68, b: 1.0))
        case .competition: return LiveSeasonVisual(symbol: "flag.fill", light: .init(r: 0.70, g: 0.20, b: 0.20), dark: .init(r: 1.0, g: 0.60, b: 0.55))
        }
    }

    /// WCAG relative luminance of a colour (sRGB).
    static func luminance(_ c: RGB) -> Double {
        func lin(_ v: Double) -> Double { v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
    }
    /// WCAG contrast ratio between two colours (1...21).
    static func contrast(_ a: RGB, _ b: RGB) -> Double {
        let la = luminance(a), lb = luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }
}

/// Exam and competition dates the app injects. Empty by default: the kit never invents them.
struct LiveSeasonWindows: Equatable, Sendable {
    var exams: [DateInterval] = []
    var competitions: [DateInterval] = []
    init(exams: [DateInterval] = [], competitions: [DateInterval] = []) {
        self.exams = exams
        self.competitions = competitions
    }
}

/// One civil (Gregorian) day as a number: days since 1970-01-01. Pure integer arithmetic, so it needs no Calendar.
enum LiveCivilDay {
    static func number(year: Int, month: Int, day: Int) -> Int {
        let y = month <= 2 ? year - 1 : year
        let era = (y >= 0 ? y : y - 399) / 400
        let yoe = y - era * 400
        let doy = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097 + doe - 719_468
    }

    /// The civil day of an instant, on the clock of `timeZone` (the person's day, not UTC's).
    static func number(of date: Date, timeZone: TimeZone) -> Int {
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = timeZone
        let c = gregorian.dateComponents([.year, .month, .day], from: date)
        return number(year: c.year ?? 1970, month: c.month ?? 1, day: c.day ?? 1)
    }
}

enum LiveSeasonCalendar {
    /// One Ramadan of the Umm al-Qura calendar: its first civil day and how many days it has (29 or 30).
    struct Ramadan: Equatable, Sendable {
        let hijriYear: Int
        let startYear: Int, startMonth: Int, startDay: Int
        let days: Int
        var firstDay: Int { LiveCivilDay.number(year: startYear, month: startMonth, day: startDay) }
        var lastDay: Int { firstDay + days - 1 }
    }

    /// Ramadan 1445 to 1465 AH (11 Mar 2024 to the end of Ramadan 2043). The first five rows (1445-1449) match the published
    /// Umm al-Qura dates (Wikipedia "Ramadan (calendar month)": 11 Mar 2024, 1 Mar 2025, 18 Feb 2026, 8 Feb 2027, 28 Jan 2028, with
    /// 30, 29, 30, 29, 29 days); every row equals the platform's `Calendar(identifier: .islamicUmmAlQura)`, and a test re-checks that.
    /// Umm al-Qura is the calendar's official civil table; a local moon sighting can start Ramadan a day earlier or later, which
    /// for a colour touch is harmless. Outside this range the answer is `.none`.
    static let table: [Ramadan] = [
        Ramadan(hijriYear: 1445, startYear: 2024, startMonth: 3, startDay: 11, days: 30),
        Ramadan(hijriYear: 1446, startYear: 2025, startMonth: 3, startDay: 1, days: 29),
        Ramadan(hijriYear: 1447, startYear: 2026, startMonth: 2, startDay: 18, days: 30),
        Ramadan(hijriYear: 1448, startYear: 2027, startMonth: 2, startDay: 8, days: 29),
        Ramadan(hijriYear: 1449, startYear: 2028, startMonth: 1, startDay: 28, days: 29),
        Ramadan(hijriYear: 1450, startYear: 2029, startMonth: 1, startDay: 16, days: 29),
        Ramadan(hijriYear: 1451, startYear: 2030, startMonth: 1, startDay: 5, days: 30),
        Ramadan(hijriYear: 1452, startYear: 2030, startMonth: 12, startDay: 26, days: 29),
        Ramadan(hijriYear: 1453, startYear: 2031, startMonth: 12, startDay: 16, days: 29),
        Ramadan(hijriYear: 1454, startYear: 2032, startMonth: 12, startDay: 4, days: 30),
        Ramadan(hijriYear: 1455, startYear: 2033, startMonth: 11, startDay: 23, days: 30),
        Ramadan(hijriYear: 1456, startYear: 2034, startMonth: 11, startDay: 12, days: 30),
        Ramadan(hijriYear: 1457, startYear: 2035, startMonth: 11, startDay: 1, days: 30),
        Ramadan(hijriYear: 1458, startYear: 2036, startMonth: 10, startDay: 21, days: 29),
        Ramadan(hijriYear: 1459, startYear: 2037, startMonth: 10, startDay: 10, days: 30),
        Ramadan(hijriYear: 1460, startYear: 2038, startMonth: 9, startDay: 30, days: 29),
        Ramadan(hijriYear: 1461, startYear: 2039, startMonth: 9, startDay: 19, days: 30),
        Ramadan(hijriYear: 1462, startYear: 2040, startMonth: 9, startDay: 8, days: 29),
        Ramadan(hijriYear: 1463, startYear: 2041, startMonth: 8, startDay: 28, days: 30),
        Ramadan(hijriYear: 1464, startYear: 2042, startMonth: 8, startDay: 17, days: 30),
        Ramadan(hijriYear: 1465, startYear: 2043, startMonth: 8, startDay: 6, days: 30),
    ]

    /// The first and last civil day the table answers for. Before or after it, `isRamadan` is false and `inTable` is false.
    static var coveredDays: ClosedRange<Int> { table[0].firstDay...table[table.count - 1].lastDay }

    static func inTable(day: Int) -> Bool { coveredDays.contains(day) }

    static func isRamadan(day: Int) -> Bool { table.contains { ($0.firstDay...$0.lastDay).contains(day) } }

    static func ramadan(containing day: Int) -> Ramadan? { table.first { ($0.firstDay...$0.lastDay).contains(day) } }

    /// The season at `now`. Pure: the clock, the time zone and the injected windows are arguments. Precedence: competition,
    /// exams, Ramadan, none. A window includes its start and excludes its end.
    static func current(now: Date, windows: LiveSeasonWindows = LiveSeasonWindows(), timeZone: TimeZone = .current) -> LiveSeason {
        if windows.competitions.contains(where: { contains($0, now) }) { return .competition }
        if windows.exams.contains(where: { contains($0, now) }) { return .exams }
        if isRamadan(day: LiveCivilDay.number(of: now, timeZone: timeZone)) { return .ramadan }
        return .none
    }

    private static func contains(_ interval: DateInterval, _ date: Date) -> Bool {
        date >= interval.start && date < interval.end
    }
}
