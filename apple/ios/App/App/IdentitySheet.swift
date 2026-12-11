import UIKit
import WebKit
import AuthenticationServices

/// «حسابٌ واحد»: opens the Apple/Google sign-in sheet for the page and reports back.
/// The page posts `{challenge}` to `webkit.messageHandlers.majalIdentity`; the sheet runs in an
/// ASWebAuthenticationSession (Safari's cookies, Apple's and Google's own pages — never inside the
/// web view) and must finish on https://majal.web.app/app-handoff/done. The page then redeems the
/// one-time code with the PKCE verifier it kept. Rules: Screens/Logic/IdentitySheetLogic.swift.
/// Holds the web view weakly; WKUserContentController holds this handler, so no retain cycle.
@available(iOS 17.4, *)
final class IdentitySheetHandler: NSObject, WKScriptMessageHandler, ASWebAuthenticationPresentationContextProviding {
    private weak var webView: WKWebView?
    private var session: ASWebAuthenticationSession?

    /// Registers the handler only where the https callback exists (iOS 17.4+). Older iOS never gets
    /// the handler, so the page hides the buttons there instead of using a custom-scheme callback.
    static func install(on webView: WKWebView) {
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: IdentitySheetLogic.handlerName)
        controller.add(IdentitySheetHandler(webView: webView), name: IdentitySheetLogic.handlerName)
    }

    private init(webView: WKWebView) {
        self.webView = webView
        super.init()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.name == IdentitySheetLogic.handlerName,
              IdentitySheetLogic.isTrustedSender(scheme: origin.protocol, host: origin.host, isMainFrame: message.frameInfo.isMainFrame),
              let challenge = IdentitySheetLogic.validChallenge(from: message.body),
              let url = IdentitySheetLogic.startURL(challenge: challenge) else { return }
        DispatchQueue.main.async { [weak self] in self?.start(url, challenge: challenge) }
    }

    private func start(_ url: URL, challenge: String) {
        guard session == nil else { return report(.error("too-many"), challenge: challenge) } // one sheet at a time
        let session = ASWebAuthenticationSession(
            url: url,
            callback: .https(host: IdentitySheetLogic.host, path: IdentitySheetLogic.callbackPath)
        ) { [weak self] callbackURL, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.session = nil
                let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                let outcome = IdentitySheetLogic.outcome(callbackURL: callbackURL, failed: error != nil, cancelled: cancelled)
                self.report(outcome, challenge: challenge)
            }
        }
        session.prefersEphemeralWebBrowserSession = false // Safari's Apple/Google sign-in carries over
        session.presentationContextProvider = self
        self.session = session
        if !session.start() {
            self.session = nil
            report(.error("failed"), challenge: challenge)
        }
    }

    private func report(_ outcome: IdentitySheetLogic.Outcome, challenge: String) {
        webView?.evaluateJavaScript(IdentitySheetLogic.script(for: outcome, challenge: challenge), completionHandler: nil)
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        webView?.window ?? ASPresentationAnchor()
    }
}
