import Foundation

// MARK: - What the iPhone hands the Apple Watch (WatchKit: shared, byte-identical in every app)
//
// One compact reading of the day: the same reading the iPhone app's widgets and Live Activity already
// show. It carries no account, no cookie and no token, and the watch makes no network calls. The iPhone
// sends it with WatchConnectivity (the application context, plus a complication transfer when the item
// the watch shows has changed); the watch keeps the newest one in a keychain item its complications read
// too (keychain sharing, no App Group). See apple/WatchKit/README.md and WRIST.md.
//
// Generic on purpose: an item is anything with a title, a short code, a place, a start and an end, and
// optionally a symbol, a state word and a count. Another app maps its own reading onto `WatchItem` and
// keeps the rest of this file as it is. The wrist never gets amounts, names, addresses, phones, grades,
// ranking or question text: the app's own mapping decides what goes into `title`, `code` and `place`.

/// One timed item of the day.
struct WatchItem: Codable, Hashable, Identifiable {
    /// Stable for this occurrence (SCHEDULE: the lecture's key, its row and its start).
    var id: String
    /// The row it came from. A lecture moved to another hour or hall keeps it, which is how a change is seen.
    var source: String
    var title: String
    var code: String
    var place: String
    var start: Date
    var end: Date
    /// An SF Symbol name for this item; empty means the app's own default symbol.
    var symbol: String = ""
    /// One short state word the app defines (a key, never a sentence); empty means none.
    var state: String = ""
    /// A count that belongs to the item (people waiting, items left); 0 means none.
    var count: Int = 0

    init(id: String, source: String, title: String, code: String, place: String, start: Date, end: Date,
         symbol: String = "", state: String = "", count: Int = 0) {
        self.id = id
        self.source = source
        self.title = title
        self.code = code
        self.place = place
        self.start = start
        self.end = end
        self.symbol = symbol
        self.state = state
        self.count = count
    }

    // Lenient on purpose: the three added fields are optional on the wire, so a snapshot from an older iPhone build still reads.
    private enum CodingKeys: String, CodingKey { case id, source, title, code, place, start, end, symbol, state, count }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        source = try c.decode(String.self, forKey: .source)
        title = try c.decode(String.self, forKey: .title)
        code = try c.decode(String.self, forKey: .code)
        place = try c.decode(String.self, forKey: .place)
        start = try c.decode(Date.self, forKey: .start)
        end = try c.decode(Date.self, forKey: .end)
        symbol = try c.decodeIfPresent(String.self, forKey: .symbol) ?? ""
        state = try c.decodeIfPresent(String.self, forKey: .state) ?? ""
        count = max(try c.decodeIfPresent(Int.self, forKey: .count) ?? 0, 0)
    }

    /// The three added fields are written only when they carry something, so an app that does not use them sends exactly what it always sent.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(source, forKey: .source)
        try c.encode(title, forKey: .title)
        try c.encode(code, forKey: .code)
        try c.encode(place, forKey: .place)
        try c.encode(start, forKey: .start)
        try c.encode(end, forKey: .end)
        if !symbol.isEmpty { try c.encode(symbol, forKey: .symbol) }
        if !state.isEmpty { try c.encode(state, forKey: .state) }
        if count > 0 { try c.encode(count, forKey: .count) }
    }

    enum Phase: String, Codable { case done, running, upcoming }

    func phase(at date: Date) -> Phase { date >= end ? .done : (date >= start ? .running : .upcoming) }

    /// The name to show: the title, else the code.
    var name: String { title.isEmpty ? code : title }
}

struct WatchSnapshot: Codable, Equatable {
    /// The format's version. Fields are only ever added, each with a default, so any watch build reads any snapshot.
    static let format = 1
    /// The one key of every WatchConnectivity dictionary that carries a snapshot (context, user info, reply).
    static let payloadKey = "snapshot"
    /// The watch's request for the current snapshot (`sendMessage`), answered by the iPhone app.
    static let requestKey = "want"
    /// At most this many items cross (about 12 KB): the day can be a whole department's (see `make`).
    static let limit = 60

    enum Status: String, Codable { case signedIn, signedOut }

    var format: Int = WatchSnapshot.format
    var status: Status
    /// When the iPhone read the day. The watch shows it, and calls the reading stale on a later day.
    var readAt: Date
    /// When the iPhone sent it: the newest one wins on the watch.
    var sentAt: Date
    /// The time zone the day belongs to (SCHEDULE: Asia/Kuwait). Days and clock times are counted in it.
    var zone: String
    var term: String = ""
    /// The reading's day is a weekend (it only counts on that same day).
    var weekend: Bool = false
    /// The day's items in time order: at most `limit`, chosen around the moment of sending.
    var items: [WatchItem] = []
    /// How many items the day has in all.
    var total: Int = 0
    /// How many of the day's items come after the last one in `items` (the cap left them out).
    var beyond: Int = 0
    /// The «تغييرات الجدول» count as the app shows it; nil when this role has no such screen.
    var badge: Int? = nil
    /// Items (ids in `items`) whose time or place changed since the day's first reading, or that were added since.
    var changed: [String] = []
    /// How many of the day's items were removed since its first reading.
    var dropped: Int = 0

    init(status: Status, readAt: Date, sentAt: Date, zone: String, term: String = "", weekend: Bool = false,
         items: [WatchItem] = [], total: Int = 0, beyond: Int = 0, badge: Int? = nil, changed: [String] = [], dropped: Int = 0) {
        self.status = status
        self.readAt = readAt
        self.sentAt = sentAt
        self.zone = zone
        self.term = term
        self.weekend = weekend
        self.items = items
        self.total = total
        self.beyond = beyond
        self.badge = badge
        self.changed = changed
        self.dropped = dropped
    }

    // Lenient on purpose: a watch that missed an update still reads what a newer iPhone sends.
    private enum CodingKeys: String, CodingKey {
        case format, status, readAt, sentAt, zone, term, weekend, items, total, beyond, badge, changed, dropped
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        format = try c.decodeIfPresent(Int.self, forKey: .format) ?? 1
        // A status this build does not know is read as signed out: nothing is shown rather than something wrong.
        if let raw = try c.decodeIfPresent(String.self, forKey: .status) { status = Status(rawValue: raw) ?? .signedOut } else { status = .signedIn }
        readAt = try c.decode(Date.self, forKey: .readAt)
        sentAt = try c.decodeIfPresent(Date.self, forKey: .sentAt) ?? readAt
        zone = try c.decodeIfPresent(String.self, forKey: .zone) ?? TimeZone.current.identifier
        term = try c.decodeIfPresent(String.self, forKey: .term) ?? ""
        weekend = try c.decodeIfPresent(Bool.self, forKey: .weekend) ?? false
        // An item that does not end after it starts is dropped rather than drawn wrong.
        items = (try c.decodeIfPresent([WatchItem].self, forKey: .items) ?? []).filter { $0.end > $0.start }
        total = max(try c.decodeIfPresent(Int.self, forKey: .total) ?? items.count, items.count)
        beyond = max(try c.decodeIfPresent(Int.self, forKey: .beyond) ?? 0, 0)
        badge = try c.decodeIfPresent(Int.self, forKey: .badge)
        changed = try c.decodeIfPresent([String].self, forKey: .changed) ?? []
        dropped = max(try c.decodeIfPresent(Int.self, forKey: .dropped) ?? 0, 0)
    }
}

// MARK: - Building a snapshot (iPhone side)

extension WatchSnapshot {
    /// The watch is told the person signed out: it forgets the day and asks them to sign in on the iPhone.
    static func signedOut(at now: Date, zone: TimeZone) -> WatchSnapshot {
        WatchSnapshot(status: .signedOut, readAt: now, sentAt: now, zone: zone.identifier)
    }

    /// What the iPhone may tell the watch. A reading when it has one. «Signed out» only when the app itself
    /// forgot the account (sign-out or another person). Otherwise nothing: a reading it cannot open right now
    /// (the keychain is locked until the first unlock after a restart) is not a sign-out, and the watch keeps
    /// the day it has rather than asking someone who is signed in to sign in.
    static func outgoing(reading: WatchSnapshot?, forgotten: Bool, at now: Date, zone: TimeZone) -> WatchSnapshot? {
        if let reading { return reading }
        return forgotten ? .signedOut(at: now, zone: zone) : nil
    }

    /// A signed-in reading of the day. `all` is the whole day; at most `limit` items cross, chosen so the
    /// running and coming ones are always there (with up to two finished ones before them for context).
    static func make(readAt: Date, sentAt: Date, zone: TimeZone, term: String, weekend: Bool, all: [WatchItem],
                     badge: Int?, changed: Set<String> = [], dropped: Int = 0, limit: Int = WatchSnapshot.limit) -> WatchSnapshot {
        var day = all.filter { $0.end > $0.start }
            .map { item -> WatchItem in
                var i = item
                i.title = clip(i.title, 80)
                i.code = clip(i.code, 24)
                i.place = clip(i.place, 48)
                i.symbol = clip(i.symbol, 48)
                i.state = clip(i.state, 24)
                i.count = max(i.count, 0)
                return i
            }
            .sorted { ($0.start, $0.id) < ($1.start, $1.id) }
        // Two rows without an id at the same start would share one: the watch draws each once.
        var seen: [String: Int] = [:]
        day = day.map { item in
            var i = item
            let n = seen[i.id, default: 0]
            seen[i.id] = n + 1
            if n > 0 { i.id += "#\(n)" }
            return i
        }
        let window = Self.window(day, around: sentAt, limit: max(limit, 1))
        let kept = Array(day[window])
        return WatchSnapshot(status: .signedIn, readAt: readAt, sentAt: sentAt, zone: zone.identifier,
                             term: clip(term, 60), weekend: weekend, items: kept, total: day.count,
                             beyond: day.count - window.upperBound, badge: badge.map { max($0, 0) },
                             changed: kept.filter { changed.contains($0.id) }.map(\.id), dropped: max(dropped, 0))
    }

    /// Which part of the day crosses when it is longer than `limit`.
    static func window(_ day: [WatchItem], around now: Date, limit: Int) -> Range<Int> {
        guard day.count > limit else { return 0..<day.count }
        let firstOpen = day.firstIndex { $0.end > now } ?? day.count
        let start = min(max(firstOpen - 2, 0), day.count - limit)
        return start..<(start + limit)
    }

    private static func clip(_ s: String, _ n: Int) -> String {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.count > n ? String(t.prefix(n - 1)) + "…" : t
    }
}

// MARK: - The 60-item cap and "phone only"

extension WatchSnapshot {
    /// How many of the day's items did not cross (the cap left them out): they are only on the iPhone.
    var phoneOnly: Int { max(total - items.count, 0) }

    /// Some of the day is only on the iPhone.
    var hasPhoneOnly: Bool { phoneOnly > 0 }
}

// MARK: - Days and clocks, in the day's own time zone

extension WatchSnapshot {
    var timeZone: TimeZone { TimeZone(identifier: zone) ?? .current }

    var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = timeZone
        return c
    }

    /// The reading belongs to `now`'s day.
    func isCurrent(at now: Date) -> Bool { calendar.isDate(readAt, inSameDayAs: now) }

    /// The first moment of the day after `now`'s (a reading turns stale then).
    func nextDay(after now: Date) -> Date {
        let cal = calendar
        return cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: now)) ?? now.addingTimeInterval(24 * 3600)
    }

    /// The day's items that fall on `now`'s day, in time order.
    func items(on now: Date) -> [WatchItem] {
        let cal = calendar
        return items.filter { cal.isDate($0.start, inSameDayAs: now) }
    }

    /// «08:30» on the day's own clock (Latin digits, as the web and the iPhone app write times).
    func clock(_ date: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = timeZone
        f.dateFormat = "HH:mm"
        return f.string(from: date)
    }

    /// The calendar day of `date` as yyyy-MM-dd (the iPhone keeps its change ledger per day with it).
    func dayKey(_ date: Date) -> String { Self.dayKey(date, zone: timeZone) }

    static func dayKey(_ date: Date, zone: TimeZone) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = zone
        let c = cal.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }
}

// MARK: - What the watch says at a given moment

/// The running item, else the next one, with where it sits in the day.
struct WatchFocus: Equatable {
    let item: WatchItem
    let running: Bool
    /// Its place in the day's list as the watch has it (from 0), and that list's length.
    let index: Int
    let count: Int
    /// How many of the day's items start after it (the ones the cap left out included).
    let after: Int

    /// What `Text(timerInterval:countsDown: true)` counts: down to the start before it begins, down to the end while it runs.
    func countdown(from now: Date) -> ClosedRange<Date> {
        running ? item.start...max(item.start, item.end) : min(now, item.start)...item.start
    }

    /// A live countdown is shown while it runs and when it starts within `window` (three hours: the iPhone widgets' rule).
    func showsCountdown(at now: Date, window: TimeInterval = 3 * 3600) -> Bool {
        running || item.start.timeIntervalSince(now) <= window
    }

    /// Seconds left: to the start, or to the end while it runs. Never negative.
    func remaining(at now: Date) -> TimeInterval {
        max((running ? item.end : item.start).timeIntervalSince(now), 0)
    }

    /// How much of a running item has passed, from 0 to 1 (0 before it starts).
    func progress(at now: Date) -> Double {
        let span = item.end.timeIntervalSince(item.start)
        guard running, span > 0 else { return 0 }
        return min(max(now.timeIntervalSince(item.start) / span, 0), 1)
    }
}

enum WatchDay: Equatable {
    /// Nothing has come from the iPhone yet.
    case waiting
    /// The iPhone app is signed out.
    case signedOut
    /// The last reading is from an earlier day, so today's items are not known. Carries when it was read.
    case stale(Date)
    /// The items that crossed are over, and the day has more that did not (a very long day). Carries when it was read.
    case partial(Date)
    case weekend
    /// No items today.
    case empty
    /// Today's items are all over.
    case finished
    case focus(WatchFocus)

    /// The watch has today's list to draw (a timeline under the state).
    var hasDay: Bool {
        switch self {
        case .finished, .focus: return true
        default: return false
        }
    }
}

extension WatchSnapshot {
    /// The running item, else the next one today (the iPhone widgets choose the same way: the first running
    /// one in time order, else the earliest to start). Nil when none is left.
    func focus(at now: Date) -> WatchFocus? {
        let list = items(on: now)
        let pick: (Int, Bool)?
        if let i = list.firstIndex(where: { $0.start <= now && $0.end > now }) {
            pick = (i, true)
        } else if let i = list.indices.filter({ list[$0].start > now }).min(by: { list[$0].start < list[$1].start }) {
            pick = (i, false)
        } else {
            pick = nil
        }
        guard let (i, running) = pick else { return nil }
        let item = list[i]
        let after = list.filter { $0.start > item.start }.count + beyond
        return WatchFocus(item: item, running: running, index: i, count: list.count, after: after)
    }

    /// What the watch shows at `now`. `snapshot` is nil until the first one arrives.
    static func day(_ snapshot: WatchSnapshot?, at now: Date) -> WatchDay {
        guard let s = snapshot else { return .waiting }
        if s.status == .signedOut { return .signedOut }
        guard s.isCurrent(at: now) else { return .stale(s.readAt) }
        if let f = s.focus(at: now) { return .focus(f) }
        if s.beyond > 0 { return .partial(s.readAt) }
        if !s.items(on: now).isEmpty { return .finished }
        return s.weekend ? .weekend : .empty
    }

    /// Something changed in today's schedule: the app's own «تغييرات الجدول» count, or a lecture moved, added or removed today.
    /// Only for a reading of today: an older count is not shown as if it were current.
    func hasChanges(at now: Date) -> Bool {
        guard status == .signedIn, isCurrent(at: now) else { return false }
        return (badge ?? 0) > 0 || !changed.isEmpty || dropped > 0
    }

    func isChanged(_ item: WatchItem) -> Bool { changed.contains(item.id) }
}

// MARK: - Complications and the Smart Stack

extension WatchSnapshot {
    /// When what the watch says changes after `now`: every start and end of the day, the moments a coming
    /// item gets near (three hours before it the countdown appears; an hour and a quarter of an hour before
    /// it the Smart Stack ranks it higher), and the next midnight, when the reading turns stale. `now` comes first.
    func timelineDates(from now: Date, limit: Int = 60) -> [Date] {
        let midnight = nextDay(after: now)
        var dates: Set<Date> = [midnight]
        if status == .signedIn, isCurrent(at: now) {
            for item in items(on: now) {
                dates.formUnion([-10_800.0, -3_600.0, -900.0].map { item.start.addingTimeInterval($0) } + [item.start, item.end])
            }
        }
        let later = dates.filter { $0 > now && $0 <= midnight }.sorted()
        return [now] + later.prefix(max(limit - 1, 0))
    }

    /// How much the Smart Stack should want the widget at `date`: 1 while an item runs, 0.9 in the quarter
    /// hour before the next, 0.6 in the hour before, 0.2 when the next is later today, 0 otherwise.
    func relevance(at date: Date) -> Float {
        guard case .focus(let f) = WatchSnapshot.day(self, at: date) else { return 0 }
        if f.running { return 1 }
        let lead = f.item.start.timeIntervalSince(date)
        if lead <= 15 * 60 { return 0.9 }
        if lead <= 60 * 60 { return 0.6 }
        return 0.2
    }

    /// The spans in which the widget is worth suggesting: from `lead` before each item still to come today until it ends.
    func relevantSpans(from now: Date, lead: TimeInterval = 45 * 60) -> [DateInterval] {
        guard status == .signedIn, isCurrent(at: now) else { return [] }
        return items(on: now).filter { $0.end > now }.map { item in
            DateInterval(start: max(item.start.addingTimeInterval(-lead), now), end: item.end)
        }
    }

    /// What the complications show at `now`, reduced to what matters for them.
    enum Glance: Equatable {
        case state(String)
        case item(id: String, name: String, place: String, start: Date, end: Date, running: Bool)
    }

    func glance(at now: Date) -> Glance { Self.glance(self, at: now) }

    static func glance(_ s: WatchSnapshot?, at now: Date) -> Glance {
        switch day(s, at: now) {
        case .focus(let f):
            return .item(id: f.item.id, name: f.item.name, place: f.item.place, start: f.item.start, end: f.item.end, running: f.running)
        case .waiting: return .state("waiting")
        case .signedOut: return .state("signedOut")
        case .stale: return .state("stale")
        case .partial: return .state("partial")
        case .weekend: return .state("weekend")
        case .empty: return .state("empty")
        case .finished: return .state("finished")
        }
    }

    /// The watch's complications are wrong right now unless they move: what they would show at `now` differs
    /// between what the watch has and the new reading. The iPhone then spends a complication transfer.
    static func focusChanged(from old: WatchSnapshot?, to new: WatchSnapshot, at now: Date) -> Bool {
        glance(old, at: now) != glance(new, at: now)
    }
}

// MARK: - Crossing the wire

extension WatchSnapshot {
    func encoded() -> Data? {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .secondsSince1970
        e.outputFormatting = [.sortedKeys]
        return try? e.encode(self)
    }

    static func decoded(_ data: Data) -> WatchSnapshot? {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .secondsSince1970
        return try? d.decode(WatchSnapshot.self, from: data)
    }

    /// The dictionary WatchConnectivity carries: one Data value under `payloadKey`.
    var payload: [String: Any]? { encoded().map { [Self.payloadKey: $0] } }

    static func from(payload: [String: Any]) -> WatchSnapshot? {
        (payload[payloadKey] as? Data).flatMap(decoded)
    }

    /// The newest wins: sent later, or (sent at the same moment) read later.
    func isNewer(than other: WatchSnapshot?) -> Bool {
        guard let other else { return true }
        if sentAt != other.sentAt { return sentAt > other.sentAt }
        return readAt > other.readAt
    }

    /// The same as `other` apart from the moment it was read (on the same day) and sent: nothing new for the watch.
    func sameContent(as other: WatchSnapshot?) -> Bool {
        guard var o = other, o.zone == zone, dayKey(o.readAt) == dayKey(readAt) else { return false }
        o.readAt = readAt
        o.sentAt = sentAt
        return o == self
    }
}

// MARK: - What changed during the day (kept on the iPhone between readings)

/// The iPhone compares each reading of a day with the one before it. A lecture whose hour or hall moved,
/// or that appeared after the day's first reading, stays marked for the rest of that day; one that
/// disappeared is counted. A new day (or another account) starts clean.
struct WatchChangeLedger: Codable, Equatable {
    struct Mark: Codable, Equatable {
        var start: Date
        var end: Date
        var place: String
    }

    var day: String = ""
    /// The last reading's items, by source.
    var known: [String: Mark] = [:]
    /// Sources changed or added today.
    var changed: Set<String> = []
    /// Sources removed today.
    var dropped: Set<String> = []

    /// Takes a new reading of `day`. The first reading of a day only sets what the next ones are compared with.
    mutating func absorb(_ items: [WatchItem], day: String) {
        var now: [String: Mark] = [:]
        for item in items where now[item.source] == nil {
            now[item.source] = Mark(start: item.start, end: item.end, place: item.place)
        }
        guard day == self.day else {
            self = WatchChangeLedger(day: day, known: now, changed: [], dropped: [])
            return
        }
        for (source, mark) in now where known[source] != mark {
            changed.insert(source)   // moved, or new since the last reading
            dropped.remove(source)
        }
        for source in known.keys where now[source] == nil {
            dropped.insert(source)
            changed.remove(source)
        }
        known = now
    }

    /// The ids among `items` the watch marks as changed.
    func changedIDs(in items: [WatchItem]) -> Set<String> {
        Set(items.filter { changed.contains($0.source) }.map(\.id))
    }
}
