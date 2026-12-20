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
    /// This tab page's identity as the owner of the page's rail mark (ShellRailMarkOwner).
    @State private var railOwner = UUID().uuidString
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
            webPage
        }
    }

    #if canImport(UIKit)
    @State private var showNotifications = false
    #endif

    /// The page. On an iPhone tab it also carries the side bar's top capsule (search, then the bell): on
    /// iPhone Duo closed the system lifts that toolbar group above the side tabs, as it did for the native
    /// screens, so going web-first keeps the rail. Elsewhere the navigation bar stays hidden: one header only.
    @ViewBuilder private var webPage: some View {
        #if canImport(UIKit)
        if placement == .tabs && model.customRail {
            // iPhone Duo open: the app's own rail (DuoRailShell) carries search, bell and refresh. The page runs
            // under the top safe area, with no navigation bar of its own, and keeps the web's rail hook on.
            let mark = railMark
            plainPage
                .task(id: mark) { model.showRail(railOwner, mark: mark) }
                .onDisappear { model.hideRail(railOwner) }
        } else if placement == .tabs {
            let railUp = ShellTabRail.showsBar(tabsOnSide: model.tabsOnSide, drawn: ShellRailButtons.drawnCount(bell: false, extra: data.isSignedIn || data.settled ? 1 : 0))
            NavigationStack {
                // While the rail bar is up the page starts below it (a clear bar still takes taps across its frame).
                WebSlot(placement: placement, stopsAtBottomBar: stopsAtBottomBar)
                    .ignoresSafeArea(edges: railUp ? ignoredEdges.subtracting(.top) : ignoredEdges)
                    .toolbar {
                        ToolbarItemGroup(placement: .primaryAction) {
                            ShellRailButtons(bell: false)
                            // The bell is for an account's own notifications: a visitor has none.
                            if data.isSignedIn {
                                Button { KitHaptics.select(); showNotifications = true } label: {
                                    Image(systemName: data.unread > 0 ? "bell.badge.fill" : "bell")
                                        .symbolRenderingMode(data.unread > 0 ? .multicolor : .monochrome)
                                }
                                .accessibilityLabel(data.unread > 0 ? "الإشعارات، \(data.unread) غير مقروءة" : "الإشعارات")
                            } else if data.settled {
                                // A visitor's second action: sign in (the page's header is hidden in the app).
                                Button { KitHaptics.select(); model.openAccount() } label: { Image(systemName: "person.crop.circle") }
                                    .accessibilityLabel("دخول")
                            }
                        }
                    }
                    .toolbar(railUp ? .visible : .hidden, for: .navigationBar)
                    .toolbarBackground(.hidden, for: .navigationBar)
                    .task(id: ShellRailButtons.railMark(bell: false, ownBell: data.isSignedIn)) {
                        model.showRail(railOwner, mark: ShellRailButtons.railMark(bell: false, ownBell: data.isSignedIn))
                    }
                    .onDisappear { model.hideRail(railOwner) }
                    .sheet(isPresented: $showNotifications) {
                        MajalNotificationsSheet(open: { id in
                            let shell = ShellModel.shared
                            if let ok = MajalLink.allowed(id, among: shell.destinations.map(\.id)) { shell.open(ok) }
                        })
                    }
            }
        } else {
            plainPage
        }
        #else
        plainPage
        #endif
    }

    /// What the Duo-open rail draws for the page: search when the page offers it, the bell for an account.
    private var railMark: String {
        [model.canSearch ? "search" : nil, data.isSignedIn ? "bell" : nil].compactMap { $0 }.joined(separator: " ")
    }

    private var plainPage: some View {
        WebSlot(placement: placement, stopsAtBottomBar: stopsAtBottomBar)
            .ignoresSafeArea(edges: ignoredEdges)
            // A destination that stays web has no navigation bar of its own in the split view (the sidebar button is the shell's).
            .modifier(HideSplitBar(hidden: placement == .split))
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
    #if canImport(UIKit)
    /// Duo open draws the rail: its commands (refresh, search, bell) replace this bar's, one copy per screen.
    @ObservedObject private var shell = ShellModel.shared
    private var onRail: Bool { shell.customRail }
    #else
    private var onRail: Bool { false }
    #endif
    var body: some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if refresh != nil && !onRail {
                Menu {
                    if let refresh {
                        Button { refresh() } label: { Label("تحديث", systemImage: "arrow.clockwise") }
                            .keyboardShortcut("r", modifiers: .command)
                    }
                } label: { Image(systemName: "ellipsis.circle") }
                    .accessibilityLabel("المزيد من الخيارات")
            }
            // As in الجدول: options, search, then the bell.
        }
#if canImport(UIKit) // Duo rail: the shell that defines these buttons is iPhone/iPad only
        ShellRailSpacer()
        ToolbarItemGroup(placement: .primaryAction) {
            if !onRail {
                ShellRailButtons(bell: false)
                Button(action: showNotifications) {
                    Image(systemName: native.unread > 0 ? "bell.badge.fill" : "bell")
                        .symbolRenderingMode(native.unread > 0 ? .multicolor : .monochrome)
                }
                .accessibilityLabel(native.unread > 0 ? "الإشعارات، \(native.unread) غير مقروءة" : "الإشعارات")
            }
        }
#endif
    }
}

#if canImport(UIKit)
/// A native screen offers its refresh to the Duo-open rail while it is on screen (its own bar hides it there).
struct MajalRailRefresh: ViewModifier {
    let action: () -> Void
    @State private var token = UUID().uuidString
    func body(content: Content) -> some View {
        content
            .onAppear { ShellModel.shared.setRailRefresh(token, action) }
            .onDisappear { ShellModel.shared.clearRailRefresh(token) }
    }
}
extension View { func majalRailRefresh(_ action: @escaping () -> Void) -> some View { modifier(MajalRailRefresh(action: action)) } }
#else
extension View { func majalRailRefresh(_ action: @escaping () -> Void) -> some View { self } }
#endif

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

// MARK: - The house art of a dish (ProductArt.tsx, drawn natively: the same gate arch, dotted ground, Sadu band and line drawing)

/// The page shows MAJAL's own illustration for every product (src/components/common/ProductArt.tsx): a cream (light) or ink (dark)
/// ground, the brand's gate arch, and a fine gold drawing of what the product is. This is that drawing, path for path, on a Canvas:
/// the family comes from the name and category, and the same stable variant shifts the texture and ornament.
struct MajalDishArt: View {
    let name: String
    let category: String
    var cornerRadius: CGFloat = KitTheme.Radius.m
    /// The warm scrim under a title laid over the art (`.majal-art-scrim`).
    var scrim = true
    @Environment(\.colorScheme) private var scheme

    private struct Palette {
        let ground, dot, glow, ring, window, windowEdge, line, fill, soft, band: Color
    }

    private var palette: Palette {
        func rgb(_ r: Double, _ g: Double, _ b: Double, _ a: Double = 1) -> Color { Color(.sRGB, red: r / 255, green: g / 255, blue: b / 255, opacity: a) }
        if scheme == .dark {
            return Palette(ground: Color(kitHex: "#111B2E"), dot: rgb(232, 200, 128, 0.12), glow: rgb(199, 165, 91, 0.22), ring: rgb(232, 200, 128, 0.35),
                           window: Color(kitHex: "#18243A"), windowEdge: rgb(232, 200, 128, 0.35), line: Color(kitHex: "#E8C880"),
                           fill: Color(kitHex: "#C7A55B"), soft: rgb(199, 165, 91, 0.18), band: rgb(232, 200, 128, 0.4))
        }
        return Palette(ground: Color(kitHex: "#F6EFDF"), dot: rgb(138, 100, 32, 0.16), glow: Color(kitHex: "#FFF9EC"), ring: rgb(183, 131, 44, 0.45),
                       window: Color(kitHex: "#FFFAF0"), windowEdge: Color(kitHex: "#DCC28A"), line: Color(kitHex: "#8A6420"),
                       fill: Color(kitHex: "#C7A55B"), soft: rgb(232, 200, 128, 0.42), band: rgb(183, 131, 44, 0.5))
    }

    var body: some View {
        let pal = palette
        let family = MDishArt.family(name: name, category: category)
        let v = MDishArt.artVariant(name: name, category: category)
        Canvas { ctx, size in
            // viewBox 0 0 480 270, preserveAspectRatio xMidYMid slice.
            let k = max(size.width / 480, size.height / 270)
            ctx.translateBy(x: (size.width - 480 * k) / 2, y: (size.height - 270 * k) / 2)
            ctx.scaleBy(x: k, y: k)
            let frame = CGRect(x: 0, y: 0, width: 480, height: 270)
            ctx.fill(Path(frame), with: .color(pal.ground))
            // The dotted ground, turned by the variant.
            var dots = ctx
            dots.clip(to: Path(frame))
            dots.translateBy(x: 240, y: 135)
            dots.rotate(by: .degrees(Double(v) * 15))
            var dotPath = Path()
            for x in stride(from: -360.0, through: 360.0, by: 24) {
                for y in stride(from: -360.0, through: 360.0, by: 24) {
                    dotPath.addEllipse(in: CGRect(x: x + 12 - 1.1, y: y + 12 - 1.1, width: 2.2, height: 2.2))
                }
            }
            dots.fill(dotPath, with: .color(pal.dot))
            ctx.fill(Path(frame), with: .radialGradient(Gradient(colors: [pal.glow, pal.glow.opacity(0)]),
                                                        center: CGPoint(x: 240, y: 102.6), startRadius: 0, endRadius: 288))
            // The gate: an outer ring arch and the inner window the product stands in.
            ctx.stroke(Self.gate(left: 154, right: 326, top: 122, closed: false), with: .color(pal.ring), lineWidth: 1.5)
            let window = Self.gate(left: 166, right: 314, top: 124, closed: true)
            ctx.fill(window, with: .color(pal.window))
            ctx.stroke(window, with: .color(pal.windowEdge), lineWidth: 1.5)
            ctx.stroke(MajalSVGPath.parse("M120 238 H360"), with: .color(pal.windowEdge), lineWidth: 1.5)
            // A Sadu-like chevron band on the ground line, shifted per product.
            var band = ""
            for i in 0..<10 { band += "M\(100 + i * 30 + (v % 3) * 8) 252 l8 -6 l8 6 " }
            ctx.stroke(MajalSVGPath.parse(band), with: .color(pal.band), style: StrokeStyle(lineWidth: 1.5, lineJoin: .round))
            for part in Self.glyph(family, v) {
                var c = ctx
                c.opacity = part.opacity
                let path = MajalSVGPath.parse(part.d)
                switch part.style {
                case .line: c.stroke(path, with: .color(pal.line), style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
                case .thin: c.stroke(path, with: .color(pal.line), style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                case .fill: c.fill(path, with: .color(pal.fill))
                case .soft: c.fill(path, with: .color(pal.soft))
                }
            }
        }
        .overlay {
            if scrim {
                LinearGradient(stops: scheme == .dark
                               ? [.init(color: Color(.sRGB, red: 7 / 255, green: 13 / 255, blue: 24 / 255, opacity: 0.94), location: 0),
                                  .init(color: Color(.sRGB, red: 7 / 255, green: 13 / 255, blue: 24 / 255, opacity: 0.5), location: 0.4),
                                  .init(color: .clear, location: 0.72)]
                               : [.init(color: Color(.sRGB, red: 40 / 255, green: 28 / 255, blue: 8 / 255, opacity: 0.92), location: 0),
                                  .init(color: Color(.sRGB, red: 40 / 255, green: 28 / 255, blue: 8 / 255, opacity: 0.8), location: 0.34),
                                  .init(color: Color(.sRGB, red: 40 / 255, green: 28 / 255, blue: 8 / 255, opacity: 0.45), location: 0.52),
                                  .init(color: .clear, location: 0.78)],
                               startPoint: .bottom, endPoint: .top)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        .accessibilityHidden(true)
    }

    /// `M left 262 V top A r r 0 0 1 right top V 262` (closed for the window): a round arch over two posts.
    private static func gate(left: CGFloat, right: CGFloat, top: CGFloat, closed: Bool) -> Path {
        var p = Path()
        let r = (right - left) / 2, cx = left + r
        p.move(to: CGPoint(x: left, y: 262))
        p.addLine(to: CGPoint(x: left, y: top))
        for i in 1...48 {
            let a = Double.pi + Double.pi * Double(i) / 48
            p.addLine(to: CGPoint(x: cx + r * CGFloat(cos(a)), y: top + r * CGFloat(sin(a))))
        }
        p.addLine(to: CGPoint(x: right, y: 262))
        if closed { p.closeSubpath() }
        return p
    }

    enum Stroke { case line, thin, fill, soft }
    struct Part { let d: String; let style: Stroke; var opacity: Double = 1 }

    private static func circle(_ x: Double, _ y: Double, _ r: Double) -> String {
        ellipse(x, y, r, r)
    }
    /// An ellipse in path words: a 48-sided polygon, indistinguishable from the page's <ellipse> at these sizes.
    private static func ellipse(_ cx: Double, _ cy: Double, _ rx: Double, _ ry: Double) -> String {
        func f(_ d: Double) -> String { String(format: "%.2f", d) }
        var s = ""
        for i in 0..<48 {
            let a = Double(i) / 48 * 2 * Double.pi
            s += (i == 0 ? "M" : "L") + f(cx + rx * cos(a)) + " " + f(cy + ry * sin(a)) + " "
        }
        return s + "Z"
    }

    /// The line drawing for each family, centred on (240,172), roughly 110 wide: ProductArt.tsx `Glyph`, word for word.
    static func glyph(_ family: MArtFamily, _ v: Int) -> [Part] {
        switch family {
        case .sweets:
            var parts = [Part(d: "M180 214 h120 M196 214 l8 10 h72 l8 -10", style: .line)]
            var dots: [(Double, Double)] = [(204, 196), (228, 196), (252, 196), (276, 196), (216, 174), (240, 174), (264, 174), (228, 152), (252, 152)]
            if v % 2 == 1 { dots.append((240, 130)) }
            for (i, d) in dots.enumerated() { parts.append(Part(d: circle(d.0, d.1, 11.5), style: i % 3 == v % 3 ? .fill : .line)) }
            parts.append(Part(d: "M226 122 q14 -14 28 0", style: .thin, opacity: v % 2 == 1 ? 0 : 1))
            return parts
        case .bakery:
            let loaf = "M176 206 q-6 -44 64 -50 q70 6 64 50 z"
            var parts = [Part(d: loaf, style: .soft), Part(d: loaf, style: .line)]
            for i in 0..<4 { parts.append(Part(d: "M\(206 + i * 22) \(178 - (i == 1 || i == 2 ? 6 : 0)) l12 -12", style: .line)) }
            parts.append(Part(d: "M170 216 h140", style: .line))
            let x = v % 2 == 1 ? 300 : 180
            parts.append(Part(d: "M\(x) 150 q\(v % 2 == 1 ? 10 : -10) -24 0 -44", style: .thin))
            for i in 0..<3 { parts.append(Part(d: ellipse(Double(x + (v % 2 == 1 ? 6 : -6)), Double(140 - i * 12), 3.5, 6), style: .fill)) }
            return parts
        case .drinks:
            let glass = "M212 112 h56 l-7 104 h-42 z"
            return [
                Part(d: glass, style: .soft), Part(d: glass, style: .line),
                Part(d: "M216 146 h48", style: .thin),
                Part(d: "M\(250 + (v % 3) * 2) 160 L268 96 l14 -8", style: .line),
                Part(d: circle(228, 176, 3), style: .fill), Part(d: circle(244, 194, 2.5), style: .fill), Part(d: circle(236, 160, 2), style: .fill),
                Part(d: "M296 150 q6 10 0 14 q-6 -4 0 -14 z M184 170 q5 8 0 11 q-5 -3 0 -11 z", style: .fill),
                Part(d: "M196 220 h88", style: .line)
            ]
        case .meals:
            var parts = [
                Part(d: "M184 176 q10 -38 56 -40 q46 2 56 40", style: .soft),
                Part(d: "M176 176 h128 q-6 38 -64 40 q-58 -2 -64 -40 z", style: .soft),
                Part(d: "M176 176 h128 q-6 38 -64 40 q-58 -2 -64 -40 z M184 176 q10 -38 56 -40 q46 2 56 40", style: .line),
                Part(d: "M220 220 h40", style: .line)
            ]
            for i in 0..<3 { parts.append(Part(d: "M\(222 + i * 18) 124 q-8 -10 0 -20 q8 -10 0 -20", style: .thin, opacity: i == v % 3 ? 0.5 : 1)) }
            parts.append(Part(d: circle(Double(226 + (v % 4) * 8), 160, 4), style: .fill))
            return parts
        case .sauces:
            let jar = "M210 128 h60 v14 q14 8 14 26 v40 q0 10 -10 10 h-68 q-10 0 -10 -10 v-40 q0 -18 14 -26 z"
            return [
                Part(d: jar, style: .soft), Part(d: jar, style: .line),
                Part(d: "M204 128 q36 -16 72 0 M208 120 l-6 -8 M272 120 l6 -8", style: .line),
                Part(d: "M211 168 h58 q5 0 5 5 v16 q0 5 -5 5 h-58 q-5 0 -5 -5 v-16 q0 -5 5 -5 z", style: .fill, opacity: 0.85),
                Part(d: "M300 \(196 - (v % 3) * 4) q8 -14 16 0 q-8 10 -16 0 z", style: .fill)
            ]
        case .starters:
            let plate = ellipse(240, 204, 70, 14)
            var parts = [Part(d: plate, style: .soft), Part(d: plate, style: .line)]
            for (i, p) in [(208, 196), (240, 186), (272, 196)].enumerated() {
                parts.append(Part(d: "M\(p.0 - 18) \(p.1) l18 -30 l18 30 z", style: i == v % 3 ? .fill : .line))
            }
            parts.append(Part(d: "M226 140 q6 -8 12 0 M248 132 q6 -8 12 0", style: .thin))
            return parts
        case .other:
            return [
                Part(d: "M184 204 q0 -58 56 -60 q56 2 56 60 z", style: .soft),
                Part(d: "M184 204 q0 -58 56 -60 q56 2 56 60 z M174 210 h132 M240 144 v-10", style: .line),
                Part(d: circle(240, 128, 6), style: .fill)
            ]
        }
    }
}

/// The few SVG path words the house art uses (M L H V Q Z, absolute and relative), read into a SwiftUI path.
enum MajalSVGPath {
    static func parse(_ d: String) -> Path {
        var tokens: [Any] = []
        var number = ""
        func flush() { if let n = Double(number) { tokens.append(CGFloat(n)) }; number = "" }
        for ch in d {
            if ch.isLetter { flush(); tokens.append(ch) }
            else if ch == "-" { flush(); number = "-" }
            else if ch.isNumber || ch == "." { number.append(ch) }
            else { flush() }
        }
        flush()
        var path = Path()
        var i = 0, cmd: Character = "M"
        var cur = CGPoint.zero, start = CGPoint.zero
        func next() -> CGFloat? {
            guard i < tokens.count, let n = tokens[i] as? CGFloat else { return nil }
            i += 1; return n
        }
        while i < tokens.count {
            if let c = tokens[i] as? Character {
                cmd = c; i += 1
                if c == "Z" || c == "z" { path.closeSubpath(); cur = start; continue }
            }
            let rel = cmd.isLowercase
            switch cmd {
            case "M", "m":
                guard let x = next(), let y = next() else { i += 1; continue }
                cur = rel ? CGPoint(x: cur.x + x, y: cur.y + y) : CGPoint(x: x, y: y)
                path.move(to: cur); start = cur
                cmd = rel ? "l" : "L"
            case "L", "l":
                guard let x = next(), let y = next() else { i += 1; continue }
                cur = rel ? CGPoint(x: cur.x + x, y: cur.y + y) : CGPoint(x: x, y: y)
                path.addLine(to: cur)
            case "H", "h":
                guard let x = next() else { i += 1; continue }
                cur = CGPoint(x: rel ? cur.x + x : x, y: cur.y); path.addLine(to: cur)
            case "V", "v":
                guard let y = next() else { i += 1; continue }
                cur = CGPoint(x: cur.x, y: rel ? cur.y + y : y); path.addLine(to: cur)
            case "Q", "q":
                guard let cx = next(), let cy = next(), let x = next(), let y = next() else { i += 1; continue }
                let control = rel ? CGPoint(x: cur.x + cx, y: cur.y + cy) : CGPoint(x: cx, y: cy)
                cur = rel ? CGPoint(x: cur.x + x, y: cur.y + y) : CGPoint(x: x, y: y)
                path.addQuadCurve(to: cur, control: control)
            default:
                i += 1
            }
        }
        return path
    }
}

// MARK: - A bar split into parts, with its legend (Viz.tsx SegBar)

struct MajalSeg: Hashable {
    let value: Int
    let tint: Color
    let label: String
}

struct MajalSegBar: View {
    let segments: [MajalSeg]
    var height: CGFloat = 6
    var legend = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false

    var body: some View {
        let total = max(1, segments.reduce(0) { $0 + max(0, $1.value) })
        VStack(alignment: .leading, spacing: 8) {
            GeometryReader { g in
                HStack(spacing: 2) {
                    let parts = segments.filter { $0.value > 0 }
                    if parts.isEmpty { Capsule().fill(KitTheme.separator.opacity(0.7)) }
                    ForEach(parts, id: \.self) { s in
                        Capsule().fill(s.tint)
                            .frame(width: max(height, (g.size.width - CGFloat(parts.count - 1) * 2) * CGFloat(s.value) / CGFloat(total) * (shown || reduceMotion ? 1 : 0.02)))
                    }
                    Spacer(minLength: 0)
                }
            }
            .frame(height: height)
            if legend {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 10) { legendItems }
                    VStack(alignment: .leading, spacing: 4) { legendItems }
                }
            }
        }
        .onAppear { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.8).delay(0.15)) { shown = true } }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(segments.map { "\($0.label) \($0.value)" }.joined(separator: "، "))
    }

    @ViewBuilder private var legendItems: some View {
        ForEach(segments, id: \.self) { s in
            HStack(spacing: 4) {
                Circle().fill(s.tint).frame(width: 7, height: 7)
                Text("\(s.label) \(s.value)").font(.caption2.weight(.semibold).monospacedDigit()).foregroundStyle(KitTheme.textSecondary).lineLimit(1)
            }
        }
    }
}

// MARK: - A path of steps (DnaKit.tsx DnaStepper)

struct MajalStepper: View {
    let steps: [MRoleHome.Step]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = 0

    private func tint(_ s: MRoleHome.StepState) -> Color {
        switch s {
        case .done: return KitTheme.success
        case .current: return KitTheme.accent
        case .returned: return KitTheme.warning
        case .blocked: return KitTheme.danger
        case .pending: return KitTheme.textSecondary
        }
    }
    private func symbol(_ s: MRoleHome.StepState) -> String {
        switch s {
        case .done: return "checkmark"
        case .current: return "circle.fill"
        case .returned: return "arrow.uturn.backward"
        case .blocked: return "xmark"
        case .pending: return "circle"
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
                let on = reduceMotion || index < shown
                VStack(spacing: 6) {
                    ZStack {
                        Circle().fill(tint(step.state).opacity(step.state == .pending ? 0.08 : 0.18))
                        Circle().strokeBorder(tint(step.state).opacity(step.state == .pending ? 0.4 : 0.8), lineWidth: 1.5)
                        Image(systemName: symbol(step.state)).font(.system(size: step.state == .current ? 9 : 12, weight: .bold)).foregroundStyle(tint(step.state))
                    }
                    .frame(width: 30, height: 30)
                    .scaleEffect(on ? 1 : 0.6).opacity(on ? 1 : 0.3)
                    Text(step.label).font(.caption.weight(.semibold)).foregroundStyle(step.state == .pending ? KitTheme.textSecondary : KitTheme.textPrimary)
                        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity)
                if index < steps.count - 1 {
                    Capsule().fill(step.state == .done ? KitTheme.success.opacity(0.7) : KitTheme.separator)
                        .frame(height: 2).frame(maxWidth: .infinity).padding(.top, 14)
                }
            }
        }
        .onAppear {
            guard !reduceMotion else { return }
            for i in 0..<steps.count {
                withAnimation(.spring(response: 0.4, dampingFraction: 0.8).delay(Double(i) * 0.45)) { shown = max(shown, i + 1) }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("مسار الاعتماد: " + steps.map(\.label).joined(separator: "، "))
    }
}

// MARK: - A ring with its number in the middle (DnaKit.tsx DnaRing)

struct MajalRingTile: View {
    /// nil: no reading («—», an empty ring).
    let percent: Int?
    let label: String
    var tint: Color = KitTheme.accent
    var size: CGFloat = 44
    var body: some View {
        VStack(spacing: 4) {
            MajalGauge(fill: Double(percent ?? 0) / 100, tint: tint, lineWidth: 4, label: percent.map { "\($0)%" } ?? "—")
                .frame(width: size, height: size)
            Text(label).font(.caption2).foregroundStyle(KitTheme.textSecondary)
        }
        .frame(maxWidth: .infinity).padding(.vertical, 10)
        .background(KitTheme.surfaceRaised.opacity(0.8), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(percent.map { "\(label) \($0)%" } ?? "\(label): لا بيانات بعد")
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
