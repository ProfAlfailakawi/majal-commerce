import Foundation
import WebKit

/// Decides what a failed page load means before Capacitor is told about it.
///
/// Capacitor opens the bundled outage page (`errorPath`) for every failed navigation, including one the app itself
/// replaced: opening the last page and then the home page cancels the first load (NSURLErrorCancelled), and that alone
/// showed «لا اتصال» on a working connection until the person pressed «إعادة المحاولة» once or twice.
/// Here a replaced load is ignored, a passing failure is retried quietly, and only a real outage reaches Capacitor.
/// Everything else goes to Capacitor's own delegate unchanged.
final class LaunchGuard: NSObject, WKNavigationDelegate {

    enum Verdict: Equatable { case ignore, retry(after: TimeInterval), outage }

    /// Quiet retries before the outage page: a radio that is still waking up answers within these.
    static let quietRetries: [TimeInterval] = [0.5, 1.5]

    static func verdict(domain: String, code: Int, online: Bool, attempt: Int) -> Verdict {
        if domain == NSURLErrorDomain, code == NSURLErrorCancelled { return .ignore }
        // 102: the load became a download or was handed to another app. 204: the content is played by a plug-in.
        if domain == "WebKitErrorDomain", code == 102 || code == 204 { return .ignore }
        guard domain == NSURLErrorDomain, online, attempt < quietRetries.count else { return .outage }
        switch code {
        case NSURLErrorBadURL, NSURLErrorUnsupportedURL, NSURLErrorHTTPTooManyRedirects,
             NSURLErrorAppTransportSecurityRequiresSecureConnection, NSURLErrorServerCertificateUntrusted:
            return .outage // The same answer every time: asking again only delays the page.
        default:
            return .retry(after: quietRetries[attempt])
        }
    }

    private weak var webView: WKWebView?
    private weak var capacitor: (NSObject & WKNavigationDelegate)?
    private let isOnline: () -> Bool
    private var attempt = 0
    private var waiting: DispatchWorkItem?
    private static var key: UInt8 = 0

    /// Puts the guard in front of Capacitor's delegate. The web view keeps it alive (its own delegate link is weak).
    @discardableResult
    static func install(on webView: WKWebView, isOnline: @escaping () -> Bool) -> LaunchGuard? {
        guard let capacitor = webView.navigationDelegate as? (NSObject & WKNavigationDelegate), !(capacitor is LaunchGuard) else { return nil }
        let shield = LaunchGuard(webView: webView, capacitor: capacitor, isOnline: isOnline)
        objc_setAssociatedObject(webView, &key, shield, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        webView.navigationDelegate = shield
        return shield
    }

    private init(webView: WKWebView, capacitor: NSObject & WKNavigationDelegate, isOnline: @escaping () -> Bool) {
        self.webView = webView
        self.capacitor = capacitor
        self.isOnline = isOnline
    }

    // MARK: The rest of the delegate stays Capacitor's

    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || (capacitor?.responds(to: selector) ?? false)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        if let capacitor, capacitor.responds(to: selector) { return capacitor }
        return super.forwardingTarget(for: selector)
    }

    // MARK: Loads

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        waiting?.cancel()
        waiting = nil
        capacitor?.webView?(webView, didStartProvisionalNavigation: navigation)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView.url?.scheme == "https" { attempt = 0 }
        capacitor?.webView?(webView, didFinish: navigation)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let failure = error as NSError
        switch Self.verdict(domain: failure.domain, code: failure.code, online: isOnline(), attempt: attempt) {
        case .ignore:
            return
        case .retry(let delay):
            guard let address = failure.userInfo[NSURLErrorFailingURLErrorKey] as? URL, address.scheme == "https" else { break }
            attempt += 1
            let again = DispatchWorkItem { [weak webView] in _ = webView?.load(URLRequest(url: address)) }
            waiting?.cancel()
            waiting = again
            DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: again)
            return
        case .outage:
            break
        }
        attempt = 0
        capacitor?.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        let failure = error as NSError
        if Self.verdict(domain: failure.domain, code: failure.code, online: true, attempt: Self.quietRetries.count) == .ignore { return }
        capacitor?.webView?(webView, didFail: navigation, withError: error)
    }
}
