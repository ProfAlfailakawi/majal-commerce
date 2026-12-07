import SwiftUI

// MARK: - الموافقات: المنتجات، المنظومة، السلامة (moderation / ecosystem / safety endpoints)

enum MajalApprovalPane: String, CaseIterable, Identifiable {
    case products, ecosystem, safety
    var id: String { rawValue }
    var title: String { self == .products ? "المنتجات" : self == .ecosystem ? "المنظومة" : "السلامة" }
}

@MainActor
final class MajalApprovalsModel: ObservableObject {
    let products = KitResource<MApprovalBundle>()
    let queue = KitResource<MReviewQueue>()
    let safety = KitResource<MSafetyQueues>()
    @Published var busy: String?
    @Published var notice: (text: String, ok: Bool)?
    private var native: MajalNative { MajalNative.shared }

    func loadAll(force: Bool = false) async {
        async let a: Void = loadProducts(force: force)
        async let b: Void = loadQueue(force: force)
        async let c: Void = loadSafety(force: force)
        _ = await (a, b, c)
        // What leaves the app: the widget's reading (counts only). Only once every queue has answered, so it is never half a count.
        if let p = products.value, let q = queue.value, let s = safety.value {
            MajalCompanion.shared.update(MajalBriefingBuild.approvals(products: p.pending.count, suppliers: q.suppliers.count, jobs: q.jobs.count,
                                                                      reports: s.reviewReports.count, deletions: s.deletionRequests.count,
                                                                      account: native.account, role: native.role))
        }
    }

    func loadProducts(force: Bool = false) async {
        guard native.isSignedIn else { return }
        await products.load(key: "approvals-products", store: native.store, force: force) { [native] in
            let snap: MSnapshotRaw = try await native.api.get("/api/v1/domain/snapshot")
            return MApprovals.pendingProducts(from: snap)
        }
    }
    func loadQueue(force: Bool = false) async {
        guard native.isSignedIn else { return }
        await queue.load(key: "approvals-ecosystem", store: native.store, force: force) { [native] in
            try await native.api.get("/api/v1/ecosystem/admin/review-queue")
        }
    }
    func loadSafety(force: Bool = false) async {
        guard native.isSignedIn else { return }
        await safety.load(key: "approvals-safety", store: native.store, force: force) { [native] in
            try await native.api.get("/api/v1/safety/admin/queues")
        }
    }

    /// One write at a time; the screen stays as it was on failure.
    private func write(_ id: String, success: String, _ call: () async throws -> Void, reload: @escaping () async -> Void) async -> Bool {
        guard busy == nil else { return false }
        busy = id
        defer { busy = nil }
        do {
            try await call()
            KitHaptics.success()
            flash(success, ok: true)
            native.dataChanged()
            await reload()
            return true
        } catch let e as KitError {
            KitHaptics.error(); flash(e.message, ok: false)
        } catch { KitHaptics.error(); flash(KitError.server(0, nil).message, ok: false) }
        return false
    }

    func approve(_ p: MApprovalProduct) async {
        _ = await write(p.id, success: "اعتُمد «\(p.name)» وأُبلغ المبدع.", {
            try await native.api.sendIgnoringBody("POST", "/api/v1/moderation/products/\(p.id)/approve", json: [:])
        }, reload: { [self] in
            if let v = products.value { withAnimation { products.replace(MApprovalBundle(pending: v.pending.filter { $0.id != p.id })) } }
            await loadProducts(force: true)
        })
    }
    func reject(_ p: MApprovalProduct, reason: String) async -> Bool {
        let cleaned = reason.trimmingCharacters(in: .whitespacesAndNewlines)
        return await write(p.id, success: "رُفض «\(p.name)» وأُبلغ المبدع.", {
            try await native.api.sendIgnoringBody("POST", "/api/v1/moderation/products/\(p.id)/reject", json: ["reason": cleaned])
        }, reload: { [self] in
            if let v = products.value { withAnimation { products.replace(MApprovalBundle(pending: v.pending.filter { $0.id != p.id })) } }
            await loadProducts(force: true)
        })
    }
    func reviewSupplier(_ s: MSupplier, verified: Bool) async {
        _ = await write(s.id, success: verified ? "تم توثيق المورد." : "أُرسل للمورد طلب استكمال.", {
            try await native.api.sendIgnoringBody("POST", "/api/v1/ecosystem/admin/suppliers/\(s.id)/review",
                                                  json: ["decision": verified ? "VERIFIED" : "NEEDS_ACTION", "adminNote": verified ? "" : MApprovals.supplierNeedsActionNote])
        }, reload: { [self] in await loadQueue(force: true) })
    }
    func reviewJob(_ j: MJob, approved: Bool) async {
        _ = await write(j.id, success: approved ? "اعتُمدت الوظيفة." : "رُفضت الوظيفة.", {
            try await native.api.sendIgnoringBody("POST", "/api/v1/ecosystem/admin/jobs/\(j.id)/review",
                                                  json: ["decision": approved ? "APPROVED" : "REJECTED", "adminNote": approved ? "" : MApprovals.jobRejectedNote])
        }, reload: { [self] in await loadQueue(force: true) })
    }
    func resolve(_ r: MReviewReport, hide: Bool) async {
        _ = await write(r.id, success: hide ? "أُخفي التقييم." : "أُغلق البلاغ دون إجراء.", {
            try await native.api.sendIgnoringBody("POST", "/api/v1/safety/admin/review-reports/\(r.id)/resolve", json: ["decision": hide ? "HIDE" : "DISMISS"])
        }, reload: { [self] in await loadSafety(force: true) })
    }

    func flash(_ text: String, ok: Bool) {
        withAnimation(.easeOut(duration: 0.2)) { notice = (text, ok) }
        Task { try? await Task.sleep(nanoseconds: 4_000_000_000); if notice?.text == text { withAnimation { notice = nil } } }
    }
}

struct MajalApprovalsScreen: View {
    @ObservedObject private var native = MajalNative.shared
    @EnvironmentObject private var actions: MajalHostActions
    @StateObject private var model = MajalApprovalsModel()
    @Environment(\.scenePhase) private var scenePhase
    @State private var pane: MajalApprovalPane = .products
    @State private var showNotifications = false
    @State private var approving: MApprovalProduct?
    @State private var rejecting: MApprovalProduct?

    var body: some View {
        MajalStack {
            Group {
                if !native.settled { KitSkeletonList(rows: 3) }
                else {
                    VStack(spacing: 0) {
                        header
                        Picker("", selection: $pane) { ForEach(MajalApprovalPane.allCases) { Text($0.title).tag($0) } }
                            .pickerStyle(.segmented)
                            .padding(.horizontal, KitTheme.Space.l).padding(.vertical, KitTheme.Space.s)
                            .majalReadable(900)
                            .onChange(of: pane) { _ in KitHaptics.select() }
                        if let n = model.notice {
                            MajalBanner(message: n.text, tone: n.ok ? KitTheme.success : KitTheme.danger, symbol: n.ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                                .padding(.horizontal, KitTheme.Space.l).majalReadable(900)
                                .transition(.move(edge: .top).combined(with: .opacity))
                        }
                        switch pane {
                        case .products: productsPane
                        case .ecosystem: ecosystemPane
                        case .safety: safetyPane
                        }
                    }
                }
            }
            .navigationTitle("الموافقات")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                MajalMenu(refresh: { Task { await model.loadAll(force: true) } }, openWeb: { actions.showPage() }, showNotifications: { showNotifications = true })
            }
        }
        .task(id: native.account) { await model.loadAll() }
        .task(id: native.account) { await majalRefreshUnread() }
        .onChange(of: scenePhase) { p in if p == .active { Task { await model.loadAll(force: true) } } }
        .onReceive(NotificationCenter.default.publisher(for: .majalDataChanged)) { _ in Task { await model.loadAll(force: true) } }
        .confirmationDialog("اعتماد المنتج؟", isPresented: Binding(get: { approving != nil }, set: { if !$0 { approving = nil } }), titleVisibility: .visible, presenting: approving) { p in
            Button("اعتماد") { Task { await model.approve(p) } }
            Button("إلغاء", role: .cancel) {}
        } message: { p in Text("«\(p.name)» من \(p.creatorName) يصير ظاهرًا للإطلاق، ويُبلَّغ المبدع.") }
        .sheet(item: $rejecting) { p in RejectSheet(product: p, model: model) }
        .sheet(isPresented: $showNotifications) { MajalNotificationsSheet(open: { actions.go($0) }) }
    }

    private var header: some View { MajalApprovalsHeader(products: model.products, queue: model.queue, safety: model.safety) }

    private func empty(_ symbol: String, _ title: String, _ message: String) -> some View {
        KitEmptyView(symbol: symbol, title: title, message: message).frame(minHeight: 260)
    }

    private var webCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("بقية أقسام الإدارة", systemImage: "safari").font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
            Text("الدليل والإعلانات والحملات والوظائف والمراجعة التفصيلية تبقى في الموقع.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            MajalSecondaryButton(title: "افتح الموافقات في الويب", symbol: "safari") { actions.showPage() }
        }
        .kitCard()
    }

    // MARK: Products

    private var productsPane: some View {
        KitResourceView(resource: model.products, retry: { Task { await model.loadProducts(force: true) } }) { bundle in
            ScrollView {
                LazyVStack(spacing: KitTheme.Space.m) {
                    if bundle.pending.isEmpty { empty("checkmark.seal.fill", "لا منتجات بانتظار الموافقة", "كل ما أرسله المبدعون صار له قرار.") }
                    ForEach(Array(bundle.pending.enumerated()), id: \.element.id) { index, p in
                        productCard(p).kitReveal(delay: Double(min(index, 6)) * 0.03)
                            .transition(.asymmetric(insertion: .opacity, removal: .move(edge: .trailing).combined(with: .opacity)))
                    }
                    webCard
                }
                .padding(KitTheme.Space.l).majalReadable(900)
            }
            .refreshable { await model.loadAll(force: true) }
        }
    }

    private func productCard(_ p: MApprovalProduct) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                MajalDishArt(name: p.name, category: p.category).frame(width: 64, height: 64).clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text(p.name).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                    Text("من \(p.creatorName)").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    HStack(spacing: 6) {
                        if !p.category.isEmpty { KitChip(text: p.category, tint: KitTheme.textSecondary) }
                        if let fils = p.targetPriceFils { Text(MMoney.kwd(fils: fils)).font(KitTheme.number(.footnote)).foregroundStyle(KitTheme.accent) }
                    }
                }
                Spacer(minLength: 0)
            }
            if !p.blurb.isEmpty { Text(p.blurb).font(.footnote).foregroundStyle(KitTheme.textSecondary).lineSpacing(3).fixedSize(horizontal: false, vertical: true) }
            if !p.ingredients.isEmpty { Text("المكونات: " + p.ingredients.joined(separator: "، ")).font(.caption).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true) }
            if !p.allergens.isEmpty { KitChip(text: "مسببات حساسية: " + p.allergens.joined(separator: "، "), tint: KitTheme.warning) }
            MajalRow(spacing: 8) {
                MajalPrimaryButton(title: "اعتماد", symbol: "checkmark", busy: model.busy == p.id, disabled: model.busy != nil, tone: KitTheme.success) { approving = p }
                MajalSecondaryButton(title: "رفض", symbol: "xmark", disabled: model.busy != nil, tone: KitTheme.danger) { rejecting = p }
            }
        }
        .kitCard()
        .accessibilityElement(children: .contain)
    }

    // MARK: Ecosystem

    private var ecosystemPane: some View {
        KitResourceView(resource: model.queue, retry: { Task { await model.loadQueue(force: true) } }) { q in
            ScrollView {
                LazyVStack(spacing: KitTheme.Space.m) {
                    if q.suppliers.isEmpty && q.jobs.isEmpty { empty("building.2", "لا طلبات مراجعة", "الموردون والوظائف الجديدة تظهر هنا عند وصولها.") }
                    if !q.suppliers.isEmpty { MajalSectionTitle(title: "موردون بانتظار التوثيق", meta: MMoney.count(q.suppliers.count), symbol: "shippingbox") }
                    ForEach(q.suppliers) { s in
                        VStack(alignment: .leading, spacing: 8) {
                            Text(s.commercialName).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                            // As the page: the registration number shows (or «غير مدخل»), and a supplier without one cannot be verified (the server refuses it too).
                            let hasRegistration = !s.commercialRegistrationNo.trimmingCharacters(in: .whitespaces).isEmpty
                            Text("\(s.category) · سجل \(hasRegistration ? s.commercialRegistrationNo : "غير مدخل")").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                            if !s.description.isEmpty { Text(s.description).font(.footnote).foregroundStyle(KitTheme.textSecondary).lineSpacing(3) }
                            MajalRow(spacing: 8) {
                                MajalPrimaryButton(title: "توثيق", symbol: "checkmark.seal", busy: model.busy == s.id, disabled: model.busy != nil || !hasRegistration, tone: KitTheme.success) { Task { await model.reviewSupplier(s, verified: true) } }
                                MajalSecondaryButton(title: "يحتاج استكمال", disabled: model.busy != nil, tone: KitTheme.warning) { Task { await model.reviewSupplier(s, verified: false) } }
                            }
                        }.kitCard()
                    }
                    if !q.jobs.isEmpty { MajalSectionTitle(title: "وظائف بانتظار الاعتماد", meta: MMoney.count(q.jobs.count), symbol: "briefcase") }
                    ForEach(q.jobs) { j in
                        VStack(alignment: .leading, spacing: 8) {
                            Text(j.title).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                            Text([j.employerName, j.location, j.department].filter { !$0.isEmpty }.joined(separator: " · ")).font(.footnote).foregroundStyle(KitTheme.textSecondary)
                            if !j.description.isEmpty { Text(j.description).font(.footnote).foregroundStyle(KitTheme.textSecondary).lineSpacing(3).lineLimit(4) }
                            MajalRow(spacing: 8) {
                                MajalPrimaryButton(title: "اعتماد", symbol: "checkmark", busy: model.busy == j.id, disabled: model.busy != nil, tone: KitTheme.success) { Task { await model.reviewJob(j, approved: true) } }
                                MajalSecondaryButton(title: "رفض", symbol: "xmark", disabled: model.busy != nil, tone: KitTheme.danger) { Task { await model.reviewJob(j, approved: false) } }
                            }
                        }.kitCard()
                    }
                    webCard
                }
                .padding(KitTheme.Space.l).majalReadable(900)
            }
            .refreshable { await model.loadAll(force: true) }
        }
    }

    // MARK: Safety

    private var safetyPane: some View {
        KitResourceView(resource: model.safety, retry: { Task { await model.loadSafety(force: true) } }) { s in
            ScrollView {
                LazyVStack(spacing: KitTheme.Space.m) {
                    if s.reviewReports.isEmpty && s.deletionRequests.isEmpty { empty("shield.checkered", "لا بلاغات مفتوحة", "الساحة هادئة الآن.") }
                    if !s.reviewReports.isEmpty { MajalSectionTitle(title: "بلاغات على تقييمات", meta: MMoney.count(s.reviewReports.count), symbol: "flag") }
                    ForEach(s.reviewReports) { r in
                        VStack(alignment: .leading, spacing: 8) {
                            HStack { KitChip(text: r.reasonLabel, tint: KitTheme.danger); Spacer(); if let d = MDates.display(r.createdAt) { Text(d).font(.caption).foregroundStyle(KitTheme.textSecondary) } }
                            // The reported review itself first (the decision is about its text), then the reporter's note: SafetyQueues.tsx.
                            Text(r.reviewComment.isEmpty ? "(تقييم بلا تعليق)" : r.reviewComment).font(.subheadline).foregroundStyle(KitTheme.textPrimary).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                            if !r.note.isEmpty { Text("ملاحظة المُبلِّغ: " + r.note).font(.footnote).foregroundStyle(KitTheme.textSecondary).lineSpacing(3).fixedSize(horizontal: false, vertical: true) }
                            MajalRow(spacing: 8) {
                                MajalPrimaryButton(title: "إخفاء التقييم", symbol: "eye.slash", busy: model.busy == r.id, disabled: model.busy != nil, tone: KitTheme.danger) { Task { await model.resolve(r, hide: true) } }
                                MajalSecondaryButton(title: "إغلاق", disabled: model.busy != nil) { Task { await model.resolve(r, hide: false) } }
                            }
                        }.kitCard()
                    }
                    if !s.deletionRequests.isEmpty {
                        MajalSectionTitle(title: "طلبات حذف الحساب", meta: MMoney.count(s.deletionRequests.count), symbol: "person.crop.circle.badge.minus")
                        Text("للاطلاع فقط؛ تنفيذ الحذف يبقى في الموقع.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    }
                    ForEach(s.deletionRequests) { d in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(d.name.isEmpty ? d.email : d.name).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                            Text("\(d.email) · \(d.role)").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                            if let t = MDates.display(d.requestedAt, time: false) { Text("طُلب \(t) — يُنفَّذ خلال 30 يومًا من الطلب.").font(.caption).foregroundStyle(KitTheme.textSecondary) }
                        }.frame(maxWidth: .infinity, alignment: .leading).kitCard()
                    }
                    webCard
                }
                .padding(KitTheme.Space.l).majalReadable(900)
            }
            .refreshable { await model.loadAll(force: true) }
        }
    }
}

// MARK: - Rejection reason

private struct RejectSheet: View {
    let product: MApprovalProduct
    @ObservedObject var model: MajalApprovalsModel
    @Environment(\.dismiss) private var dismiss
    @State private var reason = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("سبب الرفض (اختياري)", text: $reason, axis: .vertical).lineLimit(3...6)
                } header: { Text("«\(product.name)»") } footer: {
                    if let problem = MApprovals.rejectionReasonProblem(reason) { Text(problem).foregroundStyle(KitTheme.danger) }
                    else { Text("يصل السبب إلى المبدع مع الإشعار.") }
                }
            }
            .scrollContentBackground(.hidden)
            .background(KitBackdrop().ignoresSafeArea())
            .navigationTitle("رفض المنتج")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("إلغاء") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("رفض") { Task { if await model.reject(product, reason: reason) { dismiss() } } }
                        .disabled(MApprovals.rejectionReasonProblem(reason) != nil || model.busy != nil)
                }
            }
        }
        .presentationDetents([.medium])
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: false))
    }
}


/// The three numbers at the top. They observe the readings themselves: a nested resource does not redraw its parent.
private struct MajalApprovalsHeader: View {
    @ObservedObject var products: KitResource<MApprovalBundle>
    @ObservedObject var queue: KitResource<MReviewQueue>
    @ObservedObject var safety: KitResource<MSafetyQueues>
    var body: some View {
        MajalStatsRow(spacing: KitTheme.Space.s) {
            MajalStat(value: MMoney.count(products.value?.pending.count ?? 0), label: "منتجات بانتظار القرار", symbol: "shippingbox.fill", tint: KitTheme.warning)
            MajalStat(value: MMoney.count((queue.value?.suppliers.count ?? 0) + (queue.value?.jobs.count ?? 0)), label: "طلبات المنظومة", symbol: "building.2.fill", tint: KitTheme.info)
            MajalStat(value: MMoney.count(safety.value?.reviewReports.count ?? 0), label: "بلاغات السلامة", symbol: "shield.lefthalf.filled", tint: KitTheme.danger)
        }
        .padding(.horizontal, KitTheme.Space.l).padding(.top, KitTheme.Space.s)
        .majalReadable(900)
    }
}
