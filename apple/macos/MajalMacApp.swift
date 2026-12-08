import AppKit
import SwiftUI
import WebKit

private enum MacBrand {
    static let title = "مجال"
    static let site = URL(string: "https://majal.web.app")!
    static let host = "majal.web.app"
    static let allowedHosts = ["googleapis.com", "majal.web.app"]
    static let accent = Color(red: 0.54902, green: 0.41569, blue: 0.18431)

    static func allows(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host?.lowercased() else { return false }
        return allowedHosts.contains { rule in
            let rule = rule.lowercased()
            return host == rule || host.hasSuffix("." + rule)
        }
    }
}

@MainActor
private final class MacBrowser: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    @Published private(set) var loading = true
    @Published private(set) var failed = false
    @Published private(set) var canGoBack = false
    @Published private(set) var canGoForward = false
    @Published private(set) var currentHost = MacBrand.host
    let webView: WKWebView

    override init() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.setValue(false, forKey: "drawsBackground")
        loadHome()
    }

    func loadHome() {
        failed = false
        webView.load(URLRequest(url: MacBrand.site, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 45))
    }

    func reload() { webView.reload() }
    func back() { if webView.canGoBack { webView.goBack() } }
    func forward() { if webView.canGoForward { webView.goForward() } }
    func openInBrowser() { NSWorkspace.shared.open(webView.url ?? MacBrand.site) }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        loading = true
        failed = false
        currentHost = webView.url?.host ?? MacBrand.host
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading = false
        failed = false
        canGoBack = webView.canGoBack
        canGoForward = webView.canGoForward
        currentHost = webView.url?.host ?? MacBrand.host
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        recordFailure(webView)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        recordFailure(webView)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if MacBrand.allows(url) {
            if action.targetFrame == nil {
                webView.load(action.request)
                decisionHandler(.cancel)
            } else {
                decisionHandler(.allow)
            }
            return
        }
        if ["mailto", "tel"].contains(url.scheme?.lowercased() ?? "") || url.scheme?.lowercased() == "https" {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if MacBrand.allows(url) { webView.load(action.request) }
        else if url.scheme == "https" { NSWorkspace.shared.open(url) }
        return nil
    }

    private func recordFailure(_ webView: WKWebView) {
        loading = false
        failed = true
        canGoBack = webView.canGoBack
        canGoForward = webView.canGoForward
        currentHost = webView.url?.host ?? MacBrand.host
    }
}

@MainActor
@main
struct MajalMacApp: App {
    @StateObject private var browser = MacBrowser()

    var body: some Scene {
        WindowGroup {
            MacWorkspace(browser: browser)
                .frame(minWidth: 980, minHeight: 640)
                .environment(\.layoutDirection, .rightToLeft)
                .background(Color(nsColor: .windowBackgroundColor))
        }
        .defaultSize(width: 1320, height: 860)
        .commands {
            CommandMenu("التصفح") {
                Button("الرئيسية") { browser.loadHome() }.keyboardShortcut("0", modifiers: .command)
                Button("السابق") { browser.back() }.keyboardShortcut("[", modifiers: .command)
                Button("التالي") { browser.forward() }.keyboardShortcut("]", modifiers: .command)
                Divider()
                Button("إعادة التحميل") { browser.reload() }.keyboardShortcut("r", modifiers: .command)
                Button("فتح الموقع في المتصفح") { browser.openInBrowser() }.keyboardShortcut("o", modifiers: .command)
            }
        }
    }
}

private struct MacWorkspace: View {
    @ObservedObject var browser: MacBrowser
    @State private var selected = "home"

    var body: some View {
        HStack(spacing: 0) {
            sidebar
            Rectangle().fill(Color(nsColor: .separatorColor).opacity(0.45)).frame(width: 1)
            content
        }
        .background(Color(nsColor: .windowBackgroundColor))
        .tint(MacBrand.accent)
    }

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Image(nsImage: NSApplication.shared.applicationIconImage)
                    .resizable().scaledToFit().frame(width: 46, height: 46)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text(MacBrand.title).font(.system(size: 15, weight: .semibold))
                    Text("تطبيق Mac مستقل").font(.system(size: 11)).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 18).padding(.top, 24).padding(.bottom, 28)

            Text("مساحة العمل").font(.system(size: 11, weight: .semibold)).foregroundStyle(.tertiary)
                .padding(.horizontal, 20).padding(.bottom, 9)
            Button { selected = "home"; browser.loadHome() } label: {
                Label("الرئيسية", systemImage: "square.grid.2x2.fill")
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.plain)
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(selected == "home" ? MacBrand.accent : Color.primary.opacity(0.82))
            .padding(.horizontal, 12).padding(.vertical, 10)
            .background(selected == "home" ? MacBrand.accent.opacity(0.11) : .clear, in: RoundedRectangle(cornerRadius: 9))
            .padding(.horizontal, 12)

            Spacer(minLength: 20)

            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Circle().fill(browser.failed ? Color.orange : MacBrand.accent).frame(width: 7, height: 7)
                    Text(browser.failed ? "تعذر الاتصال" : "اتصال آمن")
                        .font(.system(size: 11, weight: .medium)).foregroundStyle(.secondary)
                }
                Text(browser.currentHost).font(.system(size: 10, design: .monospaced))
                    .foregroundStyle(.tertiary).lineLimit(1).truncationMode(.middle)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(13)
            .background(Color(nsColor: .controlBackgroundColor).opacity(0.8), in: RoundedRectangle(cornerRadius: 12))
            .padding(.horizontal, 14).padding(.bottom, 14)
        }
        .frame(width: 236)
        .background(Color(nsColor: .underPageBackgroundColor).opacity(0.72))
    }

    private var content: some View {
        VStack(spacing: 0) {
            HStack(spacing: 9) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(MacBrand.title).font(.system(size: 17, weight: .semibold))
                    Text("بيئة عمل مصممة لنظام macOS")
                        .font(.system(size: 11)).foregroundStyle(.secondary)
                }
                Spacer()
                Group {
                    Button(action: browser.back) { Image(systemName: "chevron.right") }
                        .disabled(!browser.canGoBack).help("السابق")
                    Button(action: browser.forward) { Image(systemName: "chevron.left") }
                        .disabled(!browser.canGoForward).help("التالي")
                    Button(action: browser.reload) { Image(systemName: "arrow.clockwise") }
                        .help("إعادة التحميل")
                }
                .buttonStyle(.bordered)
                Button(action: browser.openInBrowser) {
                    Label("Safari", systemImage: "safari")
                }
                .buttonStyle(.bordered)
                .help("فتح الصفحة الحالية في المتصفح")
            }
            .padding(.horizontal, 22).padding(.vertical, 16)
            .background(.regularMaterial)

            Rectangle().fill(MacBrand.accent.opacity(0.16)).frame(height: 1)
            if browser.loading { ProgressView().progressViewStyle(.linear).tint(MacBrand.accent) }
            else { Rectangle().fill(.clear).frame(height: 2) }

            if browser.failed {
                VStack(spacing: 12) {
                    Image(systemName: "wifi.exclamationmark").font(.system(size: 34, weight: .light)).foregroundStyle(MacBrand.accent)
                    Text("تعذر تحميل مساحة العمل").font(.system(size: 19, weight: .semibold))
                    Text("تحقق من اتصال الإنترنت ثم أعد المحاولة.").font(.system(size: 13)).foregroundStyle(.secondary)
                    Button("إعادة المحاولة", action: browser.loadHome).buttonStyle(.borderedProminent)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                EmbeddedMacWebView(webView: browser.webView).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }
}

private struct EmbeddedMacWebView: NSViewRepresentable {
    let webView: WKWebView
    func makeNSView(context: Context) -> WKWebView { webView }
    func updateNSView(_ nsView: WKWebView, context: Context) {}
}
