import Foundation

// MARK: - Where a navigation of the Mac web container may go
//
// Pure rules, no WebKit: unit-tested in apple/NativeTests (MacPolicyTests).
//
// · Only MAIN-FRAME navigations are judged. Sub-frames (a bank's 3-D Secure frame, an embedded
//   widget) load whatever their page asks for.
// · The app's own site stays in the window. Any other https page opens in the default browser.
// · Payment is the exception, and it is all-or-nothing: once the page sends the window to a
//   payment gateway, EVERY main-frame navigation stays in the app (gateway → bank → 3-D Secure →
//   gateway → back to the site), whatever the host and whatever the method. A step of a checkout
//   is never handed to the browser half way: a POST would arrive there without its body.
//   The session ends when the window is back on the app's own site.

enum MacNavigationVerdict: Equatable {
    /// Load it in the web view.
    case allow
    /// Load it in the web view, and from now on this is a checkout session.
    case allowStartingCheckout
    /// Not for the app: open it in the default browser (or the mail / phone app).
    case external
    /// Drop it.
    case cancel
}

struct MacNavigationPolicy: Equatable {
    /// The app's own site (capacitor.config.json `server.url`).
    var firstPartyHosts: Set<String>
    /// Where a checkout begins: the gateways the server can answer with (server/payments.ts).
    /// A sub-domain of one of these counts.
    var checkoutHosts: Set<String> = ["myfatoorah.com", "lemonsqueezy.com"]

    init(firstPartyHosts: Set<String>, checkoutHosts: Set<String>? = nil) {
        self.firstPartyHosts = Set(firstPartyHosts.map { $0.lowercased() })
        if let checkoutHosts { self.checkoutHosts = Set(checkoutHosts.map { $0.lowercased() }) }
    }

    func isFirstParty(_ url: URL?) -> Bool {
        guard let url, url.scheme?.lowercased() == "https", let host = url.host?.lowercased() else { return false }
        return firstPartyHosts.contains(host)
    }

    func isCheckoutStart(_ url: URL?) -> Bool {
        guard let url, url.scheme?.lowercased() == "https", let host = url.host?.lowercased() else { return false }
        return checkoutHosts.contains { host == $0 || host.hasSuffix("." + $0) }
    }

    /// - Parameters:
    ///   - isMainFrame: the navigation replaces the window's page (nil target frames are popups and
    ///     are judged by `popup`).
    ///   - method: the HTTP method of the request.
    ///   - inCheckout: a checkout session is running in this web view.
    func decide(url: URL?, isMainFrame: Bool, method: String?, inCheckout: Bool) -> MacNavigationVerdict {
        guard let url, let scheme = url.scheme?.lowercased() else { return .cancel }
        if !isMainFrame {
            // Frames are not the window: never judged by the allowlist, never sent to the browser.
            return ["https", "about", "blob", "data"].contains(scheme) ? .allow : .cancel
        }
        switch scheme {
        case "about", "blob": return .allow
        case "mailto", "tel": return inCheckout ? .cancel : .external
        case "https": break
        default: return .cancel
        }
        if isFirstParty(url) { return .allow }
        if inCheckout { return .allow }
        if isCheckoutStart(url) { return .allowStartingCheckout }
        // A form or a script posting the window to another site is a flow in progress: the browser
        // cannot continue it, so it stays here, treated as a checkout.
        let m = (method ?? "GET").uppercased()
        if m != "GET" && m != "HEAD" { return .allowStartingCheckout }
        return .external
    }

    enum PopupVerdict: Equatable {
        /// A child web view inside the app (the site's own page).
        case child
        /// A child web view that is a checkout session from its first request.
        case childCheckout
        case external
        case cancel
    }

    /// `window.open` / `target=_blank`.
    func popup(url: URL?, method: String?, inCheckout: Bool) -> PopupVerdict {
        guard let url, let scheme = url.scheme?.lowercased() else { return inCheckout ? .childCheckout : .child }
        switch scheme {
        case "about", "blob": return inCheckout ? .childCheckout : .child
        case "mailto", "tel": return .external
        case "https": break
        default: return .cancel
        }
        if inCheckout { return .childCheckout }
        if isCheckoutStart(url) { return .childCheckout }
        if isFirstParty(url) { return .child }
        let m = (method ?? "GET").uppercased()
        if m != "GET" && m != "HEAD" { return .childCheckout }
        return .external
    }

    /// After a main-frame page has committed: is the checkout session still on?
    func checkoutContinues(afterCommitting url: URL?, wasInCheckout: Bool) -> Bool {
        guard wasInCheckout else { return false }
        return !isFirstParty(url)
    }
}

// MARK: - Downloads

enum MacDownloadName {
    /// A file name that is safe to offer in a save panel: no path, no control characters, never empty.
    static func sanitized(_ suggested: String?, fallback: String = "majal-download") -> String {
        var name = (suggested ?? "").precomposedStringWithCanonicalMapping
        name = name.components(separatedBy: CharacterSet(charactersIn: "/\\:")).last ?? ""
        name = String(name.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) })
        name = name.trimmingCharacters(in: CharacterSet(charactersIn: ". ").union(.whitespacesAndNewlines))
        if name.isEmpty { return fallback }
        if name.count > 120 {
            let ext = (name as NSString).pathExtension
            let base = String((name as NSString).deletingPathExtension.prefix(100))
            name = ext.isEmpty ? base : base + "." + String(ext.prefix(12))
        }
        return name
    }
}

// MARK: - Sidebar grouping and shortcuts

struct MacSection: Equatable {
    var title: String
    var ids: [String]
}

enum MacSidebarLogic {
    /// Destinations grouped as the page groups them, in the page's order (the first group may be untitled).
    static func sections(_ items: [(id: String, group: String)]) -> [MacSection] {
        var out: [MacSection] = []
        for item in items {
            if let i = out.firstIndex(where: { $0.title == item.group }) { out[i].ids.append(item.id) }
            else { out.append(MacSection(title: item.group, ids: [item.id])) }
        }
        return out
    }

    /// ⌘1…⌘9 for the first nine destinations.
    static func shortcut(at index: Int) -> Character? {
        (0..<9).contains(index) ? Character(String(index + 1)) : nil
    }

    /// What to restore at launch: the remembered section if the page still offers it, else what the page shows.
    static func restored(_ remembered: String?, among ids: [String], active: String?) -> String? {
        if let remembered, ids.contains(remembered) { return remembered }
        if let active, ids.contains(active) { return active }
        return ids.first
    }
}
