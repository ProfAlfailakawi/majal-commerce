import XCTest
import CryptoKit
@testable import NativeKit

// MARK: - Test doubles

final class StubProtocol: URLProtocol {
    /// (request) -> (status, body, headers)
    nonisolated(unsafe) static var handler: ((URLRequest) -> (Int, Data, [String: String]))?
    nonisolated(unsafe) static var requests: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.requests.append(request)
        guard let handler = Self.handler else { client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)); return }
        let (status, body, headers) = handler(request)
        if status < 0 {
            client?.urlProtocol(self, didFailWithError: URLError(URLError.Code(rawValue: status)))
            return
        }
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

func testConfig(_ ns: String = "test") -> KitConfig {
    KitConfig(appName: "T", baseURL: URL(string: "https://app.example.test")!, accentLight: "#2C5E4F", accentDark: "#5FA08A",
              backgroundLight: "#F2F3EF", backgroundDark: "#141513", cacheNamespace: ns)
}

func tempDir() -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("kit-tests-" + UUID().uuidString)
    try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url
}

func cookie(_ name: String, _ value: String, domain: String = "app.example.test", expires: Date? = nil) -> HTTPCookie {
    var props: [HTTPCookiePropertyKey: Any] = [.name: name, .value: value, .domain: domain, .path: "/", .secure: "TRUE"]
    if let expires { props[.expires] = expires }
    return HTTPCookie(properties: props)!
}

@MainActor
func makeSession(ns: String = "test") -> (KitSession, KitStore) {
    let cfg = URLSessionConfiguration.ephemeral
    cfg.protocolClasses = [StubProtocol.self]
    let store = KitStore(namespace: ns, directory: tempDir())
    let session = KitSession(config: testConfig(ns), configuration: cfg, store: store)
    session.api.backoff = 0.001
    return (session, store)
}

// MARK: - Cookies

final class KitCookiesTests: XCTestCase {
    func testDomainMatching() {
        XCTAssertTrue(KitCookies.matches(domain: "app.example.test", host: "app.example.test"))
        XCTAssertTrue(KitCookies.matches(domain: ".example.test", host: "app.example.test"))
        XCTAssertFalse(KitCookies.matches(domain: "other.test", host: "app.example.test"))
        XCTAssertFalse(KitCookies.matches(domain: "ample.test", host: "app.example.test"))
    }

    func testReconcileAddsChangedAndRemovesGone() {
        let host = "app.example.test"
        let web = [cookie("session_id", "NEW"), cookie("theme", "dark"), cookie("x", "1", domain: "elsewhere.test")]
        let native = [cookie("session_id", "OLD"), cookie("stale", "1")]
        let diff = KitCookies.reconcile(web: web, native: native, host: host)
        XCTAssertEqual(Set(diff.add.map(\.name)), ["session_id", "theme"])
        XCTAssertEqual(diff.add.first { $0.name == "session_id" }?.value, "NEW")
        XCTAssertEqual(diff.remove.map(\.name), ["stale"], "a cookie the web no longer has is removed (web signed out)")
    }

    func testReconcileLeavesEqualCookiesAlone() {
        let c = cookie("session_id", "SAME")
        let diff = KitCookies.reconcile(web: [c], native: [c], host: "app.example.test")
        XCTAssertTrue(diff.add.isEmpty); XCTAssertTrue(diff.remove.isEmpty)
    }

    func testExpiredWebCookieMeansSignedOut() {
        let gone = cookie("session_id", "", expires: Date(timeIntervalSince1970: 1))
        let diff = KitCookies.reconcile(web: [gone], native: [cookie("session_id", "LIVE")], host: "app.example.test")
        XCTAssertTrue(diff.add.isEmpty)
        XCTAssertEqual(diff.remove.map(\.name), ["session_id"])
    }

    func testMissingInWebAfterNativeLogin() {
        let native = [cookie("session_id", "FROM-NATIVE")]
        XCTAssertEqual(KitCookies.missingInWeb(web: [], native: native, host: "app.example.test").count, 1)
        XCTAssertTrue(KitCookies.missingInWeb(web: native, native: native, host: "app.example.test").isEmpty)
    }
}

// MARK: - Session

@MainActor
final class KitSessionTests: XCTestCase {
    override func setUp() { StubProtocol.handler = nil; StubProtocol.requests = [] }

    func testIdentityExtraction() {
        XCTAssertEqual(KitSession.extract(["user": ["SystemUserId": 7]], path: ["user", "SystemUserId"]), "7")
        XCTAssertEqual(KitSession.extract(["user": ["SystemUserId": "u-1"]], path: ["user", "SystemUserId"]), "u-1")
        XCTAssertNil(KitSession.extract(["user": NSNull()], path: ["user", "SystemUserId"]))
        XCTAssertNil(KitSession.extract(nil, path: ["user"]))
    }

    func testNoCookieMeansNoIdentity() async {
        let (session, _) = makeSession()
        let id = await session.refreshIdentity()
        XCTAssertNil(id)
        XCTAssertTrue(StubProtocol.requests.isEmpty, "no cookie: no request at all")
    }

    func testIdentityChangeErasesPreviousCache() async {
        let (session, store) = makeSession(ns: "identity-test")
        session.cookies.setCookie(cookie("session_id", "A"))
        StubProtocol.handler = { _ in (200, Data(#"{"user":{"SystemUserId":1}}"#.utf8), [:]) }
        _ = await session.refreshIdentity()
        XCTAssertEqual(session.identity, "1")
        store.save(["secret": "of-user-1"], key: "k")
        XCTAssertNotNil(store.load([String: String].self, key: "k"))

        // Another person signs in on the same device.
        StubProtocol.handler = { _ in (200, Data(#"{"user":{"SystemUserId":2}}"#.utf8), [:]) }
        _ = await session.refreshIdentity()
        XCTAssertEqual(session.identity, "2")
        XCTAssertNil(store.load([String: String].self, key: "k"), "user 2 must not see user 1's cache")
        store.identity = "1"
        XCTAssertNil(store.load([String: String].self, key: "k"), "and it is gone from disk")
    }

    func testSignedOutServerClearsIdentity() async {
        let (session, _) = makeSession()
        session.cookies.setCookie(cookie("session_id", "A"))
        StubProtocol.handler = { _ in (200, Data(#"{"user":{"SystemUserId":1}}"#.utf8), [:]) }
        _ = await session.refreshIdentity()
        StubProtocol.handler = { _ in (200, Data(#"{"user":null}"#.utf8), [:]) }
        _ = await session.refreshIdentity()
        XCTAssertNil(session.identity)
    }

    func testUnauthorizedMarksSessionExpired() async {
        let (session, _) = makeSession()
        session.cookies.setCookie(cookie("session_id", "A"))
        StubProtocol.handler = { _ in (401, Data(#"{"error":"x"}"#.utf8), [:]) }
        do { let _: KitEmpty = try await session.api.get("/api/anything"); XCTFail() }
        catch { XCTAssertEqual(error as? KitError, .unauthorized) }
        try? await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertTrue(session.expired)
    }

    func testLoginStoresCookieFromServer() async throws {
        let (session, _) = makeSession()
        let storage = session.cookies
        StubProtocol.handler = { req in
            if req.url?.path == "/api/auth/login" {
                // A custom URLProtocol bypasses CFNetwork's cookie handling; do what it does for a Set-Cookie.
                storage.setCookie(cookie("session_id", "ABC"))
                return (200, Data("{}".utf8), [:])
            }
            return (200, Data(#"{"user":{"SystemUserId":9}}"#.utf8), [:])
        }
        try await session.login(username: "u", password: "p")
        XCTAssertTrue(session.hasSessionCookie)
        XCTAssertEqual(session.identity, "9")
        let login = StubProtocol.requests.first { $0.url?.path == "/api/auth/login" }
        XCTAssertEqual(login?.httpMethod, "POST")
    }

    func testCSRFTokenIsEchoedOnWritesOnly() async throws {
        let (session, _) = makeSession()
        session.cookies.setCookie(cookie("XSRF-TOKEN", "tok123"))
        StubProtocol.handler = { _ in (200, Data("{}".utf8), [:]) }
        let _: KitEmpty = try await session.api.get("/a")
        try await session.api.sendIgnoringBody("POST", "/b", json: ["x": 1])
        XCTAssertNil(StubProtocol.requests[0].value(forHTTPHeaderField: "X-CSRF-Token"))
        XCTAssertEqual(StubProtocol.requests[1].value(forHTTPHeaderField: "X-CSRF-Token"), "tok123")
    }
}

// MARK: - API

@MainActor
final class KitAPITests: XCTestCase {
    override func setUp() { StubProtocol.handler = nil; StubProtocol.requests = [] }

    struct Thing: Codable, Equatable { var a: Int; var b: String? }

    func testGetDecodesAndSendsQuery() async throws {
        let (session, _) = makeSession()
        StubProtocol.handler = { _ in (200, Data(#"{"a":3,"b":"x"}"#.utf8), [:]) }
        let t: Thing = try await session.api.get("/api/t", query: ["termId": "2", "q": "أستاذ"])
        XCTAssertEqual(t, Thing(a: 3, b: "x"))
        let url = StubProtocol.requests[0].url!.absoluteString
        XCTAssertTrue(url.contains("termId=2")); XCTAssertTrue(url.contains("q=%D8%A3"), url)
        XCTAssertEqual(StubProtocol.requests[0].value(forHTTPHeaderField: "Accept-Language"), "ar")
    }

    func testPathWithQueryKeepsItAndAppends() throws {
        let (session, _) = makeSession()
        let url = try session.api.url("/api/x?home=1", query: ["termId": "5"])
        XCTAssertEqual(url.absoluteString, "https://app.example.test/api/x?home=1&termId=5")
    }

    func testErrorClassification() {
        func c(_ s: Int, _ body: String = "") -> KitError { KitAPI.classify(status: s, body: Data(body.utf8), session: nil) }
        XCTAssertEqual(c(401), .unauthorized)
        XCTAssertEqual(c(403, #"{"error":"ممنوع"}"#), .forbidden("ممنوع"))
        XCTAssertEqual(c(404), .notFound)
        XCTAssertEqual(c(409, #"{"error":"تغيّر","code":"stale-view"}"#), .conflict("تغيّر", code: "stale-view"))
        XCTAssertEqual(c(500, "not json"), .server(500, nil))
        XCTAssertEqual(KitAPI.classify(URLError(.notConnectedToInternet)), .offline)
        XCTAssertEqual(KitAPI.classify(URLError(.timedOut)), .timeout)
        XCTAssertEqual(KitAPI.classify(URLError(.cancelled)), .cancelled)
        XCTAssertTrue(KitError.offline.isTransient); XCTAssertFalse(KitError.unauthorized.isTransient)
        XCTAssertFalse(KitError.offline.message.isEmpty)
    }

    func testKitWordsFollowThePageLanguage() {
        defer { KitConfig.english = false }
        KitConfig.english = false
        XCTAssertEqual(KitError.offline.message, "لا يوجد اتصال بالإنترنت.")
        KitConfig.english = true
        XCTAssertEqual(KitError.offline.message, "No internet connection.")
        XCTAssertEqual(KitError.forbidden("custom").message, "custom")
    }

    func testReadsRetryOnTransientFailure() async throws {
        let (session, _) = makeSession()
        var calls = 0
        StubProtocol.handler = { _ in calls += 1; return calls < 3 ? (503, Data(), [:]) : (200, Data(#"{"a":1}"#.utf8), [:]) }
        let t: Thing = try await session.api.get("/api/t")
        XCTAssertEqual(t.a, 1); XCTAssertEqual(calls, 3)
    }

    func testReadsGiveUpAfterRetries() async {
        let (session, _) = makeSession()
        var calls = 0
        StubProtocol.handler = { _ in calls += 1; return (503, Data(), [:]) }
        do { let _: Thing = try await session.api.get("/api/t", retries: 2); XCTFail() }
        catch { XCTAssertEqual(error as? KitError, .server(503, nil)) }
        XCTAssertEqual(calls, 3)
    }

    func testWritesAreNeverRetried() async {
        let (session, _) = makeSession()
        var calls = 0
        StubProtocol.handler = { _ in calls += 1; return (503, Data(), [:]) }
        do { try await session.api.sendIgnoringBody("POST", "/api/w", json: [:]); XCTFail() } catch {}
        XCTAssertEqual(calls, 1, "a write that may have landed must not be sent twice")
    }

    func testConflictCarriesServerMessage() async {
        let (session, _) = makeSession()
        StubProtocol.handler = { _ in (409, Data(#"{"error":"تغيّر الجدول","code":"stale-view"}"#.utf8), [:]) }
        do { try await session.api.sendIgnoringBody("POST", "/api/approvals/accept", json: [:]); XCTFail() }
        catch { XCTAssertEqual(error as? KitError, .conflict("تغيّر الجدول", code: "stale-view")) }
    }

    func testBadJSONIsADecodingError() async {
        let (session, _) = makeSession()
        StubProtocol.handler = { _ in (200, Data("[1,2]".utf8), [:]) }
        do { let _: Thing = try await session.api.get("/api/t"); XCTFail() }
        catch { if case .decoding = error as! KitError {} else { XCTFail("\(error)") } }
    }

    func testSSEParser() {
        var p = KitSSEParser()
        XCTAssertNil(p.feed(": keep-alive"))
        XCTAssertNil(p.feed("event: change"))
        XCTAssertNil(p.feed("data: {\"a\":1}"))
        XCTAssertNil(p.feed("data: second"))
        XCTAssertEqual(p.feed(""), KitSSEEvent(event: "change", data: "{\"a\":1}\nsecond", id: nil))
        XCTAssertNil(p.feed("")) // empty blocks make no event
        _ = p.feed("data:no-space\r"); _ = p.feed("id: 7")
        XCTAssertEqual(p.feed("\r"), KitSSEEvent(event: "message", data: "no-space", id: "7"))
    }
}

// MARK: - Store

final class KitStoreTests: XCTestCase {
    private func cacheFiles(_ dir: URL) throws -> [URL] {
        try FileManager.default.subpathsOfDirectory(atPath: dir.path).filter { $0.hasSuffix(".json") }.map { dir.appendingPathComponent($0) }
    }

    func testFilesAreSealedAtRestAndStillRoundTrip() throws {
        let dir = tempDir()
        let store = KitStore(namespace: "seal", directory: dir); store.identity = "a"
        store.save(["phone": "99887766", "address": "قطعة 4"], key: "k")
        let raw = try Data(contentsOf: try XCTUnwrap(cacheFiles(dir).first))
        let text = String(decoding: raw, as: UTF8.self)
        XCTAssertFalse(text.contains("99887766")); XCTAssertFalse(text.contains("قطعة")); XCTAssertFalse(text.contains("payload"))
        XCTAssertEqual(store.load([String: String].self, key: "k")?.value["phone"], "99887766")
    }

    func testAnotherKeyCannotReadAndAPlainFileIsAMissThatGoes() throws {
        let dir = tempDir()
        let a = KitStore(namespace: "kp", directory: dir, keyProvider: { SymmetricKey(data: Data(repeating: 1, count: 32)) }); a.identity = "a"
        a.save(7, key: "k")
        let b = KitStore(namespace: "kp", directory: dir, keyProvider: { SymmetricKey(data: Data(repeating: 2, count: 32)) }); b.identity = "a"
        XCTAssertNil(b.load(Int.self, key: "k"))
        XCTAssertTrue(try cacheFiles(dir).isEmpty, "an unreadable file is removed")
        // The plain JSON an older build wrote is never trusted.
        a.save(8, key: "k")
        let url = try XCTUnwrap(cacheFiles(dir).first)
        try Data(#"{"savedAt":1700000000,"payload":8}"#.utf8).write(to: url)
        XCTAssertNil(a.load(Int.self, key: "k"))
        XCTAssertTrue(try cacheFiles(dir).isEmpty)
    }

    func testRoundTripAndIdentityIsolation() {
        let dir = tempDir()
        let store = KitStore(namespace: "s", directory: dir)
        store.identity = "alice"
        store.save(["x": 1], key: "dash")
        XCTAssertEqual(store.load([String: Int].self, key: "dash")?.value, ["x": 1])
        store.identity = "bob"
        XCTAssertNil(store.load([String: Int].self, key: "dash"))
        store.identity = nil
        XCTAssertNil(store.load([String: Int].self, key: "dash"))
        store.save(["y": 2], key: "dash")
        store.identity = "alice"
        XCTAssertNotNil(store.load([String: Int].self, key: "dash"), "a write with nobody signed in is dropped, not misfiled")
    }

    func testEraseAndEraseAll() {
        let store = KitStore(namespace: "e", directory: tempDir())
        store.identity = "a"; store.save(1, key: "k")
        store.identity = "b"; store.save(2, key: "k")
        store.identity = "a"; store.erase()
        XCTAssertNil(store.load(Int.self, key: "k"))
        store.identity = "b"
        XCTAssertEqual(store.load(Int.self, key: "k")?.value, 2)
        store.eraseAll()
        XCTAssertNil(store.load(Int.self, key: "k"))
        XCTAssertEqual(store.folderCount, 0)
    }

    func testSavedAtIsKept() {
        let store = KitStore(namespace: "t", directory: tempDir()); store.identity = "a"
        let when = Date(timeIntervalSince1970: 1_700_000_000)
        store.save("v", key: "k", at: when)
        XCTAssertEqual(store.load(String.self, key: "k")?.savedAt, when)
    }

    func testCorruptFileIsAMissNotACrash() throws {
        let dir = tempDir()
        let store = KitStore(namespace: "c", directory: dir); store.identity = "a"
        store.save(1, key: "k")
        let files = try FileManager.default.subpathsOfDirectory(atPath: dir.path).filter { $0.hasSuffix(".json") }
        XCTAssertEqual(files.count, 1)
        try Data("{not json".utf8).write(to: dir.appendingPathComponent(files[0]))
        XCTAssertNil(store.load(Int.self, key: "k"))
    }
}

// MARK: - Resource (cache first, then network)

@MainActor
final class KitResourceTests: XCTestCase {
    func testCacheThenNetworkThenStaleOnFailure() async {
        let store = KitStore(namespace: "r", directory: tempDir()); store.identity = "a"
        store.save(["old"], key: "list", at: Date(timeIntervalSinceNow: -3600))
        let res = KitResource<[String]>()

        await res.load(key: "list", store: store) { throw KitError.offline }
        if case .loaded(let v, let stale, _) = res.state { XCTAssertEqual(v, ["old"]); XCTAssertTrue(stale) } else { XCTFail("\(res.state)") }
        XCTAssertEqual(res.staleReason, .offline)

        await res.load(key: "list", store: store, force: true) { ["fresh"] }
        if case .loaded(let v, let stale, _) = res.state { XCTAssertEqual(v, ["fresh"]); XCTAssertFalse(stale) } else { XCTFail() }
        XCTAssertNil(res.staleReason)
        XCTAssertEqual(store.load([String].self, key: "list")?.value, ["fresh"], "the fresh reading is cached")
    }

    func testFailureWithoutCacheIsAnError() async {
        let store = KitStore(namespace: "r2", directory: tempDir()); store.identity = "a"
        let res = KitResource<[String]>()
        await res.load(key: "nothing", store: store) { throw KitError.server(500, "x") }
        if case .failed(let e) = res.state { XCTAssertEqual(e, .server(500, "x")) } else { XCTFail() }
    }

    func testKeyChangeDropsTheOldValue() async {
        let store = KitStore(namespace: "r3", directory: tempDir()); store.identity = "a"
        let res = KitResource<Int>()
        await res.load(key: "term-1", store: store) { 1 }
        await res.load(key: "term-2", store: store) { throw KitError.offline }
        if case .failed = res.state {} else { XCTFail("must not show term 1's value under term 2: \(res.state)") }
    }
}

final class KitThemeTests: XCTestCase {
    func testHexComponents() {
        let (r, g, b) = KitColor.components("#2C5E4F")
        XCTAssertEqual(r, 0x2C / 255.0, accuracy: 0.001); XCTAssertEqual(g, 0x5E / 255.0, accuracy: 0.001); XCTAssertEqual(b, 0x4F / 255.0, accuracy: 0.001)
        XCTAssertEqual(KitColor.components("zzz").0, 0)
    }
    func testThemeModes() {
        XCTAssertEqual(KitThemeMode.from(nil), .auto)
        XCTAssertEqual(KitThemeMode.from("dark"), .dark)
        XCTAssertNil(KitThemeMode.auto.colorScheme)
        XCTAssertEqual(KitThemeMode.light.title, "نهاري")
    }
}
