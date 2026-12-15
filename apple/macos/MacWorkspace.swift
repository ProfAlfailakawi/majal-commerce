import AppKit
import SwiftUI
import WebKit

// MARK: - The window
//
// A sidebar with the account's real sections (what the page publishes), and a detail column that
// shows the native screen of a section when it has one, else the site's own page, in the same window.

extension MacWebController: Identifiable {}

/// Reachability for the status line and the automatic retry.
@MainActor
final class MacNetwork: ObservableObject {
    @Published private(set) var online = true
    private let watcher = NetworkWatcher()
    init() {
        watcher.onChange = { [weak self] online in
            Task { @MainActor in self?.online = online }
        }
        watcher.start()
    }
}

struct MacRoot: View {
    @ObservedObject var model: ShellModel
    @ObservedObject var bridge: MacWebController
    @StateObject private var network = MacNetwork()
    @AppStorage("majal.mac.sidebarHidden") private var sidebarHidden = false
    @State private var visibility: NavigationSplitViewVisibility = .all
    @State private var curtain = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        NavigationSplitView(columnVisibility: $visibility) {
            MacSidebar(model: model, bridge: bridge, online: network.online)
                .navigationSplitViewColumnWidth(min: 232, ideal: 264, max: 340)
        } detail: {
            MacDetail(model: model, bridge: bridge, online: network.online)
        }
        .navigationSplitViewStyle(.balanced)
        .toolbar { MacToolbar(model: model, bridge: bridge) }
        .overlay {
            if curtain {
                MacCurtain()
                    .transition(reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 1.04)))
            }
        }
        .sheet(item: Binding(get: { bridge.popup }, set: { if $0 == nil { bridge.popup?.close() } })) { child in
            MacPopupSheet(child: child)
        }
        .tint(KitTheme.accent)
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: false))
        .onAppear {
            visibility = sidebarHidden ? .detailOnly : .all
            model.applyAppearance()
            bridge.start(restoring: model.restores)
            lift(after: 12)   // never hold the window hostage
        }
        .onChange(of: visibility) { _, v in sidebarHidden = v == .detailOnly }
        .onChange(of: model.pageReady) { _, ready in if ready { lift(after: 0.25) } }
        .onChange(of: bridge.failure) { _, failure in if failure != nil { lift(after: 0) } }
        // The connection is back while the window shows «unreachable»: try again without being asked.
        .onChange(of: network.online) { _, online in if online, bridge.failure != nil { bridge.loadHome() } }
    }

    private func lift(after delay: Double) {
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            guard curtain else { return }
            withAnimation(reduceMotion ? .easeOut(duration: 0.2) : .spring(response: 0.55, dampingFraction: 0.9)) { curtain = false }
        }
    }
}

// MARK: - Toolbar

struct MacToolbar: ToolbarContent {
    @ObservedObject var model: ShellModel
    @ObservedObject var bridge: MacWebController
    @ObservedObject private var native = MajalNative.shared

    /// The page itself is on screen (not a native screen laid over it).
    private var showsPage: Bool { !native.hasNativeBar(for: model.detail) }

    var body: some ToolbarContent {
        ToolbarItemGroup(placement: .navigation) {
            if showsPage {
                Button { bridge.back() } label: { Label("السابق", systemImage: "chevron.backward") }
                    .disabled(!bridge.canGoBack)
                    .help("الصفحة السابقة (⌘[)")
                Button { bridge.forward() } label: { Label("التالي", systemImage: "chevron.forward") }
                    .disabled(!bridge.canGoForward)
                    .help("الصفحة التالية (⌘])")
            }
        }
        ToolbarItemGroup(placement: .primaryAction) {
            if model.canSearch, !bridge.inCheckout, bridge.failure == nil {
                Button { model.openSearch() } label: { Label("بحث سريع", systemImage: "magnifyingglass") }
                    .help("بحث سريع في مجال (⌘F)")
            }
            if showsPage {
                if bridge.failure == nil {
                    Button { bridge.reload() } label: { Label("إعادة تحميل الصفحة", systemImage: "arrow.clockwise") }
                        .help("إعادة تحميل الصفحة (⌘R)")
                }
                Menu {
                    Button { bridge.printPage() } label: { Label("طباعة…", systemImage: "printer") }
                    Button { bridge.openInBrowser() } label: { Label("فتح الصفحة في المتصفح", systemImage: "safari") }
                    Divider()
                    Button { bridge.zoom(by: 0.1) } label: { Label("تكبير الصفحة", systemImage: "plus.magnifyingglass") }
                    Button { bridge.zoom(by: -0.1) } label: { Label("تصغير الصفحة", systemImage: "minus.magnifyingglass") }
                    Button { bridge.resetZoom() } label: { Label("الحجم الفعلي", systemImage: "1.magnifyingglass") }
                } label: { Label("خيارات الصفحة", systemImage: "ellipsis.circle") }
                    .help("خيارات الصفحة")
            }
        }
    }
}

// MARK: - Sidebar

struct MacSidebar: View {
    @ObservedObject var model: ShellModel
    @ObservedObject var bridge: MacWebController
    let online: Bool
    @ObservedObject private var native = MajalNative.shared
    @Namespace private var pill
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var sections: [(title: String, items: [ShellNavItem])] {
        let byID = Dictionary(model.destinations.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return MacSidebarLogic.sections(model.destinations.map { (id: $0.id, group: $0.group) })
            .map { s in (s.title, s.ids.compactMap { byID[$0] }) }
    }

    private func index(of id: String) -> Int? { model.destinations.firstIndex { $0.id == id } }

    var body: some View {
        VStack(spacing: 0) {
            header
            ScrollView {
                VStack(alignment: .leading, spacing: 3) {
                    if model.destinations.isEmpty {
                        MacSidebarSkeleton()
                    } else {
                        ForEach(Array(sections.enumerated()), id: \.offset) { _, section in
                            if !section.title.isEmpty { sectionTitle(section.title) }
                            ForEach(section.items) { item in
                                MacSidebarRow(item: item, selected: model.detail == item.id,
                                              shortcut: index(of: item.id).flatMap(MacSidebarLogic.shortcut(at:)),
                                              native: native.hasNativeBar(for: item.id) || MajalScreen(rawValue: item.id).map { $0.isAvailable(role: native.role, accountType: native.accountType, signedIn: native.isSignedIn, demo: native.demo) } == true,
                                              pill: pill) { model.choose(item.id) }
                            }
                        }
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .animation(KitMotion.animation(KitMotion.spring, reduce: reduceMotion), value: model.detail)
            }
            .disabled(bridge.inCheckout)
            .opacity(bridge.inCheckout ? 0.45 : 1)
            footer
        }
        .background(MacSidebarBackdrop().ignoresSafeArea())
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 11) {
                Image(nsImage: NSApplication.shared.applicationIconImage)
                    .resizable().interpolation(.high).scaledToFit()
                    .frame(width: 40, height: 40)
                    .shadow(color: .black.opacity(0.25), radius: 6, y: 3)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(ShellBrand.name).font(.system(size: 19, weight: .bold, design: .rounded)).foregroundStyle(KitTheme.textPrimary)
                    Text("من الفكرة إلى منتج تجاري").font(.system(size: 11)).foregroundStyle(KitTheme.textSecondary).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            MacGoldRule()
        }
        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 4)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title)
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(KitTheme.accent.opacity(0.9))
            .padding(.horizontal, 10).padding(.top, 14).padding(.bottom, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }

    private var footer: some View {
        VStack(alignment: .leading, spacing: 10) {
            MacGoldRule()
            if bridge.inCheckout {
                Label("القائمة متوقفة حتى يكتمل الدفع أو تعود إلى مجال.", systemImage: "lock.fill")
                    .font(.system(size: 11)).foregroundStyle(KitTheme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            MacAccountCard(signedIn: native.isSignedIn, settled: native.settled, role: native.role, accountType: native.accountType,
                           selected: model.detail == ShellScript.accountID) { model.openAccount() }
                .disabled(bridge.inCheckout || model.destinations.isEmpty)
            HStack(spacing: 8) {
                Circle().fill(statusTint).frame(width: 7, height: 7)
                    .shadow(color: statusTint.opacity(0.7), radius: 3)
                    .accessibilityHidden(true)
                Text(statusText).font(.system(size: 11, weight: .medium)).foregroundStyle(KitTheme.textSecondary).lineLimit(1)
                Spacer(minLength: 4)
                MacThemeSwitch(model: model)
            }
        }
        .padding(.horizontal, 14).padding(.top, 6).padding(.bottom, 12)
    }

    private var statusTint: Color {
        if !online || bridge.failure != nil { return KitTheme.warning }
        return bridge.inCheckout ? KitTheme.info : KitTheme.success
    }
    private var statusText: String {
        if !online { return "غير متصل بالإنترنت" }
        if bridge.failure != nil { return "تعذّر الوصول إلى مجال" }
        if bridge.inCheckout { return "صفحة دفع آمنة" }
        return bridge.loading ? "جارٍ التحميل…" : "متصل"
    }
}

/// A hairline of the brand's gold that fades at both ends.
struct MacGoldRule: View {
    var body: some View {
        LinearGradient(colors: [KitTheme.accent.opacity(0), KitTheme.accent.opacity(0.55), KitTheme.accent.opacity(0)], startPoint: .leading, endPoint: .trailing)
            .frame(height: 1)
            .accessibilityHidden(true)
    }
}

/// The sidebar's ground: the page's ink (or cream), a wash of gold from the top, and the rings the
/// native screens draw behind a dish, very faint, rising from the bottom corner.
struct MacSidebarBackdrop: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        ZStack {
            LinearGradient(colors: scheme == .dark ? [ShellBrand.ink, ShellBrand.inkRaised] : [ShellBrand.cream, Color(kitHex: "#F1ECE0")],
                           startPoint: .top, endPoint: .bottom)
            RadialGradient(colors: [KitTheme.accent.opacity(scheme == .dark ? 0.20 : 0.14), .clear], center: .topTrailing, startRadius: 0, endRadius: 300)
            Canvas { context, size in
                let centre = CGPoint(x: 0, y: size.height)
                for i in 0..<6 {
                    let r = 70 + CGFloat(i) * 46
                    let ring = Path(ellipseIn: CGRect(x: centre.x - r, y: centre.y - r, width: r * 2, height: r * 2))
                    context.stroke(ring, with: .color(ShellBrand.gold.opacity((scheme == .dark ? 0.085 : 0.13) - Double(i) * 0.012)), lineWidth: 1)
                }
            }
            .allowsHitTesting(false)
        }
        .accessibilityHidden(true)
    }
}

struct MacSidebarRow: View {
    let item: ShellNavItem
    let selected: Bool
    let shortcut: Character?
    /// This section opens as a native screen for this account.
    let native: Bool
    let pill: Namespace.ID
    let action: () -> Void
    @State private var hovering = false
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: item.symbol)
                    .font(.system(size: 12.5, weight: .semibold))
                    .foregroundStyle(selected ? (scheme == .dark ? ShellBrand.ink : Color.white) : KitTheme.accent)
                    .frame(width: 26, height: 26)
                    .background(
                        RoundedRectangle(cornerRadius: 7, style: .continuous)
                            .fill(selected
                                  ? AnyShapeStyle(LinearGradient(colors: scheme == .dark ? [ShellBrand.gold, Color(kitHex: "#A8873F")] : [ShellBrand.goldDeep, Color(kitHex: "#6F541F")], startPoint: .top, endPoint: .bottom))
                                  : AnyShapeStyle(KitTheme.accent.opacity(hovering ? 0.18 : 0.11)))
                    )
                    .accessibilityHidden(true)
                Text(item.label)
                    .font(.system(size: 13, weight: selected ? .semibold : .regular))
                    .foregroundStyle(KitTheme.textPrimary.opacity(selected ? 1 : 0.88))
                    .lineLimit(1)
                Spacer(minLength: 6)
                if item.badge > 0 {
                    Text(item.badge > 99 ? "99+" : "\(item.badge)")
                        .font(.system(size: 10.5, weight: .bold).monospacedDigit())
                        .padding(.horizontal, 6).padding(.vertical, 1.5)
                        .foregroundStyle(scheme == .dark ? ShellBrand.ink : Color.white)
                        .background(Capsule().fill(KitTheme.accent))
                        .accessibilityLabel("\(item.badge) جديدة")
                } else if hovering, let shortcut {
                    Text("⌘\(String(shortcut))")
                        .font(.system(size: 10.5, weight: .medium, design: .rounded).monospacedDigit())
                        .foregroundStyle(KitTheme.textSecondary.opacity(0.8))
                        .environment(\.layoutDirection, .leftToRight)
                        .transition(.opacity)
                        .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 8).padding(.vertical, 5)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                if selected {
                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                        .fill(KitTheme.accent.opacity(scheme == .dark ? 0.16 : 0.13))
                        .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous).strokeBorder(KitTheme.accent.opacity(0.32), lineWidth: 0.6))
                        .overlay(alignment: .leading) {
                            Capsule().fill(KitTheme.accent).frame(width: 3, height: 16).padding(.leading, -1.5)
                        }
                        .matchedGeometryEffect(id: "pill", in: pill)
                } else if hovering {
                    RoundedRectangle(cornerRadius: 9, style: .continuous).fill(KitTheme.textPrimary.opacity(0.055))
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
        }
        .buttonStyle(KitPress())
        .onHover { h in withAnimation(reduceMotion ? nil : .easeOut(duration: 0.12)) { hovering = h } }
        .help(native ? "\(item.label) — شاشة أصلية" : item.label)
        .accessibilityLabel(item.label)
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
    }
}

/// Rows that stand in for the sections while the page has not listed them yet.
struct MacSidebarSkeleton: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var dim = false
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(0..<6, id: \.self) { i in
                HStack(spacing: 10) {
                    RoundedRectangle(cornerRadius: 7, style: .continuous).fill(KitTheme.accent.opacity(0.14)).frame(width: 26, height: 26)
                    RoundedRectangle(cornerRadius: 5, style: .continuous).fill(KitTheme.separator.opacity(0.8))
                        .frame(width: CGFloat([120, 92, 140, 104, 128, 84][i]), height: 11)
                }
            }
        }
        .padding(.horizontal, 8).padding(.top, 10)
        .opacity(dim ? 0.45 : 1)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) { dim = true }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("جارٍ تحميل الأقسام")
    }
}

/// Who is at the window, and the way into the page's account sheet (profile, security, sign out).
struct MacAccountCard: View {
    let signedIn: Bool
    let settled: Bool
    let role: String?
    let accountType: String?
    let selected: Bool
    let action: () -> Void
    @State private var hovering = false

    private var line: String {
        guard settled else { return "جارٍ التحقق من الجلسة…" }
        guard signedIn else { return "زائر · الدخول من أعلى الصفحة" }
        if MRole.isAdmin(role) { return role == "SUPER_ADMIN" ? "مركز القيادة" : "مركز العمليات" }
        if MRole.isHost(role) { return "حساب منشأة" }
        if MRoleHome.isCreator(role: role) { return "حساب مبدع" }
        if MRoleHome.isSupplier(accountType: accountType) { return "حساب مورد" }
        return "حساب مسجَّل"
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: signedIn ? "person.crop.circle.fill.badge.checkmark" : "person.crop.circle")
                    .symbolRenderingMode(.hierarchical)
                    .font(.system(size: 24, weight: .regular))
                    .foregroundStyle(KitTheme.accent)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    Text("الحساب والإعدادات").font(.system(size: 12.5, weight: .semibold)).foregroundStyle(KitTheme.textPrimary)
                    Text(line).font(.system(size: 10.5)).foregroundStyle(KitTheme.textSecondary).lineLimit(1)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.forward").font(.system(size: 10, weight: .semibold)).foregroundStyle(KitTheme.textSecondary.opacity(0.7))
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 10).padding(.vertical, 8)
            .background(
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                    .fill(KitTheme.surface.opacity(hovering || selected ? 0.95 : 0.6))
            )
            .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).strokeBorder(KitTheme.accent.opacity(selected ? 0.5 : hovering ? 0.32 : 0.16), lineWidth: 0.6))
            .contentShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
        }
        .buttonStyle(KitPress())
        .onHover { hovering = $0 }
        .help("الحساب والإعدادات كما في الموقع: الملف، الأمان، تسجيل الخروج")
        .accessibilityElement(children: .combine)
    }
}

/// تلقائي / نهاري / ليلي, one click away. The page applies and remembers it; the window follows.
struct MacThemeSwitch: View {
    @ObservedObject var model: ShellModel
    private let options: [(id: String, symbol: String, title: String)] = [
        ("auto", "circle.lefthalf.filled", "تلقائي"), ("light", "sun.max.fill", "نهاري"), ("dark", "moon.fill", "ليلي")
    ]
    var body: some View {
        HStack(spacing: 1) {
            ForEach(options, id: \.id) { o in
                Button { model.setTheme(o.id) } label: {
                    Image(systemName: o.symbol)
                        .font(.system(size: 10.5, weight: .semibold))
                        .foregroundStyle(model.themeChoice == o.id ? KitTheme.accent : KitTheme.textSecondary.opacity(0.75))
                        .frame(width: 24, height: 20)
                        .background(RoundedRectangle(cornerRadius: 6, style: .continuous).fill(model.themeChoice == o.id ? KitTheme.accent.opacity(0.16) : .clear))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("المظهر: \(o.title)")
                .accessibilityLabel("المظهر: \(o.title)")
                .accessibilityAddTraits(model.themeChoice == o.id ? .isSelected : [])
            }
        }
        .padding(2)
        .background(Capsule().fill(KitTheme.textPrimary.opacity(0.05)))
    }
}

// MARK: - Detail

struct MacDetail: View {
    @ObservedObject var model: ShellModel
    @ObservedObject var bridge: MacWebController
    let online: Bool
    @State private var confirmLeave = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 0) {
            if bridge.inCheckout { checkoutBar.transition(.move(edge: .top).combined(with: .opacity)) }
            ZStack {
                if let failure = bridge.failure {
                    MacUnreachable(message: failure, online: online, retry: { bridge.loadHome() }, openBrowser: { bridge.openInBrowser() })
                        .transition(.opacity)
                } else if bridge.inCheckout {
                    // Payment is the page's, and the gateway's: nothing native is laid over it.
                    WebSlot(placement: .split)
                } else {
                    MajalContent(model: model, id: model.detail ?? "", placement: .split, ignoredEdges: [])
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(KitTheme.background)
        .overlay(alignment: .top) { MacProgressLine(progress: bridge.progress, loading: bridge.loading && bridge.failure == nil) }
        .overlay(alignment: .bottom) {
            if let note = bridge.note {
                MacNoteView(note: note) { bridge.note = nil }
                    .padding(.bottom, 18)
                    .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                    .id(note.id)
            }
        }
        .animation(KitMotion.animation(KitMotion.spring, reduce: reduceMotion), value: bridge.note)
        .animation(KitMotion.animation(KitMotion.quick, reduce: reduceMotion), value: bridge.inCheckout)
        .animation(KitMotion.animation(KitMotion.appear, reduce: reduceMotion), value: bridge.failure)
        .navigationTitle(bridge.inCheckout ? "الدفع" : model.label(for: model.detail))
        .confirmationDialog("مغادرة صفحة الدفع؟", isPresented: $confirmLeave) {
            Button("العودة إلى مجال", role: .destructive) { bridge.leaveCheckout() }
            Button("متابعة الدفع", role: .cancel) {}
        } message: {
            Text("إن كنت قد أكملت الدفع فانتظر حتى تعيدك البوابة إلى مجال. المغادرة الآن لا تلغي عملية خُصمت.")
        }
    }

    private var checkoutBar: some View {
        HStack(spacing: 12) {
            Image(systemName: "lock.shield.fill").font(.system(size: 20)).foregroundStyle(KitTheme.accent)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text("دفع آمن عبر بوابة الدفع").font(.system(size: 12.5, weight: .semibold)).foregroundStyle(KitTheme.textPrimary)
                Text(bridge.host.isEmpty ? "…" : bridge.host)
                    .font(.system(size: 11, design: .monospaced)).foregroundStyle(KitTheme.textSecondary)
                    .lineLimit(1).truncationMode(.head)
                    .environment(\.layoutDirection, .leftToRight)
                    .textSelection(.enabled)
            }
            Spacer(minLength: 12)
            Text("تبقى كل خطوات الدفع والتحقق البنكي داخل هذه النافذة.")
                .font(.system(size: 11)).foregroundStyle(KitTheme.textSecondary).lineLimit(1)
                .layoutPriority(-1)
            Button("العودة إلى مجال") { confirmLeave = true }
                .controlSize(.small)
        }
        .padding(.horizontal, 16).padding(.vertical, 9)
        .background(.bar)
        .overlay(alignment: .bottom) { MacGoldRule() }
        .accessibilityElement(children: .contain)
    }
}

/// A thin gold line across the top while the page loads.
struct MacProgressLine: View {
    let progress: Double
    let loading: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        GeometryReader { g in
            Capsule()
                .fill(LinearGradient(colors: [KitTheme.accent.opacity(0.6), KitTheme.accent], startPoint: .leading, endPoint: .trailing))
                .frame(width: max(0, g.size.width * min(1, max(0.06, progress))), height: 2)
                .opacity(loading ? 1 : 0)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.25), value: progress)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.35), value: loading)
        }
        .frame(height: 2)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// The window has no page to show: say why, and offer the way back.
struct MacUnreachable: View {
    let message: String
    let online: Bool
    let retry: () -> Void
    let openBrowser: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pulse = false

    var body: some View {
        ZStack {
            KitBackdrop()
            MajalGlow().opacity(0.8)
            VStack(spacing: 18) {
                ZStack {
                    Circle().strokeBorder(KitTheme.accent.opacity(0.22), lineWidth: 1).frame(width: 104, height: 104)
                        .scaleEffect(pulse ? 1.16 : 1).opacity(pulse ? 0 : 1)
                    Circle().fill(KitTheme.accent.opacity(0.12)).frame(width: 84, height: 84)
                    Image(systemName: online ? "exclamationmark.icloud" : "wifi.slash")
                        .font(.system(size: 34, weight: .light)).foregroundStyle(KitTheme.accent)
                }
                .accessibilityHidden(true)
                VStack(spacing: 6) {
                    Text("تعذّر الوصول إلى مجال").font(.system(size: 22, weight: .bold, design: .rounded)).foregroundStyle(KitTheme.textPrimary)
                    Text(message).font(.system(size: 13.5)).foregroundStyle(KitTheme.textSecondary).multilineTextAlignment(.center)
                    Text(online ? "يمكنك إعادة المحاولة الآن." : "سنعيد المحاولة تلقائياً فور عودة الاتصال.")
                        .font(.system(size: 12)).foregroundStyle(KitTheme.textSecondary.opacity(0.85))
                }
                VStack(spacing: 10) {
                    MajalPrimaryButton(title: "إعادة المحاولة", symbol: "arrow.clockwise", action: retry)
                        .keyboardShortcut(.defaultAction)
                    MajalSecondaryButton(title: "فتح مجال في المتصفح", symbol: "safari", action: openBrowser)
                }
                .frame(width: 280)
            }
            .padding(36)
            .frame(maxWidth: 460)
            .kitCard(padding: 0)
            .padding(24)
        }
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeOut(duration: 2.2).repeatForever(autoreverses: false)) { pulse = true }
        }
    }
}

struct MacNoteView: View {
    let note: MacNote
    let dismiss: () -> Void
    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: note.tone == .done ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                .foregroundStyle(note.tone == .done ? KitTheme.success : KitTheme.warning)
                .accessibilityHidden(true)
            Text(note.text).font(.system(size: 12.5, weight: .medium)).foregroundStyle(KitTheme.textPrimary).lineLimit(2)
            if let file = note.file {
                Button("إظهار في Finder") { NSWorkspace.shared.activateFileViewerSelecting([file]); dismiss() }
                    .buttonStyle(.link).font(.system(size: 12.5, weight: .semibold))
            }
            Button(action: dismiss) { Image(systemName: "xmark").font(.system(size: 9, weight: .bold)) }
                .buttonStyle(.plain).foregroundStyle(KitTheme.textSecondary)
                .accessibilityLabel("إغلاق")
        }
        .padding(.horizontal, 14).padding(.vertical, 9)
        .background(.regularMaterial, in: Capsule())
        .overlay(Capsule().strokeBorder(KitTheme.separator, lineWidth: 0.6))
        .shadow(color: .black.opacity(0.18), radius: 14, y: 6)
        .task(id: note.id) {
            try? await Task.sleep(nanoseconds: 7_000_000_000)
            if !Task.isCancelled { dismiss() }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Launch

/// Holds the window until the page has drawn (one calm frame, no second logo animation).
struct MacCurtain: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var scheme
    @State private var turn = false
    var body: some View {
        ZStack {
            LinearGradient(colors: scheme == .dark ? [ShellBrand.ink, ShellBrand.inkRaised] : [ShellBrand.cream, Color(kitHex: "#F1ECE0")], startPoint: .top, endPoint: .bottom)
            MajalGlow()
            VStack(spacing: 22) {
                ZStack {
                    Circle().stroke(KitTheme.accent.opacity(0.16), lineWidth: 2).frame(width: 132, height: 132)
                    if reduceMotion {
                        Circle().trim(from: 0, to: 0.3).stroke(KitTheme.accent, style: StrokeStyle(lineWidth: 2, lineCap: .round)).frame(width: 132, height: 132)
                    } else {
                        Circle().trim(from: 0, to: 0.22)
                            .stroke(AngularGradient(colors: [KitTheme.accent.opacity(0), KitTheme.accent], center: .center, startAngle: .degrees(0), endAngle: .degrees(80)),
                                    style: StrokeStyle(lineWidth: 2, lineCap: .round))
                            .frame(width: 132, height: 132)
                            .rotationEffect(.degrees(turn ? 360 : 0))
                    }
                    Image(nsImage: NSApplication.shared.applicationIconImage)
                        .resizable().interpolation(.high).scaledToFit().frame(width: 92, height: 92)
                        .shadow(color: .black.opacity(0.3), radius: 16, y: 8)
                }
                VStack(spacing: 4) {
                    Text(ShellBrand.name).font(.system(size: 24, weight: .bold, design: .rounded)).foregroundStyle(KitTheme.textPrimary)
                    Text("جارٍ تجهيز مساحتك…").font(.system(size: 12.5)).foregroundStyle(KitTheme.textSecondary)
                }
            }
        }
        .ignoresSafeArea()
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.linear(duration: 1.4).repeatForever(autoreverses: false)) { turn = true }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("جارٍ تجهيز مجال")
    }
}

// MARK: - Pop-ups (a page the site opened in a new window)

struct MacPopupSheet: View {
    @ObservedObject var child: MacWebController
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: child.inCheckout ? "lock.shield.fill" : "lock.fill")
                    .foregroundStyle(KitTheme.accent).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    Text(child.inCheckout ? "دفع آمن عبر بوابة الدفع" : (child.title.isEmpty ? ShellBrand.name : child.title))
                        .font(.system(size: 12.5, weight: .semibold)).lineLimit(1)
                    Text(child.host.isEmpty ? "…" : child.host)
                        .font(.system(size: 11, design: .monospaced)).foregroundStyle(KitTheme.textSecondary)
                        .lineLimit(1).truncationMode(.head)
                        .environment(\.layoutDirection, .leftToRight)
                }
                Spacer()
                Button { child.printPage() } label: { Label("طباعة", systemImage: "printer") }
                    .controlSize(.small)
                if !child.inCheckout {
                    Button { child.openInBrowser() } label: { Label("فتح في المتصفح", systemImage: "safari") }
                        .controlSize(.small)
                }
                Button("إغلاق") { child.close() }
                    .keyboardShortcut(.cancelAction)
                    .controlSize(.small)
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .background(.bar)
            .overlay(alignment: .bottom) { MacGoldRule() }
            ZStack {
                MacWebViewHost(web: child.web)
                if let failure = child.failure {
                    KitEmptyView(symbol: "exclamationmark.icloud", title: failure, actionTitle: "إغلاق", action: { child.close() })
                        .background(KitTheme.background)
                }
            }
            .overlay(alignment: .top) { MacProgressLine(progress: child.progress, loading: child.loading) }
        }
        .frame(minWidth: 720, idealWidth: 880, minHeight: 540, idealHeight: 700)
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: false))
        .tint(KitTheme.accent)
    }
}
