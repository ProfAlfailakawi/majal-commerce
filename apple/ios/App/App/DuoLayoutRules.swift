// DuoLayoutRules.swift — iPhone Duo layout rules v1.0 (owner, 11 Dec 2026).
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
    public static let version = "1.0"
    public static let railCapsuleWidth: Double = 48
    public static let railColumnWidth: Double = 84
    public static let capsuleGap: Double = 29
    public static let maxTabs = 5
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
