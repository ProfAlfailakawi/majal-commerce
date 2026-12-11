import Foundation

// MARK: - «حسابٌ واحد»: the pure rules of the Apple/Google sign-in sheet
//
// The page (src/lib/linkedSignInClient.ts) registers a PKCE challenge with the server, then posts
// `{challenge}` to the `majalIdentity` handler. The app opens an ASWebAuthenticationSession on
// https://majal.web.app/api/v1/auth/identity/app/start?challenge=…, which ends on
// https://majal.web.app/app-handoff/done#code=… (or #error=…). Only this app can receive that https
// callback (webcredentials in its associated domains), and the code is useless without the verifier the
// page kept. The result goes back to the page as a `majal-identity` CustomEvent carrying the challenge.
// UI-free and Foundation-only, so apple/NativeTests runs this very file.

enum IdentitySheetLogic {
    /// Registered only on iOS 17.4+ (https callbacks); the page shows the buttons only when it exists.
    static let handlerName = "majalIdentity"
    static let eventName = "majal-identity"
    static let host = "majal.web.app"
    static let startPath = "/api/v1/auth/identity/app/start"
    static let callbackPath = "/app-handoff/done"
    static let challengeLength = 43

    enum Outcome: Equatable {
        case code(String)
        case error(String)
    }

    /// Message body must be `{ challenge: <43 chars of A-Za-z0-9_-> }`; anything else is ignored.
    static func validChallenge(from body: Any) -> String? {
        guard let dict = body as? [String: Any], let value = dict["challenge"] as? String else { return nil }
        return isToken(value) ? value : nil
    }

    static func isToken(_ value: String) -> Bool {
        let scalars = Array(value.unicodeScalars)
        guard scalars.count == challengeLength else { return false }
        return scalars.allSatisfy { s in
            (s.value >= 0x41 && s.value <= 0x5A) || (s.value >= 0x61 && s.value <= 0x7A)
                || (s.value >= 0x30 && s.value <= 0x39) || s == "_" || s == "-"
        }
    }

    /// Only our own page, in the main frame, over https, may open the sheet.
    static func isTrustedSender(scheme: String, host senderHost: String, isMainFrame: Bool) -> Bool {
        isMainFrame && scheme == "https" && senderHost == host
    }

    static func startURL(challenge: String) -> URL? {
        guard isToken(challenge) else { return nil }
        var c = URLComponents()
        c.scheme = "https"
        c.host = host
        c.path = startPath
        c.queryItems = [URLQueryItem(name: "challenge", value: challenge)]
        return c.url
    }

    /// The callback must be our host and exact path over https; nothing else counts.
    static func isCallback(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", url.host == host, url.path == callbackPath else { return false }
        return true
    }

    /// The result lives in the fragment, so the one-time code never reaches a server or an access log.
    /// error=… wins over code=…; a code must look like a ticket; anything else is a failure.
    static func outcome(callbackURL: URL?, failed: Bool, cancelled: Bool) -> Outcome {
        if cancelled { return .error("cancelled") }
        if failed { return .error("failed") }
        guard isCallback(callbackURL), let url = callbackURL,
              let fragment = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedFragment,
              !fragment.isEmpty else { return .error("failed") }
        var c = URLComponents()
        c.percentEncodedQuery = fragment
        let items = c.queryItems ?? []
        if let err = items.first(where: { $0.name == "error" })?.value, !err.isEmpty {
            return .error(isSafeWord(err) ? err : "failed")
        }
        if let code = items.first(where: { $0.name == "code" })?.value, isToken(code) { return .code(code) }
        return .error("failed")
    }

    /// Outcome words are lowercase letters and dashes (`not-linked`, `expired`…).
    private static func isSafeWord(_ value: String) -> Bool {
        !value.isEmpty && value.count <= 32 && value.unicodeScalars.allSatisfy { ($0.value >= 0x61 && $0.value <= 0x7A) || $0 == "-" }
    }

    /// JS for the page. Values are JSON-encoded, never concatenated raw.
    static func script(for outcome: Outcome, challenge: String) -> String {
        var detail: [String: String] = ["challenge": isToken(challenge) ? challenge : ""]
        switch outcome {
        case .code(let code): detail["code"] = code
        case .error(let error): detail["error"] = error
        }
        let data = (try? JSONSerialization.data(withJSONObject: detail, options: [.sortedKeys])) ?? Data("{\"error\":\"failed\"}".utf8)
        let json = String(decoding: data, as: UTF8.self)
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        return "window.dispatchEvent(new CustomEvent('\(eventName)',{detail:\(json)}))"
    }
}
