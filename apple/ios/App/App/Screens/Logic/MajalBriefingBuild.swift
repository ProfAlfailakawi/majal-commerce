import Foundation

// MARK: - What leaves the app's own screens: the widget's reading, Spotlight entries, Handoff and notification buttons
//
// Pure Foundation (the unit tests in apple/NativeTests run this very file). Built from what the person's own native
// screens already loaded. The widget carries counts and a public launch name at most: no customer, no phone, no amount.

/// The dock ids the page publishes (the same strings as `MajalScreen`'s raw values).
enum MajalDestination {
    static let market = "CONSUMER"
    static let warRoom = "HOST:WAR_ROOM"
    static let approvals = "ADMIN:APPROVALS"
}

enum MajalBriefingBuild {
    private static func n(_ v: Int) -> String { String(v) }   // Latin digits, like the page

    static func awaitingFulfilment(_ c: Int) -> String {
        switch c {
        case 0: return "لا طلبات بانتظار التنفيذ"
        case 1: return "طلب واحد بانتظار التنفيذ"
        case 2: return "طلبان بانتظار التنفيذ"
        case 3...10: return "\(n(c)) طلبات بانتظار التنفيذ"
        default: return "\(n(c)) طلبًا بانتظار التنفيذ"
        }
    }

    static func awaitingDecision(_ c: Int) -> String {
        switch c {
        case 0: return "لا شيء بانتظار قرارك"
        case 1: return "طلب واحد بانتظار قرارك"
        case 2: return "طلبان بانتظار قرارك"
        case 3...10: return "\(n(c)) طلبات بانتظار قرارك"
        default: return "\(n(c)) طلبًا بانتظار قرارك"
        }
    }

    private static func person(_ account: String?) -> String? {
        guard let account, !account.isEmpty else { return nil }
        return account
    }

    /// A host's launch room: paid orders still to hand over, and the capacity alerts. Only for a host.
    static func warRoom(_ room: MWarRoom, account: String?, role: String?, now: Date = Date()) -> MajalBriefing? {
        guard let account = person(account), MRole.isHost(role) else { return nil }
        let waiting = room.paidAwaiting
        let alerts = room.alerts.count
        let live = room.launches.filter { $0.status == "LIVE" }.count
        let detail = alerts > 0 ? (alerts == 1 ? "تنبيه طاقة واحد" : "\(n(alerts)) تنبيهات طاقة")
            : (live > 0 ? (live == 1 ? "إطلاق واحد مباشر" : "\(n(live)) إطلاقات مباشرة") : "لا إطلاقات مباشرة")
        return MajalBriefing(account: account, role: role ?? "", updatedAt: now, headline: awaitingFulfilment(waiting), detail: detail,
                             primary: waiting, primaryLabel: "للتنفيذ", secondary: alerts, secondaryLabel: "تنبيهات",
                             destination: MajalDestination.warRoom, arabic: true)
    }

    /// An administrator's queues: products, suppliers, jobs and what people reported. Only for an administrator.
    static func approvals(products: Int, suppliers: Int, jobs: Int, reports: Int, deletions: Int, account: String?, role: String?, now: Date = Date()) -> MajalBriefing? {
        guard let account = person(account), MRole.isAdmin(role) else { return nil }
        let decisions = products + suppliers + jobs
        let safety = reports + deletions
        let detail = decisions + safety == 0 ? "كل الطوابير فارغة"
            : "منتجات \(n(products)) · موردون \(n(suppliers)) · وظائف \(n(jobs))"
        return MajalBriefing(account: account, role: role ?? "", updatedAt: now, headline: awaitingDecision(decisions + safety), detail: detail,
                             primary: decisions, primaryLabel: "للموافقة", secondary: safety, secondaryLabel: "سلامة",
                             destination: MajalDestination.approvals, arabic: true)
    }

    /// What is on the market for everyone else: the launch open now, else the next one. A public name only.
    static func market(_ items: [MMarketItem], account: String?, role: String?, now: Date = Date()) -> MajalBriefing? {
        guard let account = person(account), !MRole.isHost(role), !MRole.isAdmin(role) else { return nil }
        let open = items.filter { !$0.isUpcoming(now: now) }
        let upcoming = items.filter { $0.isUpcoming(now: now) }
        let headline: String
        if let first = open.first { headline = "متاح الآن: \(first.title)" }
        else if let next = upcoming.first { headline = "قريبًا: \(next.title)" }
        else { headline = "لا إطلاقات الآن" }
        let detail = open.isEmpty && upcoming.isEmpty ? "تابع مبدعيك ليصلك أول إطلاق"
            : upcoming.isEmpty ? "\(n(open.count)) متاحة" : open.isEmpty ? "\(n(upcoming.count)) قادمة" : "\(n(open.count)) متاحة · \(n(upcoming.count)) قادمة"
        return MajalBriefing(account: account, role: role ?? "", updatedAt: now, headline: headline, detail: detail,
                             primary: open.count, primaryLabel: "متاح الآن", secondary: upcoming.count, secondaryLabel: "قادمة",
                             destination: MajalDestination.market, arabic: true)
    }
}

// MARK: Spotlight (the launches the market already shows: public names, nothing about any customer or order)

struct MajalSpotItem: Equatable {
    var uid: String
    var title: String
    var detail: String
    var keywords: [String]
}

struct MajalSpotTarget: Equatable {
    var destination: String
}

enum MajalSpot {
    static let prefix = "majal:"

    static func items(from market: [MMarketItem]) -> [MajalSpotItem] {
        market.prefix(30).compactMap { m in
            guard MajalIDs.isSafe(m.id), !m.title.isEmpty else { return nil }
            return MajalSpotItem(uid: prefix + "launch:" + m.id, title: "مجال — " + m.title,
                                 detail: [m.creatorName, m.hostName].filter { !$0.isEmpty }.joined(separator: " · "),
                                 keywords: [m.title, m.creatorName, m.hostName, m.category, "مجال", "Majal"].filter { !$0.isEmpty })
        }
    }

    static func target(forUID uid: String) -> MajalSpotTarget? {
        guard uid.hasPrefix(prefix + "launch:") else { return nil }
        let id = String(uid.dropFirst((prefix + "launch:").count))
        return MajalIDs.isSafe(id) ? MajalSpotTarget(destination: MajalDestination.market) : nil
    }
}

// MARK: Handoff (the section only)

enum MajalHandoff {
    static let activityType = "com.dralfailakawi.majal.section"
    private static let surfaces: Set<String> = ["CREATOR", "HOST", "SUPPLIER", "CONSUMER", "ADMIN", "SUPER_ADMIN"]
    /// The page's own address for a surface (`/?surface=HOST`): what another device's browser opens. A destination id is `SURFACE` or `SURFACE:TAB`.
    static func webURL(for id: String, base: URL) -> URL? {
        let surface = String(id.split(separator: ":", maxSplits: 1).first ?? "")
        guard surfaces.contains(surface) else { return nil }
        return URL(string: base.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/?surface=" + surface)
    }
}

// MARK: Notification buttons (every one opens the app)

struct MajalNotifyAction: Equatable { var id: String; var title: String }
struct MajalNotifyCategory: Equatable { var id: String; var actions: [MajalNotifyAction] }

enum MajalNotify {
    /// The category the server names in `aps.category` for a launch alert (a followed creator's drop, a waitlisted launch).
    static let launch = "MAJAL_LAUNCH"
    /// Majal's words are Arabic only; both buttons open the app (ordering and payment stay on the page).
    static func categories(arabic: Bool = true) -> [MajalNotifyCategory] {
        [MajalNotifyCategory(id: launch, actions: [
            MajalNotifyAction(id: "open", title: "افتح الإطلاق"),
            MajalNotifyAction(id: "market", title: "تصفّح السوق"),
        ])]
    }
}
