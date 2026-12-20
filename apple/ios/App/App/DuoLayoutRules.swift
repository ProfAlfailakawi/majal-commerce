// DuoLayoutRules.swift — iPhone Duo layout rules v1.1 (owner, 20 Dec 2026).
// ONE FILE, COPIED VERBATIM INTO EVERY APP. Do not edit it in a single app:
// change the rules version and copy it to all of them (apple/duo-check.sh fails otherwise).
import Foundation
#if canImport(UIKit)
import UIKit
import SwiftUI
import WebKit
#endif

/// The numbers (rules ق1–ق3, ق17, ق19). Foundation only, so it is testable anywhere.
public enum DuoLayoutRules {
    public static let version = "1.1"
    public static let railCapsuleWidth: Double = 48
    public static let railColumnWidth: Double = 84
    public static let capsuleGap: Double = 29
    public static let maxTabs = 5
    /// v1.1 (ق1b): the same rail in EVERY Duo posture. Capsule 48, 24 from the edge, 12 from the page.
    public static let railEdgeGap: Double = 24
    public static let railPageGap: Double = 12
    public static let railTabStep: Double = 50
    public static let railButton: Double = 44
    public static let railClearance: Double = 12
    public static let maxRailActions = 2
    public static let spacing: [Double] = [4, 8, 12, 16, 24]
    public static let radii: [Double] = [8, 14, 20]
    /// Web text never grows past this (the pages are fixed-column layouts).
    public static let maxWebTextScale: Double = 1.35

    /// The web text scale for the system's body point size (17 = the default). Never shrinks the page.
    public static func webTextScale(bodyPointSize: Double) -> Double {
        guard bodyPointSize.isFinite, bodyPointSize > 17 else { return 1 }
        return min((bodyPointSize / 17 * 100).rounded() / 100, maxWebTextScale)
    }

    /// Sets (or clears, at the default size) the page's text scale. Idempotent.
    public static func textScaleScript(_ scale: Double) -> String {
        let percent = Int((scale * 100).rounded())
        let css = percent > 100
            ? "@media screen{html{-webkit-text-size-adjust:\(percent)%!important;--shell-text-scale:\(scale)}}"
            : ""
        return """
        (function(){var r=document.documentElement;if(!r)return;var s=document.getElementById('duo-text-scale');
        if(!s){s=document.createElement('style');s.id='duo-text-scale';(document.head||r).appendChild(s);}
        s.textContent='\(css)';})();
        """
    }
}

#if canImport(UIKit)
/// ق17: the web page follows the system text size, up to the cap.
@MainActor
public enum DuoTextScale {
    private static var observers: [NSObjectProtocol] = []
    private static weak var webView: WKWebView?
    private static var loadObserver: NSKeyValueObservation?

    public static func attach(to webView: WKWebView) {
        self.webView = webView
        webView.configuration.userContentController.addUserScript(
            WKUserScript(source: script(), injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        // The user script keeps the size of the moment it was added: say it again after every load.
        loadObserver = webView.observe(\.isLoading, options: [.new]) { _, change in
            if change.newValue == false { Task { @MainActor in apply() } }
        }
        apply()
        guard observers.isEmpty else { return }
        for name in [UIContentSizeCategory.didChangeNotification, UIApplication.didBecomeActiveNotification] {
            observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
                Task { @MainActor in apply() }
            })
        }
    }

    private static func script() -> String {
        let points = UIFont.preferredFont(forTextStyle: .body).pointSize
        return DuoLayoutRules.textScaleScript(DuoLayoutRules.webTextScale(bodyPointSize: Double(points)))
    }

    public static func apply() { webView?.evaluateJavaScript(script(), completionHandler: nil) }
}

/// ق16: a tab switch shows it is working until the page has painted the new screen.
@MainActor
public final class DuoTabLoading: ObservableObject {
    public static let shared = DuoTabLoading()
    @Published public private(set) var busy = false
    private var generation = 0

    /// Call right after asking the page to switch. The spinner appears only if the page takes
    /// longer than a quarter second, and leaves once the page has painted two frames.
    public func track(_ webView: WKWebView?) {
        guard let webView else { return }
        generation += 1
        let mine = generation
        var done = false
        // A web view that is off screen paints no frames and has nothing to cover: no spinner for it.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak webView] in
            if !done && mine == self.generation && webView?.window != nil { self.busy = true }
        }
        let finish: @MainActor () -> Void = { done = true; if mine == self.generation { self.busy = false } }
        webView.callAsyncJavaScript(
            "await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return true;",
            arguments: [:], in: nil, in: .page) { _ in Task { @MainActor in finish() } }
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { finish() }
    }
}

private struct DuoTabLoadingOverlay: ViewModifier {
    @ObservedObject private var loading = DuoTabLoading.shared
    func body(content: Content) -> some View {
        content.overlay {
            if loading.busy {
                ProgressView()
                    .controlSize(.large)
                    .padding(24)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
                    .allowsHitTesting(false)
                    .accessibilityLabel("جارٍ التحميل")
            }
        }
    }
}

/// 44-point targets for the title bar's buttons.
private struct DuoBarButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
            .foregroundStyle(.tint)
            .opacity(configuration.isPressed ? 0.5 : 1)
    }
}

/// ق6: the menu button lives in a title bar above the page, never floating over it.
/// A stack, not `safeAreaInset`: web slots ignore the vertical safe area, and would run under an inset bar.
private struct DuoMenuBarModifier<Trailing: View>: ViewModifier {
    let shown: Bool
    let title: String
    let open: () -> Void
    let trailing: () -> Trailing

    func body(content: Content) -> some View {
        VStack(spacing: 0) {
            if shown {
                HStack(spacing: 8) {
                    Button(action: open) {
                        Image(systemName: "sidebar.leading")
                            .font(.body.weight(.semibold))
                    }
                    .accessibilityLabel("القائمة")
                    .accessibilityHint("يُظهر الشريط الجانبي بكل الصفحات")
                    Text(title).font(.headline).lineLimit(1).accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 8)
                    trailing()
                }
                .buttonStyle(DuoBarButtonStyle())
                .padding(.horizontal, 12)
                .frame(minHeight: 48)
                .background(.bar)
            }
            content.frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

// MARK: - v1.1 rail drawn by the app (iPhone Duo open, any orientation)

/// One destination in the rail's tab capsule.
public struct DuoRailTab: Identifiable {
    public let id: String
    public let symbol: String
    public let label: String
    public let badge: Int
    public init(id: String, symbol: String, label: String, badge: Int = 0) {
        self.id = id; self.symbol = symbol; self.label = label; self.badge = badge
    }
}

/// Where the rail may start: below whatever the system reserves in its column (clock, battery, camera island).
/// UIKit is the source of truth (`reservedRegions`, iOS 27.1+); older systems fall back to the safe area.
public struct DuoRailInsets: Equatable {
    public var top: CGFloat = 0
    public var bottom: CGFloat = 0
    public init(top: CGFloat = 0, bottom: CGFloat = 0) { self.top = top; self.bottom = bottom }
}

public struct DuoRailProbe: UIViewRepresentable {
    @Binding var insets: DuoRailInsets
    public init(insets: Binding<DuoRailInsets>) { _insets = insets }
    public func makeUIView(context: Context) -> Probe { Probe { insets = $0 } }
    public func updateUIView(_ uiView: Probe, context: Context) {}

    public final class Probe: UIView {
        let report: (DuoRailInsets) -> Void
        private var last: DuoRailInsets?
        init(report: @escaping (DuoRailInsets) -> Void) {
            self.report = report
            super.init(frame: .zero)
            isUserInteractionEnabled = false
        }
        required init?(coder: NSCoder) { fatalError() }

        public override func didMoveToWindow() {
            super.didMoveToWindow()
            setNeedsLayout()
        }

        public override func layoutSubviews() {
            super.layoutSubviews()
            let bounds = self.bounds
            let column = CGFloat(DuoLayoutRules.railColumnWidth)
            var top = safeAreaInsets.top
            var bottom = safeAreaInsets.bottom
            if #available(iOS 27.1, *), let root = window?.rootViewController?.view ?? window {
                // Asked of the window's root, like the page's own geometry bridge: a small nested view gets no regions.
                // The probe may sit inside the safe area, so test against the root's bounds, not its own.
                let rootBounds = root.bounds
                for region in root.reservedRegions(kind: .occlusion) where region.isActive {
                    let r: CGRect = region.frame.intersection(rootBounds)
                    guard r.width > 0, r.height > 0, r.maxX > rootBounds.maxX - column else { continue }
                    // Anything in the top half pushes the rail down; anything in the bottom half pushes it up.
                    if r.midY < rootBounds.midY { top = max(top, convert(r, from: root).maxY) }
                    else { bottom = max(bottom, bounds.maxY - convert(r, from: root).minY) }
                }
            }
            let value = DuoRailInsets(top: top, bottom: bottom)
            if value == last { return }
            last = value
            DispatchQueue.main.async { [report] in report(value) }
        }
    }
}

private struct DuoRailGlass: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular, in: Capsule())
        } else {
            content.background(.regularMaterial, in: Capsule())
                .overlay(Capsule().strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5))
        }
    }
}

/// The rail itself: two capsules (commands above, tabs below), always the same, in every tab (ق4).
/// Placed by `DuoRailShell`; knows nothing about the app.
public struct DuoRail<Commands: View>: View {
    let tabs: [DuoRailTab]
    let selection: String
    let select: (String) -> Void
    let insets: DuoRailInsets
    let commands: () -> Commands

    public init(tabs: [DuoRailTab], selection: String, insets: DuoRailInsets,
                select: @escaping (String) -> Void, @ViewBuilder commands: @escaping () -> Commands) {
        self.tabs = tabs; self.selection = selection; self.insets = insets
        self.select = select; self.commands = commands
    }

    public var body: some View {
        // Exactly the closed rail: commands right under the system's reserved column, tabs at the bottom.
        VStack(spacing: 0) {
            VStack(spacing: 4) { commands() }
                .buttonStyle(DuoRailButtonStyle())
                .padding(.vertical, 6)
                .frame(width: DuoLayoutRules.railCapsuleWidth)
                .modifier(DuoRailGlass())
            Spacer(minLength: CGFloat(DuoLayoutRules.capsuleGap))
            VStack(spacing: 6) {
                ForEach(tabs.prefix(DuoLayoutRules.maxTabs)) { tab in
                    Button { select(tab.id) } label: {
                        Image(systemName: tab.symbol)
                            .font(.system(size: 20, weight: .semibold))
                            .frame(width: DuoLayoutRules.railButton, height: DuoLayoutRules.railTabStep - 2)
                            .background(Capsule().fill(tab.id == selection ? AnyShapeStyle(.tint.opacity(0.18)) : AnyShapeStyle(Color.clear)))
                            .overlay(alignment: .topTrailing) {
                                if tab.badge > 0 { Circle().fill(Color.red).frame(width: 9, height: 9).offset(x: -4, y: 6) }
                            }
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(tab.id == selection ? AnyShapeStyle(.tint) : AnyShapeStyle(Color.primary.opacity(0.75)))
                    .accessibilityLabel(tab.label)
                    .accessibilityAddTraits(tab.id == selection ? [.isSelected, .isButton] : .isButton)
                }
            }
            .padding(.vertical, 5)
            .frame(width: DuoLayoutRules.railCapsuleWidth)
            .modifier(DuoRailGlass())
        }
        .padding(.top, insets.top + CGFloat(DuoLayoutRules.railEdgeGap))
        .padding(.bottom, max(CGFloat(DuoLayoutRules.railEdgeGap), insets.bottom + CGFloat(DuoLayoutRules.railClearance)))
        .frame(width: CGFloat(DuoLayoutRules.railColumnWidth), alignment: .center)
    }
}

private struct DuoRailButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 18, weight: .semibold))
            .frame(width: CGFloat(DuoLayoutRules.railButton), height: CGFloat(DuoLayoutRules.railButton))
            .contentShape(Rectangle())
            .foregroundStyle(.tint)
            .opacity(configuration.isPressed ? 0.5 : 1)
    }
}

/// Page on the left, rail column on the right — physically, whatever the language direction.
/// Full-bleed: the rail column sits where the system reserved its clock column, below the clock.
public struct DuoRailShell<Page: View, Commands: View>: View {
    let tabs: [DuoRailTab]
    let selection: String
    let select: (String) -> Void
    let page: () -> Page
    let commands: () -> Commands
    @State private var insets = DuoRailInsets()
    @Environment(\.layoutDirection) private var direction

    public init(tabs: [DuoRailTab], selection: String, select: @escaping (String) -> Void,
                @ViewBuilder page: @escaping () -> Page, @ViewBuilder commands: @escaping () -> Commands) {
        self.tabs = tabs; self.selection = selection; self.select = select
        self.page = page; self.commands = commands
    }

    public var body: some View {
        HStack(spacing: 0) {
            page()
                .environment(\.layoutDirection, direction)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(.trailing, CGFloat(DuoLayoutRules.railPageGap))
            DuoRail(tabs: tabs, selection: selection, insets: insets, select: select,
                    commands: { commands().environment(\.layoutDirection, direction) })
                .frame(maxHeight: .infinity)
        }
        // Physical layout: page left, rail right. Only the right edge is full-bleed (the reserved clock column).
        // Order matters: the safe-area edge must be read in the same (left-to-right) direction as the HStack.
        .ignoresSafeArea(.container, edges: .trailing)
        .background(DuoRailProbe(insets: $insets))
        .environment(\.layoutDirection, .leftToRight)
    }
}

public extension View {
    /// ق17: native screens follow the system text size up to accessibility1.
    func duoTypeCap() -> some View { dynamicTypeSize(...DynamicTypeSize.accessibility1) }
    /// ق16: the loading mark for web tab switches. Put it on the web slot.
    func duoTabLoading() -> some View { modifier(DuoTabLoadingOverlay()) }
    /// ق6/ق10: title bar with the sidebar button, shown while the sidebar is away.
    func duoMenuBar<T: View>(shown: Bool, title: String, open: @escaping () -> Void,
                             @ViewBuilder trailing: @escaping () -> T) -> some View {
        modifier(DuoMenuBarModifier(shown: shown, title: title, open: open, trailing: trailing))
    }
    func duoMenuBar(shown: Bool, title: String, open: @escaping () -> Void) -> some View {
        duoMenuBar(shown: shown, title: title, open: open) { EmptyView() }
    }
}
#endif
