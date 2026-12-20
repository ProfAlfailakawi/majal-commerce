import SwiftUI

// MARK: - مساحة المورد: the supplier's native home
//
// Reads the profile, offerings and jobs (GET /api/v1/ecosystem/me) and each job's applications; sends the registration number
// for verification as the page does. The offering form and the job composer are long forms: they open on the page, one tap away.
// (The creator's home is the page itself: see MajalScreen.)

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
        .majalRailRefresh { Task { await model.load(force: true) } }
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

// MARK: مساحة المورد (SupplierPortal.tsx: hero, verification, the two split bars, the verification path, supply and jobs)

struct MajalSupplierHomeScreen: View {
    var body: some View {
        MajalRoleScaffold(title: "مساحة المورد", key: "supplier", path: "/api/v1/ecosystem/me") { json in
            MajalSupplierBody(json: json)
        }
    }
}

private struct MajalSupplierBody: View {
    let json: MJSON
    @EnvironmentObject private var actions: MajalHostActions
    @ObservedObject private var native = MajalNative.shared
    @State private var registration = ""
    @State private var busy = false
    @State private var notice: (text: String, ok: Bool)?
    @State private var applicationsFor: MajalJobRef?
    @FocusState private var focused: Bool

    private var supplier: MJSON { json["supplier"] }
    private var offerings: [MJSON] { json["offerings"].array }
    private var jobs: [MJSON] { json["jobs"].array }
    private var status: String? { supplier["verificationStatus"].string }
    private var verified: Bool { status == "VERIFIED" }

    var body: some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.l) {
            hero
            if let n = notice {
                MajalBanner(message: n.text, tone: n.ok ? KitTheme.success : KitTheme.danger, symbol: n.ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                    .transition(.opacity)
            }
            verification
            numbers
            supply
            jobsSection
            MajalOpenWeb(title: "افتح مساحتك في الويب: إضافة التوريد والإعلانات", symbol: "shippingbox")
        }
        .onAppear { if registration.isEmpty { registration = supplier["commercialRegistrationNo"].string ?? "" } }
        .sheet(item: $applicationsFor) { job in MajalJobApplicationsSheet(job: job) }
    }

    // MARK: Hero

    private var hero: some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.m) {
            HStack(alignment: .top, spacing: 14) {
                Image(systemName: "box.truck.fill").font(.system(size: 26, weight: .semibold)).foregroundStyle(KitTheme.success)
                    .frame(width: 60, height: 60)
                    .background(KitTheme.success.opacity(0.12), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(KitTheme.success.opacity(0.25), lineWidth: 1))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        KitChip(text: verified ? "مورد معتمد" : "ملف المورد قيد التأهيل", tint: verified ? KitTheme.success : KitTheme.warning)
                        Text("مساحة المورد").font(.caption).foregroundStyle(KitTheme.textSecondary)
                    }
                    Text(supplier["commercialName"].string ?? "مورد").font(.system(.title2, design: .rounded).weight(.heavy)).foregroundStyle(KitTheme.textPrimary)
                    Text("\(supplier["category"].string.map { $0 + " — " } ?? "")مساحة توريد مستقلة، بدون خلطها بهوية المبدع أو المنشأة.")
                        .font(.footnote).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }
            // The job composer is a long form with its own rules: it opens on the page.
            MajalPrimaryButton(title: "إعلان وظيفة كويتية", symbol: "briefcase.fill") { KitHaptics.select(); actions.showPage() }
        }
        .padding(KitTheme.Space.l)
        .background(
            ZStack {
                RoundedRectangle(cornerRadius: 28, style: .continuous).fill(KitTheme.surface)
                RoundedRectangle(cornerRadius: 28, style: .continuous)
                    .fill(LinearGradient(colors: [KitTheme.success.opacity(0.14), .clear], startPoint: .leading, endPoint: .trailing))
            }
        )
        .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).strokeBorder(KitTheme.separator.opacity(0.7), lineWidth: 0.5))
        .kitReveal()
    }

    // MARK: Verification

    private var verification: some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.m) {
            Label("اعتماد المورد", systemImage: "checkmark.shield.fill").font(KitTheme.headline())
                .foregroundStyle(KitTheme.textPrimary)
            Text("لا يظهر المورد ولا عروضه في دليل التوريد العام قبل اعتماد الإدارة. يمكنك تجهيز ملفك وعروضك من الآن.")
                .font(.footnote).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true)
            if let note = supplier["adminNote"].string, status == "NEEDS_ACTION" {
                MajalBanner(message: note, tone: KitTheme.warning, symbol: "exclamationmark.circle.fill")
            }
            if verified {
                Label("مورد معتمد ويمكن أن يظهر في الدليل العام.", systemImage: "checkmark.seal.fill")
                    .font(.footnote.weight(.semibold)).foregroundStyle(KitTheme.success)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                    .background(KitTheme.success.opacity(0.1), in: RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous))
            } else {
                MajalRow(spacing: 8) {
                    TextField("رقم السجل التجاري", text: $registration)
                        .focused($focused)
                        .autocorrectionDisabled()
                        .padding(.horizontal, 14).frame(minHeight: 48)
                        .background(KitTheme.surfaceRaised.opacity(0.8), in: RoundedRectangle(cornerRadius: KitTheme.Radius.s + 4, style: .continuous))
                        .accessibilityLabel("رقم السجل التجاري")
                    MajalPrimaryButton(title: busy ? "جارٍ الإرسال…" : "إرسال للاعتماد", symbol: "paperplane.fill", busy: busy,
                                       disabled: MRoleHome.registrationProblem(registration) != nil) { Task { await submit() } }
                }
            }
            MajalStepper(steps: MRoleHome.verificationSteps(status))
                .padding(.top, KitTheme.Space.s)
        }
        .kitCard()
    }

    /// POST /api/v1/ecosystem/supplier/submit-verification, as the page sends it (the server checks the owner and the number).
    @MainActor private func submit() async {
        guard !busy, MRoleHome.registrationProblem(registration) == nil else { return }
        busy = true; focused = false
        defer { busy = false }
        do {
            try await native.api.sendIgnoringBody("POST", "/api/v1/ecosystem/supplier/submit-verification",
                                                  json: ["commercialRegistrationNo": registration.trimmingCharacters(in: .whitespacesAndNewlines)])
            KitHaptics.success()
            show("تم إرسال ملف المورد للإدارة للمراجعة.", ok: true)
            native.dataChanged()
        } catch let e as KitError {
            KitHaptics.error(); show(e.message, ok: false)
        } catch { KitHaptics.error(); show("تعذّر الإرسال.", ok: false) }
    }

    private func show(_ text: String, ok: Bool) {
        withAnimation { notice = (text, ok) }
        Task { try? await Task.sleep(nanoseconds: 4_000_000_000); if notice?.text == text { withAnimation { notice = nil } } }
    }

    // MARK: The two numbers with their split bars

    private var numbers: some View {
        let active = offerings.filter { $0["status"].string == "ACTIVE" }.count
        let count = { (s: String) in jobs.filter { $0["status"].string == s }.count }
        let pending = count("PENDING_REVIEW")
        return LazyVGrid(columns: [GridItem(.adaptive(minimum: 220), spacing: KitTheme.Space.m, alignment: .top)], spacing: KitTheme.Space.m) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 10) {
                    Image(systemName: "shippingbox.fill").foregroundStyle(KitTheme.success).accessibilityHidden(true)
                    MajalCounter(value: offerings.count, font: KitTheme.number(.largeTitle)).foregroundStyle(KitTheme.textPrimary)
                }
                Text("مواد التوريد").font(.caption).foregroundStyle(KitTheme.textSecondary)
                MajalSegBar(segments: [MajalSeg(value: active, tint: KitTheme.success, label: "نشط"),
                                       MajalSeg(value: offerings.count - active, tint: KitTheme.textSecondary, label: "متوقف")], height: 5)
            }
            .frame(maxWidth: .infinity, alignment: .leading).kitCard(padding: KitTheme.Space.m)
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 10) {
                    Image(systemName: "clock.fill").foregroundStyle(KitTheme.warning).accessibilityHidden(true)
                    MajalCounter(value: pending, font: KitTheme.number(.largeTitle)).foregroundStyle(KitTheme.textPrimary)
                }
                Text("إعلانات بانتظار الإدارة").font(.caption).foregroundStyle(KitTheme.textSecondary)
                MajalSegBar(segments: [MajalSeg(value: pending, tint: KitTheme.warning, label: "بانتظار الإدارة"),
                                       MajalSeg(value: count("APPROVED"), tint: KitTheme.success, label: "معتمد"),
                                       MajalSeg(value: count("REJECTED"), tint: KitTheme.danger, label: "مرفوض"),
                                       MajalSeg(value: count("CLOSED"), tint: KitTheme.textSecondary, label: "مغلق")], height: 5)
            }
            .frame(maxWidth: .infinity, alignment: .leading).kitCard(padding: KitTheme.Space.m)
        }
    }

    // MARK: Supply

    private var supply: some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.m) {
            HStack {
                MajalSectionTitle(title: "كتالوج التوريد", meta: MMoney.count(offerings.count), symbol: "shippingbox")
            }
            Text("مواد ومكونات وتغليف وخدمات — بلا ازدحام وبملف مستقل لكل عرض.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            if offerings.isEmpty {
                KitEmptyView(symbol: "shippingbox", title: "لا عروض بعد", message: "أضف منتجاتك وخدماتك لتظهر لأصحاب المنشآت.")
            }
            ForEach(Array(offerings.enumerated()), id: \.offset) { _, o in
                VStack(alignment: .leading, spacing: 4) {
                    MajalLine(symbol: "shippingbox", title: o["name"].string ?? "",
                              subtitle: [o["category"].string, o["unit"].string, "أقل طلب \(o["minOrderQty"].int ?? 1)", "التوريد \(o["leadTimeDays"].int ?? 0) يوم"].compactMap { $0 }.joined(separator: " · "),
                              trailing: (o["priceFromFils"].int).map { (f: Int) -> String in "من " + MMoney.kwd(fils: f) },
                              chip: MRoleHome.offeringStatus(o["status"].string),
                              chipTint: o["status"].string == "ACTIVE" ? KitTheme.success : KitTheme.textSecondary)
                    if let d = o["description"].string {
                        Text(d).font(.footnote).foregroundStyle(KitTheme.textSecondary).lineSpacing(3).padding(.leading, 40).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            // The offering form (seven fields) opens on the page's «التوريد» tab.
            MajalSecondaryButton(title: "إضافة مادة توريد", symbol: "plus") { KitHaptics.select(); actions.showPage() }
        }
        .kitCard()
    }

    // MARK: Jobs

    private var jobsSection: some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.m) {
            MajalSectionTitle(title: "إعلاناتك الوظيفية", meta: MMoney.count(jobs.count), symbol: "briefcase")
            Text("كل إعلان يبدأ «بانتظار الإدارة» ولا ينشر مباشرة.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            if jobs.isEmpty {
                KitEmptyView(symbol: "briefcase", title: "لا إعلانات بعد", message: "انشر إعلان وظيفة كويتية من الزر في الأعلى.")
            }
            ForEach(Array(jobs.enumerated()), id: \.offset) { _, j in
                let st = j["status"].string
                let tint = st == "APPROVED" ? KitTheme.success : st == "REJECTED" ? KitTheme.danger : st == "PENDING_REVIEW" ? KitTheme.warning : KitTheme.textSecondary
                VStack(alignment: .leading, spacing: 8) {
                    MajalLine(symbol: "briefcase", tint: KitTheme.info, title: j["title"].string ?? "",
                              subtitle: [j["location"].string, j["department"].string ?? "عام"].compactMap { $0 }.joined(separator: " · "),
                              chip: MRoleHome.jobStatus(st), chipTint: tint)
                    if let note = j["adminNote"].string {
                        Text("ملاحظة الإدارة: \(note)").font(.footnote).foregroundStyle(KitTheme.warning).fixedSize(horizontal: false, vertical: true)
                    }
                    if let id = j["id"].string, MajalIDs.isSafe(id) {
                        Button { KitHaptics.select(); applicationsFor = MajalJobRef(id: id, title: j["title"].string ?? "") } label: {
                            Label("طلبات التوظيف", systemImage: "person.crop.rectangle.stack")
                                .font(.footnote.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                                .padding(.horizontal, 12).frame(minHeight: 40)
                                .background(KitTheme.surfaceRaised.opacity(0.8), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(KitTheme.separator, lineWidth: 0.5))
                        }
                        .buttonStyle(KitPress())
                    }
                }
                .padding(.vertical, 4)
            }
        }
        .kitCard()
    }
}

// MARK: - طلبات التوظيف (JobApplications.tsx): read only, they reach only the employer who posted the job

struct MajalJobRef: Identifiable, Hashable {
    let id: String
    let title: String
}

private struct MajalJobApplicationsSheet: View {
    let job: MajalJobRef
    @Environment(\.dismiss) private var dismiss
    @State private var state: Loading = .loading

    enum Loading { case loading, failed(String), done([MJSON]) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: KitTheme.Space.m) {
                    Text("طلبات تصل فقط إلى الجهة صاحبة الإعلان.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    switch state {
                    case .loading: KitSkeletonList(rows: 2)
                    case .failed(let message): MajalBanner(message: message, tone: KitTheme.danger, symbol: "exclamationmark.circle.fill")
                    case .done(let apps):
                        if apps.isEmpty { KitEmptyView(symbol: "tray", title: "لا توجد طلبات على هذا الإعلان حتى الآن.") }
                        ForEach(Array(apps.enumerated()), id: \.offset) { _, a in application(a) }
                        if !apps.isEmpty {
                            Text("إقرار المتقدم بأنه كويتي ليس بديلاً عن التحقق الرسمي من الجنسية؛ أي تحقق حكومي يحتاج تكاملًا معتمدًا.")
                                .font(.caption).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(KitTheme.Space.l)
                .majalReadable(720)
            }
            .background(KitBackdrop().ignoresSafeArea())
            .navigationTitle(job.title)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("إغلاق") { dismiss() } } }
        }
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: false))
        .task { await load() }
    }

    @MainActor private func load() async {
        do {
            let r: MJSON = try await MajalNative.shared.api.get("/api/v1/ecosystem/jobs/\(job.id)/applications", retries: 1)
            state = .done(r["applications"].array)
        } catch let e as KitError { state = .failed(e.message) }
        catch { state = .failed("تعذّر تحميل طلبات التوظيف.") }
    }

    private func application(_ a: MJSON) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(a["fullName"].string ?? "").font(.subheadline.weight(.heavy)).foregroundStyle(KitTheme.textPrimary)
                    Text("خبرة \(a["yearsExperience"].int ?? 0) سنة · إقرار كويتي مقدم").font(.caption).foregroundStyle(KitTheme.textSecondary)
                }
                Spacer(minLength: 6)
                if let d = MDates.display(a["createdAt"].string, time: false) { Text(d).font(.caption).foregroundStyle(KitTheme.textSecondary) }
            }
            if let summary = a["summary"].string { Text(summary).font(.footnote).foregroundStyle(KitTheme.textSecondary).lineSpacing(3).fixedSize(horizontal: false, vertical: true) }
            HStack(spacing: 8) {
                if let email = a["email"].string, let url = URL(string: "mailto:" + email) {
                    Link(destination: url) { Label(email, systemImage: "envelope").font(.caption).lineLimit(1) }
                }
                if let phone = a["phone"].string, let url = URL(string: "tel:" + phone.filter { $0.isNumber || $0 == "+" }) {
                    Link(destination: url) { Label(phone, systemImage: "phone").font(.caption.monospacedDigit()).environment(\.layoutDirection, .leftToRight) }
                }
            }
            .tint(KitTheme.accent)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .kitCard(padding: KitTheme.Space.m)
        .accessibilityElement(children: .contain)
    }
}
