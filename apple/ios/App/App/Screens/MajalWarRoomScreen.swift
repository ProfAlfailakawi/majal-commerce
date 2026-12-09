import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

// MARK: - غرفة الإطلاق: تنفيذ الطلبات وطاقة التحضير (GET /commerce/host/war-room, /commerce/host/orders, PUT .../stock, POST .../fulfil)

enum MajalWarPane: String, CaseIterable, Identifiable {
    case orders, capacity, replies
    var id: String { rawValue }
    var title: String { self == .orders ? "التنفيذ" : self == .capacity ? "الطاقة" : "ردود جاهزة" }
}

enum MajalOrdersView: String { case paid = "PAID", fulfilled = "FULFILLED" }

@MainActor
final class MajalWarRoomModel: ObservableObject {
    let room = KitResource<MWarRoom>()
    let orders = KitResource<MHostOrders>()
    @Published var view: MajalOrdersView = .paid
    @Published var busyOrder: String?
    @Published var busyStock: String?
    @Published var notice: (text: String, ok: Bool)?
    private var native: MajalNative { MajalNative.shared }

    func loadAll(force: Bool = false) async {
        async let a: Void = loadRoom(force: force)
        async let b: Void = loadOrders(force: force)
        _ = await (a, b)
    }

    func loadRoom(force: Bool = false) async {
        guard native.isSignedIn else { return }
        await room.load(key: "warroom", store: native.store, force: force) { [native] in
            try await native.api.get("/api/v1/commerce/host/war-room")
        }
        // What leaves the app: the widget's reading (counts only: no customer, no amount).
        if let r = room.value {
            MajalCompanion.shared.update(MajalBriefingBuild.warRoom(r, account: native.account, role: native.role))
            // The Lock Screen's Live Activity: paid orders waiting to be handed over (counts only), ended when the queue is empty.
            let role = native.role
            MajalLive.shared.sync(kind: "fulfil", plan: MajalLiveBuild.fulfil(room: r, role: role)) { _ in MajalLiveBuild.fulfilFinal(room: r, role: role) }
        }
    }

    func loadOrders(force: Bool = false) async {
        // The server answers this list only to the roles that hand orders over (names and phone numbers): finance and marketing never ask.
        guard native.isSignedIn, MRole.canFulfil(native.role) else { return }
        let status = view.rawValue
        await orders.load(key: "orders-" + status, store: native.store, force: force) { [native] in
            try await native.api.get("/api/v1/commerce/host/orders", query: ["status": status])
        }
    }

    func fulfil(_ id: String) async {
        guard busyOrder == nil else { return }
        busyOrder = id
        defer { busyOrder = nil }
        do {
            struct Result: Decodable { var alreadyFulfilled: Bool? }
            let r: Result = try await native.api.send("POST", "/api/v1/commerce/orders/\(id)/fulfil", json: [:])
            KitHaptics.success()
            if let list = orders.value, view == .paid { withAnimation(.easeOut(duration: 0.3)) { orders.replace(MWarRoomLogic.removing(id, from: list)) } }
            flash(r.alreadyFulfilled == true ? "الطلب منفَّذ مسبقًا." : "تم تنفيذ الطلب وأُبلغ العميل.", ok: true)
            native.dataChanged()
        } catch let e as KitError {
            KitHaptics.error(); flash(e.message, ok: false)
        } catch { KitHaptics.error(); flash(KitError.server(0, nil).message, ok: false) }
        await loadAll(force: true)
    }

    func saveStock(launchId: String, branchId: String, capacity: Int, manualCutoff: Bool) async -> Bool {
        let key = launchId + ":" + branchId
        guard busyStock == nil else { return false }
        busyStock = key
        defer { busyStock = nil }
        do {
            try await native.api.sendIgnoringBody("PUT", "/api/v1/commerce/launches/\(launchId)/branches/\(branchId)/stock",
                                                  json: ["capacityUnits": capacity, "manualCutoff": manualCutoff])
            KitHaptics.success()
            flash("تم تحديث طاقة التحضير.", ok: true)
            await loadRoom(force: true)
            return true
        } catch let e as KitError {
            KitHaptics.error(); flash(e.message, ok: false)
        } catch { KitHaptics.error(); flash(KitError.server(0, nil).message, ok: false) }
        return false
    }

    func flash(_ text: String, ok: Bool) {
        withAnimation(.easeOut(duration: 0.2)) { notice = (text, ok) }
        Task { try? await Task.sleep(nanoseconds: 4_000_000_000); if notice?.text == text { withAnimation { notice = nil } } }
    }
}

struct MajalWarRoomScreen: View {
    @ObservedObject private var native = MajalNative.shared
    @EnvironmentObject private var actions: MajalHostActions
    @StateObject private var model = MajalWarRoomModel()
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pane: MajalWarPane = .orders
    @State private var showNotifications = false
    @State private var confirming: MHostOrder?
    @State private var editing: StockTarget?
    @State private var stopping: StockTarget?

    struct StockTarget: Identifiable {
        let launch: MWarLaunch
        let branch: MWarBranch
        var id: String { launch.launchId + ":" + branch.branchId }
    }

    var body: some View {
        MajalStack {
            Group {
                if !native.settled { KitSkeletonList(rows: 3) }
                else {
                    VStack(spacing: 0) {
                        header
                        Picker("", selection: $pane) {
                            ForEach(MajalWarPane.allCases) { Text($0.title).tag($0) }
                        }
                        .pickerStyle(.segmented)
                        .padding(.horizontal, KitTheme.Space.l).padding(.vertical, KitTheme.Space.s)
                        .majalReadable(900)
                        .onChange(of: pane) { _ in KitHaptics.select() }
                        pageBody
                    }
                }
            }
            .navigationTitle("غرفة الإطلاق")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                MajalMenu(refresh: { Task { await model.loadAll(force: true) } }, openWeb: { actions.showPage() },
                          showNotifications: { showNotifications = true })
            }
        }
        .task(id: native.account) { await model.loadAll() }
        .task(id: native.account) { await majalRefreshUnread() }
        // A launch is live while the room is open: the lists read again every 30 seconds, as the page does.
        .task(id: native.account) {
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 30_000_000_000)
                if scenePhase == .active { await model.loadAll(force: true) }
            }
        }
        .onChange(of: model.view) { _ in Task { await model.loadOrders(force: true) } }
        .onChange(of: scenePhase) { phase in if phase == .active { Task { await model.loadAll(force: true) } } }
        .onReceive(NotificationCenter.default.publisher(for: .majalDataChanged)) { _ in Task { await model.loadAll(force: true) } }
        .confirmationDialog("تأكيد تنفيذ الطلب", isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }), titleVisibility: .visible, presenting: confirming) { order in
            Button("تم التنفيذ") { Task { await model.fulfil(order.id) } }
            Button("إلغاء", role: .cancel) {}
        } message: { order in
            Text("\(order.product)\nالكمية: \(order.units)\nالعميل: \(order.customer)\nيُبلَّغ العميل ويصير حق المبدع مؤهلًا للتسوية.")
        }
        .confirmationDialog("إيقاف الطلبات على هذا الفرع؟", isPresented: Binding(get: { stopping != nil }, set: { if !$0 { stopping = nil } }), titleVisibility: .visible, presenting: stopping) { t in
            Button("إيقاف الطلبات", role: .destructive) {
                Task { _ = await model.saveStock(launchId: t.launch.launchId, branchId: t.branch.branchId, capacity: t.branch.capacityUnits ?? 0, manualCutoff: true) }
            }
            Button("إلغاء", role: .cancel) {}
        } message: { t in
            Text("«\(t.launch.title)» — \(t.branch.name): لن يستطيع العملاء الطلب من هذا الفرع حتى تستأنفها.")
        }
        .sheet(item: $editing) { t in
            StockSheet(target: t, model: model)
        }
        .sheet(isPresented: $showNotifications) {
            MajalNotificationsSheet(open: { actions.go($0) })
        }
    }

    // MARK: Header: three numbers that roll

    private var header: some View { MajalWarHeader(room: model.room, orders: model.orders, view: model.view) }

    @ViewBuilder
    private var pageBody: some View {
        if let n = model.notice {
            MajalBanner(message: n.text, tone: n.ok ? KitTheme.success : KitTheme.danger, symbol: n.ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                .padding(.horizontal, KitTheme.Space.l).majalReadable(900)
                .transition(.move(edge: .top).combined(with: .opacity))
        }
        switch pane {
        case .orders: ordersPane
        case .capacity:
            KitResourceView(resource: model.room, retry: { Task { await model.loadRoom(force: true) } }) { room in capacityPane(room) }
        case .replies:
            KitResourceView(resource: model.room, retry: { Task { await model.loadRoom(force: true) } }) { room in repliesPane(room) }
        }
    }

    // MARK: Orders

    @ViewBuilder
    private var ordersPane: some View {
        if MRole.canFulfil(native.role) { ordersList }
        else {
            ScrollView {
                VStack(spacing: KitTheme.Space.m) {
                    KitEmptyView(symbol: "lock.shield", title: "قائمة الطلبات لفريق التنفيذ", message: "تحوي أسماء العملاء وأرقامهم، وتظهر لفريق التشغيل والمطبخ والدعم. أرقام الغرفة في الأعلى وطاقة التحضير متاحة لك.")
                        .frame(minHeight: 240)
                    webCard
                }
                .padding(KitTheme.Space.l)
                .majalReadable(900)
            }
        }
    }

    private var ordersList: some View {
        VStack(spacing: 0) {
            HStack {
                Picker("", selection: $model.view) {
                    Text("بانتظار التنفيذ").tag(MajalOrdersView.paid)
                    Text("نُفِّذت").tag(MajalOrdersView.fulfilled)
                }
                .pickerStyle(.menu)
                .labelsHidden()
                .tint(KitTheme.accent)
                Spacer()
                if model.view == .paid { OrdersCount(orders: model.orders) }
            }
            .padding(.horizontal, KitTheme.Space.l)
            .majalReadable(900)
            KitResourceView(resource: model.orders, retry: { Task { await model.loadOrders(force: true) } }) { list in
                ScrollView {
                    LazyVStack(spacing: KitTheme.Space.m) {
                        if list.orders.isEmpty { emptyOrders }
                        ForEach(Array(list.orders.enumerated()), id: \.element.id) { index, order in
                            orderRow(order).kitReveal(delay: Double(min(index, 6)) * 0.03)
                                .transition(.asymmetric(insertion: .opacity, removal: .move(edge: .leading).combined(with: .opacity)))
                        }
                        if list.hasMore { Text("يظهر أقدم 50 طلبًا؛ نفّذ ما أمامك لتظهر البقية.").font(.footnote).foregroundStyle(KitTheme.textSecondary).multilineTextAlignment(.center) }
                        webCard
                    }
                    .padding(KitTheme.Space.l)
                    .majalReadable(900)
                }
                .refreshable { await model.loadAll(force: true) }
            }
        }
    }

    private var emptyOrders: some View {
        VStack(spacing: 10) {
            Image(systemName: model.view == .paid ? "checkmark.seal.fill" : "tray").font(.system(size: 38, weight: .light)).foregroundStyle(KitTheme.success)
                .symbolEffect(reduceMotion: reduceMotion)
            Text(model.view == .paid ? "لا توجد طلبات بانتظار التنفيذ الآن." : "لم يُنفَّذ أي طلب بعد.").font(KitTheme.headline()).multilineTextAlignment(.center)
            if model.view == .paid { Text("تظهر هنا الطلبات المدفوعة أولاً بأول، وتتحدّث القائمة كل نصف دقيقة.").font(.footnote).foregroundStyle(KitTheme.textSecondary).multilineTextAlignment(.center) }
        }
        .frame(maxWidth: .infinity).padding(28)
        .background(RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous).strokeBorder(KitTheme.separator, style: StrokeStyle(lineWidth: 1, dash: [6, 5])))
        .accessibilityElement(children: .combine)
    }

    private func orderRow(_ order: MHostOrder) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(order.product).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                Text("× \(order.units)").font(.subheadline.weight(.bold).monospacedDigit()).foregroundStyle(KitTheme.accent)
                Spacer(minLength: 6)
                Text(MMoney.kwd(fils: order.totalFils)).font(KitTheme.number(.subheadline)).foregroundStyle(KitTheme.textPrimary)
            }
            HStack(spacing: 6) {
                Image(systemName: "person.fill").font(.caption).foregroundStyle(KitTheme.textSecondary)
                Text(order.customer).font(.footnote).foregroundStyle(KitTheme.textPrimary)
                if let phone = order.phone, !phone.isEmpty {
                    Text("·").foregroundStyle(KitTheme.textSecondary)
                    Text(phone).font(.footnote.monospacedDigit()).environment(\.layoutDirection, .leftToRight).foregroundStyle(KitTheme.textSecondary)
                }
            }
            .contextMenu { if let phone = order.phone { Button { MajalClipboard.copy(phone); KitHaptics.tap() } label: { Label("نسخ الرقم", systemImage: "doc.on.doc") } } }
            HStack(spacing: 6) {
                KitChip(text: order.isDelivery ? "توصيل" : "استلام", tint: order.isDelivery ? KitTheme.info : KitTheme.success)
                if let b = order.branch, !b.isEmpty { KitChip(text: b, tint: KitTheme.textSecondary) }
                Spacer(minLength: 4)
                if let f = MDates.display(order.fulfilledAt) { Text("نُفِّذ \(f)").font(.caption).foregroundStyle(KitTheme.textSecondary) }
                else if let c = MDates.display(order.createdAt) { Text("طُلب \(c)").font(.caption).foregroundStyle(KitTheme.textSecondary) }
            }
            if model.view == .paid {
                if MRole.canFulfil(native.role) {
                    MajalPrimaryButton(title: model.busyOrder == order.id ? "جارٍ التنفيذ…" : "تم التنفيذ", symbol: "checkmark.circle.fill", busy: model.busyOrder == order.id,
                                       disabled: model.busyOrder != nil, tone: KitTheme.success) { confirming = order }
                } else {
                    Text("التنفيذ لفريق التشغيل والمطبخ").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                }
            }
        }
        .kitCard()
        .accessibilityElement(children: .contain)
    }

    private var webCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("مؤشرات الإطلاق الكاملة", systemImage: "chart.bar.xaxis").font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
            Text("المبيعات، مصادر الطلب، ونية إعادة الشراء تُحسب في الموقع وتبقى هناك.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            MajalSecondaryButton(title: "افتح غرفة الإطلاق في الويب", symbol: "safari") { actions.showPage() }
        }
        .kitCard()
    }

    // MARK: Capacity

    private func capacityPane(_ room: MWarRoom) -> some View {
        ScrollView {
            LazyVStack(spacing: KitTheme.Space.l) {
                ForEach(room.alerts) { a in
                    MajalBanner(message: a.messageAr, tone: a.level == "CUTOFF" ? KitTheme.danger : KitTheme.warning,
                                symbol: a.level == "CUTOFF" ? "octagon.fill" : "exclamationmark.triangle.fill")
                }
                if room.launches.isEmpty {
                    KitEmptyView(symbol: "bolt.slash", title: "ما فيه إطلاق حيّ الآن", message: "تظهر طاقة التحضير لكل فرع عند وجود إطلاق فعلي لمنشأتك.")
                        .frame(minHeight: 240)
                }
                ForEach(Array(room.launches.enumerated()), id: \.element.id) { index, launch in
                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            Text(launch.title).font(KitTheme.headline()).foregroundStyle(KitTheme.textPrimary)
                            Spacer()
                            KitChip(text: launch.status == "PAUSED" ? "متوقف مؤقتاً" : launch.status == "PERMANENT" ? "دائم" : "حيّ", tint: launch.status == "PAUSED" ? KitTheme.warning : KitTheme.success)
                        }
                        Text("بانتظار الدفع: \(launch.pendingPaymentOrders) · مدفوع بانتظار التجهيز: \(launch.paidAwaitingFulfilment)").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 280), spacing: 12, alignment: .top)], spacing: 12) {
                            ForEach(launch.branches) { branch in branchCard(launch, branch) }
                        }
                    }
                    .kitCard()
                    .kitReveal(delay: Double(min(index, 5)) * 0.05)
                }
            }
            .padding(KitTheme.Space.l)
            .majalReadable(900)
        }
        .refreshable { await model.loadAll(force: true) }
    }

    private func levelTint(_ level: String) -> Color { level == "CUTOFF" ? KitTheme.danger : level == "WARNING" ? KitTheme.warning : KitTheme.success }

    private func branchCard(_ launch: MWarLaunch, _ b: MWarBranch) -> some View {
        let target = StockTarget(launch: launch, branch: b)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                if b.configured {
                    ZStack {
                        MajalGauge(fill: b.fill, tint: levelTint(b.levelOrOK), lineWidth: 7)
                        Text("\(b.utilizationPct ?? 0)%").font(.caption.weight(.bold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
                    }
                    .frame(width: 58, height: 58)
                } else {
                    Image(systemName: "gauge.with.dots.needle.0percent").font(.title2).foregroundStyle(KitTheme.textSecondary).frame(width: 58, height: 58)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text(b.name).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                    if b.configured {
                        Text("\(b.reservedUnits ?? 0)/\(b.capacityUnits ?? 0)").font(KitTheme.number(.footnote)).foregroundStyle(KitTheme.textSecondary).environment(\.layoutDirection, .leftToRight)
                        HStack(spacing: 4) {
                            if b.levelOrOK == "CUTOFF" { KitChip(text: "الطلبات متوقفة", tint: KitTheme.danger) }
                            else if b.levelOrOK == "WARNING" { KitChip(text: "اقتربت الطاقة", tint: KitTheme.warning) }
                            if b.manualCutoff == true { KitChip(text: "إيقاف يدوي", tint: KitTheme.danger, filled: true) }
                        }
                    } else {
                        Text("بلا سقف محدد").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    }
                }
                Spacer(minLength: 0)
            }
            if MRole.canEditStock(native.role) {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { stockButtons(launch, b, target) }
                    VStack(spacing: 8) { stockButtons(launch, b, target) }
                }
            }
        }
        .padding(12)
        .background(KitTheme.surfaceRaised.opacity(0.7), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(KitTheme.separator.opacity(0.6), lineWidth: 0.5))
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func stockButtons(_ launch: MWarLaunch, _ b: MWarBranch, _ target: StockTarget) -> some View {
        Group {
                    MajalSecondaryButton(title: b.configured ? "تعديل الطاقة" : "تحديد الطاقة", symbol: "slider.horizontal.3") { editing = target }
                    if b.configured {
                        if b.manualCutoff == true {
                            MajalSecondaryButton(title: "استئناف الطلبات", symbol: "play.fill", busy: model.busyStock == target.id, tone: KitTheme.success) {
                                Task { _ = await model.saveStock(launchId: launch.launchId, branchId: b.branchId, capacity: b.capacityUnits ?? 0, manualCutoff: false) }
                            }
                        } else {
                            MajalSecondaryButton(title: "إيقاف الطلبات", symbol: "stop.fill", busy: model.busyStock == target.id, tone: KitTheme.danger) { stopping = target }
                        }
                    }
        }
    }

    // MARK: Canned replies

    private func repliesPane(_ room: MWarRoom) -> some View {
        ScrollView {
            LazyVStack(spacing: KitTheme.Space.m) {
                MajalSectionTitle(title: "ردود جاهزة لفريق الدعم", meta: MMoney.count(room.cannedReplies.count), symbol: "text.bubble")
                if room.cannedReplies.isEmpty { KitEmptyView(symbol: "text.bubble", title: "لا ردود جاهزة") .frame(minHeight: 200) }
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: 12, alignment: .top)], spacing: 12) {
                    ForEach(room.cannedReplies) { reply in
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text(reply.titleAr).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                                Spacer()
                                Button {
                                    MajalClipboard.copy(reply.bodyAr)
                                    KitHaptics.success()
                                    model.flash("تم نسخ الرد.", ok: true)
                                } label: { Image(systemName: "doc.on.doc").frame(width: 40, height: 40) }
                                    .buttonStyle(KitPress()).foregroundStyle(KitTheme.accent)
                                    .accessibilityLabel("نسخ رد: \(reply.titleAr)")
                            }
                            Text(reply.bodyAr).font(.footnote).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true).lineSpacing(3)
                        }
                        .kitCard(padding: KitTheme.Space.m)
                    }
                }
            }
            .padding(KitTheme.Space.l)
            .majalReadable(900)
        }
    }
}

// MARK: - Capacity editor

private struct StockSheet: View {
    let target: MajalWarRoomScreen.StockTarget
    @ObservedObject var model: MajalWarRoomModel
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var cutoff = false
    @FocusState private var focused: Bool

    private var reserved: Int { target.branch.reservedUnits ?? 0 }
    private var typed: Int? { Int(text.trimmingCharacters(in: .whitespaces)) }
    private var valid: Bool { (typed ?? -1) >= reserved && (typed ?? -1) <= 100_000 }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack {
                        Text("الطاقة (وحدات)")
                        Spacer()
                        TextField("0", text: $text).keyboardType(.numberPad).multilineTextAlignment(.leading)
                            .environment(\.layoutDirection, .leftToRight).frame(maxWidth: 120).focused($focused)
                            .font(.body.monospacedDigit())
                    }
                    Stepper("", value: Binding(get: { typed ?? reserved }, set: { text = String($0) }), in: reserved...100_000, step: 5).labelsHidden()
                } header: {
                    Text("«\(target.launch.title)» — \(target.branch.name)")
                } footer: {
                    Text("لا تقل الطاقة عن المحجوز حالياً (\(reserved)). يتوقف قبول الطلبات تلقائياً حين تبلغ الطاقة.")
                }
                if target.branch.configured {
                    Section { Toggle("إيقاف الطلبات يدوياً", isOn: $cutoff) }
                }
            }
            .scrollContentBackground(.hidden)
            .background(KitBackdrop().ignoresSafeArea())
            .navigationTitle("طاقة التحضير")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("إلغاء") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("حفظ") {
                        guard let n = typed else { return }
                        Task {
                            let ok = await model.saveStock(launchId: target.launch.launchId, branchId: target.branch.branchId,
                                                           capacity: MWarRoomLogic.clampedCapacity(n, reserved: target.branch.reservedUnits), manualCutoff: cutoff)
                            if ok { dismiss() }
                        }
                    }
                    .disabled(!valid || model.busyStock != nil)
                }
            }
            .onAppear {
                text = String(target.branch.capacityUnits ?? max(reserved, 0))
                cutoff = target.branch.manualCutoff ?? false
                focused = true
            }
        }
        .presentationDetents([.medium])
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: false))
    }
}

private extension View {
    /// Placeholder for a symbol effect that exists only from iOS 17; the empty state stays still on 16 and under Reduce Motion.
    @ViewBuilder func symbolEffect(reduceMotion: Bool) -> some View {
        if #available(iOS 17.0, *), !reduceMotion { self.symbolEffect(.pulse, options: .repeat(2)) } else { self }
    }
}


/// The three numbers at the top. They observe the readings themselves: a nested resource does not redraw its parent.
private struct MajalWarHeader: View {
    @ObservedObject var room: KitResource<MWarRoom>
    @ObservedObject var orders: KitResource<MHostOrders>
    let view: MajalOrdersView
    var body: some View {
        let r = room.value
        MajalStatsRow(spacing: KitTheme.Space.s) {
            MajalStat(value: MMoney.count(r?.paidAwaiting ?? 0), label: "مدفوع بانتظار التجهيز", symbol: "bag.badge.plus", tint: KitTheme.success)
            MajalStat(value: MMoney.count(r?.pendingPayment ?? 0), label: "بانتظار الدفع", symbol: "hourglass", tint: KitTheme.info)
            MajalStat(value: MMoney.count(r?.alerts.count ?? 0), label: "تنبيهات الطاقة", symbol: "exclamationmark.triangle.fill",
                      tint: (r?.alerts.isEmpty ?? true) ? KitTheme.textSecondary : KitTheme.warning)
        }
        .padding(.horizontal, KitTheme.Space.l).padding(.top, KitTheme.Space.s)
        .majalReadable(900)
    }
}

private struct OrdersCount: View {
    @ObservedObject var orders: KitResource<MHostOrders>
    var body: some View {
        if let o = orders.value { Text(MPlural.count(o.awaiting, MPlural.order)).font(.footnote).foregroundStyle(KitTheme.textSecondary) }
    }
}
