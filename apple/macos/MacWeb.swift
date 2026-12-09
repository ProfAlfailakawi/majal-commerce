import AppKit
import SwiftUI
import WebKit
import UniformTypeIdentifiers

// MARK: - The web container of the Mac app
//
// One WKWebView carries the site for the whole window: sign-in (the site's own e-mail form and its
// authenticator code), payment, print, downloads and every section that is not a native screen.
// The native screens send their requests through this very page (MajalWebTransport), so the session
// cookie and the CSRF token never leave it.
//
// A second instance of this class drives each pop-up (`window.open`, `target=_blank`): a real child
// web view shown in a sheet, created with the configuration WebKit hands over.

@MainActor
final class MacWebController: NSObject, ObservableObject {
    enum Role { case main, popup }

    let role: Role
    let web: WKWebView
    /// The same name the iOS bridge uses, so the shared screens compile unchanged.
    var webView: WKWebView? { web }

    @Published private(set) var loading = false
    @Published private(set) var progress: Double = 0
    /// The window's page could not be loaded at all (the person reads this).
    @Published private(set) var failure: String?
    @Published private(set) var canGoBack = false
    @Published private(set) var canGoForward = false
    @Published private(set) var host = ""
    @Published private(set) var title = ""
    /// A payment is under way in this web view: every main-frame navigation stays here until the site is back.
    @Published private(set) var inCheckout = false {
        didSet { if inCheckout != oldValue { checkoutStartedAt = inCheckout ? Date() : nil; if inCheckout { armCheckoutLimit() } } }
    }
    /// When the running checkout began (it ends on its own after `MacNavigationPolicy.checkoutLimit`).
    private(set) var checkoutStartedAt: Date?
    /// A pop-up asked for by the page, shown as a sheet.
    @Published var popup: MacWebController?
    /// A finished (or failed) download, shown as a quiet note.
    @Published var note: MacNote?

    let policy: MacNavigationPolicy
    private weak var parent: MacWebController?
    private var observers: [NSKeyValueObservation] = []
    private var downloads: [ObjectIdentifier: URL] = [:]
    private static let lastURLKey = "majal.mac.lastURL"
    private static let zoomKey = "majal.mac.pageZoom"

    static var home: URL { MajalConfig.baseURL }

    /// The window's own web view.
    override convenience init() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        self.init(configuration: configuration, role: .main, parent: nil, startsInCheckout: false)
    }

    private init(configuration: WKWebViewConfiguration, role: Role, parent: MacWebController?, startsInCheckout: Bool) {
        self.role = role
        self.parent = parent
        self.policy = parent?.policy ?? MacNavigationPolicy(firstPartyHosts: [Self.home.host ?? "majal.web.app"])
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        inCheckout = startsInCheckout
        // (Observers do not run inside init.)
        if startsInCheckout { checkoutStartedAt = Date(); armCheckoutLimit() }
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.allowsMagnification = true
        web.underPageBackgroundColor = NSColor(name: nil) { appearance in
            let dark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            let (r, g, b) = KitColor.components(dark ? KitConfig.current.backgroundDark : KitConfig.current.backgroundLight)
            return NSColor(srgbRed: r, green: g, blue: b, alpha: 1)
        }
        #if DEBUG
        web.isInspectable = true
        #endif
        if role == .main {
            MacPrint.install(on: web, owner: self)
            ShellScript.install(on: web)
            let zoom = UserDefaults.standard.double(forKey: Self.zoomKey)
            if zoom >= 0.5, zoom <= 2 { web.pageZoom = zoom }
        }
        observers = [
            web.observe(\.estimatedProgress, options: [.new]) { [weak self] v, _ in
                let p = v.estimatedProgress
                Task { @MainActor in self?.progress = p }
            },
            web.observe(\.canGoBack, options: [.new]) { [weak self] v, _ in
                let b = v.canGoBack
                Task { @MainActor in self?.canGoBack = b }
            },
            web.observe(\.canGoForward, options: [.new]) { [weak self] v, _ in
                let b = v.canGoForward
                Task { @MainActor in self?.canGoForward = b }
            },
            web.observe(\.title, options: [.new]) { [weak self] v, _ in
                let t = v.title ?? ""
                Task { @MainActor in self?.title = t }
            },
            web.observe(\.url, options: [.new]) { [weak self] v, _ in
                let u = v.url
                Task { @MainActor in self?.urlChanged(u) }
            }
        ]
    }

    // MARK: Loading

    /// First load of the window: the page the person was on (the site's own, https), else the home page.
    func start(restoring: Bool) {
        guard role == .main, web.url == nil, !web.isLoading else { return }
        if restoring, let saved = UserDefaults.standard.string(forKey: Self.lastURLKey), let url = URL(string: saved),
           policy.isFirstParty(url), !url.path.isEmpty, url.path != "/" {
            load(url)
        } else {
            loadHome()
        }
    }

    func loadHome() { load(Self.home) }

    private func load(_ url: URL) {
        failure = nil
        web.load(URLRequest(url: url, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 45))
    }

    /// Reload what is on screen; with nothing loaded (a failed launch), load the home page.
    func reload() {
        if web.url?.scheme == "https", failure == nil { web.reload() } else { loadHome() }
    }

    func back() { if web.canGoBack { web.goBack() } }
    func forward() { if web.canGoForward { web.goForward() } }

    func openInBrowser() {
        let url = web.url.flatMap { $0.scheme == "https" ? $0 : nil } ?? Self.home
        NSWorkspace.shared.open(url)
    }

    /// Leaves a checkout and returns the window to the site: the last page of the site in this
    /// window's history, else its home page.
    func leaveCheckout() {
        guard inCheckout else { return }
        if role == .popup { close(); return }
        if let item = web.backForwardList.backList.last(where: { policy.isFirstParty($0.url) }) {
            web.go(to: item)
        } else {
            loadHome()
        }
    }

    // MARK: Page zoom (the web pages only; native screens follow the system text size)

    func zoom(by step: Double) { setZoom(web.pageZoom + step) }
    func resetZoom() { setZoom(1) }
    var pageZoom: Double { web.pageZoom }
    private func setZoom(_ value: Double) {
        let z = min(2, max(0.5, (value * 10).rounded() / 10))
        web.pageZoom = z
        UserDefaults.standard.set(z, forKey: Self.zoomKey)
        objectWillChange.send()
    }

    // MARK: Printing

    func printPage() {
        guard let window = web.window else { return }
        let info = NSPrintInfo.shared.copy() as? NSPrintInfo ?? NSPrintInfo.shared
        info.horizontalPagination = .fit
        info.isHorizontallyCentered = true
        info.isVerticallyCentered = false
        let operation = web.printOperation(with: info)
        operation.jobTitle = title.isEmpty ? ShellBrand.name : title
        operation.view?.frame = web.bounds
        operation.runModal(for: window, delegate: self, didRun: #selector(printDidRun(_:success:contextInfo:)), contextInfo: nil)
    }

    @objc private func printDidRun(_ operation: NSPrintOperation, success: Bool, contextInfo: UnsafeMutableRawPointer?) {
        web.evaluateJavaScript("window.dispatchEvent(new Event('afterprint'))", completionHandler: nil)
    }

    // MARK: Checkout limit

    private func armCheckoutLimit() {
        let started = checkoutStartedAt
        DispatchQueue.main.asyncAfter(deadline: .now() + MacNavigationPolicy.checkoutLimit + 1) { [weak self] in
            guard let self, self.inCheckout, self.checkoutStartedAt == started else { return }
            self.expireCheckout()
        }
    }

    /// A checkout still marked as running, but past its limit: the window is no longer held in the app.
    private func checkoutIsLive() -> Bool {
        guard inCheckout else { return false }
        if MacNavigationPolicy.checkoutAlive(startedAt: checkoutStartedAt) { return true }
        expireCheckout()
        return false
    }

    private func expireCheckout() {
        inCheckout = false
        (parent ?? self).note = MacNote(text: "انتهت مهلة صفحة الدفع. تحقّق من حالة طلبك في مجال قبل إعادة المحاولة.", tone: .problem)
    }

    /// The request comes from the main frame of the app's own page, in this web view.
    private func fromFirstParty(_ action: WKNavigationAction) -> Bool {
        let source: WKFrameInfo? = action.sourceFrame
        guard let source, source.isMainFrame, source.webView === web else { return false }
        return policy.isFirstPartyOrigin(scheme: source.securityOrigin.protocol, host: source.securityOrigin.host)
    }

    // MARK: Pop-ups

    func close() {
        guard role == .popup else { return }
        web.stopLoading()
        if parent?.popup === self { parent?.popup = nil }
    }

    // MARK: State

    private func urlChanged(_ url: URL?) {
        host = url?.host ?? ""
        guard role == .main, let url, policy.isFirstParty(url), !inCheckout else { return }
        // Never a query (a payment return carries its reference there): the path is enough to come back to.
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
        parts?.query = nil
        parts?.fragment = nil
        if let clean = parts?.url { UserDefaults.standard.set(clean.absoluteString, forKey: Self.lastURLKey) }
    }

    private func settle() {
        loading = web.isLoading
        let was = inCheckout
        inCheckout = policy.checkoutContinues(afterCommitting: web.url, wasInCheckout: was)
        if was && !inCheckout { checkoutEnded() }
    }

    /// The window is back on the site after a payment: every list reads again (the gateway's
    /// confirmation may land a moment later; the page keeps asking on its own as well).
    private func checkoutEnded() {
        if role == .popup {
            let parent = self.parent
            close()
            parent?.afterCheckout()
        } else {
            afterCheckout()
        }
    }

    private func afterCheckout() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { MajalNative.shared.dataChanged() }
    }

    private func fail(_ error: Error) {
        loading = false
        let e = error as NSError
        // Cancelled by a newer navigation, or turned into a download: not a failure.
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        if e.domain == "WebKitErrorDomain" && (e.code == 102 || e.code == 204) { return }
        inCheckout = policy.checkoutContinues(afterCommitting: web.url, wasInCheckout: inCheckout)
        // A page is already on screen: it stays, with a quiet note. Nothing on screen: the designed error state.
        let message = Self.message(for: e)
        if web.url == nil || web.url?.scheme != "https" || role == .popup && web.backForwardList.currentItem == nil {
            failure = message
        } else {
            note = MacNote(text: message, tone: .problem)
        }
    }

    static func message(for e: NSError) -> String {
        guard e.domain == NSURLErrorDomain else { return KitError.server(0, nil).message }
        switch e.code {
        case NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorDataNotAllowed, NSURLErrorInternationalRoamingOff:
            return KitError.offline.message
        case NSURLErrorTimedOut: return KitError.timeout.message
        case NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost, NSURLErrorDNSLookupFailed:
            return "تعذّر الوصول إلى الخادم. تحقّق من اتصالك ثم أعد المحاولة."
        case NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasBadDate,
             NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid:
            return "تعذّر إنشاء اتصال آمن بالخادم."
        default: return KitError.server(0, nil).message
        }
    }
}

/// A short line the person reads at the bottom of the window (a download saved, a page that would not load).
struct MacNote: Identifiable, Equatable {
    enum Tone { case done, problem }
    let id = UUID()
    var text: String
    var tone: Tone
    /// A saved file, to show in Finder.
    var file: URL?
}

// MARK: - Navigation

extension MacWebController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { decisionHandler(.download); return }
        let url = action.request.url
        let method = action.request.httpMethod
        guard let frame = action.targetFrame else {
            // A new window. Allowed ones reach `createWebViewWith` next.
            switch policy.popup(url: url, method: method, fromFirstParty: fromFirstParty(action)) {
            case .child, .childCheckout: decisionHandler(.allow)
            case .external:
                if let url { NSWorkspace.shared.open(url) }
                decisionHandler(.cancel)
            case .cancel: decisionHandler(.cancel)
            }
            return
        }
        let live = frame.isMainFrame ? checkoutIsLive() : inCheckout
        switch policy.decide(url: url, isMainFrame: frame.isMainFrame, method: method, inCheckout: live, fromFirstParty: fromFirstParty(action)) {
        case .allow: decisionHandler(.allow)
        case .allowStartingCheckout:
            inCheckout = true
            decisionHandler(.allow)
        case .external:
            if let url { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
            // A pop-up whose first page belongs in the browser has nothing left to show.
            if role == .popup, web.backForwardList.currentItem == nil { close() }
        case .cancel: decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void) {
        if let http = response.response as? HTTPURLResponse,
           let disposition = http.value(forHTTPHeaderField: "Content-Disposition"), disposition.lowercased().hasPrefix("attachment") {
            decisionHandler(.download); return
        }
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        loading = true
        if failure != nil { failure = nil }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { settle() }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { settle(); loading = false }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { fail(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { fail(error) }

    /// The web process died (memory pressure): bring the page back rather than leave a blank window.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if role == .popup { close() } else if inCheckout { note = MacNote(text: "توقّفت صفحة الدفع. تحقّق من حالة طلبك قبل إعادة المحاولة.", tone: .problem); inCheckout = false; loadHome() } else { reload() }
    }
}

// MARK: - Panels, file inputs, pop-ups, permissions

extension MacWebController: WKUIDelegate {
    private func pageName(_ frame: WKFrameInfo) -> String {
        let h = frame.securityOrigin.host
        return policy.firstPartyHosts.contains(h.lowercased()) || h.isEmpty ? ShellBrand.name : h
    }

    private func present(_ alert: NSAlert, then: @escaping @MainActor (NSApplication.ModalResponse) -> Void) {
        if let window = web.window {
            alert.beginSheetModal(for: window) { r in Task { @MainActor in then(r) } }
        } else {
            then(alert.runModal())
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
        let alert = NSAlert()
        alert.messageText = pageName(frame)
        alert.informativeText = message
        alert.addButton(withTitle: "حسناً")
        present(alert) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = pageName(frame)
        alert.informativeText = message
        alert.addButton(withTitle: "موافق")
        alert.addButton(withTitle: "إلغاء")
        present(alert) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = pageName(frame)
        alert.informativeText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.stringValue = defaultText ?? ""
        field.alignment = .natural
        alert.accessoryView = field
        alert.addButton(withTitle: "موافق")
        alert.addButton(withTitle: "إلغاء")
        alert.window.initialFirstResponder = field
        present(alert) { completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    /// `<input type="file">`.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        panel.prompt = "اختيار"
        let done: @MainActor (NSApplication.ModalResponse) -> Void = { completionHandler($0 == .OK ? panel.urls : nil) }
        if let window = web.window {
            panel.beginSheetModal(for: window) { r in Task { @MainActor in done(r) } }
        } else {
            done(panel.runModal())
        }
    }

    /// `window.open` / `target=_blank` that the policy keeps in the app: a real child web view, in a sheet.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // Only the main frame of the app's own page may open a window inside the app.
        guard fromFirstParty(action) else { return nil }
        let verdict = policy.popup(url: action.request.url, method: action.request.httpMethod, fromFirstParty: true)
        guard verdict == .child || verdict == .childCheckout else { return nil }
        // One sheet at a time, owned by the window's own web view: a second pop-up replaces the first.
        let owner = parent ?? self
        owner.popup?.close()
        // The child never shares the window's script channel (the shell's messages, the print bridge).
        configuration.userContentController = WKUserContentController()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        let child = MacWebController(configuration: configuration, role: .popup, parent: owner, startsInCheckout: verdict == .childCheckout)
        owner.popup = child
        return child.web
    }

    func webViewDidClose(_ webView: WKWebView) { close() }

    /// The site uses neither the camera nor the microphone; the app carries no entitlement for them.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }
}

// MARK: - Downloads: a save panel that opens on Downloads

extension MacWebController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping @MainActor (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.nameFieldStringValue = MacDownloadName.sanitized(suggestedFilename)
        panel.canCreateDirectories = true
        panel.prompt = "حفظ"
        panel.title = "حفظ الملف"
        let key = ObjectIdentifier(download)
        let done: @MainActor (NSApplication.ModalResponse) -> Void = { [weak self] r in
            guard r == .OK, let url = panel.url else { completionHandler(nil); return }
            // The panel already asked before replacing; WebKit refuses a destination that exists.
            try? FileManager.default.removeItem(at: url)
            self?.downloads[key] = url
            completionHandler(url)
        }
        if let window = (parent?.web.window ?? web.window) {
            panel.beginSheetModal(for: window) { r in Task { @MainActor in done(r) } }
        } else {
            done(panel.runModal())
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        let url = downloads.removeValue(forKey: ObjectIdentifier(download))
        let target = parent ?? self
        target.note = MacNote(text: url.map { "حُفظ الملف «\($0.lastPathComponent)»." } ?? "اكتمل التنزيل.", tone: .done, file: url)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads.removeValue(forKey: ObjectIdentifier(download))
        if (error as NSError).code == NSURLErrorCancelled { return }
        (parent ?? self).note = MacNote(text: "تعذّر تنزيل الملف.", tone: .problem)
    }
}

// MARK: - window.print()

/// `window.print()` does nothing inside WKWebView. The page keeps calling it (statements, receipts);
/// this hands it to the Mac print panel, which prints the page with its own @media print rules and
/// offers «حفظ كـ PDF».
enum MacPrint {
    static let handlerName = "nativePrint"

    @MainActor
    static func install(on webView: WKWebView, owner: MacWebController) {
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: handlerName)
        controller.add(Handler(owner: owner), name: handlerName)
        let js = "window.print = function () { try { window.webkit.messageHandlers.\(handlerName).postMessage(1); } catch (e) {} };"
        controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    private final class Handler: NSObject, WKScriptMessageHandler {
        weak var owner: MacWebController?
        init(owner: MacWebController) { self.owner = owner }
        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            // The main frame of the window's own web view, on the app's own site; nothing else may ask.
            guard message.frameInfo.isMainFrame else { return }
            let source = message.webView
            let origin = message.frameInfo.securityOrigin
            let scheme = origin.protocol, host = origin.host
            Task { @MainActor [weak owner] in
                guard let owner, owner.web === source, owner.policy.isFirstPartyOrigin(scheme: scheme, host: host) else { return }
                owner.printPage()
            }
        }
    }
}

// MARK: - SwiftUI host for a pop-up's web view

struct MacWebViewHost: NSViewRepresentable {
    let web: WKWebView
    func makeNSView(context: Context) -> NSView {
        let box = NSView()
        web.removeFromSuperview()
        web.frame = box.bounds
        web.autoresizingMask = [.width, .height]
        box.addSubview(web)
        return box
    }
    func updateNSView(_ nsView: NSView, context: Context) {}
}
