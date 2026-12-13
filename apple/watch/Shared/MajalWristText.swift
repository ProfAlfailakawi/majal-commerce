import Foundation

// MARK: - The wrist's words (مجال)
//
// Arabic first, with English; short lines for a glance; Latin digits. Every line here is a fixed word, a count, a share or a
// time. No name, no title of a launch or a product, nothing from a recipe, an offer or a contract, no money of any kind.

struct MajalWristText {
    let arabic: Bool

    static var current: MajalWristText {
        MajalWristText(arabic: (Bundle.main.preferredLocalizations.first ?? "ar").hasPrefix("ar"))
    }

    var appName: String { arabic ? "مجال" : "Majal" }

    var kit: WatchKitWords {
        WatchKitWords(arabic: arabic, appName: appName, nothingToday: nothingWaits, nothingShort: nothingShort,
                      dayDone: nothingWaits, holiday: nothingWaits)
    }

    // States (the kit's seven, in Majal's words where the kit speaks of a schedule)
    var nothingWaits: String { arabic ? "لا شيء ينتظرك" : "Nothing waiting" }
    var nothingShort: String { arabic ? "لا جديد" : "All clear" }
    var waiting: String { arabic ? "افتح مجال على الآيفون" : "Open Majal on your iPhone" }
    var waitingDetail: String { arabic ? "تصل قراءتك إلى الساعة بعد أول فتح." : "Your reading comes over after you open it once." }
    var stale: String { arabic ? "لم تصل قراءة اليوم بعد" : "Today's reading hasn't arrived" }
    var staleDetail: String { arabic ? "افتح مجال على الآيفون لتصل." : "Open Majal on your iPhone to bring it over." }
    var signIn: String { kit.signIn }
    var openOnPhone: String { kit.openOnPhone }
    var openPhoneShort: String { kit.openPhoneShort }
    func lastUpdate(_ when: String) -> String { kit.lastUpdate(when) }

    func card(for day: WatchDay, now: Date, zone: TimeZone) -> WatchKitWords.Lines? {
        switch day {
        case .waiting: return .init(title: waiting, detail: waitingDetail, footnote: nil)
        case .stale(let read): return .init(title: stale, detail: staleDetail, footnote: lastUpdate(kit.when(read, now: now, zone: zone)))
        case .partial(let read): return .init(title: stale, detail: staleDetail, footnote: lastUpdate(kit.when(read, now: now, zone: zone)))
        case .empty, .weekend, .finished: return .init(title: nothingWaits, detail: nil, footnote: nil)
        default: return kit.card(for: day, now: now, zone: zone)
        }
    }

    func shortLine(for day: WatchDay) -> String {
        switch day {
        case .waiting, .stale, .partial: return openPhoneShort
        default: return kit.shortLine(for: day)
        }
    }

    // A consumer: the launch they follow
    var opensIn: String { arabic ? "يفتح الإطلاق بعد" : "Launch opens in" }
    var opensShort: String { arabic ? "إطلاق قريب" : "Launch soon" }
    var openNowTitle: String { arabic ? "مفتوح الآن" : "Open now" }
    func openNow(_ n: Int) -> String {
        if n <= 1 { return arabic ? "إطلاق تتابعه مفتوح الآن" : "A launch you follow is open" }
        return arabic ? "\(n) إطلاقات تتابعها مفتوحة" : "\(n) launches you follow are open"
    }
    var reached: String { arabic ? "حان الموعد" : "It is time" }
    func opensAtClock(_ clock: String) -> String { arabic ? "يفتح \(clock)" : "Opens \(clock)" }

    // A consumer: their order
    var myOrder: String { arabic ? "طلبي" : "My order" }
    func order(_ o: MajalWristOrder) -> String {
        switch o {
        case .preparing: return arabic ? "قيد التجهيز" : "Being prepared"
        case .handedOver: return arabic ? "تم التسليم" : "Handed over"
        case .none: return arabic ? "لا طلب قائم" : "No open order"
        }
    }
    var orderShort: String { arabic ? "طلبي" : "Order" }

    // Creator, owner, supervisor
    var decisionsTitle: String { arabic ? "ينتظر قرارك" : "Waiting for you" }
    func decisions(_ n: Int) -> String { arabic ? "ينتظر قرارك: \(WatchWaiting.shown(n))" : "Waiting for you: \(WatchWaiting.shown(n))" }
    var decideOnPhone: String { arabic ? "القرار من الآيفون" : "Decide on the iPhone" }

    // A creator: their own launch
    var myLaunch: String { arabic ? "إطلاقي" : "My launch" }
    func sold(_ percent: Int) -> String { arabic ? "بيع \(percent)٪ من السقف" : "\(percent)% of the cap sold" }
    func percent(_ p: Int) -> String { arabic ? "\(p)٪" : "\(p)%" }
    var soldOut: String { arabic ? "نفدت الكمية" : "Sold out" }

    // Kitchen and owner: orders to hand over
    var handoverTitle: String { arabic ? "بانتظار التسليم" : "To hand over" }
    func handover(_ n: Int) -> String { arabic ? "بانتظار التسليم: \(WatchWaiting.shown(n))" : "To hand over: \(WatchWaiting.shown(n))" }
    var oldestWaiting: String { arabic ? "أقدمها ينتظر منذ" : "Oldest waiting for" }
    var noHandover: String { arabic ? "لا طلبات بانتظار التسليم" : "No orders to hand over" }

    // Finance and other staff
    var nothingForWrist: String { arabic ? "لا شيء لك على الساعة بعد" : "Nothing for your watch yet" }
    var nothingForWristDetail: String { arabic ? "تابع من مجال على الآيفون." : "Follow it in Majal on your iPhone." }

    // Widget gallery
    var faceName: String { arabic ? "مجال" : "Majal" }
    var faceDescription: String { arabic ? "أقرب إطلاق تتابعه، أو ما ينتظر قرارك، أو الطلبات بانتظار التسليم." : "The launch you follow, what waits for you, or the orders to hand over." }
    var stackName: String { arabic ? "مجال الآن" : "Majal now" }
    var stackDescription: String { arabic ? "تصعد في المجموعة الذكية حين يقترب إطلاق تتابعه أو تنتظرك طلبات." : "Rises in the Smart Stack as a launch you follow nears or orders wait." }

    /// The one short line a face may carry.
    func line(_ face: MajalFace) -> String {
        switch face {
        case .opensAt: return opensShort
        case .openNow(let n): return n > 1 ? openNow(n) : openNowTitle
        case .order(let o): return order(o)
        case .decisions(let n): return decisions(n)
        case .handover(let n, _): return handover(n)
        case .sold(let p): return p >= 100 ? soldOut : sold(p)
        case .clear(let role): return role == .finance || role == .otherStaff ? appName : nothingWaits
        case .state(let day): return shortLine(for: day)
        }
    }

    /// Every line the wrist can show for each role, both languages (the privacy review and its test read this).
    static func everyWristString(now: Date = Date(timeIntervalSince1970: 1_800_000_000)) -> [String] {
        var out: [String] = []
        func add(_ s: String) { if !s.isEmpty, !out.contains(s) { out.append(s) } }
        let zone = TimeZone(identifier: "Asia/Kuwait")!
        for arabic in [true, false] {
            let t = MajalWristText(arabic: arabic)
            let faces: [MajalFace] = [.opensAt(now), .openNow(1), .openNow(3), .order(.preparing), .order(.handedOver), .order(.none),
                                      .decisions(2), .decisions(120), .handover(4, since: now), .sold(30), .sold(100)]
                + MajalWristRole.allCases.map { MajalFace.clear($0) }
                + [WatchDay.waiting, .signedOut, .stale(now.addingTimeInterval(-26 * 3600)), .partial(now), .weekend, .empty, .finished].map { MajalFace.state($0) }
            for f in faces { add(t.line(f)) }
            for d in [WatchDay.waiting, .signedOut, .stale(now.addingTimeInterval(-26 * 3600)), .partial(now), .weekend, .empty, .finished] {
                if let l = t.card(for: d, now: now, zone: zone) { add(l.title); add(l.detail ?? ""); add(l.footnote ?? "") }
            }
            for s in [t.appName, t.opensIn, t.reached, t.opensAtClock("18:00"), t.myOrder, t.orderShort, t.decisionsTitle, t.decideOnPhone,
                      t.myLaunch, t.percent(30), t.handoverTitle, t.oldestWaiting, t.noHandover, t.nothingForWrist, t.nothingForWristDetail,
                      t.openOnPhone, t.faceName, t.faceDescription, t.stackName, t.stackDescription] { add(s) }
        }
        return out
    }
}
