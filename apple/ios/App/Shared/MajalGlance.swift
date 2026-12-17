import Foundation

// MARK: - The widgets' reading
//
// Made by the server (server/widget-reading.ts) and renewed while the app is closed. Until the first one arrives, the app's own
// briefing is shown, so a widget already on a Home Screen never goes blank. Foundation only, so tests run it.

struct MajalGlance: Codable, Equatable, Sendable {
    struct Launch: Codable, Equatable, Sendable {
        var id: String
        var name: String
        /// soon, live or soldout.
        var state: String
        var opensAt: Int?
        var left: Int?
        var cap: Int?
        var followed: Bool
    }
    var role: String
    var kind: String
    var phase: String
    var title: String
    var count: Int
    var left: Int?
    var cap: Int?
    var opensAt: Int?
    var since: Int?
    var launches: [Launch]
    /// Only on a reading made from the app's briefing: the line it already wrote.
    var note: String?

    static let automatic = "auto"

    /// While a sale is open a reading ages in minutes; otherwise in hours.
    var limits: GlanceLimits {
        launches.contains { $0.state == "live" } ? GlanceLimits(oldMinutes: 15, expiredMinutes: 60) : GlanceLimits(oldMinutes: 6 * 60, expiredMinutes: 24 * 60)
    }

    /// The launch a widget shows: the chosen one while it exists, else the first.
    func launch(_ chosen: String?) -> (launch: Launch?, missing: Bool) {
        if let chosen, chosen != Self.automatic {
            if let found = launches.first(where: { $0.id == chosen }) { return (found, false) }
            return (launches.first, true)
        }
        return (launches.first, false)
    }

    /// The moments a countdown changes face.
    var moments: [Date] { (launches.compactMap(\.opensAt) + [opensAt].compactMap { $0 }).map { Date(timeIntervalSince1970: TimeInterval($0)) } }

    static func current(saved: GlanceSaved<MajalGlance>?, briefing: MajalBriefing?) -> (reading: MajalGlance, checkedAt: Date)? {
        if let saved { return (saved.reading, saved.checkedAt) }
        guard let b = briefing, !b.account.isEmpty else { return nil }
        let role = b.role.hasPrefix("HOST_") ? "host" : (b.role == "ADMIN" || b.role == "SUPER_ADMIN") ? "admin" : b.role == "CREATOR" ? "creator" : "buyer"
        let kind = b.destination == MajalQuickOpen.fulfil ? "fulfil" : b.destination == MajalQuickOpen.approvals ? "decide" : "none"
        return (MajalGlance(role: role, kind: kind, phase: b.primary > 0 ? "queue" : "clear", title: "", count: b.primary,
                            launches: [], note: b.headline), b.updatedAt)
    }
}

enum MajalGlanceState: Equatable {
    case signedOut
    case reading(MajalGlance, age: GlanceAge, checkedAt: Date)

    static func of(_ found: (reading: MajalGlance, checkedAt: Date)?, now: Date) -> MajalGlanceState {
        guard let found else { return .signedOut }
        return .reading(found.reading, age: found.reading.limits.age(of: found.checkedAt, at: now), checkedAt: found.checkedAt)
    }
}

/// The words of a reading. Arabic, like the app; Latin digits, like the page.
enum MajalGlanceWords {
    /// What a stage looks like in the showroom: how far the curtain is drawn (0 closed, 1 wide open).
    static func openness(_ state: String, left: Int?, cap: Int?) -> Double {
        switch state {
        case "soon": return 0.14
        case "soldout": return 0
        default:
            guard let left, let cap, cap > 0 else { return 1 }
            return 0.3 + 0.7 * Double(min(max(left, 0), cap)) / Double(cap)
        }
    }

    /// The one line for this role. `number` is the figure beside it, when a figure says more than words.
    static func now(_ g: MajalGlance) -> (line: String, number: String?, symbol: String) {
        if let note = g.note { return (note, nil, "sparkles") }
        switch g.kind {
        case "order":
            if g.phase == "delivered" { return ("استلمت طلبك", nil, "checkmark.circle") }
            return (g.count > 1 ? "طلباتك قيد التجهيز" : "طلبك قيد التجهيز", g.count > 1 ? "\(g.count)" : nil, "shippingbox")
        case "fulfil":
            return g.count == 0 ? ("لا طلبات بانتظار التسليم", nil, "checkmark.circle") : ("بانتظار التسليم", "\(g.count)", "shippingbox")
        case "decide":
            return g.count == 0 ? ("لا شيء بانتظار قرارك", nil, "checkmark.circle") : ("بانتظار قرارك", "\(g.count)", "checkmark.seal")
        case "mine":
            if g.phase == "soldout" { return ("نفدت كمية إطلاقك", nil, "flag.checkered") }
            guard let left = g.left, let cap = g.cap else { return ("إطلاقك مفتوح الآن", nil, "sparkles") }
            return ("المتبقي من إطلاقك، من \(cap)", "\(left)", "sparkles")
        case "review":
            return (g.phase == "approved" ? "اعتُمد منتجك" : g.phase == "returned" ? "أُعيد منتجك للمراجعة" : "منتجك قيد المراجعة", nil, "doc.text.magnifyingglass")
        case "verify":
            return (g.phase == "verified" ? "اكتمل توثيقك" : g.phase == "action" ? "توثيقك يحتاج إجراء" : "توثيقك قيد المراجعة", nil, "checkmark.shield")
        case "gates":
            return g.phase == "ready" ? ("جاهز للإطلاق", nil, "flag") : ("بنود جاهزية الإطلاق", "\(g.count) من \(g.cap ?? 7)", "checklist")
        case "waitlist":
            return ("بقائمة انتظار الإطلاق القادم", "\(g.count)", "person.2")
        default:
            if g.role == "host" { return ("لا طلبات بانتظار التسليم", nil, "checkmark.circle") }
            if g.role == "admin" { return ("لا شيء بانتظار قرارك", nil, "checkmark.circle") }
            return ("لا طلبات بانتظارك", nil, "checkmark.circle")
        }
    }

    /// The launch's line. A sale whose hour has passed never counts below zero.
    static func stage(_ l: MajalGlance.Launch, now: Date) -> String {
        switch l.state {
        case "soldout": return "نفدت الكمية"
        case "soon": return l.opensAt.map { Double($0) <= now.timeIntervalSince1970 } == true ? "حان موعد الإطلاق" : "يفتح بعد"
        default: return "متاح الآن"
        }
    }

    static func remaining(_ l: MajalGlance.Launch) -> String? {
        guard l.state == "live", let left = l.left, let cap = l.cap else { return nil }
        return "المتبقي \(left) من \(cap)"
    }

    static func countdown(to opensAt: Int, now: Date) -> String {
        let minutes = max(0, Int((Double(opensAt) - now.timeIntervalSince1970) / 60))
        if minutes >= 48 * 60 { return "\(minutes / (24 * 60)) يوم" }
        if minutes >= 60 { return minutes % 60 == 0 ? "\(minutes / 60) س" : "\(minutes / 60) س \(minutes % 60) د" }
        return "\(minutes) د"
    }

    static func ageLine(_ checkedAt: Date, now: Date) -> String {
        let minutes = max(1, Int(now.timeIntervalSince(checkedAt) / 60))
        if minutes >= 24 * 60 { return "آخر تحديث قبل \(minutes / (24 * 60)) يوم" }
        if minutes >= 60 { return "آخر تحديث قبل \(minutes / 60) س" }
        return "آخر تحديث قبل \(minutes) د"
    }
}
