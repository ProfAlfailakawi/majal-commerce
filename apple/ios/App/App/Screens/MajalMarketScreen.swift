import SwiftUI

// MARK: - السوق (GET /api/v1/domain/snapshot, /public/launches/:id/reviews, /commerce/follows)

@MainActor
final class MajalMarketModel: ObservableObject {
    let resource = KitResource<MMarketBundle>()
    @Published var follows: Set<String> = []
    @Published var summaries: [String: MReviewSummary] = [:]
    @Published var message: (text: String, ok: Bool)?
    /// The «خلّوه» answer under the featured card (the page's `voteMessage`).
    @Published var vote: (text: String, ok: Bool)?
    private var asked: Set<String> = []
    /// Creators whose follow / unfollow is on its way: a second tap on the heart does nothing until the first is answered.
    private var followBusy: Set<String> = []
    private var native: MajalNative { MajalNative.shared }

    func load(force: Bool = false) async {
        guard native.isSignedIn else { return }
        await resource.load(key: "market", store: native.store, force: force) { [native] in
            let snap: MSnapshotRaw = try await native.api.get("/api/v1/domain/snapshot")
            return MMarket.build(from: snap)
        }
        if let items = resource.value?.items {
            // What leaves the app: the widget's reading (a consumer's) and the launches for Spotlight (public names only).
            MajalCompanion.shared.update(MajalBriefingBuild.market(items, account: native.account, role: native.role))
            MajalCompanion.shared.index(MajalSpot.items(from: items))
        }
        await loadFollows()
        // Only a reading the network just confirmed may touch the card: a cached one (offline or failed refresh) must not overwrite a newer server push.
        if resource.staleReason == nil, case .loaded(_, false, _) = resource.state, let items = resource.value?.items {
            // The Lock Screen's Live Activity: a launch by a creator the person follows (or waits for), about to open or selling now.
            let role = native.role
            MajalLive.shared.sync(kind: "launch", plan: MajalLiveBuild.launch(items: items, follows: follows, role: role, running: MajalLive.shared.runningKeys(kind: "launch"))) { key in MajalLiveBuild.launchFinal(key: key, items: items) }
            #if os(iOS)
            // The Apple Watch: when followed launches open, and how many are open now (times and a count, never a title).
            MajalWatchLink.shared.marketRead(items: items, follows: follows)
            #endif
        }
        if let items = resource.value?.items { for item in items.prefix(12) { await loadSummary(item.id) } }
    }

    private func loadFollows() async {
        if let f: MFollows = try? await native.api.get("/api/v1/commerce/follows", retries: 0) { follows = f.ids }
    }

    func loadSummary(_ id: String, force: Bool = false) async {
        if !force, asked.contains(id) { return }
        asked.insert(id)
        if let r: MReviews = try? await native.api.get("/api/v1/public/launches/\(id)/reviews", retries: 1) { summaries[id] = r.summary }
        else { asked.remove(id) }
    }

    func toggleFollow(_ creatorId: String) async {
        guard !creatorId.isEmpty, !followBusy.contains(creatorId) else { return }
        followBusy.insert(creatorId)
        defer { followBusy.remove(creatorId) }
        let following = follows.contains(creatorId)
        do {
            try await native.api.sendIgnoringBody(following ? "DELETE" : "POST", "/api/v1/commerce/creators/\(creatorId)/follow", json: following ? nil : [:])
            if following { follows.remove(creatorId) } else { follows.insert(creatorId) }
            KitHaptics.success()
            flash(following ? "ألغيت متابعة المبدع." : "تابعت المبدع — بنبلغك أول ما ينزل إطلاق جديد.", ok: true)
        } catch KitError.unauthorized, KitError.forbidden {
            KitHaptics.warning()
            flash("سجّل دخولك لمتابعة المبدع واستلام تنبيهات الإطلاقات.", ok: false)
        } catch let e as KitError {
            KitHaptics.error(); flash(e.message, ok: false)
        } catch { KitHaptics.error(); flash(KitError.server(0, nil).message, ok: false) }
    }

    /// «خلّوه»: a vote is a review, and the page takes a review only on a paid order of one's own (store.submitReview), so it
    /// sends nothing from here and answers with its refusal line. The native button does exactly the same: nothing leaves the app.
    func keepVote() {
        KitHaptics.warning()
        let text = MMarket.keepVoteRefusal
        withAnimation(.easeOut(duration: 0.2)) { vote = (text, false) }
        Task { try? await Task.sleep(nanoseconds: 3_200_000_000); if vote?.text == text { withAnimation { vote = nil } } }
    }

    private func flash(_ text: String, ok: Bool) {
        message = (text, ok)
        Task { try? await Task.sleep(nanoseconds: 3_200_000_000); if message?.text == text { message = nil } }
    }
}

struct MajalMarketScreen: View {
    @ObservedObject private var native = MajalNative.shared
    @EnvironmentObject private var actions: MajalHostActions
    @StateObject private var model = MajalMarketModel()
    @Environment(\.scenePhase) private var scenePhase
    @State private var detail: MMarketItem?
    @State private var showNotifications = false

    var body: some View {
        MajalStack {
            Group {
                if !native.settled { KitSkeletonList(rows: 3) }
                else {
                    KitResourceView(resource: model.resource, skeletonRows: 3, retry: { Task { await model.load(force: true) } }) { bundle in
                        content(bundle.items)
                    }
                }
            }
            .navigationTitle("السوق")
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
        .sheet(item: $detail) { item in
            MajalLaunchSheet(item: item, model: model, actions: actions)
        }
        .sheet(isPresented: $showNotifications) {
            MajalNotificationsSheet(open: { actions.go($0) })
        }
    }

    // MARK: Content

    @ViewBuilder
    private func content(_ items: [MMarketItem]) -> some View {
        let featured = items.first
        let upcoming = items.first { $0.isUpcoming() }
        ScrollView {
            LazyVStack(spacing: KitTheme.Space.xl, pinnedViews: []) {
                hero(featured)
                if let msg = model.message { MajalBanner(message: msg.text, tone: msg.ok ? KitTheme.success : KitTheme.danger, symbol: msg.ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill") }
                if let featured { featuredCard(featured).kitReveal(delay: 0.05) }
                if let upcoming, upcoming.id != featured?.id { UpcomingStrip(item: upcoming) { detail = upcoming; KitHaptics.select() }.kitReveal(delay: 0.08) }
                VStack(alignment: .leading, spacing: KitTheme.Space.m) {
                    MajalSectionTitle(title: "الإطلاقات الحالية", meta: MPlural.count(items.count, MPlural.launch), symbol: "storefront")
                    Text("منتجات محدودة، تجريبية، موسمية أو مرشحة للدخول الدائم.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    if items.isEmpty { empty }
                    else {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: KitTheme.Space.l, alignment: .top)], spacing: KitTheme.Space.l) {
                            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                                LaunchCard(item: item, summary: model.summaries[item.id], onOpen: { detail = item; KitHaptics.select() },
                                           onPassport: { passport(item) })
                                    .kitReveal(delay: Double(min(index, 6)) * 0.04)
                                    .task { await model.loadSummary(item.id) }
                            }
                        }
                    }
                }
                trustRow
                webOnlyCard
            }
            .padding(KitTheme.Space.l)
            .majalReadable(1100)
        }
        .refreshable { await model.load(force: true) }
    }

    private func hero(_ featured: MMarketItem?) -> some View {
        ZStack(alignment: .topLeading) {
            MajalGlow().frame(maxWidth: .infinity).offset(y: -30)
            VStack(alignment: .leading, spacing: 10) {
                Label("إطلاقات مجال — منتجات تستحق التجربة", systemImage: "flame.fill")
                    .font(.caption.weight(.bold)).foregroundStyle(KitTheme.danger)
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .background(Capsule().fill(KitTheme.danger.opacity(0.14)))
                Text("مو مجرد طلب أكل.").font(.system(.title, design: .rounded).weight(.heavy)).foregroundStyle(KitTheme.textPrimary)
                Text("أنت تشارك في اكتشاف الاسم القادم.").font(.system(.title, design: .rounded).weight(.heavy)).foregroundStyle(KitTheme.accent)
                Text("كل منتج هنا مرّ بمبدع، منشأة مرخّصة، اختبار، اتفاق، وإطلاق. جرّبه، قيّمه، وقرر مع الجمهور هل يستحق البقاء.")
                    .font(.subheadline).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true)
                if let featured, !featured.creatorName.isEmpty { creatorStrip(featured) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.top, KitTheme.Space.s)
    }

    private func creatorStrip(_ item: MMarketItem) -> some View {
        let following = model.follows.contains(item.creatorId)
        return MajalRow(spacing: 12) {
            MajalAvatar(name: item.creatorName, path: item.creatorAvatar, size: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.creatorName).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                if !item.creatorSpecialty.isEmpty { Text(item.creatorSpecialty).font(.caption).foregroundStyle(KitTheme.textSecondary) }
            }
            Spacer(minLength: 6)
            FollowButton(following: following) { Task { await model.toggleFollow(item.creatorId) } }
        }
        .padding(12)
        .background(KitTheme.surface.opacity(0.7), in: RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).strokeBorder(KitTheme.separator.opacity(0.7), lineWidth: 0.5))
    }

    private func featuredCard(_ item: MMarketItem) -> some View {
        let summary = model.summaries[item.id]
        return VStack(spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                MajalDishArt(name: item.title, category: item.category, cornerRadius: 0).frame(height: 190)
                VStack(alignment: .leading, spacing: 4) {
                    if !item.hostName.isEmpty { Text(item.hostName).font(.caption.weight(.bold)).foregroundStyle(.white.opacity(0.9)) }
                    Text(item.title).font(.system(.title3, design: .rounded).weight(.heavy)).foregroundStyle(.white).lineLimit(2)
                }
                .padding(16)
                .shadow(color: .black.opacity(0.4), radius: 4, y: 1)
            }
            .overlay(alignment: .topLeading) {
                if let price = MMoney.kwd(fils: item.priceFils) {
                    Text(price).font(.caption.weight(.heavy).monospacedDigit()).foregroundStyle(.white)
                        .padding(.horizontal, 12).padding(.vertical, 6)
                        .background(.black.opacity(0.55), in: Capsule())
                        .padding(14)
                }
            }
            VStack(spacing: 14) {
                // The page's four tiles: taste, «يكرر» (a ring that shows only while there are no reviews to read), «خلّوه» as a ring, what is left.
                let reviewed = (summary?.count ?? 0) > 0
                MajalRow(spacing: 8) {
                    MetricTile(symbol: "star.fill", value: summary.map { $0.count > 0 ? String(format: "%.1f", $0.taste) : "—" } ?? "—", label: "الطعم")
                    if !reviewed { MajalRingTile(percent: nil, label: "يكرر", tint: KitTheme.accent) }
                    MajalRingTile(percent: reviewed ? summary?.keepItPercent : nil, label: "خلّوه", tint: KitTheme.info)
                    MetricTile(symbol: "shippingbox.fill", value: item.remaining.map { MMoney.count($0) } ?? "∞", label: item.remaining == nil ? "بلا سقف" : "متبقي")
                }
                MajalRow(spacing: 10) {
                    MajalPrimaryButton(title: item.isUpcoming() ? "ذكّرني" : "اطلب التجربة", symbol: "bag.fill") { detail = item }
                    Button { passport(item) } label: {
                        Label("الجواز", systemImage: "checkmark.seal")
                            .font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.accent)
                            .padding(.horizontal, 14).frame(minHeight: 48)
                            .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.s + 4, style: .continuous).strokeBorder(KitTheme.accent.opacity(0.5), lineWidth: 1))
                    }
                    .buttonStyle(KitPress())
                    .accessibilityLabel("جواز المنتج: \(item.title)")
                    Button { model.keepVote() } label: {
                        Label("خلوه", systemImage: "heart")
                            .font(.subheadline.weight(.heavy)).foregroundStyle(KitTheme.success)
                            .padding(.horizontal, 14).frame(minHeight: 48)
                            .background(KitTheme.surfaceRaised.opacity(0.8), in: RoundedRectangle(cornerRadius: KitTheme.Radius.s + 4, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.s + 4, style: .continuous).strokeBorder(KitTheme.separator, lineWidth: 1))
                    }
                    .buttonStyle(KitPress())
                    .accessibilityLabel("خلوه: صوّت لإبقاء \(item.title)")
                }
                if let vote = model.vote {
                    MajalBanner(message: vote.text, tone: vote.ok ? KitTheme.success : KitTheme.danger, symbol: vote.ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                        .transition(.opacity)
                }
            }
            .padding(16)
        }
        .background(KitTheme.surface, in: RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous))
        .clipShape(RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous).strokeBorder(
            LinearGradient(colors: [KitTheme.accent.opacity(0.45), KitTheme.separator.opacity(0.6)], startPoint: .top, endPoint: .bottom), lineWidth: 0.8))
        .shadow(color: .black.opacity(0.28), radius: 18, y: 10)
        .shadow(color: .black.opacity(0.12), radius: 3, y: 1)
    }

    private var empty: some View {
        VStack(spacing: 10) {
            Image(systemName: "shippingbox").font(.system(size: 34, weight: .light)).foregroundStyle(KitTheme.accent)
            Text("الإطلاق القادم يُجهّز الآن").font(KitTheme.headline())
            Text("لا نعرض منتجات غير مكتملة. يظهر أول إطلاق هنا بعد اجتياز الاختبار والامتثال وبوابة الإطلاق.")
                .font(.footnote).foregroundStyle(KitTheme.textSecondary).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity).padding(28)
        .background(RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous).strokeBorder(KitTheme.separator, style: StrokeStyle(lineWidth: 1, dash: [6, 5])))
        .accessibilityElement(children: .combine)
    }

    private var trustRow: some View {
        VStack(spacing: KitTheme.Space.m) {
            ForEach(Array([("checkmark.seal.fill", "هوية المبدع ظاهرة", "تتعرف على صاحب المنتج وقصته بدل منتج مجهول المصدر داخل المنصة."),
                           ("building.2.fill", "منشأة مرخّصة", "الإنتاج والبيع التجاري يتمان من خلال الشريك المرخّص."),
                           ("chart.line.uptrend.xyaxis", "صوتك له قيمة", "التقييم وتصويت «خلوه» يساعدان في قرار استمرار المنتج فعليًا.")].enumerated()), id: \.offset) { _, row in
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: row.0).foregroundStyle(KitTheme.accent).frame(width: 26)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(row.1).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                        Text(row.2).font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .kitCard(padding: KitTheme.Space.m)
            }
        }
    }

    private var webOnlyCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("الوظائف الكويتية والإعلانات", systemImage: "safari").font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
            Text("تبقى هذه الأقسام في الموقع كما هي.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            MajalSecondaryButton(title: "افتح السوق في الويب", symbol: "safari") { actions.showPage() }
        }
        .kitCard()
    }

    private func passport(_ item: MMarketItem) {
        KitHaptics.select()
        native.openPassportInPage(productId: item.productId, launchId: item.id)
        actions.showPage()
    }
}

// MARK: - Pieces

/// The creator's portrait (Avatar.tsx): their own picture when there is one, else the first letter on gold, as a squircle.
struct MajalAvatar: View {
    let name: String
    let path: String?
    var size: CGFloat = 44

    private var url: URL? {
        guard let path, !path.isEmpty, let u = URL(string: path, relativeTo: KitConfig.current.baseURL)?.absoluteURL, u.scheme == "https" else { return nil }
        return u
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.3, style: .continuous)
        Group {
            if let url {
                AsyncImage(url: url) { phase in
                    if let image = phase.image { image.resizable().scaledToFill() } else { initial }
                }
            } else { initial }
        }
        .frame(width: size, height: size)
        .clipShape(shape)
        .overlay(shape.strokeBorder(KitTheme.accent.opacity(0.25), lineWidth: 1))
        .accessibilityHidden(true)
    }

    private var initial: some View {
        Text(String(name.trimmingCharacters(in: .whitespaces).prefix(1)).isEmpty ? "؟" : String(name.trimmingCharacters(in: .whitespaces).prefix(1)))
            .font(.system(size: max(11, size * 0.38), weight: .heavy)).foregroundStyle(KitTheme.accent)
            .frame(width: size, height: size)
            .background(KitTheme.accent.opacity(0.16))
    }
}

private struct FollowButton: View {
    let following: Bool
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        Button(action: action) {
            Label(following ? "تتابعه" : "تابع المبدع", systemImage: following ? "heart.fill" : "heart")
                .font(.caption.weight(.bold))
                .foregroundStyle(following ? KitTheme.success : (scheme == .dark ? Color(kitHex: "#0B1220") : .white))
                .padding(.horizontal, 12).frame(minHeight: 40)
                .background(Capsule().fill(following ? KitTheme.success.opacity(0.14) : (scheme == .dark ? KitTheme.accent : KitTheme.brand)))
                .overlay(Capsule().strokeBorder(following ? KitTheme.success.opacity(0.35) : .clear, lineWidth: 1))
        }
        .buttonStyle(KitPress())
        .animation(.easeOut(duration: 0.2), value: following)
        .accessibilityAddTraits(following ? .isSelected : [])
    }
}

private struct MetricTile: View {
    let symbol: String
    let value: String
    let label: String
    var body: some View {
        VStack(spacing: 4) {
            Image(systemName: symbol).font(.footnote).foregroundStyle(KitTheme.accent)
            Text(value).font(KitTheme.number(.callout)).foregroundStyle(KitTheme.textPrimary).contentTransition(.numericText()).lineLimit(1).minimumScaleFactor(0.5)
            Text(label).font(.caption2).foregroundStyle(KitTheme.textSecondary)
        }
        .frame(maxWidth: .infinity).padding(.vertical, 10)
        .background(KitTheme.surfaceRaised.opacity(0.8), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// The soonest upcoming launch, with its countdown (UpcomingDropStrip.tsx).
private struct UpcomingStrip: View {
    let item: MMarketItem
    let open: () -> Void
    var body: some View {
        Button(action: open) {
            HStack(spacing: 14) {
                Image(systemName: "clock.badge").font(.title2).foregroundStyle(KitTheme.accent)
                VStack(alignment: .leading, spacing: 4) {
                    Text("ينفتح قريبًا").font(.caption.weight(.bold)).foregroundStyle(KitTheme.accent)
                    Text(item.title).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary).lineLimit(1)
                    if let date = item.startDate { MajalCountdown(opensAt: date).font(KitTheme.number(.headline)).foregroundStyle(KitTheme.textPrimary) }
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.left").font(.footnote.weight(.semibold)).foregroundStyle(KitTheme.textSecondary)
            }
            .padding(16)
            .background(
                LinearGradient(colors: [KitTheme.accent.opacity(0.18), KitTheme.surface], startPoint: .topLeading, endPoint: .bottomTrailing),
                in: RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous).strokeBorder(KitTheme.accent.opacity(0.35), lineWidth: 0.8))
        }
        .buttonStyle(KitPress())
        .accessibilityElement(children: .combine)
    }
}

/// «2 يوم 03:15:20» — Latin digits, ticking each second. When it reaches zero the label says so.
struct MajalCountdown: View {
    let opensAt: Date
    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            Text(MCountdown.text(until: opensAt, now: context.date)).monospacedDigit()
        }
    }
}

private struct LaunchCard: View {
    let item: MMarketItem
    let summary: MReviewSummary?
    let onOpen: () -> Void
    let onPassport: () -> Void

    var body: some View {
        let upcoming = item.isUpcoming()
        VStack(spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                MajalDishArt(name: item.title, category: item.category, cornerRadius: 0).frame(height: 140)
                VStack(alignment: .leading, spacing: 2) {
                    if !item.creatorName.isEmpty || !item.hostName.isEmpty {
                        Text(MajalText.byline(item.creatorName, item.hostName)).font(.caption.weight(.bold)).foregroundStyle(.white.opacity(0.92)).lineLimit(1)
                    }
                    Text(item.title).font(.system(.headline, design: .rounded).weight(.heavy)).foregroundStyle(.white).lineLimit(2)
                }
                .padding(14)
                .shadow(color: .black.opacity(0.4), radius: 3, y: 1)
            }
            .overlay(alignment: .topLeading) {
                Text(upcoming ? "ينفتح قريبًا" : item.typeLabel).font(.caption.weight(.heavy)).foregroundStyle(.white)
                    .padding(.horizontal, 10).padding(.vertical, 5).background(.black.opacity(0.55), in: Capsule()).padding(12)
            }
            VStack(alignment: .leading, spacing: 12) {
                if !item.blurb.isEmpty { Text(item.blurb).font(.footnote).foregroundStyle(KitTheme.textSecondary).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading) }
                if let s = summary, s.count > 0 {
                    HStack(spacing: 6) {
                        Label("\(String(format: "%.1f", s.taste)) (\(MPlural.count(s.count, MPlural.review)))", systemImage: "star.fill")
                            .font(.caption.weight(.bold)).foregroundStyle(KitTheme.accent)
                            .padding(.horizontal, 9).padding(.vertical, 4).background(Capsule().fill(KitTheme.accent.opacity(0.14)))
                        if s.keepItPercent > 0 {
                            Label("\(s.keepItPercent)% يريدون إبقاءه", systemImage: "heart.fill")
                                .font(.caption.weight(.bold)).foregroundStyle(KitTheme.success)
                                .padding(.horizontal, 9).padding(.vertical, 4).background(Capsule().fill(KitTheme.success.opacity(0.14)))
                        } else {
                            Text("لا أصوات لإبقائه بعد").font(.caption.weight(.semibold)).foregroundStyle(KitTheme.textSecondary)
                                .padding(.horizontal, 9).padding(.vertical, 4).background(Capsule().fill(KitTheme.separator.opacity(0.5)))
                        }
                    }
                }
                VStack(spacing: 5) {
                    HStack {
                        Text(item.isCapped ? "تم بيع \(item.unitsSold) من \(item.quantityCap ?? 0)" : "\(item.unitsSold) مبيعة").font(.caption)
                        Spacer()
                        Text(item.isCapped ? "\(item.progressPercent)% من الكمية" : "متاح باستمرار").font(.caption)
                    }
                    .foregroundStyle(KitTheme.textSecondary)
                    MajalBar(fill: item.isCapped ? Double(item.progressPercent) / 100 : 1, tint: item.isCapped ? KitTheme.accent : KitTheme.success.opacity(0.6))
                }
                MajalRow(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(upcoming ? "يفتح بعد" : "السعر").font(.caption).foregroundStyle(KitTheme.textSecondary)
                        if upcoming, let date = item.startDate { MajalCountdown(opensAt: date).font(KitTheme.number(.subheadline)).foregroundStyle(KitTheme.accent) }
                        else { Text(MMoney.kwd(fils: item.priceFils) ?? "—").font(KitTheme.number(.headline)).foregroundStyle(KitTheme.accent) }
                    }
                    Spacer(minLength: 8)
                    Button(action: onPassport) {
                        Label("الجواز", systemImage: "checkmark.seal").font(.caption.weight(.semibold)).foregroundStyle(KitTheme.accent)
                            .padding(.horizontal, 10).frame(minHeight: 40)
                            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(KitTheme.accent.opacity(0.45), lineWidth: 1))
                    }
                    .buttonStyle(KitPress())
                    .accessibilityLabel("جواز المنتج: \(item.title)")
                    MajalCompactButton(title: upcoming ? "ذكّرني" : "شاهد واطلب", action: onOpen)
                }
            }
            .padding(16)
        }
        .background(KitTheme.surface, in: RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous))
        .clipShape(RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous).strokeBorder(
            LinearGradient(colors: [KitTheme.accent.opacity(0.3), KitTheme.separator.opacity(0.7)], startPoint: .top, endPoint: .bottom), lineWidth: 0.6))
        .shadow(color: .black.opacity(0.22), radius: 12, y: 6)
        .shadow(color: .black.opacity(0.1), radius: 2, y: 1)
        .contentShape(RoundedRectangle(cornerRadius: KitTheme.Radius.l, style: .continuous))
        .onTapGesture(perform: onOpen)
        .accessibilityElement(children: .contain)
    }
}

struct MajalCompactButton: View {
    let title: String
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        Button(action: action) {
            Text(title).font(.subheadline.weight(.bold))
                .foregroundStyle(scheme == .dark ? Color(kitHex: "#0B1220") : .white)
                .padding(.horizontal, 16).frame(minHeight: 40)
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(scheme == .dark ? KitTheme.accent : KitTheme.brand))
        }
        .buttonStyle(KitPress())
    }
}

// MARK: - Detail

struct MajalLaunchSheet: View {
    let item: MMarketItem
    @ObservedObject var model: MajalMarketModel
    let actions: MajalHostActions
    @Environment(\.dismiss) private var dismiss
    @StateObject private var detail = MajalLaunchDetailModel()
    @ObservedObject private var native = MajalNative.shared

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: KitTheme.Space.l) {
                    ZStack(alignment: .bottomLeading) {
                        MajalDishArt(name: item.title, category: item.category, cornerRadius: KitTheme.Radius.l).frame(height: 200)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.typeLabel).font(.caption.weight(.heavy)).foregroundStyle(.white)
                                .padding(.horizontal, 10).padding(.vertical, 4).background(.black.opacity(0.5), in: Capsule())
                            Text(item.title).font(.system(.title2, design: .rounded).weight(.heavy)).foregroundStyle(.white)
                        }
                        .padding(16).shadow(color: .black.opacity(0.4), radius: 3, y: 1)
                    }
                    if !item.creatorName.isEmpty {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(MajalText.byline(item.creatorName, item.hostName)).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                                if !item.creatorSpecialty.isEmpty { Text(item.creatorSpecialty).font(.caption).foregroundStyle(KitTheme.textSecondary) }
                            }
                            Spacer()
                            FollowButton(following: model.follows.contains(item.creatorId)) { Task { await model.toggleFollow(item.creatorId) } }
                        }
                        if let msg = model.message { MajalBanner(message: msg.text, tone: msg.ok ? KitTheme.success : KitTheme.danger, symbol: msg.ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill") }
                    }
                    if !item.blurb.isEmpty { Text(item.blurb).font(.body).foregroundStyle(KitTheme.textPrimary).fixedSize(horizontal: false, vertical: true) }
                    if !item.story.isEmpty { Text(item.story).font(.subheadline).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true) }
                    facts
                    if let s = model.summaries[item.id], s.count > 0 { ratings(s) }
                    trust
                    reviews
                    Text("إتمام الطلب والدفع يتمّان في الموقع، لأن بوابة الدفع هناك.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    Color.clear.frame(height: 80)
                }
                .padding(KitTheme.Space.l)
                .majalReadable(720)
            }
            .background(KitBackdrop().ignoresSafeArea())
            .safeAreaInset(edge: .bottom) { orderBar }
            .navigationTitle("تفاصيل الإطلاق")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("إغلاق") { dismiss() } } }
        }
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: false))
        .task { await detail.load(item.id); await model.loadSummary(item.id, force: true) }
    }

    @ViewBuilder
    private var facts: some View {
        let rows: [(String, String)] = [("الحصة", item.serving), ("مدة الصلاحية", item.shelfLife), ("الفئة", item.category)].filter { !$0.1.isEmpty }
        if !rows.isEmpty || !item.ingredients.isEmpty || !item.allergens.isEmpty || !item.dietary.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(rows, id: \.0) { row in
                    HStack { Text(row.0).foregroundStyle(KitTheme.textSecondary); Spacer(); Text(row.1).foregroundStyle(KitTheme.textPrimary) }.font(.subheadline)
                }
                if !item.ingredients.isEmpty { tagBlock("المكونات", item.ingredients, tint: KitTheme.textSecondary) }
                if !item.allergens.isEmpty { tagBlock("مسببات الحساسية", item.allergens, tint: KitTheme.warning) }
                if !item.dietary.isEmpty { tagBlock("نمط غذائي", item.dietary, tint: KitTheme.success) }
            }
            .kitCard()
        }
    }

    private func tagBlock(_ title: String, _ tags: [String], tint: Color) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.caption.weight(.bold)).foregroundStyle(KitTheme.textSecondary)
            MajalFlow(spacing: 6) { ForEach(tags, id: \.self) { KitChip(text: $0, tint: tint) } }
        }
    }

    private func ratings(_ s: MReviewSummary) -> some View {
        HStack(spacing: 14) {
            ForEach([("الطعم", s.taste), ("القيمة", s.value), ("الحصة", s.portion)], id: \.0) { row in
                VStack(spacing: 6) {
                    ZStack {
                        MajalGauge(fill: row.1 / 5, tint: KitTheme.accent, lineWidth: 6)
                        Text(String(format: "%.1f", row.1)).font(.footnote.weight(.bold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
                    }
                    .frame(width: 58, height: 58)
                    Text(row.0).font(.caption).foregroundStyle(KitTheme.textSecondary)
                }
                .frame(maxWidth: .infinity)
            }
            VStack(spacing: 6) {
                ZStack {
                    MajalGauge(fill: Double(s.keepItPercent) / 100, tint: KitTheme.success, lineWidth: 6)
                    Text("\(s.keepItPercent)%").font(.footnote.weight(.bold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
                }
                .frame(width: 58, height: 58)
                Text("خلّوه").font(.caption).foregroundStyle(KitTheme.textSecondary)
            }
            .frame(maxWidth: .infinity)
        }
        .kitCard()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("الطعم \(String(format: "%.1f", s.taste)) من 5، القيمة \(String(format: "%.1f", s.value))، الحصة \(String(format: "%.1f", s.portion))، \(s.keepItPercent)% يريدون إبقاءه")
    }

    @ViewBuilder
    private var trust: some View {
        switch detail.trustState {
        case .loading: HStack(spacing: 8) { ProgressView(); Text("جارٍ تحميل قائمة الامتثال…").font(.footnote).foregroundStyle(KitTheme.textSecondary) }
        case .failed: EmptyView()
        case .loaded(let t):
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    ZStack {
                        MajalGauge(fill: t.items.isEmpty ? 0 : Double(t.passed) / Double(t.items.count), tint: KitTheme.success, lineWidth: 5)
                        Text("\(t.passed)/\(t.items.count)").font(.caption2.weight(.bold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
                    }
                    .frame(width: 48, height: 48)
                    VStack(alignment: .leading, spacing: 2) {
                        Label("قائمة بوابة الإطلاق", systemImage: "checkmark.shield.fill").font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                        Text("\(t.passed) من \(t.items.count) بنود مُتحقق منها").font(.caption).foregroundStyle(KitTheme.textSecondary)
                    }
                }
                ForEach(t.items) { row in
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(row.labelAr).font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
                            if let d = row.detail, !d.isEmpty { Text(d).font(.caption).foregroundStyle(KitTheme.textSecondary) }
                            if let e = MDates.display(row.expiresAt, time: false) { Text("ساري حتى \(e)").font(.caption).foregroundStyle(KitTheme.textSecondary) }
                        }
                        Spacer(minLength: 8)
                        KitChip(text: row.statusLabel, tint: Self.tint(row.status))
                    }
                }
            }
            .kitCard()
        }
    }

    private static func tint(_ status: String) -> Color {
        switch status {
        case "PASS": return KitTheme.success
        case "EXPIRING", "PENDING_REVIEW": return KitTheme.warning
        case "DECLARED": return KitTheme.info
        case "EXPIRED": return KitTheme.danger
        default: return KitTheme.textSecondary
        }
    }

    @ViewBuilder
    private var reviews: some View {
        if case .loaded(let r) = detail.reviewsState, !r.reviews.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                MajalSectionTitle(title: "آراء من اشترى", meta: MPlural.count(r.summary.count, MPlural.review), symbol: "text.bubble")
                ForEach(r.reviews.prefix(8)) { review in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 8) {
                            Label(String(format: "%.1f", Double(review.tasteRating + review.valueRating + review.portionRating) / 3), systemImage: "star.fill")
                                .font(.caption.weight(.bold)).foregroundStyle(KitTheme.accent)
                            if review.keepItVote { Label("خلّوه", systemImage: "heart.fill").font(.caption.weight(.bold)).foregroundStyle(KitTheme.success) }
                            Spacer()
                            if let d = MDates.display(review.createdAt, time: false) { Text(d).font(.caption2).foregroundStyle(KitTheme.textSecondary) }
                        }
                        if !review.comment.isEmpty { Text(review.comment).font(.subheadline).foregroundStyle(KitTheme.textPrimary).fixedSize(horizontal: false, vertical: true) }
                    }
                    .kitCard(padding: KitTheme.Space.m)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private var orderBar: some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(item.isUpcoming() ? "يفتح بعد" : "السعر").font(.caption).foregroundStyle(KitTheme.textSecondary)
                if item.isUpcoming(), let date = item.startDate { MajalCountdown(opensAt: date).font(KitTheme.number(.subheadline)).foregroundStyle(KitTheme.accent) }
                else { Text(MMoney.kwd(fils: item.priceFils) ?? "—").font(KitTheme.number(.title3)).foregroundStyle(KitTheme.accent) }
            }
            MajalPrimaryButton(title: item.isUpcoming() ? "ذكّرني" : "اطلب التجربة", symbol: "bag.fill") {
                KitHaptics.tap()
                native.openDropInPage(item.id)
                dismiss()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { actions.showPage() }
            }
        }
        .padding(.horizontal, KitTheme.Space.l).padding(.vertical, 12)
        .background(.regularMaterial)
        .overlay(alignment: .top) { Divider() }
    }
}

@MainActor
final class MajalLaunchDetailModel: ObservableObject {
    enum Phase<T> { case loading, failed, loaded(T) }
    @Published var trustState: Phase<MTrust> = .loading
    @Published var reviewsState: Phase<MReviews> = .loading
    private var native: MajalNative { MajalNative.shared }

    func load(_ id: String) async {
        async let t: MTrust? = try? await native.api.get("/api/v1/public/launches/\(id)/trust", retries: 1)
        async let r: MReviews? = try? await native.api.get("/api/v1/public/launches/\(id)/reviews", retries: 1)
        let (trust, reviews) = await (t, r)
        trustState = trust.map { .loaded($0) } ?? .failed
        reviewsState = reviews.map { .loaded($0) } ?? .failed
    }
}

/// Wrapping chips, line after line.
struct MajalFlow: Layout {
    var spacing: CGFloat = 6
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowH: CGFloat = 0, maxX: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x + s.width > width, x > 0 { x = 0; y += rowH + spacing; rowH = 0 }
            x += s.width + spacing; rowH = max(rowH, s.height); maxX = max(maxX, x - spacing)
        }
        return CGSize(width: proposal.width ?? maxX, height: y + rowH)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        // Lines run from the leading edge, which is the right in RTL.
        var x = bounds.minX, y = bounds.minY, rowH: CGFloat = 0
        let rtl = subviews.layoutDirection == .rightToLeft
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x + s.width > bounds.maxX, x > bounds.minX { x = bounds.minX; y += rowH + spacing; rowH = 0 }
            let px = rtl ? bounds.maxX - (x - bounds.minX) - s.width : x
            v.place(at: CGPoint(x: px, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing; rowH = max(rowH, s.height)
        }
    }
}
