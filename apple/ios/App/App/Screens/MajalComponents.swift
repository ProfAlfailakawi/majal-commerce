import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

// MARK: - A native screen laid over the web view that stays underneath it

/// What a native screen may ask of the shell.
@MainActor
final class MajalHostActions: ObservableObject {
    fileprivate var openPage: () -> Void = {}
    fileprivate var goTo: (String) -> Void = { _ in }
    /// Bring the page forward on this very section («افتح في الويب»).
    func showPage() { openPage() }
    /// Go to another destination of the dock (a tab, or «المزيد» for the rest).
    func go(_ id: String) { goTo(id) }
}

/// The web view is never taken out of the window (sign-in, payment, print, downloads and every web destination live in it).
/// The native screen is drawn above the very slot the page would have filled; an explicit «افتح في الويب» lifts the native
/// layer, and the page's own sections stay exactly as they were.
struct MajalHost<Content: View>: View {
    @ObservedObject var model: ShellModel
    let screen: MajalScreen
    let placement: ShellPlacement
    var stopsAtBottomBar = false
    var ignoredEdges: Edge.Set = [.top, .bottom]
    @ViewBuilder var native: () -> Content

    @ObservedObject private var data = MajalNative.shared
    @StateObject private var actions = MajalHostActions()
    @State private var forcedWeb = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            WebSlot(placement: placement, stopsAtBottomBar: stopsAtBottomBar)
                .ignoresSafeArea(edges: ignoredEdges)
                .accessibilityHidden(!forcedWeb)
                .allowsHitTesting(forcedWeb)
            if !forcedWeb {
                native()
                    .environmentObject(actions)
                    .environment(\.layoutDirection, .rightToLeft)
                    .environment(\.locale, KitConfig.locale(english: false))
                    .background(KitBackdrop().ignoresSafeArea())
                    .kitPageEnter()
                    .transition(.opacity)
            }
        }
        .overlay(alignment: .bottomLeading) {
            if forcedWeb {
                Button { backToNative() } label: {
                    Label("الشاشة الأصلية", systemImage: "rectangle.on.rectangle.angled")
                        .font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 16).padding(.vertical, 10)
                        .background(.regularMaterial, in: Capsule())
                        .overlay(Capsule().strokeBorder(KitTheme.separator, lineWidth: 0.5))
                }
                .buttonStyle(KitPress())
                .foregroundStyle(KitTheme.accent)
                .padding(14)
                .transition(.scale.combined(with: .opacity))
            }
        }
        .onAppear {
            actions.openPage = {
                withAnimation(KitMotion.animation(KitMotion.quick, reduce: reduceMotion)) { forcedWeb = true }
            }
            actions.goTo = { id in
                KitHaptics.select()
                model.open(id)
            }
        }
        // The person moved to another destination: coming back finds the native screen again.
        .onChange(of: model.active) { _ in
            if forcedWeb, placement != .stack, model.active != screen.root { backToNativeState() }
        }
        .onChange(of: forcedWeb) { forced in
            if forced { data.webForced.insert(screen.root) } else { data.webForced.remove(screen.root) }
        }
        // The page stands in for the native screen: the split view's own bar is hidden there, as for any web destination.
        .modifier(HideSplitBar(hidden: placement == .split && forcedWeb))
    }

    private func backToNative() {
        KitHaptics.select()
        backToNativeState()
    }

    private func backToNativeState() {
        withAnimation(KitMotion.animation(KitMotion.quick, reduce: reduceMotion)) { forcedWeb = false }
    }
}

struct HideSplitBar: ViewModifier {
    let hidden: Bool
    func body(content: Content) -> some View {
        #if os(iOS)
        if hidden { content.toolbar(.hidden, for: .navigationBar) } else { content }
        #else
        // A Mac window keeps its toolbar over a web section: it carries back, reload and search.
        content
        #endif
    }
}

/// Copies a line of text (a phone number, a ready reply) to the clipboard of whichever system this is.
enum MajalClipboard {
    static func copy(_ text: String) {
        #if canImport(UIKit)
        UIPasteboard.general.string = text
        #elseif canImport(AppKit)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #endif
    }
}

/// What a destination shows: the native screen when it has one for this person, else the page as before.
struct MajalContent: View {
    @ObservedObject var model: ShellModel
    let id: String
    let placement: ShellPlacement
    var stopsAtBottomBar = false
    var ignoredEdges: Edge.Set = [.top, .bottom]
    @ObservedObject private var data = MajalNative.shared

    var body: some View {
        if let screen = MajalScreen(rawValue: id), screen.isAvailable(role: data.role, accountType: data.accountType, signedIn: data.isSignedIn, demo: data.demo) {
            MajalHost(model: model, screen: screen, placement: placement, stopsAtBottomBar: stopsAtBottomBar, ignoredEdges: ignoredEdges) {
                MajalScreens.view(screen)
            }
        } else {
            WebSlot(placement: placement, stopsAtBottomBar: stopsAtBottomBar)
                .ignoresSafeArea(edges: ignoredEdges)
                // A destination that stays web has no navigation bar of its own in the split view (the sidebar button is the shell's).
                .modifier(HideSplitBar(hidden: placement == .split))
        }
    }
}

@MainActor
enum MajalScreens {
    @ViewBuilder
    static func view(_ screen: MajalScreen) -> some View {
        switch screen {
        case .market: MajalMarketScreen()
        case .warRoom: MajalWarRoomScreen()
        case .approvals: MajalApprovalsScreen()
        case .creatorHome: MajalCreatorHomeScreen()
        case .supplierHome: MajalSupplierHomeScreen()
        }
    }
}

// MARK: - Navigation: own stack, or the parent's («المزيد» already pushes the screen inside its own stack)

private struct MajalEmbeddedKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    var majalEmbedded: Bool {
        get { self[MajalEmbeddedKey.self] }
        set { self[MajalEmbeddedKey.self] = newValue }
    }
}

struct MajalStack<Content: View>: View {
    @Environment(\.majalEmbedded) private var embedded
    @ViewBuilder var content: () -> Content
    var body: some View {
        if embedded { content() } else { NavigationStack { content() } }
    }
}

// MARK: - Small building blocks

/// The reading width on a wide screen (iPad, Mac, Duo open): content never stretches edge to edge.
struct MajalReadable: ViewModifier {
    var maxWidth: CGFloat = 900
    func body(content: Content) -> some View {
        content.frame(maxWidth: maxWidth).frame(maxWidth: .infinity)
    }
}
extension View { func majalReadable(_ width: CGFloat = 900) -> some View { modifier(MajalReadable(maxWidth: width)) } }

/// A native screen's bar items: refresh (⌘R on a keyboard) and «open on the web», search, then the notification bell.
struct MajalMenu: ToolbarContent {
    var refresh: (() -> Void)?
    var openWeb: (() -> Void)?
    var showNotifications: () -> Void
    @ObservedObject private var native = MajalNative.shared
    var body: some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if refresh != nil || openWeb != nil {
                Menu {
                    if let refresh {
                        Button { refresh() } label: { Label("تحديث", systemImage: "arrow.clockwise") }
                            .keyboardShortcut("r", modifiers: .command)
                    }
                    if let openWeb { Button { openWeb() } label: { Label("افتح هذه الشاشة في الويب", systemImage: "safari") } }
                } label: { Image(systemName: "ellipsis.circle") }
                    .accessibilityLabel("المزيد من الخيارات")
            }
            // As in الجدول: options, search, then the bell.
        }
#if canImport(UIKit) // Duo rail: the shell that defines these buttons is iPhone/iPad only
        ShellRailSpacer()
        ToolbarItemGroup(placement: .primaryAction) {
            ShellRailButtons(bell: false)
            Button(action: showNotifications) {
                Image(systemName: native.unread > 0 ? "bell.badge.fill" : "bell")
                    .symbolRenderingMode(native.unread > 0 ? .multicolor : .monochrome)
            }
            .accessibilityLabel(native.unread > 0 ? "الإشعارات، \(native.unread) غير مقروءة" : "الإشعارات")
        }
#endif
    }
}

/// A failed action, inline; the screen stays as it was.
struct MajalBanner: View {
    let message: String
    var tone: Color = KitTheme.danger
    var symbol = "exclamationmark.circle.fill"
    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: symbol)
            Text(message).font(.footnote).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .foregroundStyle(tone)
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tone.opacity(0.12), in: RoundedRectangle(cornerRadius: KitTheme.Radius.s, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.s, style: .continuous).strokeBorder(tone.opacity(0.25), lineWidth: 0.5))
        .accessibilityElement(children: .combine)
    }
}

/// The page's gold button: gold with ink text in the dark theme, deep gold with white text in the light one.
struct MajalPrimaryButton: View {
    let title: String
    var symbol: String?
    var busy = false
    var disabled = false
    var tone: Color?
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var sheen = false

    private var fill: Color { tone ?? (scheme == .dark ? KitTheme.accent : KitTheme.brand) }
    private var ink: Color { scheme == .dark ? Color(kitHex: "#0B1220") : .white }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if busy { ProgressView().tint(ink) }
                else if let symbol { Image(systemName: symbol) }
                Text(title).fixedSize(horizontal: false, vertical: true)
            }
            .font(.body.weight(.bold))
            .foregroundStyle(ink)
            .frame(maxWidth: .infinity, minHeight: 48)
            .padding(.horizontal, 16)
            .background(
                ZStack {
                    RoundedRectangle(cornerRadius: KitTheme.Radius.s + 4, style: .continuous)
                        .fill(LinearGradient(colors: [fill.opacity(disabled ? 0.4 : 1), fill.opacity(disabled ? 0.34 : 0.86)], startPoint: .top, endPoint: .bottom))
                    // One quiet sweep of light when the button first appears (none under Reduce Motion).
                    if !reduceMotion && !disabled {
                        GeometryReader { g in
                            LinearGradient(colors: [.clear, .white.opacity(0.28), .clear], startPoint: .leading, endPoint: .trailing)
                                .frame(width: g.size.width * 0.35)
                                .offset(x: sheen ? g.size.width * 1.2 : -g.size.width * 0.5)
                        }
                        .clipShape(RoundedRectangle(cornerRadius: KitTheme.Radius.s + 4, style: .continuous))
                        .allowsHitTesting(false)
                    }
                }
            )
            .shadow(color: fill.opacity(disabled ? 0 : 0.28), radius: 10, y: 4)
        }
        .buttonStyle(KitPress())
        .disabled(disabled || busy)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 1.1).delay(0.5)) { sheen = true }
        }
    }
}

/// The secondary button: outlined.
struct MajalSecondaryButton: View {
    let title: String
    var symbol: String?
    var busy = false
    var disabled = false
    var tone: Color = KitTheme.accent
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if busy { ProgressView() } else if let symbol { Image(systemName: symbol) }
                Text(title).fixedSize(horizontal: false, vertical: true)
            }
            .font(.body.weight(.semibold))
            .foregroundStyle(tone)
            .frame(maxWidth: .infinity, minHeight: 48)
            .padding(.horizontal, 16)
            .background(tone.opacity(0.06), in: RoundedRectangle(cornerRadius: KitTheme.Radius.s + 4, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.s + 4, style: .continuous).strokeBorder(tone.opacity(disabled ? 0.3 : 0.55), lineWidth: 1))
        }
        .buttonStyle(KitPress())
        .disabled(disabled || busy)
    }
}

/// A section's heading with its count, the page's `SectionTitle`.
struct MajalSectionTitle: View {
    let title: String
    var meta: String?
    var symbol: String?
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                icon
                Text(title).font(KitTheme.headline()).lineLimit(1)
                Spacer(minLength: 8)
                metaText
            }
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) { icon; Text(title).font(KitTheme.headline()).fixedSize(horizontal: false, vertical: true) }
                metaText
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
    @ViewBuilder private var icon: some View {
        if let symbol { Image(systemName: symbol).foregroundStyle(KitTheme.accent).accessibilityHidden(true) }
    }
    @ViewBuilder private var metaText: some View {
        if let meta { Text(meta).font(.subheadline.monospacedDigit()).foregroundStyle(KitTheme.textSecondary) }
    }
}

/// One number with its words: a tile. The number rolls to its new value (still, under Reduce Motion).
/// Built to sit three across on a phone: the icon and the number on one line, the words under them (up to three lines).
struct MajalStat: View {
    let value: String
    let label: String
    var symbol: String
    var tint: Color = KitTheme.accent
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: symbol).font(.footnote.weight(.bold)).foregroundStyle(tint)
                    .frame(width: 26, height: 26)
                    .background(Circle().fill(tint.opacity(0.16)))
                    .accessibilityHidden(true)
                Text(value).font(KitTheme.number(.title2)).foregroundStyle(KitTheme.textPrimary).minimumScaleFactor(0.6).lineLimit(1)
                    .contentTransition(.numericText())
                    .animation(KitMotion.animation(KitMotion.spring, reduce: reduceMotion), value: value)
            }
            Text(label).font(.caption.weight(.semibold)).foregroundStyle(KitTheme.textSecondary).lineLimit(3).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .kitCard(padding: KitTheme.Space.m)
        .accessibilityElement(children: .combine)
    }
}

/// The tiles of a header: side by side at the usual text sizes, one under the other only at the accessibility sizes.
/// (A `ViewThatFits` row measures each tile's label on one line, so it would always stack on a phone.)
struct MajalStatsRow<Content: View>: View {
    var spacing: CGFloat = KitTheme.Space.m
    @ViewBuilder var content: () -> Content
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: spacing) { content() }
        } else {
            HStack(alignment: .top, spacing: spacing) { content() }.fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// A rolling integer: the digits roll when the number changes (Latin digits always).
struct MajalCounter: View {
    let value: Int
    var font: Font = KitTheme.number(.title2)
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        Text(MMoney.count(value)).font(font)
            .contentTransition(.numericText())
            .animation(KitMotion.animation(KitMotion.spring, reduce: reduceMotion), value: value)
    }
}

/// A stable ring: how full something is, drawn in from empty when it first appears.
struct MajalGauge: View {
    let fill: Double
    var tint: Color
    var lineWidth: CGFloat = 7
    var label: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false
    var body: some View {
        ZStack {
            Circle().stroke(KitTheme.separator.opacity(0.8), lineWidth: lineWidth)
            Circle()
                .trim(from: 0, to: shown || reduceMotion ? fill : 0)
                .stroke(tint, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                .rotationEffect(.degrees(-90))
                        if let label {
                Text(label).font(.caption.weight(.bold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary).minimumScaleFactor(0.6)
            }
        }
        .onAppear {
            guard !shown else { return }
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.9).delay(0.1)) { shown = true }
        }
        .onChange(of: fill) { _ in shown = true }
        .animation(KitMotion.animation(KitMotion.spring, reduce: reduceMotion), value: fill)
        .accessibilityHidden(true)
    }
}

/// A thin bar that fills in from the start when it first appears.
struct MajalBar: View {
    let fill: Double
    var tint: Color
    var height: CGFloat = 8
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(KitTheme.separator.opacity(0.7))
                Capsule()
                    .fill(LinearGradient(colors: [tint, tint.opacity(0.7)], startPoint: .leading, endPoint: .trailing))
                    .frame(width: max(height, g.size.width * (shown || reduceMotion ? min(1, max(0, fill)) : 0)))
                    .opacity(fill <= 0 ? 0 : 1)
            }
        }
        .frame(height: height)
        .onAppear { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.8).delay(0.15)) { shown = true } }
        .accessibilityHidden(true)
    }
}

/// Two soft blobs of the brand's gold behind a hero, breathing slowly. Still under Reduce Motion.
struct MajalGlow: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var scheme
    @State private var breathe = false
    var body: some View {
        ZStack {
            Circle().fill(RadialGradient(colors: [KitTheme.accent.opacity(scheme == .dark ? 0.30 : 0.20), .clear], center: .center, startRadius: 0, endRadius: 150))
                .frame(width: 300, height: 300)
                .offset(x: breathe ? 90 : 60, y: breathe ? -30 : -10)
            Circle().fill(RadialGradient(colors: [KitTheme.info.opacity(scheme == .dark ? 0.16 : 0.10), .clear], center: .center, startRadius: 0, endRadius: 130))
                .frame(width: 260, height: 260)
                .offset(x: breathe ? -100 : -70, y: breathe ? 50 : 30)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 7).repeatForever(autoreverses: true)) { breathe = true }
        }
    }
}

// MARK: - The house art of a dish (the page draws SVG illustrations; the native screen draws the same idea: kind + a stable variant)

struct MajalDishArt: View {
    let name: String
    let category: String
    var cornerRadius: CGFloat = KitTheme.Radius.m
    @Environment(\.colorScheme) private var scheme

    private var palette: (Color, Color) {
        // The site's own hues: gold, steel blue, emerald, rose.
        switch MDishArt.variant(of: name) {
        case 0: return (Color(kitHex: "#C7A55B"), Color(kitHex: "#7D612B"))
        case 1: return (Color(kitHex: "#4B6AA3"), Color(kitHex: "#1D2B44"))
        case 2: return (Color(kitHex: "#34A88A"), Color(kitHex: "#0F4A3F"))
        default: return (Color(kitHex: "#D86F7E"), Color(kitHex: "#6B2535"))
        }
    }

    var body: some View {
        let (a, b) = palette
        let symbol = MDishArt.symbol(name: name, category: category)
        GeometryReader { g in
            ZStack {
                LinearGradient(colors: [a.opacity(scheme == .dark ? 0.85 : 0.95), b], startPoint: .topLeading, endPoint: .bottomTrailing)
                // Rings, like steam over a plate.
                ForEach(0..<3, id: \.self) { i in
                    Circle().strokeBorder(.white.opacity(0.10 - Double(i) * 0.025), lineWidth: 1.5)
                        .frame(width: g.size.height * (0.9 + CGFloat(i) * 0.55))
                        .offset(x: g.size.width * 0.28, y: g.size.height * 0.1)
                }
                RadialGradient(colors: [.white.opacity(0.28), .clear], center: .topLeading, startRadius: 0, endRadius: g.size.width * 0.7)
                Image(systemName: symbol)
                    .font(.system(size: min(g.size.height * 0.36, 90), weight: .light))
                    .offset(y: -g.size.height * 0.14)
                    .foregroundStyle(.white.opacity(0.92))
                    .shadow(color: .black.opacity(0.25), radius: 8, y: 4)
                LinearGradient(colors: [.clear, .black.opacity(0.45)], startPoint: .center, endPoint: .bottom)
            }
            .frame(width: g.size.width, height: g.size.height)
            .clipped()
        }
        .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        .accessibilityHidden(true)
    }
}

// MARK: - Notifications (the bell): GET /api/v1/notifications, POST /:id/read, POST /read-all

@MainActor
final class MajalNotificationsModel: ObservableObject {
    let resource = KitResource<MNotificationPage>()
    @Published var busy = false
    @Published var error: String?
    private var native: MajalNative { MajalNative.shared }

    func load(force: Bool = false) async {
        guard native.isSignedIn else { return }
        await resource.load(key: "notifications", store: native.store, force: force) { [native] in
            try await native.api.get("/api/v1/notifications", query: ["limit": "50"])
        }
        if let page = resource.value { native.unread = page.unreadCount }
    }

    private var reading: Set<String> = []
    func markRead(_ id: String) async {
        guard !reading.contains(id) else { return }
        reading.insert(id)
        defer { reading.remove(id) }
        guard var page = resource.value, let i = page.items.firstIndex(where: { $0.id == id }), page.items[i].unread else { return }
        page.items[i].unread = false
        page.unreadCount = max(0, page.unreadCount - 1)
        resource.replace(page); native.unread = page.unreadCount
        do { try await native.api.sendIgnoringBody("POST", "/api/v1/notifications/\(id)/read") }
        catch { await load(force: true) }
    }

    func markAll() async {
        guard !busy else { return }
        busy = true; error = nil
        defer { busy = false }
        do {
            try await native.api.sendIgnoringBody("POST", "/api/v1/notifications/read-all")
            KitHaptics.success()
            await load(force: true)
        } catch let e as KitError { error = e.message }
        catch { self.error = KitError.server(0, nil).message }
    }
}

struct MajalNotificationsSheet: View {
    var open: (String) -> Void
    @StateObject private var model = MajalNotificationsModel()
    @Environment(\.dismiss) private var dismiss

    private func tint(_ p: String) -> Color {
        switch p { case "URGENT": return KitTheme.danger; case "NOW": return KitTheme.warning; case "SOON": return KitTheme.info; default: return KitTheme.textSecondary }
    }

    var body: some View {
        NavigationStack {
            KitResourceView(resource: model.resource, skeletonRows: 4, retry: { Task { await model.load(force: true) } }) { page in
                if page.items.isEmpty {
                    KitEmptyView(symbol: "bell.slash", title: "لا إشعارات الآن", message: "تظهر هنا تنبيهات حسابك فور وصولها.")
                } else {
                    List {
                        if let e = model.error { MajalBanner(message: e).listRowBackground(Color.clear) }
                        ForEach(page.items) { item in
                            Button {
                                Task { await model.markRead(item.id) }
                                if let s = item.actionSurface, !s.isEmpty { dismiss(); open(s) }
                            } label: {
                                HStack(alignment: .top, spacing: 10) {
                                    Circle().fill(item.unread ? KitTheme.accent : .clear).frame(width: 9, height: 9).padding(.top, 6)
                                    VStack(alignment: .leading, spacing: 4) {
                                        HStack(spacing: 6) {
                                            KitChip(text: item.priorityLabel, tint: tint(item.priority))
                                            if item.occurrenceCount > 1 { KitChip(text: "×\(item.occurrenceCount)", tint: KitTheme.textSecondary) }
                                        }
                                        Text(item.title).font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary).multilineTextAlignment(.leading)
                                        if !item.body.isEmpty { Text(item.body).font(.footnote).foregroundStyle(KitTheme.textSecondary).multilineTextAlignment(.leading) }
                                        HStack {
                                            if let when = MDates.relative(item.lastOccurredAt) { Text(when).font(.caption).foregroundStyle(KitTheme.textSecondary) }
                                            if let label = item.actionLabel, !label.isEmpty { Spacer(); Text(label).font(.caption.weight(.semibold)).foregroundStyle(KitTheme.accent) }
                                        }
                                    }
                                }
                                .padding(.vertical, 4)
                            }
                            .buttonStyle(.plain)
                            .listRowBackground(KitTheme.surface)
                            .accessibilityElement(children: .combine)
                        }
                    }
                    .scrollContentBackground(.hidden)
                    .refreshable { await model.load(force: true) }
                }
            }
            .background(KitBackdrop().ignoresSafeArea())
            .navigationTitle("الإشعارات")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("إغلاق") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    if (model.resource.value?.unreadCount ?? 0) > 0 {
                        Button("تعليم الكل كمقروء") { Task { await model.markAll() } }.disabled(model.busy)
                    }
                }
            }
        }
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: false))
        .task { await model.load(force: true) }
    }
}

/// Every native screen keeps the bell's count fresh while it is on screen.
@MainActor
func majalRefreshUnread() async {
    guard MajalNative.shared.isSignedIn else { return }
    if let page: MNotificationPage = try? await MajalNative.shared.api.get("/api/v1/notifications", query: ["limit": "1"], retries: 0) {
        MajalNative.shared.unread = page.unreadCount
    }
}


/// A row that stacks when the text size is large: side by side while it fits, one under the other when it does not.
struct MajalRow<Content: View>: View {
    var spacing: CGFloat = 8
    var alignment: VerticalAlignment = .center
    @ViewBuilder var content: () -> Content
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: alignment, spacing: spacing) { content() }
            VStack(alignment: .leading, spacing: spacing) { content() }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}


/// يجمع اسم المبدع واسم المنشأة بترتيب مستقر داخل نص عربي: العزل الثنائي (RLI/PDI) يمنع اختلاط أرقام الاسم بالفاصل.
enum MajalText {
    static func byline(_ creator: String, _ host: String) -> String {
        let parts = [creator, host].filter { !$0.isEmpty }.map { "\u{2067}\($0)\u{2069}" }
        return "\u{200F}" + parts.joined(separator: " × ")
    }
}
