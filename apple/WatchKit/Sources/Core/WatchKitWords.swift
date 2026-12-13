import Foundation

// MARK: - The watch's words: the seven standard states and the shared lines
//
// Arabic first, with English. Short, plain lines for a glance; Arabic plurals counted properly; clock
// times in Latin digits, as the web and the iPhone apps write them. An app keeps the shape of this file and
// changes only its name and its nouns (`WatchKitWords.init`); the states below read the same everywhere:
//   1 waiting for the first reading · 2 signed out · 3 stale reading · 4 partial day · 5 holiday
//   6 empty day · 7 day ended.

struct WatchKitWords: Equatable {
    let arabic: Bool
    /// The app's name in this language (Arabic name; the English UI keeps its English name).
    let appName: String
    /// «لا محاضرات اليوم»: the empty day, and the holiday's title.
    let nothingToday: String
    /// «لا محاضرات»: the same on one short line.
    let nothingShort: String
    /// «انتهت محاضرات اليوم»: every item of the day is over.
    let dayDone: String
    /// «عطلة نهاية الأسبوع»: the line under the holiday's title.
    let holiday: String

    init(arabic: Bool, appName: String, nothingToday: String, nothingShort: String, dayDone: String, holiday: String) {
        self.arabic = arabic
        self.appName = appName
        self.nothingToday = nothingToday
        self.nothingShort = nothingShort
        self.dayDone = dayDone
        self.holiday = holiday
    }

    /// An app with no nouns of its own yet.
    static func plain(arabic: Bool, appName: String) -> WatchKitWords {
        WatchKitWords(arabic: arabic, appName: appName,
                      nothingToday: arabic ? "لا شيء اليوم" : "Nothing today",
                      nothingShort: arabic ? "لا شيء" : "Nothing",
                      dayDone: arabic ? "انتهى اليوم" : "Today is over",
                      holiday: arabic ? "عطلة" : "It's a day off")
    }

    /// The words of the language the watch app runs in (its bundle's preferred localization; Arabic by default).
    static func isArabic(bundle: Bundle = .main) -> Bool {
        (bundle.preferredLocalizations.first ?? "ar").hasPrefix("ar")
    }

    // MARK: The states

    var today: String { arabic ? "اليوم" : "Today" }
    /// 2 · signed out.
    var signIn: String { arabic ? "سجّل الدخول من تطبيق الآيفون" : "Sign in on the iPhone app" }
    /// 1 · waiting for the first reading.
    var waiting: String { arabic ? "افتح \(appName) على الآيفون" : "Open \(appName) on your iPhone" }
    var waitingDetail: String { arabic ? "يصل جدولك إلى الساعة بعد أول فتح." : "Your schedule comes over after you open it once." }
    /// 3 · a reading from an earlier day.
    var stale: String { arabic ? "لم يصل جدول اليوم بعد" : "Today's schedule hasn't arrived" }
    var staleDetail: String { arabic ? "افتح \(appName) على الآيفون ليصل." : "Open \(appName) on your iPhone to bring it over." }
    /// 4 · the cap left the rest of the day on the iPhone.
    var partial: String { arabic ? "بقية اليوم على الآيفون" : "The rest of today is on your iPhone" }
    var partialDetail: String { arabic ? "افتح \(appName) على الآيفون لتصل." : "Open \(appName) on your iPhone to bring it over." }
    var openPhoneShort: String { arabic ? "افتح الآيفون" : "Open iPhone" }
    /// The handoff button's label.
    var openOnPhone: String { arabic ? "افتح على الآيفون" : "Open on iPhone" }

    /// «آخر تحديث اليوم 09:10» / "Updated Today 09:10".
    func lastUpdate(_ when: String) -> String { arabic ? "آخر تحديث \(when)" : "Updated \(when)" }

    /// The lines of one state card (nil for a day with something to show).
    struct Lines: Equatable {
        let title: String
        let detail: String?
        let footnote: String?
    }

    /// The card for a state that has no item to count down to; nil while an item is in focus.
    func card(for day: WatchDay, now: Date, zone: TimeZone) -> Lines? {
        switch day {
        case .focus: return nil
        case .finished: return Lines(title: dayDone, detail: nil, footnote: nil)
        case .weekend: return Lines(title: nothingToday, detail: holiday, footnote: nil)
        case .empty: return Lines(title: nothingToday, detail: nil, footnote: nil)
        case .signedOut: return Lines(title: signIn, detail: nil, footnote: nil)
        case .waiting: return Lines(title: waiting, detail: waitingDetail, footnote: nil)
        case .stale(let read): return Lines(title: stale, detail: staleDetail, footnote: lastUpdate(when(read, now: now, zone: zone)))
        case .partial(let read): return Lines(title: partial, detail: partialDetail, footnote: lastUpdate(when(read, now: now, zone: zone)))
        }
    }

    /// The short line of a state on a face or a card (nothing to count down to).
    func shortLine(for day: WatchDay) -> String {
        switch day {
        case .waiting, .stale, .partial: return openPhoneShort
        case .signedOut: return signIn
        case .weekend, .empty: return nothingShort
        case .finished: return dayDone
        case .focus: return ""
        }
    }

    /// «والباقي على الآيفون فقط · 12»: how much of the day the cap kept on the iPhone.
    func phoneOnly(_ n: Int) -> String {
        arabic ? "على الآيفون فقط: \(n)" : "On the iPhone only: \(n)"
    }

    // MARK: Numbers

    /// «3 من 5» / "3 of 5": a group's progress.
    func group(_ done: Int, of total: Int) -> String {
        arabic ? "\(done) من \(total)" : "\(done) of \(total)"
    }

    /// «الخطوة 4 من 12» / "Step 4 of 12".
    func step(_ n: Int, of total: Int) -> String {
        arabic ? "الخطوة \(n) من \(total)" : "Step \(n) of \(total)"
    }

    /// «بعد 3» / "3 ahead"; «تفضّل الآن» / "Your turn" when it is the person's turn.
    func ahead(_ n: Int) -> String {
        if n <= 0 { return arabic ? "تفضّل الآن" : "Your turn" }
        return arabic ? "بعد \(n)" : "\(n) ahead"
    }

    /// «ينتظرك: 8» / "8 waiting": a count that waits for the person, capped at 99+.
    func waitingCount(_ n: Int) -> String {
        let shown = n > 99 ? "99+" : String(max(n, 0))
        return arabic ? "ينتظرك: \(shown)" : "\(shown) waiting"
    }

    // MARK: Times

    /// «اليوم 10:00» · «أمس 21:40» · «غداً 08:00» · «الأحد 21:40», on the day's own calendar.
    func when(_ date: Date, now: Date, zone: TimeZone) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = zone
        let days = cal.dateComponents([.day], from: cal.startOfDay(for: now), to: cal.startOfDay(for: date)).day ?? 0
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = zone
        f.dateFormat = "HH:mm"
        let clock = f.string(from: date)
        let prefix: String
        switch days {
        case 0: prefix = today
        case -1: prefix = arabic ? "أمس" : "Yesterday"
        case 1: prefix = arabic ? "غداً" : "Tomorrow"
        default:
            let weekday = cal.component(.weekday, from: date) - 1
            let ar = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]
            let en = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
            prefix = (arabic ? ar : en)[((weekday % 7) + 7) % 7]
        }
        return "\(prefix) \(clock)"
    }

    /// A span in words: «25 دقيقة» · «ساعتان و10 دقائق» · "1 hour 5 minutes" (rounded up to the minute).
    func duration(_ seconds: TimeInterval) -> String {
        let minutes = Int((max(seconds, 0) / 60).rounded(.up))
        let h = minutes / 60, m = minutes % 60
        if arabic {
            func hours(_ n: Int) -> String {
                switch n { case 1: return "ساعة واحدة"; case 2: return "ساعتان"; case 3...10: return "\(n) ساعات"; default: return "\(n) ساعة" }
            }
            func mins(_ n: Int) -> String {
                switch n { case ...0: return "أقل من دقيقة"; case 1: return "دقيقة واحدة"; case 2: return "دقيقتان"; case 3...10: return "\(n) دقائق"; default: return "\(n) دقيقة" }
            }
            if h == 0 { return mins(m) }
            return m == 0 ? hours(h) : "\(hours(h)) و\(mins(m))"
        }
        func hours(_ n: Int) -> String { n == 1 ? "1 hour" : "\(n) hours" }
        func mins(_ n: Int) -> String { n <= 0 ? "less than a minute" : (n == 1 ? "1 minute" : "\(n) minutes") }
        if h == 0 { return mins(m) }
        return m == 0 ? hours(h) : "\(hours(h)) \(mins(m))"
    }
}
