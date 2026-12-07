import SwiftUI

// MARK: - مساحة المبدع ومساحة المورد: a native home for each (GET only; every edit opens the page)
//
// The creator reads the earnings statement (GET /api/v1/commerce/creator/statement). The supplier reads the profile,
// offerings and jobs (GET /api/v1/ecosystem/me). Products, offers, recipes, offerings and jobs are edited on the page,
// one tap away («افتح في الويب»): these homes write nothing.

@MainActor
final class MajalRoleModel: ObservableObject {
    let resource = KitResource<MJSON>()
    let key: String
    let path: String
    private var native: MajalNative { MajalNative.shared }

    init(key: String, path: String) { self.key = key; self.path = path }

    func load(force: Bool = false) async {
        guard native.isSignedIn else { return }
        let path = self.path
        await resource.load(key: "role." + key, store: native.store, force: force) { [native] in
            try await native.api.get(path) as MJSON
        }
    }
}

/// The frame both homes share: loading / error / stale states, refresh, the bell and «open on the web».
private struct MajalRoleScaffold<Content: View>: View {
    let title: String
    let key: String
    let path: String
    @ViewBuilder var content: (MJSON) -> Content

    @ObservedObject private var native = MajalNative.shared
    @EnvironmentObject private var actions: MajalHostActions
    @StateObject private var model: MajalRoleModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var showNotifications = false

    init(title: String, key: String, path: String, @ViewBuilder content: @escaping (MJSON) -> Content) {
        self.title = title; self.key = key; self.path = path; self.content = content
        _model = StateObject(wrappedValue: MajalRoleModel(key: key, path: path))
    }

    var body: some View {
        MajalStack {
            Group {
                if !native.settled { KitSkeletonList(rows: 3) }
                else {
                    KitResourceView(resource: model.resource, retry: { Task { await model.load(force: true) } }) { json in
                        ScrollView {
                            VStack(alignment: .leading, spacing: KitTheme.Space.l) { content(json) }
                                .padding(KitTheme.Space.l)
                                .majalReadable(720)
                        }
                        .refreshable { await model.load(force: true) }
                    }
                }
            }
            .kitBackdrop()
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                MajalMenu(refresh: { Task { await model.load(force: true) } }, openWeb: { actions.showPage() },
                          showNotifications: { showNotifications = true })
            }
        }
        .task(id: native.account) { await model.load() }
        .task(id: native.account) { await majalRefreshUnread() }
        .onChange(of: scenePhase) { phase in if phase == .active { Task { await model.load(force: true) } } }
        .onReceive(NotificationCenter.default.publisher(for: .majalDataChanged)) { _ in Task { await model.load(force: true) } }
        .sheet(isPresented: $showNotifications) { MajalNotificationsSheet(open: { actions.go($0) }) }
    }
}

private struct MajalOpenWeb: View {
    @EnvironmentObject private var actions: MajalHostActions
    let title: String
    var symbol = "safari"
    var body: some View {
        MajalSecondaryButton(title: title, symbol: symbol) { KitHaptics.select(); actions.showPage() }
    }
}

private struct MajalLine: View {
    let symbol: String
    var tint: Color = KitTheme.accent
    let title: String
    var subtitle: String?
    var trailing: String?
    var chip: String?
    var chipTint: Color = KitTheme.accent
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: symbol).font(.subheadline.weight(.semibold)).foregroundStyle(tint)
                .frame(width: 30, height: 30).background(Circle().fill(tint.opacity(0.16))).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary).fixedSize(horizontal: false, vertical: true)
                if let subtitle, !subtitle.isEmpty { Text(subtitle).font(.footnote).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true) }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 4)
            VStack(alignment: .trailing, spacing: 4) {
                if let trailing { Text(trailing).font(.subheadline.monospacedDigit().weight(.semibold)).foregroundStyle(KitTheme.textPrimary) }
                if let chip { KitChip(text: chip, tint: chipTint) }
            }
        }
        .frame(minHeight: 44)
        .accessibilityElement(children: .combine)
    }
}

// MARK: مساحة المبدع

struct MajalCreatorHomeScreen: View {
    var body: some View {
        MajalRoleScaffold(title: "مساحة المبدع", key: "creator", path: "/api/v1/commerce/creator/statement") { json in
            let totals = json["totals"]
            let lines: [MJSON] = json["lines"].array.filter { $0["stage"].string != "REVERSED" }
            let paid = totals["paidFils"].int ?? 0, approved = totals["approvedFils"].int ?? 0, pending = totals["pendingFils"].int ?? 0
            let all = max(1, paid + approved + pending)
            let shown: [MJSON] = Array(lines[0..<min(12, lines.count)])
            VStack(alignment: .leading, spacing: KitTheme.Space.m) {
                MajalSectionTitle(title: "مستحقاتك", meta: lines.isEmpty ? nil : MPlural.count(lines.count, .init(one: "طلب واحد", two: "طلبان", few: "طلبات", many: "طلباً")), symbol: "banknote")
                MajalStatsRow {
                    MajalStat(value: MMoney.kwd(fils: paid), label: "مدفوع", symbol: "checkmark.seal.fill", tint: KitTheme.success)
                    MajalStat(value: MMoney.kwd(fils: approved), label: "معتمد للتسوية", symbol: "clock.badge.checkmark", tint: KitTheme.info)
                    MajalStat(value: MMoney.kwd(fils: pending), label: "قيد الانتظار", symbol: "hourglass", tint: KitTheme.warning)
                }
                // One bar of how the money is split: drawn in, with the numbers above it (no colour-only meaning).
                MajalBar(fill: Double(paid) / Double(all), tint: KitTheme.success)
                Text("«مدفوع» يعني خرج التحويل فعلاً وله مرجع من المزوّد؛ والباقي ينتظر دورة التسوية.")
                    .font(.footnote).foregroundStyle(KitTheme.textSecondary)
            }
            .kitCard()

            VStack(alignment: .leading, spacing: KitTheme.Space.m) {
                MajalSectionTitle(title: "آخر الحركات", symbol: "list.bullet.rectangle")
                if lines.isEmpty {
                    KitEmptyView(symbol: "sparkles", title: "لا مستحقات بعد",
                                 message: "أول ما يُباع منتجك تظهر هنا حصتك وحالتها.")
                }
                ForEach(Array(shown.enumerated()), id: \.offset) { _, l in
                    let stage = l["stage"].string
                    let payout: Int = l["creatorPayoutFils"].int ?? 0
                    MajalLine(symbol: stage == "PAID" ? "checkmark.circle.fill" : stage == "APPROVED" ? "clock.badge.checkmark" : "hourglass",
                              tint: stage == "PAID" ? KitTheme.success : stage == "APPROVED" ? KitTheme.info : KitTheme.warning,
                              title: l["productName"].string ?? "",
                              subtitle: [MPlural.count(l["units"].int ?? 0, .init(one: "وحدة", two: "وحدتان", few: "وحدات", many: "وحدة")),
                                         MDates.display(l["orderedAt"].string, time: false) ?? ""].filter { !$0.isEmpty }.joined(separator: " · "),
                              trailing: MMoney.kwd(fils: payout) as String,
                              chip: MRoleHome.stage(stage),
                              chipTint: stage == "PAID" ? KitTheme.success : stage == "APPROVED" ? KitTheme.info : KitTheme.warning)
                }
            }
            .kitCard()

            MajalOpenWeb(title: "افتح مساحتك في الويب: المنتجات والعروض والوصفات", symbol: "sparkles")
        }
    }
}

// MARK: مساحة المورد

struct MajalSupplierHomeScreen: View {
    var body: some View {
        MajalRoleScaffold(title: "مساحة المورد", key: "supplier", path: "/api/v1/ecosystem/me") { json in
            let supplier = json["supplier"]
            let offerings = json["offerings"].array
            let jobs = json["jobs"].array
            let status = supplier["verificationStatus"].string
            let verified = status == "VERIFIED"
            VStack(alignment: .leading, spacing: KitTheme.Space.m) {
                HStack(spacing: 10) {
                    Image(systemName: verified ? "checkmark.seal.fill" : "shippingbox").font(.title2)
                        .foregroundStyle(verified ? KitTheme.success : KitTheme.accent).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(supplier["commercialName"].string ?? "مورد").font(KitTheme.headline())
                        Text([supplier["category"].string, supplier["region"].string].compactMap { $0 }.joined(separator: " · "))
                            .font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    }
                    Spacer(minLength: 4)
                    KitChip(text: MRoleHome.verification(status), tint: verified ? KitTheme.success : status == "NEEDS_ACTION" || status == "SUSPENDED" ? KitTheme.danger : KitTheme.warning)
                }
                if let note = supplier["adminNote"].string, status == "NEEDS_ACTION" {
                    MajalBanner(message: note, tone: KitTheme.warning, symbol: "exclamationmark.circle.fill")
                }
                MajalStatsRow {
                    MajalStat(value: MMoney.count(offerings.filter { $0["status"].string == "ACTIVE" }.count), label: "منتجات فعّالة", symbol: "shippingbox.fill", tint: KitTheme.success)
                    MajalStat(value: MMoney.count(jobs.count), label: "وظائف", symbol: "briefcase.fill", tint: KitTheme.info)
                }
            }
            .kitCard()

            VStack(alignment: .leading, spacing: KitTheme.Space.m) {
                MajalSectionTitle(title: "منتجاتك وخدماتك", meta: MMoney.count(offerings.count), symbol: "shippingbox")
                if offerings.isEmpty {
                    KitEmptyView(symbol: "shippingbox", title: "لا عروض بعد", message: "أضف منتجاتك وخدماتك من الويب لتظهر لأصحاب المنشآت.")
                }
                ForEach(Array(offerings.enumerated()), id: \.offset) { _, o in
                    MajalLine(symbol: "shippingbox", title: o["name"].string ?? "",
                              subtitle: [o["category"].string, "أقل طلب \(o["minOrderQty"].int ?? 1)", "التوريد \(o["leadTimeDays"].int ?? 0) يوم"].compactMap { $0 }.joined(separator: " · "),
                              trailing: (o["priceFromFils"].int).map { (f: Int) -> String in "من " + MMoney.kwd(fils: f) },
                              chip: MRoleHome.offeringStatus(o["status"].string),
                              chipTint: o["status"].string == "ACTIVE" ? KitTheme.success : KitTheme.textSecondary)
                }
            }
            .kitCard()

            if !jobs.isEmpty {
                VStack(alignment: .leading, spacing: KitTheme.Space.m) {
                    MajalSectionTitle(title: "وظائفك", meta: MMoney.count(jobs.count), symbol: "briefcase")
                    ForEach(Array(jobs.enumerated()), id: \.offset) { _, j in
                        MajalLine(symbol: "briefcase", tint: KitTheme.info, title: j["title"].string ?? "",
                                  subtitle: [j["department"].string, j["location"].string].compactMap { $0 }.joined(separator: " · "),
                                  chip: MRoleHome.jobStatus(j["status"].string),
                                  chipTint: j["status"].string == "APPROVED" ? KitTheme.success : KitTheme.warning)
                    }
                }
                .kitCard()
            }

            MajalOpenWeb(title: "افتح مساحتك في الويب: التوثيق والعروض والوظائف", symbol: "shippingbox")
        }
    }
}
