import Foundation

// MARK: - What the server answers (the screens' copy of the shapes the web clients read)
//
// Only the fields a native screen reads are declared; everything else the server sends is ignored.
// Every field the server could leave out is optional, so a newer server never breaks an older app.
// Pure Foundation: the unit tests (apple/NativeTests) run this very file.

// MARK: Tolerant numbers (the server sends 3 or 3.0 for the same thing; SQLite sometimes hands a count back as text)

private extension KeyedDecodingContainer {
    func flexInt(_ key: Key) -> Int? {
        if let i = try? decodeIfPresent(Int.self, forKey: key) { return i }
        if let d = try? decodeIfPresent(Double.self, forKey: key), d.isFinite { return Int(d.rounded()) }
        if let s = try? decodeIfPresent(String.self, forKey: key), let d = Double(s), d.isFinite { return Int(d.rounded()) }
        return nil
    }
    func flexDouble(_ key: Key) -> Double? {
        if let d = try? decodeIfPresent(Double.self, forKey: key) { return d }
        if let s = try? decodeIfPresent(String.self, forKey: key) { return Double(s) }
        return nil
    }
    func text(_ key: Key) -> String? {
        if let s = try? decodeIfPresent(String.self, forKey: key) { return s }
        if let i = try? decodeIfPresent(Int.self, forKey: key) { return String(i) }
        return nil
    }
    func list(_ key: Key) -> [String] {
        (try? decodeIfPresent([String].self, forKey: key)) ?? []
    }
}

// MARK: The page's snapshot (window.__nativeData)

struct MPageData: Equatable {
    var account: String?
    var authenticated: Bool
    var role: String?
    var accountType: String?
    var demo: Bool
    /// The page says the session ran out by itself (not a sign-out). False whenever it does not say so.
    var expired = false

    static func decode(_ any: Any?) -> MPageData? {
        guard let d = any as? [String: Any], (d["v"] as? Int) == 1 else { return nil }
        let account = (d["account"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let authenticated = (d["authenticated"] as? Bool) ?? false
        return MPageData(account: account, authenticated: authenticated,
                         role: d["role"] as? String, accountType: d["accountType"] as? String,
                         demo: (d["demo"] as? Bool) ?? false,
                         expired: !authenticated && (d["ended"] as? String) == "expired")
    }
}

// MARK: Roles (the server is the judge; these only decide which controls to show)

enum MRole {
    static func isHost(_ role: String?) -> Bool { role?.hasPrefix("HOST_") == true }
    static func isAdmin(_ role: String?) -> Bool { role == "ADMIN" || role == "SUPER_ADMIN" }
    /// Same lists as WarRoomOps.tsx / OrdersToFulfil.tsx.
    static let stockEditors: Set<String> = ["HOST_OWNER", "HOST_OPERATIONS", "HOST_CHEF"]
    static let fulfillers: Set<String> = ["HOST_OWNER", "HOST_OPERATIONS", "HOST_CHEF", "HOST_SUPPORT"]
    static func canEditStock(_ role: String?) -> Bool { role.map(stockEditors.contains) ?? false }
    static func canFulfil(_ role: String?) -> Bool { role.map(fulfillers.contains) ?? false }
}

// MARK: Money and numbers a person reads (one format everywhere: Latin digits, three decimals, «د.ك»)

enum MMoney {
    /// 1 د.ك = 1000 فلس. «1,234.500 د.ك» — the web's `formatKwd`.
    static func kwd(fils: Int) -> String {
        let negative = fils < 0
        let a = abs(fils)
        let whole = String(a / 1000)
        var grouped = ""
        for (i, ch) in whole.reversed().enumerated() {
            if i > 0 && i % 3 == 0 { grouped.append(",") }
            grouped.append(ch)
        }
        let frac = String(format: "%03d", a % 1000)
        return (negative ? "-" : "") + String(grouped.reversed()) + "." + frac + " د.ك"
    }

    /// The same, but the server's own «fils» may be missing (a launch with no price yet).
    static func kwd(fils: Int?) -> String? { fils.map { kwd(fils: $0) } }

    /// A whole number in Latin digits (counts do not change with the device's numerals).
    static func count(_ n: Int) -> String { String(n) }
}

/// Arabic number agreement (src/lib/arPlural.ts): 1 → one, 2 → dual, 3–10 → plural, 0 → plural, 11+ → singular.
enum MPlural {
    struct Forms { let one, two, few, many: String }
    static func count(_ n: Int, _ f: Forms) -> String {
        if n == 1 { return f.one }
        if n == 2 { return f.two }
        return "\(n) " + ((n == 0 || (3...10).contains(n)) ? f.few : f.many)
    }
    static let launch = Forms(one: "إطلاق واحد", two: "إطلاقان", few: "إطلاقات", many: "إطلاقًا")
    static let review = Forms(one: "تقييم واحد", two: "تقييمان", few: "تقييمات", many: "تقييمًا")
    static let order = Forms(one: "طلب واحد", two: "طلبان", few: "طلبات", many: "طلبًا")
    static let notification = Forms(one: "إشعار واحد", two: "إشعاران", few: "إشعارات", many: "إشعارًا")
}

enum MDates {
    static func parse(_ iso: String?) -> Date? {
        guard let iso, !iso.isEmpty else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: iso) { return d }
        f.formatOptions = [.withInternetDateTime]
        if let d = f.date(from: iso) { return d }
        // SQLite's «2026-09-20 10:00:00» (UTC) and a bare date.
        let g = DateFormatter()
        g.locale = Locale(identifier: "en_US_POSIX"); g.timeZone = TimeZone(identifier: "UTC")
        for fmt in ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd"] {
            g.dateFormat = fmt
            if let d = g.date(from: iso) { return d }
        }
        return nil
    }

    /// Kuwait time, Latin digits, like the web's `toLocaleString('ar-KW-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })`.
    static func display(_ iso: String?, time: Bool = true) -> String? {
        guard let iso else { return nil }
        guard let date = parse(iso) else { return iso }
        return display(date, time: time)
    }

    static func display(_ date: Date, time: Bool = true) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "ar_KW@numbers=latn")
        f.timeZone = TimeZone(identifier: "Asia/Kuwait")
        f.dateStyle = .medium
        f.timeStyle = time ? .short : .none
        return f.string(from: date)
    }

    static func relative(_ iso: String?) -> String? {
        guard let iso else { return nil }
        guard let date = parse(iso) else { return iso }
        let f = RelativeDateTimeFormatter()
        f.locale = Locale(identifier: "ar_KW@numbers=latn")
        f.unitsStyle = .short
        return f.localizedString(for: date, relativeTo: Date())
    }
}

// MARK: Snapshot (GET /api/v1/domain/snapshot) — products, creators, hosts and the live market

struct MProductRaw: Codable, Hashable {
    var id: String
    var creatorId: String?
    var publicName: String?
    var category: String?
    var shortDescription: String?
    var story: String?
    var generalIngredients: [String]
    var allergens: [String]
    var dietaryTags: [String]
    var servingSize: String?
    var shelfLife: String?
    var targetPriceFils: Int?
    var approvalStatus: String?
    var status: String?

    enum CodingKeys: String, CodingKey { case id, creatorId, publicName, category, shortDescription, story, generalIngredients, allergens, dietaryTags, servingSize, shelfLife, targetPriceFils, approvalStatus, status }

    init(id: String, creatorId: String? = nil, publicName: String? = nil, category: String? = nil, shortDescription: String? = nil, story: String? = nil,
         generalIngredients: [String] = [], allergens: [String] = [], dietaryTags: [String] = [], servingSize: String? = nil, shelfLife: String? = nil,
         targetPriceFils: Int? = nil, approvalStatus: String? = nil, status: String? = nil) {
        self.id = id; self.creatorId = creatorId; self.publicName = publicName; self.category = category; self.shortDescription = shortDescription
        self.story = story; self.generalIngredients = generalIngredients; self.allergens = allergens; self.dietaryTags = dietaryTags
        self.servingSize = servingSize; self.shelfLife = shelfLife; self.targetPriceFils = targetPriceFils; self.approvalStatus = approvalStatus; self.status = status
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? ""
        creatorId = c.text(.creatorId); publicName = c.text(.publicName); category = c.text(.category)
        shortDescription = c.text(.shortDescription); story = c.text(.story)
        generalIngredients = c.list(.generalIngredients); allergens = c.list(.allergens); dietaryTags = c.list(.dietaryTags)
        servingSize = c.text(.servingSize); shelfLife = c.text(.shelfLife)
        targetPriceFils = c.flexInt(.targetPriceFils); approvalStatus = c.text(.approvalStatus); status = c.text(.status)
    }
}

struct MCreatorRaw: Codable, Hashable {
    var id: String
    var displayName: String?
    var specialty: String?
    var region: String?
    /// The creator's own portrait (the page's `Avatar src`); empty or missing: the initial letter is drawn instead.
    var avatarUrl: String?

    enum CodingKeys: String, CodingKey { case id, displayName, specialty, region, avatarUrl }
    init(id: String, displayName: String? = nil, specialty: String? = nil, region: String? = nil, avatarUrl: String? = nil) {
        self.id = id; self.displayName = displayName; self.specialty = specialty; self.region = region; self.avatarUrl = avatarUrl
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? ""; displayName = c.text(.displayName); specialty = c.text(.specialty); region = c.text(.region); avatarUrl = c.text(.avatarUrl)
    }
}

struct MOrgRaw: Codable, Hashable {
    var id: String
    var commercialName: String?

    enum CodingKeys: String, CodingKey { case id, commercialName }
    init(id: String, commercialName: String? = nil) { self.id = id; self.commercialName = commercialName }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? ""; commercialName = c.text(.commercialName)
    }
}

struct MLaunchRaw: Codable, Hashable {
    var id: String
    var productId: String?
    var creatorId: String?
    var organizationId: String?
    var launchType: String?
    var title: String?
    var sellingPriceFils: Int?
    var quantityCap: Int?
    var unitsSold: Int
    var startsAt: String?
    var createdAt: String?
    var status: String?

    enum CodingKeys: String, CodingKey { case id, productId, creatorId, organizationId, launchType, title, sellingPriceFils, quantityCap, unitsSold, startsAt, createdAt, status }

    init(id: String, productId: String? = nil, creatorId: String? = nil, organizationId: String? = nil, launchType: String? = nil, title: String? = nil,
         sellingPriceFils: Int? = nil, quantityCap: Int? = nil, unitsSold: Int = 0, startsAt: String? = nil, createdAt: String? = nil, status: String? = nil) {
        self.id = id; self.productId = productId; self.creatorId = creatorId; self.organizationId = organizationId; self.launchType = launchType
        self.title = title; self.sellingPriceFils = sellingPriceFils; self.quantityCap = quantityCap; self.unitsSold = unitsSold
        self.startsAt = startsAt; self.createdAt = createdAt; self.status = status
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? ""
        productId = c.text(.productId); creatorId = c.text(.creatorId); organizationId = c.text(.organizationId)
        launchType = c.text(.launchType); title = c.text(.title)
        sellingPriceFils = c.flexInt(.sellingPriceFils); quantityCap = c.flexInt(.quantityCap); unitsSold = c.flexInt(.unitsSold) ?? 0
        startsAt = c.text(.startsAt); createdAt = c.text(.createdAt); status = c.text(.status)
    }
}

struct MSnapshotRaw: Codable {
    var products: [MProductRaw]
    var creators: [MCreatorRaw]
    var organizations: [MOrgRaw]
    var marketLaunches: [MLaunchRaw]

    enum CodingKeys: String, CodingKey { case products, creators, organizations, marketLaunches }
    init(products: [MProductRaw] = [], creators: [MCreatorRaw] = [], organizations: [MOrgRaw] = [], marketLaunches: [MLaunchRaw] = []) {
        self.products = products; self.creators = creators; self.organizations = organizations; self.marketLaunches = marketLaunches
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        products = (try? c.decodeIfPresent([MProductRaw].self, forKey: .products)) ?? []
        creators = (try? c.decodeIfPresent([MCreatorRaw].self, forKey: .creators)) ?? []
        organizations = (try? c.decodeIfPresent([MOrgRaw].self, forKey: .organizations)) ?? []
        marketLaunches = (try? c.decodeIfPresent([MLaunchRaw].self, forKey: .marketLaunches)) ?? []
    }
}

// MARK: The market, as the page's ConsumerDashboard shows it

struct MMarketItem: Codable, Identifiable, Hashable {
    var id: String
    var title: String
    var productId: String
    var creatorId: String
    var hostId: String
    var priceFils: Int?
    var quantityCap: Int?
    var unitsSold: Int
    /// startsAt, else createdAt (the store's `startDate`).
    var startsAt: String?
    var status: String
    var launchType: String
    var category: String
    var blurb: String
    var story: String
    var ingredients: [String]
    var allergens: [String]
    var dietary: [String]
    var serving: String
    var shelfLife: String
    var creatorName: String
    var creatorSpecialty: String
    var hostName: String
    /// The creator's portrait path or address, as the server sent it (nil: none).
    var creatorAvatar: String? = nil

    var startDate: Date? { MDates.parse(startsAt) }
    func isUpcoming(now: Date = Date()) -> Bool { (startDate ?? .distantPast) > now }
    var isCapped: Bool { (quantityCap ?? 0) > 0 }
    /// 0...100, only for a launch with a cap.
    var progressPercent: Int {
        guard let cap = quantityCap, cap > 0 else { return 0 }
        return min(100, Int((Double(unitsSold) / Double(cap) * 100).rounded()))
    }
    /// nil for an uncapped (permanent) launch: never painted as sold out.
    var remaining: Int? { quantityCap.flatMap { $0 > 0 ? max(0, $0 - unitsSold) : nil } }
    var typeLabel: String { MMarket.typeLabel(launchType) }
}

struct MMarketBundle: Codable {
    var items: [MMarketItem]
}

enum MMarket {
    static func typeLabel(_ type: String) -> String {
        ["LIMITED_DROP": "إطلاق محدود", "TRIAL_PERIOD": "فترة تجريبية", "PERMANENT_MENU": "قائمة دائمة", "SEASONAL": "موسمي"][type] ?? type
    }

    /// Live and permanent launches; the open ones lead, the upcoming ones follow by opening time (ConsumerDashboard.tsx).
    static func build(from snap: MSnapshotRaw, now: Date = Date()) -> MMarketBundle {
        let products = Dictionary(snap.products.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let creators = Dictionary(snap.creators.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let orgs = Dictionary(snap.organizations.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let live = snap.marketLaunches.filter { $0.status == "LIVE" || $0.status == "PERMANENT" }
        let items: [MMarketItem] = live.map { l in
            let p = l.productId.flatMap { products[$0] }
            let c = l.creatorId.flatMap { creators[$0] }
            let h = l.organizationId.flatMap { orgs[$0] }
            return MMarketItem(
                id: l.id, title: (p?.publicName).flatMap { $0.isEmpty ? nil : $0 } ?? l.title ?? "إطلاق مجال",
                productId: l.productId ?? "", creatorId: l.creatorId ?? "", hostId: l.organizationId ?? "",
                priceFils: l.sellingPriceFils, quantityCap: l.quantityCap, unitsSold: l.unitsSold,
                startsAt: l.startsAt ?? l.createdAt, status: l.status ?? "LIVE",
                launchType: l.launchType ?? (l.status == "PERMANENT" ? "PERMANENT_MENU" : "LIMITED_DROP"),
                category: p?.category ?? "", blurb: p?.shortDescription ?? "", story: p?.story ?? "",
                ingredients: p?.generalIngredients ?? [], allergens: p?.allergens ?? [], dietary: p?.dietaryTags ?? [],
                serving: p?.servingSize ?? "", shelfLife: p?.shelfLife ?? "",
                creatorName: c?.displayName ?? "", creatorSpecialty: c?.specialty ?? "", hostName: h?.commercialName ?? "",
                creatorAvatar: (c?.avatarUrl).flatMap { $0.isEmpty ? nil : $0 })
        }
        let open = items.filter { !$0.isUpcoming(now: now) }
        let upcoming = items.filter { $0.isUpcoming(now: now) }.sorted { ($0.startDate ?? .distantFuture) < ($1.startDate ?? .distantFuture) }
        return MMarketBundle(items: open + upcoming)
    }
}

// MARK: Launch reviews (GET /api/v1/public/launches/:id/reviews)

struct MReviewSummary: Codable, Hashable {
    var count: Int
    var taste: Double
    var value: Double
    var portion: Double
    var keepItPercent: Int

    enum CodingKeys: String, CodingKey { case count, taste, value, portion, keepItPercent }
    init(count: Int = 0, taste: Double = 0, value: Double = 0, portion: Double = 0, keepItPercent: Int = 0) {
        self.count = count; self.taste = taste; self.value = value; self.portion = portion; self.keepItPercent = keepItPercent
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        count = c.flexInt(.count) ?? 0; taste = c.flexDouble(.taste) ?? 0; value = c.flexDouble(.value) ?? 0
        portion = c.flexDouble(.portion) ?? 0; keepItPercent = c.flexInt(.keepItPercent) ?? 0
    }
}

struct MReview: Codable, Hashable, Identifiable {
    var id: String
    var tasteRating: Int
    var valueRating: Int
    var portionRating: Int
    var keepItVote: Bool
    var comment: String
    var createdAt: String?

    enum CodingKeys: String, CodingKey { case id, tasteRating, valueRating, portionRating, keepItVote, comment, createdAt }
    init(id: String, tasteRating: Int = 0, valueRating: Int = 0, portionRating: Int = 0, keepItVote: Bool = false, comment: String = "", createdAt: String? = nil) {
        self.id = id; self.tasteRating = tasteRating; self.valueRating = valueRating; self.portionRating = portionRating
        self.keepItVote = keepItVote; self.comment = comment; self.createdAt = createdAt
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString
        tasteRating = c.flexInt(.tasteRating) ?? 0; valueRating = c.flexInt(.valueRating) ?? 0; portionRating = c.flexInt(.portionRating) ?? 0
        keepItVote = (try? c.decodeIfPresent(Bool.self, forKey: .keepItVote)) ?? false
        comment = c.text(.comment) ?? ""; createdAt = c.text(.createdAt)
    }
}

struct MReviews: Codable {
    var summary: MReviewSummary
    var reviews: [MReview]
    init(summary: MReviewSummary = MReviewSummary(), reviews: [MReview] = []) { self.summary = summary; self.reviews = reviews }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        summary = (try? c.decodeIfPresent(MReviewSummary.self, forKey: .summary)) ?? MReviewSummary()
        reviews = (try? c.decodeIfPresent([MReview].self, forKey: .reviews)) ?? []
    }
    enum CodingKeys: String, CodingKey { case summary, reviews }
}

// MARK: Trust checklist (GET /api/v1/public/launches/:id/trust)

struct MTrustItem: Codable, Hashable, Identifiable {
    var key: String
    var labelAr: String
    var status: String
    var expiresAt: String?
    var detail: String?
    var id: String { key }

    enum CodingKeys: String, CodingKey { case key, labelAr, status, expiresAt, detail }
    init(key: String, labelAr: String, status: String, expiresAt: String? = nil, detail: String? = nil) {
        self.key = key; self.labelAr = labelAr; self.status = status; self.expiresAt = expiresAt; self.detail = detail
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = c.text(.key) ?? UUID().uuidString; labelAr = c.text(.labelAr) ?? ""; status = c.text(.status) ?? "MISSING"
        expiresAt = c.text(.expiresAt); detail = c.text(.detail)
    }

    /// Words from DropTrustChecklist.tsx.
    var statusLabel: String {
        ["PASS": "مُتحقق", "EXPIRING": "ينتهي قريبًا", "DECLARED": "مُصرّح به", "PENDING_REVIEW": "قيد المراجعة", "EXPIRED": "منتهٍ", "MISSING": "غير متوفر"][status] ?? status
    }
}

struct MTrust: Codable {
    var items: [MTrustItem]
    var passed: Int { items.filter { $0.status == "PASS" }.count }
    init(items: [MTrustItem] = []) { self.items = items }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        items = (try? c.decodeIfPresent([MTrustItem].self, forKey: .items)) ?? []
    }
    enum CodingKeys: String, CodingKey { case items }
}

struct MFollows: Codable {
    struct Follow: Codable, Hashable { var creatorId: String }
    var follows: [Follow]
    var ids: Set<String> { Set(follows.map(\.creatorId)) }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        follows = (try? c.decodeIfPresent([Follow].self, forKey: .follows)) ?? []
    }
    enum CodingKeys: String, CodingKey { case follows }
}

// MARK: War room (GET /api/v1/commerce/host/war-room)

struct MWarBranch: Codable, Hashable, Identifiable {
    var branchId: String
    var name: String
    var configured: Bool
    var capacityUnits: Int?
    var reservedUnits: Int?
    var remainingUnits: Int?
    var utilizationPct: Int?
    var level: String?
    var manualCutoff: Bool?
    var id: String { branchId }

    enum CodingKeys: String, CodingKey { case branchId, name, configured, capacityUnits, reservedUnits, remainingUnits, utilizationPct, level, manualCutoff }
    init(branchId: String, name: String, configured: Bool, capacityUnits: Int? = nil, reservedUnits: Int? = nil, remainingUnits: Int? = nil,
         utilizationPct: Int? = nil, level: String? = nil, manualCutoff: Bool? = nil) {
        self.branchId = branchId; self.name = name; self.configured = configured; self.capacityUnits = capacityUnits; self.reservedUnits = reservedUnits
        self.remainingUnits = remainingUnits; self.utilizationPct = utilizationPct; self.level = level; self.manualCutoff = manualCutoff
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        branchId = c.text(.branchId) ?? ""; name = c.text(.name) ?? ""
        configured = (try? c.decodeIfPresent(Bool.self, forKey: .configured)) ?? false
        capacityUnits = c.flexInt(.capacityUnits); reservedUnits = c.flexInt(.reservedUnits); remainingUnits = c.flexInt(.remainingUnits)
        utilizationPct = c.flexInt(.utilizationPct); level = c.text(.level)
        manualCutoff = try? c.decodeIfPresent(Bool.self, forKey: .manualCutoff)
    }

    /// 0...1 for the gauge.
    var fill: Double { min(1, max(0, Double(utilizationPct ?? 0) / 100)) }
    var levelOrOK: String { level ?? "OK" }
}

struct MWarLaunch: Codable, Hashable, Identifiable {
    var launchId: String
    var title: String
    var status: String
    var pendingPaymentOrders: Int
    var paidAwaitingFulfilment: Int
    /// When the oldest paid order still waiting was created (ISO text); nil when none waits or from an older server.
    var oldestPaidAt: String?
    var branches: [MWarBranch]
    var id: String { launchId }

    enum CodingKeys: String, CodingKey { case launchId, title, status, pendingPaymentOrders, paidAwaitingFulfilment, oldestPaidAt, branches }
    init(launchId: String, title: String, status: String = "LIVE", pendingPaymentOrders: Int = 0, paidAwaitingFulfilment: Int = 0, oldestPaidAt: String? = nil, branches: [MWarBranch] = []) {
        self.launchId = launchId; self.title = title; self.status = status; self.pendingPaymentOrders = pendingPaymentOrders
        self.paidAwaitingFulfilment = paidAwaitingFulfilment; self.oldestPaidAt = oldestPaidAt; self.branches = branches
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        launchId = c.text(.launchId) ?? ""; title = c.text(.title) ?? ""; status = c.text(.status) ?? ""
        pendingPaymentOrders = c.flexInt(.pendingPaymentOrders) ?? 0; paidAwaitingFulfilment = c.flexInt(.paidAwaitingFulfilment) ?? 0
        oldestPaidAt = c.text(.oldestPaidAt)
        branches = (try? c.decodeIfPresent([MWarBranch].self, forKey: .branches)) ?? []
    }
}

struct MWarAlert: Codable, Hashable, Identifiable {
    var launchId: String
    var branchId: String
    var level: String
    var messageAr: String
    var id: String { launchId + ":" + branchId }
    enum CodingKeys: String, CodingKey { case launchId, branchId, level, messageAr }
    init(launchId: String, branchId: String, level: String, messageAr: String) {
        self.launchId = launchId; self.branchId = branchId; self.level = level; self.messageAr = messageAr
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        launchId = c.text(.launchId) ?? ""; branchId = c.text(.branchId) ?? ""; level = c.text(.level) ?? "WARNING"; messageAr = c.text(.messageAr) ?? ""
    }
}

struct MCannedReply: Codable, Hashable, Identifiable {
    var id: String
    var titleAr: String
    var bodyAr: String
    enum CodingKeys: String, CodingKey { case id, titleAr, bodyAr }
    init(id: String, titleAr: String, bodyAr: String) { self.id = id; self.titleAr = titleAr; self.bodyAr = bodyAr }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString; titleAr = c.text(.titleAr) ?? ""; bodyAr = c.text(.bodyAr) ?? ""
    }
}

struct MWarRoom: Codable {
    var launches: [MWarLaunch]
    var alerts: [MWarAlert]
    var cannedReplies: [MCannedReply]
    init(launches: [MWarLaunch] = [], alerts: [MWarAlert] = [], cannedReplies: [MCannedReply] = []) {
        self.launches = launches; self.alerts = alerts; self.cannedReplies = cannedReplies
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        launches = (try? c.decodeIfPresent([MWarLaunch].self, forKey: .launches)) ?? []
        alerts = (try? c.decodeIfPresent([MWarAlert].self, forKey: .alerts)) ?? []
        cannedReplies = (try? c.decodeIfPresent([MCannedReply].self, forKey: .cannedReplies)) ?? []
    }
    enum CodingKeys: String, CodingKey { case launches, alerts, cannedReplies }

    var paidAwaiting: Int { launches.reduce(0) { $0 + $1.paidAwaitingFulfilment } }
    var pendingPayment: Int { launches.reduce(0) { $0 + $1.pendingPaymentOrders } }
    /// The oldest paid order still waiting, across launches.
    var oldestPaidAwaiting: Date? { launches.filter { $0.paidAwaitingFulfilment > 0 }.compactMap { MDates.parse($0.oldestPaidAt) }.min() }
}

// MARK: Orders to fulfil (GET /api/v1/commerce/host/orders)

struct MHostOrder: Codable, Hashable, Identifiable {
    var id: String
    var product: String
    var customer: String
    var phone: String?
    var units: Int
    var totalFils: Int
    var fulfillment: String
    var branch: String?
    var createdAt: String?
    var fulfilledAt: String?

    enum CodingKeys: String, CodingKey { case id, product, customer, phone, units, totalFils, fulfillment, branch, createdAt, fulfilledAt }
    init(id: String, product: String, customer: String, phone: String? = nil, units: Int = 1, totalFils: Int = 0, fulfillment: String = "PICKUP",
         branch: String? = nil, createdAt: String? = nil, fulfilledAt: String? = nil) {
        self.id = id; self.product = product; self.customer = customer; self.phone = phone; self.units = units; self.totalFils = totalFils
        self.fulfillment = fulfillment; self.branch = branch; self.createdAt = createdAt; self.fulfilledAt = fulfilledAt
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString; product = c.text(.product) ?? ""; customer = c.text(.customer) ?? ""; phone = c.text(.phone)
        units = c.flexInt(.units) ?? 1; totalFils = c.flexInt(.totalFils) ?? 0; fulfillment = c.text(.fulfillment) ?? "PICKUP"
        branch = c.text(.branch); createdAt = c.text(.createdAt); fulfilledAt = c.text(.fulfilledAt)
    }
    var isDelivery: Bool { fulfillment == "DELIVERY" }
}

struct MHostOrders: Codable {
    var awaiting: Int
    var hasMore: Bool
    var orders: [MHostOrder]
    init(awaiting: Int = 0, hasMore: Bool = false, orders: [MHostOrder] = []) { self.awaiting = awaiting; self.hasMore = hasMore; self.orders = orders }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        awaiting = c.flexInt(.awaiting) ?? 0
        hasMore = (try? c.decodeIfPresent(Bool.self, forKey: .hasMore)) ?? false
        orders = (try? c.decodeIfPresent([MHostOrder].self, forKey: .orders)) ?? []
    }
    enum CodingKeys: String, CodingKey { case awaiting, hasMore, orders }
}

enum MWarRoomLogic {
    /// The capacity a person may type: never below what is already reserved (the input's `min`), never negative.
    static func clampedCapacity(_ typed: Int, reserved: Int?) -> Int { max(typed, max(0, reserved ?? 0)) }

    /// Orders after one was fulfilled: it leaves the «waiting» list at once; the server's count follows.
    static func removing(_ id: String, from list: MHostOrders) -> MHostOrders {
        var copy = list
        let before = copy.orders.count
        copy.orders.removeAll { $0.id == id }
        if copy.orders.count < before { copy.awaiting = max(0, copy.awaiting - 1) }
        return copy
    }
}

// MARK: Notifications (GET /api/v1/notifications)

struct MNotification: Codable, Hashable, Identifiable {
    var id: String
    var category: String
    var priority: String
    var title: String
    var body: String
    var actionLabel: String?
    var actionSurface: String?
    var occurrenceCount: Int
    var unread: Bool
    var lastOccurredAt: String?

    enum CodingKeys: String, CodingKey {
        case id, category, priority, title, body, status
        case actionLabel = "action_label", actionSurface = "action_surface", occurrenceCount = "occurrence_count", lastOccurredAt = "last_occurred_at"
    }
    init(id: String, category: String = "", priority: String = "WATCH", title: String, body: String = "", actionLabel: String? = nil,
         actionSurface: String? = nil, occurrenceCount: Int = 1, unread: Bool = true, lastOccurredAt: String? = nil) {
        self.id = id; self.category = category; self.priority = priority; self.title = title; self.body = body; self.actionLabel = actionLabel
        self.actionSurface = actionSurface; self.occurrenceCount = occurrenceCount; self.unread = unread; self.lastOccurredAt = lastOccurredAt
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString; category = c.text(.category) ?? ""; priority = c.text(.priority) ?? "WATCH"
        title = c.text(.title) ?? ""; body = c.text(.body) ?? ""
        actionLabel = c.text(.actionLabel); actionSurface = c.text(.actionSurface)
        occurrenceCount = c.flexInt(.occurrenceCount) ?? 1
        unread = (c.text(.status) ?? "UNREAD") == "UNREAD"
        lastOccurredAt = c.text(.lastOccurredAt)
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id); try c.encode(category, forKey: .category); try c.encode(priority, forKey: .priority)
        try c.encode(title, forKey: .title); try c.encode(body, forKey: .body)
        try c.encodeIfPresent(actionLabel, forKey: .actionLabel); try c.encodeIfPresent(actionSurface, forKey: .actionSurface)
        try c.encode(occurrenceCount, forKey: .occurrenceCount); try c.encode(unread ? "UNREAD" : "READ", forKey: .status)
        try c.encodeIfPresent(lastOccurredAt, forKey: .lastOccurredAt)
    }
    var priorityLabel: String { ["URGENT": "عاجل", "NOW": "الآن", "SOON": "قريباً", "WATCH": "للمتابعة"][priority] ?? priority }
}

struct MNotificationPage: Codable {
    var items: [MNotification]
    var unreadCount: Int
    init(items: [MNotification] = [], unreadCount: Int = 0) { self.items = items; self.unreadCount = unreadCount }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        items = (try? c.decodeIfPresent([MNotification].self, forKey: .items)) ?? []
        unreadCount = c.flexInt(.unreadCount) ?? items.filter(\.unread).count
    }
    enum CodingKeys: String, CodingKey { case items, unreadCount }
}

// MARK: Admin approvals

struct MSupplier: Codable, Hashable, Identifiable {
    var id: String
    var commercialName: String
    var category: String
    var verificationStatus: String
    var commercialRegistrationNo: String
    var description: String
    enum CodingKeys: String, CodingKey { case id, commercialName, category, verificationStatus, commercialRegistrationNo, description }
    init(id: String, commercialName: String = "", category: String = "", verificationStatus: String = "PENDING", commercialRegistrationNo: String = "", description: String = "") {
        self.id = id; self.commercialName = commercialName; self.category = category; self.verificationStatus = verificationStatus
        self.commercialRegistrationNo = commercialRegistrationNo; self.description = description
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString; commercialName = c.text(.commercialName) ?? ""; category = c.text(.category) ?? ""
        verificationStatus = c.text(.verificationStatus) ?? "PENDING"; commercialRegistrationNo = c.text(.commercialRegistrationNo) ?? ""; description = c.text(.description) ?? ""
    }
    /// EcosystemApprovals.tsx: no register number, no approval.
    var canApprove: Bool { !commercialRegistrationNo.isEmpty }
}

struct MJob: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var employerName: String
    var description: String
    var location: String
    var department: String
    enum CodingKeys: String, CodingKey { case id, title, employerName, description, location, department }
    init(id: String, title: String = "", employerName: String = "", description: String = "", location: String = "", department: String = "") {
        self.id = id; self.title = title; self.employerName = employerName; self.description = description; self.location = location; self.department = department
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString; title = c.text(.title) ?? ""; employerName = c.text(.employerName) ?? ""
        description = c.text(.description) ?? ""; location = c.text(.location) ?? ""; department = c.text(.department) ?? ""
    }
}

struct MReviewQueue: Codable {
    var suppliers: [MSupplier]
    var jobs: [MJob]
    init(suppliers: [MSupplier] = [], jobs: [MJob] = []) { self.suppliers = suppliers; self.jobs = jobs }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        suppliers = (try? c.decodeIfPresent([MSupplier].self, forKey: .suppliers)) ?? []
        jobs = (try? c.decodeIfPresent([MJob].self, forKey: .jobs)) ?? []
    }
    enum CodingKeys: String, CodingKey { case suppliers, jobs }
}

struct MReviewReport: Codable, Hashable, Identifiable {
    var id: String
    var reason: String
    var note: String
    var createdAt: String?
    var reviewComment: String
    enum CodingKeys: String, CodingKey { case id, reason, note, createdAt, reviewComment }
    init(id: String, reason: String = "OTHER", note: String = "", createdAt: String? = nil, reviewComment: String = "") {
        self.id = id; self.reason = reason; self.note = note; self.createdAt = createdAt; self.reviewComment = reviewComment
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString; reason = c.text(.reason) ?? "OTHER"; note = c.text(.note) ?? ""
        createdAt = c.text(.createdAt); reviewComment = c.text(.reviewComment) ?? ""
    }
    /// SafetyQueues.tsx REASONS.
    var reasonLabel: String { ["SPAM": "محتوى مزعج", "ABUSE": "إساءة أو تحرش", "INAPPROPRIATE": "محتوى غير لائق", "OTHER": "سبب آخر"][reason] ?? reason }
}

struct MDeletionRequest: Codable, Hashable, Identifiable {
    var id: String
    var userId: String
    var requestedAt: String?
    var name: String
    var email: String
    var role: String
    enum CodingKeys: String, CodingKey { case id, userId, requestedAt, name, email, role }
    init(id: String, userId: String = "", requestedAt: String? = nil, name: String = "", email: String = "", role: String = "") {
        self.id = id; self.userId = userId; self.requestedAt = requestedAt; self.name = name; self.email = email; self.role = role
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? UUID().uuidString; userId = c.text(.userId) ?? ""; requestedAt = c.text(.requestedAt)
        name = c.text(.name) ?? ""; email = c.text(.email) ?? ""; role = c.text(.role) ?? ""
    }
}

struct MSafetyQueues: Codable {
    var reviewReports: [MReviewReport]
    var deletionRequests: [MDeletionRequest]
    init(reviewReports: [MReviewReport] = [], deletionRequests: [MDeletionRequest] = []) { self.reviewReports = reviewReports; self.deletionRequests = deletionRequests }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        reviewReports = (try? c.decodeIfPresent([MReviewReport].self, forKey: .reviewReports)) ?? []
        deletionRequests = (try? c.decodeIfPresent([MDeletionRequest].self, forKey: .deletionRequests)) ?? []
    }
    enum CodingKeys: String, CodingKey { case reviewReports, deletionRequests }
}

/// Products waiting for an admin decision (ProductApprovals.tsx): `approvalStatus == PENDING`.
struct MApprovalProduct: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var creatorName: String
    var category: String
    var targetPriceFils: Int?
    var blurb: String
    var ingredients: [String]
    var allergens: [String]
}

struct MApprovalBundle: Codable {
    var pending: [MApprovalProduct]
}

enum MApprovals {
    static func pendingProducts(from snap: MSnapshotRaw) -> MApprovalBundle {
        let creators = Dictionary(snap.creators.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let pending = snap.products.filter { $0.approvalStatus == "PENDING" }.map { p in
            MApprovalProduct(id: p.id, name: p.publicName ?? "", creatorName: (p.creatorId.flatMap { creators[$0]?.displayName }).flatMap { $0.isEmpty ? nil : $0 } ?? "مبدع",
                             category: p.category ?? "", targetPriceFils: p.targetPriceFils, blurb: p.shortDescription ?? "",
                             ingredients: p.generalIngredients, allergens: p.allergens)
        }
        return MApprovalBundle(pending: pending)
    }

    /// ProductApprovals.tsx: an optional reason, but if one is written it must be at least 3 characters.
    static func rejectionReasonProblem(_ reason: String) -> String? {
        let cleaned = reason.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleaned.isEmpty && cleaned.count < 3 { return "السبب قصير جدًا. اكتب 3 أحرف على الأقل أو اتركه فارغًا." }
        return nil
    }

    static let supplierNeedsActionNote = "يرجى استكمال بيانات السجل أو مستندات المورد."
    static let jobRejectedNote = "الإعلان يحتاج تعديلًا قبل النشر."
}

enum MajalIDs {
    /// The same rule the page applies (src/native/nativeData.ts `isNativeId`): ASCII letters, digits, «_» and «-», at most 80.
    static func isSafe(_ id: String) -> Bool {
        !id.isEmpty && id.count <= 80 && id.unicodeScalars.allSatisfy { $0.value < 128 && (CharacterSet.alphanumerics.contains($0) || $0 == "_" || $0 == "-") }
    }
}

/// The art a launch card draws for a product, chosen the way the page chooses its house illustration (src/lib/productImage.ts):
/// by what the dish is, and a stable variant per name so two dishes of one kind never look alike.
enum MDishArt {
    /// `variantOf` in productImage.ts: h = h*31 + UTF-16 unit (unsigned 32-bit), modulo 4.
    static func variant(of name: String) -> Int {
        var h: UInt32 = 0
        for unit in name.utf16 { h = h &* 31 &+ UInt32(unit) }
        return Int(h % 4)
    }

    /// An SF Symbol for the kind of dish.
    static func symbol(name: String, category: String) -> String {
        let keys: [(String, String)] = [
            ("قهوة", "cup.and.saucer.fill"), ("شاي", "cup.and.saucer.fill"), ("سوبيا", "mug.fill"), ("عصير", "mug.fill"), ("ليمون", "mug.fill"),
            ("كنافة", "birthday.cake.fill"), ("كيك", "birthday.cake.fill"), ("حلا", "birthday.cake.fill"), ("بسبوسة", "birthday.cake.fill"),
            ("خبز", "basket.fill"), ("رقاق", "basket.fill"), ("تنور", "basket.fill"), ("معجنات", "basket.fill"),
            ("صلصة", "drop.fill"), ("صوص", "drop.fill"), ("مخلل", "drop.fill"), ("شطة", "flame.fill"),
            ("مجبوس", "fork.knife"), ("أرز", "fork.knife"), ("برجر", "fork.knife")
        ]
        if let hit = keys.first(where: { name.contains($0.0) }) { return hit.1 }
        switch category {
        case "حلويات": return "birthday.cake.fill"
        case "مخبوزات": return "basket.fill"
        case "مشروبات": return "cup.and.saucer.fill"
        case "صلصات": return "drop.fill"
        case "سناكات": return "carrot.fill"
        default: return "fork.knife"
        }
    }
}

/// «2 يوم 03:15:20» — the launch countdown, Latin digits (LaunchCountdown.tsx).
enum MCountdown {
    static func text(until target: Date, now: Date) -> String {
        let total = Int(target.timeIntervalSince(now).rounded(.down))
        if total <= 0 { return "الآن" }
        let d = total / 86_400, h = (total % 86_400) / 3600, m = (total % 3600) / 60, s = total % 60
        let clock = String(format: "%02d:%02d:%02d", h, m, s)
        return d > 0 ? "\(d) يوم \(clock)" : clock
    }
}

// MARK: - The house art's family (ProductArt.tsx: artFamilyOf + hashOf)

enum MArtFamily: String, Codable, CaseIterable {
    case sweets, bakery, drinks, meals, sauces, starters, other
}

extension MDishArt {
    /// FAMILY_KEYWORDS in ProductArt.tsx, in the same order (the first keyword the name contains wins).
    static let familyKeywords: [(String, MArtFamily)] = [
        ("سوبيا", .drinks), ("قهوة", .drinks), ("ليمون", .drinks), ("شراب", .drinks), ("عصير", .drinks), ("شاي", .drinks),
        ("دقوس", .sauces), ("دقّوس", .sauces), ("شطة", .sauces), ("مخلل", .sauces), ("صلصة", .sauces),
        ("تنور", .bakery), ("رقاق", .bakery), ("خبز", .bakery), ("فطائر", .bakery), ("فطيرة", .bakery),
        ("مجبوس", .meals), ("برجر", .meals), ("أرز", .meals), ("كبسة", .meals),
        ("كبة", .starters), ("سمبوسة", .starters), ("مازة", .starters),
        ("قرص", .sweets), ("عقيلي", .sweets), ("غريبة", .sweets), ("معمول", .sweets), ("لقيمات", .sweets), ("حلا", .sweets),
        ("بلاليط", .sweets), ("عصيدة", .sweets), ("كيك", .sweets)
    ]
    static let familyByCategory: [String: MArtFamily] = [
        "حلويات": .sweets, "مخبوزات": .bakery, "مشروبات": .drinks, "وجبات": .meals, "صلصات": .sauces, "مقبلات": .starters
    ]

    static func family(name: String, category: String) -> MArtFamily {
        if let hit = familyKeywords.first(where: { name.contains($0.0) }) { return hit.1 }
        return familyByCategory[category] ?? .other
    }

    /// `hashOf` in ProductArt.tsx: h starts at 7, h = h*31 + UTF-16 unit (unsigned 32-bit).
    static func hash(_ key: String) -> UInt32 {
        var h: UInt32 = 7
        for unit in key.utf16 { h = h &* 31 &+ UInt32(unit) }
        return h
    }

    /// The art's variant 0...5 (`hashOf(name || category || 'majal') % 6`).
    static func artVariant(name: String, category: String) -> Int {
        let key = !name.isEmpty ? name : !category.isEmpty ? category : "majal"
        return Int(hash(key) % 6)
    }
}

// MARK: - «خلّوه» on the market's featured launch (ConsumerDashboard.tsx handleKeepVote)

extension MMarket {
    /// A vote is a review, and a review is accepted only on a paid order of one's own (store.submitReview without an order id).
    /// The page answers with exactly this line and sends nothing; the native button says the same and sends nothing.
    static let keepVoteRefusal = "التقييم متاح من صفحة طلب مدفوع يخصّك."
}

// MARK: - War room: the launch's own numbers (LaunchWarRoom.tsx LaunchWarRoomBody), from GET /api/v1/domain/snapshot

struct MHostLaunchRaw: Codable, Hashable {
    var id: String
    var productId: String?
    var organizationId: String?
    var status: String?
    var quantityCap: Int?
    var unitsSold: Int
    var grossSalesFils: Int?
    var branches: [String]

    enum CodingKeys: String, CodingKey { case id, productId, organizationId, status, quantityCap, unitsSold, grossSalesFils, branches }
    init(id: String, productId: String? = nil, organizationId: String? = nil, status: String? = nil, quantityCap: Int? = nil,
         unitsSold: Int = 0, grossSalesFils: Int? = nil, branches: [String] = []) {
        self.id = id; self.productId = productId; self.organizationId = organizationId; self.status = status
        self.quantityCap = quantityCap; self.unitsSold = unitsSold; self.grossSalesFils = grossSalesFils; self.branches = branches
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? ""
        productId = c.text(.productId); organizationId = c.text(.organizationId); status = c.text(.status)
        quantityCap = c.flexInt(.quantityCap); unitsSold = c.flexInt(.unitsSold) ?? 0; grossSalesFils = c.flexInt(.grossSalesFils)
        branches = c.list(.branches)
    }
}

struct MCollabRaw: Codable, Hashable {
    var organizationId: String?
    var productId: String?
    var launch: MHostLaunchRaw?

    enum CodingKeys: String, CodingKey { case organizationId, productId, launch }
    init(organizationId: String? = nil, productId: String? = nil, launch: MHostLaunchRaw? = nil) {
        self.organizationId = organizationId; self.productId = productId; self.launch = launch
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        organizationId = c.text(.organizationId); productId = c.text(.productId)
        launch = try? c.decodeIfPresent(MHostLaunchRaw.self, forKey: .launch)
    }
}

struct MHostSnapshotRaw: Codable {
    var products: [MProductRaw]
    var organizations: [MOrgRaw]
    var collaborations: [MCollabRaw]
    var marketLaunches: [MLaunchRaw]

    enum CodingKeys: String, CodingKey { case products, organizations, collaborations, marketLaunches }
    init(products: [MProductRaw] = [], organizations: [MOrgRaw] = [], collaborations: [MCollabRaw] = [], marketLaunches: [MLaunchRaw] = []) {
        self.products = products; self.organizations = organizations; self.collaborations = collaborations; self.marketLaunches = marketLaunches
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        products = (try? c.decodeIfPresent([MProductRaw].self, forKey: .products)) ?? []
        organizations = (try? c.decodeIfPresent([MOrgRaw].self, forKey: .organizations)) ?? []
        collaborations = (try? c.decodeIfPresent([MCollabRaw].self, forKey: .collaborations)) ?? []
        marketLaunches = (try? c.decodeIfPresent([MLaunchRaw].self, forKey: .marketLaunches)) ?? []
    }
}

/// The live launch of the host's own facility, as the page's war room reads it.
struct MWarKPI: Codable, Hashable {
    var launchId: String
    var status: String
    var productName: String
    /// Only when the person may see the facility's money (VIEW_HOST_FINANCE); nil otherwise, and never kept.
    var gmvFils: Int?
    var units: Int
    var cap: Int
    var sellThrough: Int
    var branchCount: Int
}

struct MWarKPIBundle: Codable, Hashable {
    /// nil: no live launch for this facility now.
    var launch: MWarKPI?
}

struct MWarSignal: Hashable {
    var good: Bool
    var title: String
    var text: String
}

enum MWarRoomKPI {
    /// The roles that hold VIEW_HOST_FINANCE in src/lib/permissions.ts (a war room is a host's, so SUPER_ADMIN never opens it here).
    static let financeRoles: Set<String> = ["HOST_OWNER", "HOST_FINANCE"]
    static func canSeeFinance(_ role: String?) -> Bool { role.map(financeRoles.contains) ?? false }

    static func isLive(_ status: String?) -> Bool { status == "LIVE" || status == "PERMANENT" }

    /// `store.launches.find(l => l.hostBusinessId === hostBusinessId && LIVE/PERMANENT)`: the facility's own collaboration launches
    /// first (the snapshot sends a host only its own), then the public market's. The money is read only for a finance role.
    static func build(from snap: MHostSnapshotRaw, role: String?) -> MWarKPIBundle {
        let own = snap.organizations.first?.id
        let mine: (String?) -> Bool = { org in own == nil || org == own }
        let products = Dictionary(snap.products.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let finance = canSeeFinance(role)

        var picked: (id: String, productId: String?, status: String, cap: Int?, units: Int, gross: Int?, branches: Int, title: String?)?
        if let l = snap.collaborations.compactMap({ c -> MHostLaunchRaw? in
            guard var l = c.launch else { return nil }
            if l.organizationId == nil { l.organizationId = c.organizationId }
            if l.productId == nil { l.productId = c.productId }
            return l
        }).first(where: { mine($0.organizationId) && isLive($0.status) }) {
            picked = (l.id, l.productId, l.status ?? "LIVE", l.quantityCap, l.unitsSold, l.grossSalesFils, l.branches.count, nil)
        } else if let m = snap.marketLaunches.first(where: { mine($0.organizationId) && isLive($0.status) }) {
            picked = (m.id, m.productId, m.status ?? "LIVE", m.quantityCap, m.unitsSold, nil, 0, m.title)
        }
        guard let p = picked, !p.id.isEmpty else { return MWarKPIBundle(launch: nil) }
        let units = max(0, p.units)
        // `quantityCapUnits || Math.max(units, 1)` and `Math.min(100, Math.round(units / cap * 100))`.
        let cap = (p.cap ?? 0) > 0 ? p.cap! : max(units, 1)
        let sell = min(100, Int((Double(units) / Double(cap) * 100).rounded()))
        let name = p.productId.flatMap { products[$0]?.publicName }.flatMap { $0.isEmpty ? nil : $0 } ?? p.title ?? ""
        return MWarKPIBundle(launch: MWarKPI(launchId: p.id, status: p.status, productName: name,
                                             gmvFils: finance ? max(0, p.gross ?? 0) : nil,
                                             units: units, cap: cap, sellThrough: sell, branchCount: p.branches))
    }

    /// «إشارات التشغيل»: the page's three signals, word for word. `repeatIntent` nil: no reviews to read.
    static func signals(sellThrough: Int, repeatIntent: Int?) -> [MWarSignal] {
        [
            MWarSignal(good: sellThrough >= 50, title: "نسبة البيع", text: "تم بيع \(sellThrough)% من الحد المحدد للإطلاق."),
            MWarSignal(good: (repeatIntent ?? 0) >= 60 && repeatIntent != nil, title: "نية إعادة الشراء",
                       text: repeatIntent.map { "\($0)% من التقييمات المسجلة تشير إلى شراء متكرر." } ?? "لا توجد تقييمات كافية لاستخراج إشارة إعادة شراء."),
            MWarSignal(good: !(sellThrough > 70), title: "المخزون",
                       text: sellThrough > 70 ? "اقترب الإطلاق من استهلاك غالبية الكمية المتاحة." : "الكمية المتبقية ضمن النطاق الحالي.")
        ]
    }

    /// «نسخ رابط الإطلاق»: `${origin}/?drop=<id>&src=HOST`. nil for an id the page would not accept.
    static func launchLink(base: URL, launchId: String) -> String? {
        guard MajalIDs.isSafe(launchId), let scheme = base.scheme, let host = base.host else { return nil }
        let port = base.port.map { ":\($0)" } ?? ""
        return "\(scheme)://\(host)\(port)/?drop=\(launchId)&src=HOST"
    }

    /// Share of a branch's units against the busiest branch (the page's bar width, never under 6%).
    static func branchShare(_ units: Int, of all: [Int]) -> Double {
        let top = max(1, all.max() ?? 1)
        return max(0.06, Double(units) / Double(top))
    }
}

// MARK: - Approvals: the supplier directory and the businesses for sale (GET /api/v1/showcase/admin/overview)

struct MDirectorySupplier: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var category: String
    var region: String
    var description: String
    var contactName: String
    var contactPhone: String
    var contactPublic: Bool
    var status: String

    enum CodingKeys: String, CodingKey { case id, name, category, region, description, contactName, contactPhone, contactPublic, status }
    init(id: String, name: String = "", category: String = "", region: String = "", description: String = "", contactName: String = "",
         contactPhone: String = "", contactPublic: Bool = false, status: String = "PENDING_REVIEW") {
        self.id = id; self.name = name; self.category = category; self.region = region; self.description = description
        self.contactName = contactName; self.contactPhone = contactPhone; self.contactPublic = contactPublic; self.status = status
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? ""; name = c.text(.name) ?? ""; category = c.text(.category) ?? ""; region = c.text(.region) ?? ""
        description = c.text(.description) ?? ""; contactName = c.text(.contactName) ?? ""; contactPhone = c.text(.contactPhone) ?? ""
        contactPublic = (try? c.decodeIfPresent(Bool.self, forKey: .contactPublic)) ?? false
        status = c.text(.status) ?? "PENDING_REVIEW"
    }
}

struct MBusinessListing: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var sector: String
    var city: String
    var summary: String
    var sellerName: String
    var contactPhone: String
    var contactPublic: Bool
    var status: String

    enum CodingKeys: String, CodingKey { case id, title, sector, city, summary, sellerName, contactPhone, contactPublic, status }
    init(id: String, title: String = "", sector: String = "", city: String = "", summary: String = "", sellerName: String = "",
         contactPhone: String = "", contactPublic: Bool = false, status: String = "PENDING_REVIEW") {
        self.id = id; self.title = title; self.sector = sector; self.city = city; self.summary = summary
        self.sellerName = sellerName; self.contactPhone = contactPhone; self.contactPublic = contactPublic; self.status = status
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.text(.id) ?? ""; title = c.text(.title) ?? ""; sector = c.text(.sector) ?? ""; city = c.text(.city) ?? ""
        summary = c.text(.summary) ?? ""; sellerName = c.text(.sellerName) ?? ""; contactPhone = c.text(.contactPhone) ?? ""
        contactPublic = (try? c.decodeIfPresent(Bool.self, forKey: .contactPublic)) ?? false
        status = c.text(.status) ?? "PENDING_REVIEW"
    }
}

/// Only the directory and the listings are read; the campaigns (and their billing) stay on the page.
struct MShowcaseOverview: Codable {
    var suppliers: [MDirectorySupplier]
    var listings: [MBusinessListing]

    enum CodingKeys: String, CodingKey { case suppliers, listings }
    init(suppliers: [MDirectorySupplier] = [], listings: [MBusinessListing] = []) { self.suppliers = suppliers; self.listings = listings }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        suppliers = (try? c.decodeIfPresent([MDirectorySupplier].self, forKey: .suppliers)) ?? []
        listings = (try? c.decodeIfPresent([MBusinessListing].self, forKey: .listings)) ?? []
    }
    var pendingSuppliers: Int { suppliers.filter { $0.status == "PENDING_REVIEW" }.count }
    var pendingListings: Int { listings.filter { $0.status == "PENDING_REVIEW" }.count }
}

enum MShowcase {
    /// ShowcaseAdmin.tsx STATUS.
    static func status(_ s: String) -> String {
        ["PENDING_REVIEW": "معلّق", "APPROVED": "معتمد", "PAUSED": "موقوف", "REJECTED": "مرفوض", "SOLD": "تم البيع"][s] ?? s
    }
    /// sectors.ts SECTORS labels.
    static func sector(_ s: String) -> String {
        ["CAFE": "مقهى وكافيه", "RESTAURANT": "مطعم", "BAKERY": "مخبز وحلويات", "CLOUD_KITCHEN": "مطبخ سحابي", "RETAIL": "محل تجزئة",
         "ONLINE_STORE": "متجر إلكتروني", "SALON": "صالون وعناية", "SERVICES": "خدمات", "PRODUCTION": "إنتاج وتصنيع", "OTHER": "نشاط آخر"][s] ?? s
    }
    /// sectors.ts SUPPLIER_CATEGORIES labels.
    static func supplierCategory(_ s: String) -> String {
        ["INGREDIENTS": "مواد غذائية خام", "PRODUCE": "خضار وفواكه", "MEAT": "لحوم ودواجن", "SPICES": "بهارات وتوابل", "PACKAGING": "تغليف وعلب",
         "PRINTING": "طباعة وملصقات", "EQUIPMENT": "معدات المطابخ", "DELIVERY": "توصيل ولوجستيات", "OTHER": "خدمات أخرى"][s] ?? s
    }
    /// The notes the page sends with a refusal (ShowcaseAdmin.tsx).
    static let supplierRejectNote = "يحتاج تعديلًا قبل النشر."
    static let listingRejectNote = "الإعلان يحتاج تعديلًا قبل النشر."

    /// `useFolded`: every pending row, then decided ones up to `keep` in all; the rest behind «عرض الكل».
    static func folded<T>(_ rows: [T], status: (T) -> String, keep: Int = 3, all: Bool) -> (shown: [T], hidden: Int) {
        if all { return (rows, 0) }
        let pending = rows.filter { status($0) == "PENDING_REVIEW" }
        let rest = rows.filter { status($0) != "PENDING_REVIEW" }
        let shown = pending + rest.prefix(max(0, keep - pending.count))
        return (shown, rows.count - shown.count)
    }
}

// MARK: - The web tab's rail capsule (iPhone Duo closed)

/// When a web tab shows its navigation bar, only so the system can lift the rail's top capsule
/// (search, alerts) above tabs set down the side. Pure, so it is tested without UIKit.
enum ShellTabRail {
    /// The tabs sit down the side only on positive evidence: a bar that is visible, in a window,
    /// and taller than it is wide. Anything unknown (no bar, hidden, not laid out) is «not on the side».
    static func tabsOnSide(barVisible: Bool, inWindow: Bool, width: Double, height: Double) -> Bool {
        barVisible && inWindow && width > 0 && height > width
    }
    /// The tabs run along the bottom only on the same kind of evidence: visible, in a window, wider than
    /// tall, and in the lower half of the screen. Never derived as «not on the side».
    static func tabsAtBottom(barVisible: Bool, inWindow: Bool, width: Double, height: Double,
                             minY: Double, midY: Double) -> Bool {
        barVisible && inWindow && height > 0 && width > height && minY > midY
    }
    /// How many buttons the capsule draws.
    static func drawn(search: Bool, alerts: Bool, extra: Int = 0) -> Int {
        (search ? 1 : 0) + (alerts ? 1 : 0) + max(0, extra)
    }
    /// What the capsule draws, as the page reads it on html[data-native-rail] to hide its own copies
    /// (header search, bell). Empty while the tabs are not on the side: the page keeps its own.
    static func mark(tabsOnSide: Bool, search: Bool, bell: Bool) -> String {
        guard tabsOnSide else { return "" }
        return [search ? "search" : nil, bell ? "bell" : nil].compactMap { $0 }.joined(separator: " ")
    }
    /// The script that sets (or clears) that mark on the page. A mark means the rail bar is up: the page
    /// sits below it (the web view is inset) and drops its own top safe gap under html[data-duo-rail="1"].
    static func markScript(_ mark: String) -> String {
        let safe = mark.filter { $0.isLetter || $0 == " " }
        return safe.isEmpty
            ? "(function(r){r.removeAttribute('data-native-rail');r.removeAttribute('data-duo-rail')})(document.documentElement)"
            : "(function(r){r.setAttribute('data-native-rail','\(safe)');r.setAttribute('data-duo-rail','1')})(document.documentElement)"
    }
    /// The bar shows only with the tabs on the side AND at least one button to lift: never an empty band.
    static func showsBar(tabsOnSide: Bool, drawn: Int) -> Bool { tabsOnSide && drawn > 0 }

    /// Split shell (iPhone Duo open, iPad): the sidebar's own «بحث» stands beside the page's header search.
    /// One search per screen: while the sidebar shows it, the page hides its copy under html[data-split-search].
    static func splitSearch(sidebarShown: Bool, canSearch: Bool, signedIn: Bool) -> Bool {
        sidebarShown && canSearch && signedIn
    }
    static func splitSearchScript(_ on: Bool) -> String {
        on ? "document.documentElement.setAttribute('data-split-search','1')"
           : "document.documentElement.removeAttribute('data-split-search')"
    }
}

/// Who set the page's rail mark (html[data-native-rail], data-duo-rail). Only a top-level web tab that is on
/// screen sets it, and it leaves with that tab: the same web view shown in «المزيد» or under a native screen's
/// titled bar never carries it (it would zero the page's top inset and slide its header under that bar).
struct ShellRailMarkOwner {
    private(set) var owner: String?
    private(set) var mark = ""
    /// A top-level web tab is on screen, or its mark changed. Returns the mark the page should have now.
    mutating func show(_ who: String, mark next: String) -> String { owner = who; mark = next; return mark }
    /// That tab left the screen. Only its own mark is cleared: another tab may already have taken over.
    mutating func hide(_ who: String) -> String {
        if owner == who { owner = nil; mark = "" }
        return mark
    }
}
