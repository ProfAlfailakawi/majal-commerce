import SwiftUI
import WebKit
import Combine

// MARK: - مجال's identity for the shared kit

enum MajalConfig {
    /// The address the web view loads (capacitor.config.json `server.url`): the app's own server.
    static let baseURL: URL = {
        if let url = Bundle.main.url(forResource: "capacitor.config", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let s = (o["server"] as? [String: Any])?["url"] as? String, let u = URL(string: s) { return u }
        return URL(string: "https://majal.web.app")!
    }()

    /// Call once at launch, before anything reads `KitConfig.current` or `KitTheme`.
    /// The colours are the page's own tokens (src/index.css: ink-800 #0B1220 ground, gold-500 #C7A55B in the dark theme,
    /// the light theme's #F7F4EC cream and #8A6A2C gold, the status hues at the depth the light theme remaps them to), not new ones.
    static func install() {
        KitConfig.current = KitConfig(
            appName: "مجال", baseURL: baseURL,
            accentLight: "#8A6A2C", accentDark: "#C7A55B",
            backgroundLight: "#F7F4EC", backgroundDark: "#0B1220", cacheNamespace: "majal",
            identityPath: "/api/v1/auth/me", identityKeyPath: ["user", "id"],
            loginPath: "/api/v1/auth/login", logoutPath: "/api/v1/auth/logout", sessionCookieName: "majal_session")
        KitConfig.english = false
        KitTheme.palette = KitPalette(
            surface: ("#FFFFFF", "#111A2C"), surfaceRaised: ("#F1ECE0", "#18243A"),
            separator: ("#DCD5C3", "#25314A"),
            textPrimary: ("#0B1220", "#F8FAFC"), textSecondary: ("#3F4B5E", "#A7B2C4"),
            success: ("#065F46", "#6EE7B7"), warning: ("#92400E", "#FCD34D"),
            danger: ("#BE123C", "#FDA4AF"), info: ("#0369A1", "#7DD3FC"))
    }
}

// MARK: - Requests travel through the page

/// Every native request is made by the page itself (`window.fetch` in the web view), not by a second network
/// stack. The session is an HttpOnly cookie and the CSRF token lives in the page's memory (production sends no readable
/// CSRF cookie): going through the page keeps both exactly where they are (the app never reads either), and a renewed
/// session needs no bridge. Sign-in, payment, print, downloads and every screen that is not native stay in the page.
final class MajalWebTransport: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool {
        guard let host = request.url?.host, host == KitConfig.current.baseURL.host else { return false }
        return request.value(forHTTPHeaderField: "X-Kit-Direct") == nil
    }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() { work?.cancel() }

    private var work: Task<Void, Never>?

    override func startLoading() {
        let request = self.request
        work = Task { [weak self] in
            let outcome = await Self.run(request)
            guard let self, !Task.isCancelled else { return }
            switch outcome {
            case .failure(let code):
                self.client?.urlProtocol(self, didFailWithError: URLError(code))
            case .success(let status, let type, let data):
                let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1",
                                               headerFields: ["Content-Type": type])!
                self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
                self.client?.urlProtocol(self, didLoad: data)
                self.client?.urlProtocolDidFinishLoading(self)
            }
        }
    }

    enum Outcome { case success(Int, String, Data); case failure(URLError.Code) }

    static func body(of request: URLRequest) -> String? {
        if let d = request.httpBody { return String(decoding: d, as: UTF8.self) }
        guard let stream = request.httpBodyStream else { return nil }
        stream.open(); defer { stream.close() }
        var data = Data(); var buffer = [UInt8](repeating: 0, count: 8192)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return String(decoding: data, as: UTF8.self)
    }

    /// Only these travel from native; the page adds its own (the CSRF token) on top.
    static let forwardedHeaders: Set<String> = ["accept", "content-type", "idempotency-key"]

    @MainActor
    static func run(_ request: URLRequest) async -> Outcome {
        guard let url = request.url, let webView = ShellModel.shared.bridge.webView else { return .failure(.notConnectedToInternet) }
        var headers: [String: String] = [:]
        for (k, v) in request.allHTTPHeaderFields ?? [:] where forwardedHeaders.contains(k.lowercased()) { headers[k] = v }
        let path = (url.path.isEmpty ? "/" : url.path) + (url.query.map { "?" + $0 } ?? "")
        let args: [String: Any] = [
            "method": request.httpMethod ?? "GET", "path": path, "headers": headers,
            "body": body(of: request).map { $0 as Any } ?? NSNull(),
            "host": url.host ?? "", "timeout": max(5, request.timeoutInterval)
        ]
        do {
            let any = try await webView.callAsyncJavaScript(script, arguments: args, in: nil, contentWorld: .page)
            guard let d = any as? [String: Any], let status = (d["status"] as? NSNumber)?.intValue else { return .failure(.networkConnectionLost) }
            switch status {
            case -1: return .failure(.notConnectedToInternet)
            case -2: return .failure(.timedOut)
            case -3: return .failure(.networkConnectionLost)
            default:
                return .success(status, (d["type"] as? String) ?? "application/json", Data(((d["text"] as? String) ?? "").utf8))
            }
        } catch {
            // The page was navigating or reloading while we asked.
            return .failure(.networkConnectionLost)
        }
    }

    /// Runs inside the page, with the page's own credentials: the session cookie and the headers the page publishes
    /// through `window.__nativeAuth` (src/native/nativeData.ts: the CSRF token). They are applied here and never returned to Swift.
    static let script = #"""
    if (location.hostname !== host) return { status: -1 };
    const h = Object.assign({}, headers);
    try { const a = window.__nativeAuth; if (a && typeof a.headers === 'function') Object.assign(h, a.headers()); } catch (e) {}
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout * 1000);
    try {
      const init = { method: method, headers: h, credentials: 'same-origin', cache: 'no-store', signal: ctl.signal };
      if (body !== null && method !== 'GET' && method !== 'HEAD') init.body = body;
      const r = await fetch(path, init);
      const text = await r.text();
      return { status: r.status, type: r.headers.get('content-type') || 'application/json', text: text };
    } catch (e) {
      return { status: (e && e.name === 'AbortError') ? -2 : -3 };
    } finally { clearTimeout(timer); }
    """#
}

// MARK: - The page, as the native screens see it

extension Notification.Name {
    /// A native action changed what the lists show (an order fulfilled, a stock set, a decision): screens read again.
    static let majalDataChanged = Notification.Name("MajalDataChanged")
}

/// The native screens, and the destination each one replaces. The ids are what the page publishes in `window.__nativeNav`
/// (src/components/Navbar.tsx): a platform surface by its own id, a portal section as «SURFACE:TAB».
enum MajalScreen: String, CaseIterable {
    case market = "CONSUMER"
    case warRoom = "HOST:WAR_ROOM"
    case approvals = "ADMIN:APPROVALS"
    /// The supplier's home. (The creator's root, «CREATOR», is the page: its home tab holds the passport, the radar,
    /// recipe access requests and the new-product wizard, which a native earnings card stood in front of.)
    case supplierHome = "SUPPLIER"

    var root: String { rawValue }

    /// Only the people the page itself shows this destination to; everyone else (and a visitor) keeps the page.
    /// Web-first (Dec 9 2026, owner: «كل الويب جميل… التطبيقات تلوث بصري»): every destination shows the
    /// app's own page inside the native chrome (tab bar, Duo rail, widgets, Live Activities, Siri, share).
    /// A screen returns here only once it is proven more beautiful than its page; the Swift screens stay
    /// compiled so that is a one-line change.
    static let nativeScreens: Set<MajalScreen> = []

    func isAvailable(role: String?, accountType: String? = nil, signedIn: Bool, demo: Bool) -> Bool {
        guard Self.nativeScreens.contains(self) else { return false }
        guard signedIn, !demo else { return false }
        switch self {
        case .market: return true
        case .warRoom: return MRole.isHost(role)
        case .approvals: return MRole.isAdmin(role)
        case .supplierHome: return MRoleHome.isSupplier(accountType: accountType) && !MRole.isHost(role) && !MRole.isAdmin(role)
        }
    }
}

@MainActor
final class MajalNative: ObservableObject {
    static let shared = MajalNative()

    let session: KitSession
    /// Who the page says is signed in (nil: a visitor, or the page has not said yet).
    @Published private(set) var account: String?
    @Published private(set) var role: String?
    @Published private(set) var accountType: String?
    @Published private(set) var demo = false
    /// The page has published its data at least once (so «visitor» is a fact, not a wait).
    @Published private(set) var settled = false
    /// Unread notifications (the bell's badge), read by the screens that show a bell.
    @Published var unread = 0

    /// Native destinations whose person chose «افتح في الويب»: the page is on screen there, not the native bar.
    @Published var webForced: Set<String> = []

    /// The destination shows a native navigation bar of its own (which carries the sidebar toggle in a split view).
    func hasNativeBar(for id: String?) -> Bool {
        guard let id, let screen = MajalScreen(rawValue: id), screen.isAvailable(role: role, accountType: accountType, signedIn: isSignedIn, demo: demo) else { return false }
        return !webForced.contains(id)
    }

    private var sawSignedIn = false
    private static let lastAccountKey = "majal.native.lastAccount"
    private var expiry: AnyCancellable?

    var api: KitAPI { session.api }
    var store: KitStore { session.store }

    init() {
        MajalConfig.install()
        let cfg = URLSessionConfiguration.default
        cfg.protocolClasses = [MajalWebTransport.self] + (cfg.protocolClasses ?? [])
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        session = KitSession(config: KitConfig.current, configuration: cfg)
        // The last signed-in person keeps their folder until the page says otherwise.
        if let last = UserDefaults.standard.string(forKey: Self.lastAccountKey) { store.identity = last; account = last }
        // A 401 on a native request: the page learns it too, so it shows its own sign-in instead of a stale screen.
        expiry = NotificationCenter.default.publisher(for: KitSession.didExpire).sink { [weak self] _ in
            Task { @MainActor in self?.refreshPage() }
        }
        #if canImport(UIKit)
        comeBack = NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification).sink { [weak self] _ in
            Task { @MainActor in self?.refreshOutside(force: true) }
        }
        #endif
    }
    private var comeBack: AnyCancellable?

    /// Called by the shell every time the page publishes.
    func receive(data: MPageData?) {
        guard let data else { return }
        // A different role on the same account (a host stepping down, an administrator removed) never keeps the last role's reading on the widget.
        if let old = role, let new = data.role, old != new { MajalCompanion.shared.forget() }
        if role != data.role { role = data.role }
        if accountType != data.accountType { accountType = data.accountType }
        if demo != data.demo { demo = data.demo }
        adopt(account: data.authenticated ? data.account : nil, expired: data.expired)
        if !settled { settled = true }
        refreshOutside()
    }

    // MARK: What leaves the app, read by the model (web-first)

    private var outsideKey: String?
    private var lastOutside = Date.distantPast
    private var outsideTask: Task<Void, Never>?

    /// Every destination is the page now, so no native screen reads the data that feeds the widget's briefing,
    /// Spotlight and the Live Activity any more: it is read here, once per person and role, and again when the
    /// app comes back (at most every 30 seconds). The same readers the screens used, so nothing new leaves the app.
    func refreshOutside(force: Bool = false) {
        guard isSignedIn, !demo else { return }
        let key = [account ?? "", role ?? "", accountType ?? ""].joined(separator: "|")
        if key == outsideKey, !force || Date().timeIntervalSince(lastOutside) < 30 { return }
        outsideKey = key
        lastOutside = Date()
        outsideTask?.cancel()
        let role = self.role
        outsideTask = Task { @MainActor in
            await majalRefreshUnread()   // the rail bell's badge
            // Phase 7: the one card the server picks for this person. Concurrent with the readings below: a slow answer never delays them
            // (Phase 1 stands down only once the answer is in, and only while the chosen card is held).
            let cards = Task { @MainActor in
                _ = try? await withThrowingTaskGroup(of: Void.self) { group in
                    group.addTask { await MajalLive.shared.refreshCards() }
                    group.addTask { try await Task.sleep(nanoseconds: 8_000_000_000); throw CancellationError() }
                    _ = try await group.next(); group.cancelAll()
                }
            }
            await MajalMarketModel().load(force: force)
            await cards.value
            if Task.isCancelled { return }
            if MRole.isHost(role) { await MajalWarRoomModel().loadRoom(force: force) }
            if MRole.isAdmin(role) { await MajalApprovalsModel().loadAll(force: force) }
        }
    }

    /// A different person than the last one never sees the last one's readings: that folder is erased at once.
    /// A visitor reading (also what the page says for a moment at launch) hides the cache without erasing it,
    /// unless this very run saw the person signed in: then it is a real sign-out and nothing is left behind.
    /// A session that merely ran out clears the same things but keeps the widget's key, and remembers whose it is,
    /// so a later sign-out or another account still ends it.
    private func adopt(account next: String?, expired: Bool) {
        if let next {
            if let old = UserDefaults.standard.string(forKey: Self.lastAccountKey), old != next { store.eraseAll(); MajalCompanion.shared.forget() }
            store.identity = next
            UserDefaults.standard.set(next, forKey: Self.lastAccountKey)
            sawSignedIn = true
            if account != next { account = next }
        } else {
            if sawSignedIn {
                store.eraseAll()
                MajalCompanion.shared.forget(keepWidget: expired)
                if !expired {
                    UserDefaults.standard.removeObject(forKey: Self.lastAccountKey)
                    sawSignedIn = false
                }
                unread = 0
            }
            store.identity = nil
            if account != nil { account = nil }
        }
    }

    var isSignedIn: Bool { account != nil }

    // MARK: Native -> page (a closed list of safe actions the page offers)

    private func page(_ name: String, _ args: [String] = []) {
        let quoted = args.map { ShellModel.quote($0) }.joined(separator: ", ")
        ShellModel.shared.runPage("window.__nativeShell && window.__nativeShell.data(\(ShellModel.quote(name))\(quoted.isEmpty ? "" : ", " + quoted))")
    }

    /// After a native write, the page reads its lists again so the screens that stay web are not stale.
    func refreshPage() { page("refresh") }

    /// The order dialog is the page's: payment stays there. Ids are letters, digits, «_» and «-» only.
    func openDropInPage(_ launchId: String) { if MajalIDs.isSafe(launchId) { page("openDrop", [launchId]) } }
    func openPassportInPage(productId: String, launchId: String?) {
        guard MajalIDs.isSafe(productId) else { return }
        page("openPassport", [productId] + (launchId.flatMap { MajalIDs.isSafe($0) ? [$0] : nil } ?? []))
    }

    /// The administration's approvals on the page, on one of its panes (the campaigns form stays there). Panes are upper-case words only.
    func openApprovalsInPage(_ pane: String) {
        guard pane.range(of: "^[A-Z]{3,20}$", options: .regularExpression) != nil else { return }
        page("openApprovals", [pane])
    }

    /// A native write happened: the page and the native screens read again.
    func dataChanged() {
        refreshPage()
        NotificationCenter.default.post(name: .majalDataChanged, object: nil)
    }
}
