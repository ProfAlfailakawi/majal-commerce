// DuoLayoutRules.swift — iPhone Duo layout rules v1.1 (owner, 20 Dec 2026).
// ONE FILE, COPIED VERBATIM INTO EVERY APP. Do not edit it in a single app:
// change the rules version and copy it to all of them (apple/duo-check.sh fails otherwise).
// 24 Dec 2026: the tab capsule carries the sliding lens in every posture (measures and places unchanged, still v1.1).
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
    /// The tab capsule: rows of 48 with 6 between them, 5 above and below.
    public static let railTabGap: Double = 6
    public static let railTabsPadding: Double = 5
    /// Under a finger the capsule opens this wide, towards the page, to show the tabs' names.
    public static let railOpenWidth: Double = 152
    public static let lensHeight: Double = 60
    public static let lensOverhang: Double = 5
    public static let lensZoom: Double = 1.18
    private static var railRowHeight: Double { railTabStep - 2 }

    public static func railTabsHeight(count: Int) -> Double {
        guard count > 0 else { return 0 }
        return railTabsPadding * 2 + railRowHeight * Double(count) + railTabGap * Double(count - 1)
    }
    /// The middle of a row, from the capsule's top.
    public static func railRowCentre(_ row: Int) -> Double {
        railTabsPadding + railRowHeight / 2 + (railRowHeight + railTabGap) * Double(row)
    }
    /// The row under a finger. Above the first or below the last is still that one; nil without tabs.
    public static func railRow(at y: Double, count: Int) -> Int? {
        guard count > 0, y.isFinite else { return nil }
        let row = ((y - railRowCentre(0)) / (railRowHeight + railTabGap)).rounded()
        return min(max(Int(max(min(row, 1000), -1000)), 0), count - 1)
    }
    /// Where the lens stands for a finger at `y`: a magnet. It clings to the row it is on and crosses quickly to
    /// the next, so a name is never left cut in half under it; never past the first or the last row.
    public static func lensCentre(at y: Double, count: Int) -> Double {
        guard let row = railRow(at: y, count: count) else { return railRowCentre(0) }
        let home = railRowCentre(row), half = (railRowHeight + railTabGap) / 2
        let held = min(max(y, railRowCentre(0)), railRowCentre(count - 1))
        let away = min(abs(held - home) / half, 1)
        return home + (held < home ? -1 : 1) * half * pow(away, 3)
    }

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

private struct DuoRailGlass<S: InsettableShape>: ViewModifier {
    let shape: S
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular, in: shape)
        } else {
            content.background(.regularMaterial, in: shape)
                .overlay(shape.strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5))
        }
    }
}

/// The tab capsule and its lens. At rest: one tinted pill behind the open tab, which glides when the tab changes.
/// Under a finger the pill lifts into a glass lens, as in the system's own bar on the closed Duo: the capsule opens
/// towards the page with the tabs' names, the lens goes with the finger and enlarges what it passes over, and
/// letting go opens it. A plain tap stays a plain tap.
private struct DuoRailTabs: View {
    let tabs: [DuoRailTab]
    let selection: String
    let select: (String) -> Void

    /// Empties by itself when the system takes the touch away (a call, a gesture of its own): the lens lands, nothing opens.
    @GestureState private var finger: CGFloat?
    @State private var lifted = false
    @State private var press = 0
    /// The tab just picked, until the app says it is the open one: the pill never jumps back in between.
    @State private var picked: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    private typealias Rules = DuoLayoutRules
    private var height: CGFloat { CGFloat(Rules.railTabsHeight(count: tabs.count)) }
    private var wide: CGFloat { CGFloat(Rules.railOpenWidth) }
    private var narrow: CGFloat { CGFloat(Rules.railCapsuleWidth) }
    private var current: String { picked ?? selection }
    private var currentRow: Int? { tabs.firstIndex { $0.id == current } }
    private var rowUnderFinger: Int? {
        guard lifted, let finger else { return nil }
        return Rules.railRow(at: Double(finger), count: tabs.count)
    }
    private var lensY: CGFloat {
        if lifted, let finger { return CGFloat(Rules.lensCentre(at: Double(finger), count: tabs.count)) }
        return CGFloat(Rules.railRowCentre(currentRow ?? 0))
    }

    var body: some View {
        ZStack {
            rows(inLens: false)
                .mask {
                    // What the lens covers is drawn by the lens alone, never twice.
                    Rectangle().padding(-20)
                        .overlay { lensShape.blendMode(.destinationOut).opacity(lifted ? 1 : 0) }
                        .compositingGroup()
                }
            lensGround
            rows(inLens: true)
                .scaleEffect(reduceMotion ? 1 : CGFloat(Rules.lensZoom),
                             anchor: UnitPoint(x: 0.62, y: height > 0 ? lensY / height : 0.5))
                .mask { lensShape }
                .opacity(lifted ? 1 : 0)
        }
        .frame(width: wide, height: height)
        .accessibilityHidden(true)
        // The rail keeps its 48 points; the open capsule only draws over the page.
        .frame(width: narrow, height: height, alignment: .trailing)
        .background(alignment: .trailing) {
            Color.clear.frame(width: lifted ? wide : narrow, height: height)
                .modifier(DuoRailGlass(shape: RoundedRectangle(cornerRadius: narrow / 2, style: .continuous)))
        }
        .overlay { spokenTabs }
        .contentShape(Rectangle())
        .gesture(slide)
        .animation(glide, value: lifted)
        .animation(glide, value: current)
        .animation(reduceMotion ? nil : .interactiveSpring(response: 0.16, dampingFraction: 0.86), value: finger)
        .onChange(of: finger == nil) { gone in
            press += 1
            if gone { lifted = false; return }
            // A finger that rests on the rail lifts the lens without moving.
            let mine = press
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) { if press == mine { lifted = true } }
        }
        .onChange(of: rowUnderFinger) { row in if row != nil { UISelectionFeedbackGenerator().selectionChanged() } }
        .onChange(of: selection) { _ in picked = nil }
    }

    private var glide: Animation { reduceMotion ? .easeOut(duration: 0.12) : .spring(response: 0.34, dampingFraction: 0.76) }

    private var slide: some Gesture {
        DragGesture(minimumDistance: 0)
            .updating($finger) { value, state, _ in state = value.location.y }
            .onChanged { value in
                if !lifted, hypot(value.translation.width, value.translation.height) > 4 { lifted = true }
            }
            .onEnded { value in
                let slid = lifted
                lifted = false
                guard let row = Rules.railRow(at: Double(value.location.y), count: tabs.count) else { return }
                let id = tabs[row].id
                // Back on the open tab after a slide: a change of mind. A tap on it still reaches the app.
                if slid && id == selection { return }
                picked = id
                select(id)
                // The app may have answered with something else than a new tab: the pill then goes home.
                let mine = press
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { if press <= mine + 1 { picked = nil } }
            }
    }

    private func rows(inLens: Bool) -> some View {
        VStack(spacing: CGFloat(Rules.railTabGap)) {
            ForEach(tabs) { tab in
                HStack(spacing: 0) {
                    Text(tab.label)
                        .font(.system(size: 13, weight: .semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .frame(width: wide - narrow - 12, alignment: .trailing)
                        .padding(.leading, 12)
                        .opacity(lifted ? 1 : 0)
                    Image(systemName: tab.symbol)
                        .font(.system(size: 20, weight: .semibold))
                        .frame(width: CGFloat(Rules.railButton), height: CGFloat(Rules.railTabStep - 2))
                        .overlay(alignment: .topTrailing) {
                            if tab.badge > 0 { Circle().fill(Color.red).frame(width: 9, height: 9).offset(x: -4, y: 6) }
                        }
                        .frame(width: narrow)
                }
                .foregroundStyle(inLens || (!lifted && tab.id == current) ? AnyShapeStyle(.tint) : AnyShapeStyle(Color.primary.opacity(0.75)))
            }
        }
        .frame(width: wide, height: height)
    }

    /// The pill at rest (44 by 48 behind the icon) and the lens in flight (the whole row and a little more).
    private func placed<S: View>(_ shape: S) -> some View {
        let over = CGFloat(Rules.lensOverhang)
        return shape
            .frame(width: lifted ? wide + over * 2 : CGFloat(Rules.railButton),
                   height: CGFloat(lifted ? Rules.lensHeight : Rules.railTabStep - 2))
            .position(x: lifted ? wide / 2 : wide - narrow / 2, y: lensY)
    }
    private var lensShape: some View { placed(Capsule()) }

    private var lensGround: some View {
        placed(ZStack {
            Capsule().fill(.tint.opacity(0.18)).opacity(lifted ? 0 : 1)
            DuoRailLensGlass(lifted: lifted, solid: reduceTransparency)
        })
        .opacity(lifted || currentRow != nil ? 1 : 0)
    }

    /// What VoiceOver, Voice Control and Switch Control meet: plain tab buttons, where the icons are.
    private var spokenTabs: some View {
        VStack(spacing: CGFloat(Rules.railTabGap)) {
            ForEach(tabs) { tab in
                Color.clear
                    .frame(width: CGFloat(Rules.railButton), height: CGFloat(Rules.railTabStep - 2))
                    .accessibilityElement()
                    .accessibilityLabel(tab.label)
                    .accessibilityAddTraits(tab.id == selection ? [.isSelected, .isButton] : .isButton)
                    .accessibilityAction { select(tab.id) }
            }
        }
    }
}

/// The lens itself: clear glass where the system has it, with a bright rim and a soft shadow everywhere.
private struct DuoRailLensGlass: View {
    let lifted: Bool
    let solid: Bool
    var body: some View {
        ZStack {
            // The glass stays outside any group of its own: inside one it has nothing behind it to bend.
            if solid {
                Capsule().fill(Color(uiColor: .secondarySystemBackground))
            } else if #available(iOS 26.0, *) {
                Color.clear.glassEffect(lifted ? .clear : .identity, in: Capsule())
            } else {
                Capsule().fill(.ultraThinMaterial)
            }
            light.shadow(color: .black.opacity(lifted ? 0.22 : 0), radius: 12, y: 5)
        }
        .opacity(lifted ? 1 : 0)
    }

    private var light: some View {
        ZStack {
            Capsule().fill(LinearGradient(colors: [.white.opacity(0.34), .white.opacity(0.06), .white.opacity(0.2)],
                                          startPoint: .top, endPoint: .bottom))
            Capsule().strokeBorder(LinearGradient(colors: [.white.opacity(0.95), .white.opacity(0.25), .white.opacity(0.7)],
                                                  startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 1.2)
            Capsule().strokeBorder(Color.primary.opacity(0.14), lineWidth: 0.5)
        }
        .compositingGroup()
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
                .modifier(DuoRailGlass(shape: Capsule()))
            Spacer(minLength: CGFloat(DuoLayoutRules.capsuleGap))
            DuoRailTabs(tabs: Array(tabs.prefix(DuoLayoutRules.maxTabs)), selection: selection, select: select)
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
