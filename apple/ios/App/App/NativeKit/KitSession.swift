import Foundation
import WebKit

// MARK: - Cookies (pure helpers; tested)

enum KitCookies {
    /// Cookies that belong to the app's server: the host itself or a parent domain of it.
    static func relevant(_ cookies: [HTTPCookie], host: String) -> [HTTPCookie] {
        cookies.filter { matches(domain: $0.domain, host: host) }
    }

    static func matches(domain: String, host: String) -> Bool {
        let d = domain.hasPrefix(".") ? String(domain.dropFirst()) : domain
        return host == d || host.hasSuffix("." + d)
    }

    static func sameCookie(_ a: HTTPCookie, _ b: HTTPCookie) -> Bool {
        a.name == b.name && a.domain == b.domain && a.path == b.path
    }

    /// What it takes to make `native` look like `web` for the app's host:
    /// cookies the web has and native lacks (or holds with another value) are added,
    /// cookies native holds and the web no longer has are removed (the web signed out).
    static func reconcile(web: [HTTPCookie], native: [HTTPCookie], host: String) -> (add: [HTTPCookie], remove: [HTTPCookie]) {
        let w = relevant(web, host: host).filter { !isExpired($0) }
        let n = relevant(native, host: host)
        let add = w.filter { cookie in
            guard let existing = n.first(where: { sameCookie($0, cookie) }) else { return true }
            return existing.value != cookie.value
        }
        let remove = n.filter { cookie in !w.contains(where: { sameCookie($0, cookie) }) }
        return (add, remove)
    }

    static func isExpired(_ cookie: HTTPCookie, now: Date = Date()) -> Bool {
        guard let date = cookie.expiresDate else { return false }
        return date <= now
    }

    /// Cookies that are in native but not in the web view (after a native sign-in).
    static func missingInWeb(web: [HTTPCookie], native: [HTTPCookie], host: String) -> [HTTPCookie] {
        let w = relevant(web, host: host)
        return relevant(native, host: host).filter { cookie in
            !isExpired(cookie) && !w.contains(where: { sameCookie($0, cookie) && $0.value == cookie.value })
        }
    }

    static let csrfNames = ["csrf_token", "XSRF-TOKEN", "csrftoken"]
}

// MARK: - Session

/// One signed-in identity, shared by the native screens and the web view.
///
/// The server keeps its session in an HttpOnly cookie, so the app never reads or stores the
/// credential itself: the cookie lives in `HTTPCookieStorage` for `URLSession` and in
/// `WKHTTPCookieStore` for the web view, and this class keeps the two the same, in both
/// directions. When the person behind the cookie changes, the offline cache is erased.
@MainActor
final class KitSession: ObservableObject {
    nonisolated static let didExpire = Notification.Name("KitSessionDidExpire")

    nonisolated let config: KitConfig
    nonisolated let urlSession: URLSession
    nonisolated let cookies: HTTPCookieStorage
    nonisolated let store: KitStore

    /// A stable id of the signed-in person (nil: signed out or not known yet).
    @Published private(set) var identity: String?
    /// The server said 401: the cookie is gone or expired.
    @Published private(set) var expired = false
    /// For servers with no «who am I» endpoint: derives the identity from the cookies already held
    /// (nil result = signed out). When set, `refreshIdentity` never goes to the network.
    var identityFromCookies: (([HTTPCookie]) -> String?)?

    private var webStore: WKHTTPCookieStore?
    private var observer: Observer?
    private var pushing = false
    private var syncTask: Task<Void, Never>?

    init(config: KitConfig, configuration: URLSessionConfiguration = .default, store: KitStore? = nil) {
        self.config = config
        self.cookies = configuration.httpCookieStorage ?? .shared
        configuration.httpCookieStorage = self.cookies
        configuration.httpCookieAcceptPolicy = .always
        configuration.httpShouldSetCookies = true
        self.urlSession = URLSession(configuration: configuration)
        self.store = store ?? KitStore(namespace: config.cacheNamespace)
        // Offline at launch: the person the cookie belonged to last time keeps their cache.
        if let saved = UserDefaults.standard.string(forKey: Self.savedKey(config)),
           (self.cookies.cookies(for: config.baseURL) ?? []).contains(where: { $0.name == config.sessionCookieName }) {
            identity = saved
            self.store.identity = saved
        }
    }

    private static func savedKey(_ config: KitConfig) -> String { "kit.identity." + config.cacheNamespace }

    nonisolated var host: String { config.baseURL.host ?? "" }

    nonisolated var csrfToken: String? {
        let list = cookies.cookies(for: config.baseURL) ?? []
        for name in KitCookies.csrfNames { if let c = list.first(where: { $0.name == name }) { return c.value } }
        return nil
    }

    var hasSessionCookie: Bool {
        (cookies.cookies(for: config.baseURL) ?? []).contains { $0.name == config.sessionCookieName && !KitCookies.isExpired($0) }
    }

    lazy var api = KitAPI(session: self)

    // MARK: Identity

    /// Ask the server who the cookie belongs to. Erases the cache of anyone else.
    @discardableResult
    func refreshIdentity() async -> String? {
        guard hasSessionCookie else { setIdentity(nil); return nil }
        if let derive = identityFromCookies {
            expired = false
            setIdentity(derive(cookies.cookies(for: config.baseURL) ?? []))
            return identity
        }
        do {
            let data = try await api.raw(config.identityPath)
            let object = try? JSONSerialization.jsonObject(with: data)
            let key = Self.extract(object, path: config.identityKeyPath)
            expired = false
            setIdentity(key)
            return key
        } catch KitError.unauthorized {
            setIdentity(nil)
            return nil
        } catch {
            return identity   // offline: keep what we had
        }
    }

    nonisolated static func extract(_ object: Any?, path: [String]) -> String? {
        var current = object
        for key in path { current = (current as? [String: Any])?[key] }
        if let s = current as? String, !s.isEmpty { return s }
        if let n = current as? NSNumber { return n.stringValue }
        return nil
    }

    func setIdentity(_ key: String?) {
        guard key != identity else { return }
        // Whoever was here before leaves nothing behind.
        store.erase()
        store.identity = key
        identity = key
        UserDefaults.standard.set(key, forKey: Self.savedKey(config))
    }

    /// Called by the client on a 401.
    func sessionExpired() {
        guard !expired else { return }
        expired = true
        NotificationCenter.default.post(name: Self.didExpire, object: nil)
    }

    // MARK: Sign in / out (native)

    /// `POST loginPath` with the account's own username and password. Nothing is kept
    /// but the cookie the server sets.
    func login(username: String, password: String) async throws {
        let _: KitLoginAnswer = try await api.send("POST", config.loginPath, json: ["username": username, "password": password])
        expired = false
        await refreshIdentity()
        await pushToWeb()
    }

    func signOut() async {
        try? await api.sendIgnoringBody("POST", config.logoutPath, json: [:])
        for c in cookies.cookies(for: config.baseURL) ?? [] { cookies.deleteCookie(c) }
        setIdentity(nil)
        store.eraseAll()
    }

    // MARK: Web view bridge

    /// Start mirroring the web view's cookies (both ways).
    func attach(webCookieStore: WKHTTPCookieStore) {
        webStore = webCookieStore
        let o = Observer { [weak self] in self?.scheduleSync() }
        observer = o
        webCookieStore.add(o)
        scheduleSync()
    }

    private func scheduleSync() {
        syncTask?.cancel()
        syncTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 150_000_000)   // let a burst of changes settle
            guard !Task.isCancelled else { return }
            await self?.pullFromWeb()
        }
    }

    /// Web → native.
    func pullFromWeb() async {
        guard let webStore, !pushing else { return }
        let web = await webStore.allCookies()
        let diff = KitCookies.reconcile(web: web, native: cookies.cookies ?? [], host: host)
        for c in diff.remove { cookies.deleteCookie(c) }
        for c in diff.add { cookies.setCookie(c) }
        if !diff.add.isEmpty || !diff.remove.isEmpty { await refreshIdentity() }
    }

    /// Native → web.
    func pushToWeb() async {
        guard let webStore else { return }
        pushing = true
        defer { pushing = false }
        let web = await webStore.allCookies()
        for c in KitCookies.missingInWeb(web: web, native: cookies.cookies ?? [], host: host) {
            await webStore.setCookie(c)
        }
    }

    private final class Observer: NSObject, WKHTTPCookieStoreObserver {
        let onChange: @MainActor () -> Void
        init(_ onChange: @escaping @MainActor () -> Void) { self.onChange = onChange }
        func cookiesDidChange(in cookieStore: WKHTTPCookieStore) { Task { @MainActor in onChange() } }
    }
}

private struct KitLoginAnswer: Decodable {
    init(from decoder: Decoder) throws {}
}
