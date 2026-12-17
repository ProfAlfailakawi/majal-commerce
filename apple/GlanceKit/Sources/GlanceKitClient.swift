// GlanceKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation
import CryptoKit
#if canImport(WidgetKit)
import WidgetKit
#endif

/// One app's widget reading: where it is kept and where it comes from. The same value in the app and in its widgets.
struct GlanceSource<Reading: Codable & Equatable & Sendable>: Sendable {
    var vault: GlanceVault
    var baseURL: URL
    /// `<path>/enroll`, `<path>/snapshot`, `<path>/revoke`.
    var path: String
    var send: @Sendable (URLRequest) async -> (Int, Data)? = { request in
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil
        c.urlCache = nil
        guard let (data, response) = try? await URLSession(configuration: c).data(for: request),
              let http = response as? HTTPURLResponse else { return nil }
        return (http.statusCode, data)
    }

    private static var decoder: JSONDecoder { let d = JSONDecoder(); d.dateDecodingStrategy = .secondsSince1970; return d }
    private static var encoder: JSONEncoder { let e = JSONEncoder(); e.dateEncodingStrategy = .secondsSince1970; return e }

    var saved: GlanceSaved<Reading>? {
        vault.data(.reading).flatMap { try? Self.decoder.decode(GlanceSaved<Reading>.self, from: $0) }
    }
    private func save(_ value: GlanceSaved<Reading>?) { vault.set(.reading, value.flatMap { try? Self.encoder.encode($0) }) }

    /// What the open app has just loaded from the same server. True when the widgets should draw again.
    /// A copy from the app's offline cache (`fresh: false`) fills an empty drawer only.
    @discardableResult func store(_ reading: Reading, fresh: Bool = true, now: Date = Date()) -> Bool {
        let before = saved
        if !fresh, before != nil { return false }
        let same = before?.reading == reading
        save(GlanceSaved(reading: reading, hash: same ? before?.hash ?? "" : "", checkedAt: fresh ? now : .distantPast))
        return !same
    }

    func request(_ action: String, key: String?, body: [String: String], timeout: TimeInterval = 12) -> URLRequest? {
        guard let url = URL(string: "\(path)/\(action)", relativeTo: baseURL)?.absoluteURL, url.scheme == "https" else { return nil }
        var r = URLRequest(url: url, timeoutInterval: timeout)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let key { r.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        r.httpBody = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
        return r
    }

    /// From the widget's timeline. Without a key (never signed in, or signed out) nothing is asked.
    func refresh(now: Date = Date()) async -> GlanceAnswer<Reading>? {
        guard let key = vault.text(.key), GlanceKey.isValid(key) else { return nil }
        let before = saved
        var body: [String: String] = [:]
        if let hash = before?.hash, !hash.isEmpty { body["known"] = hash }
        if let push = vault.text(.push) { body["push"] = push }
        guard let r = request("snapshot", key: key, body: body) else { return .failed }
        let reply = await send(r)
        // Signed out or another account while the answer was on its way: it belongs to nobody here.
        guard vault.text(.key) == key else { return nil }
        let answer = GlanceAnswer<Reading>.decode(status: reply?.0, data: reply?.1, decoder: Self.decoder)
        switch answer {
        case .reading(let reading, let hash): save(GlanceSaved(reading: reading, hash: hash, checkedAt: now))
        case .same: if var s = before { s.checkedAt = now; save(s) }
        case .empty: save(nil)
        case .refused: save(nil); vault.set(.key, nil)
        case .failed: break
        }
        return answer
    }

    /// Signing out, or another person: the reading goes at once, whatever the network does.
    /// Returns the withdrawn key so the caller can tell the server (and try again later).
    @discardableResult func forget() -> String? {
        let key = vault.text(.key)
        vault.set(.key, nil)
        vault.set(.reading, nil)
        return key
    }
}

/// The app's half: gives this device a key once the server has accepted who is asking, and takes it back.
actor GlanceEnrollment<Reading: Codable & Equatable & Sendable> {
    private let source: GlanceSource<Reading>
    private let defaults: UserDefaults
    private let prefix: String
    private var generation = 0
    private var running: Task<Bool, Never>?
    /// The same enrollment is repeated once a week, so a device in use never ages out at the server.
    static var renewAfter: TimeInterval { 7 * 24 * 60 * 60 }

    init(source: GlanceSource<Reading>, prefix: String, defaults: UserDefaults = .standard) {
        self.source = source
        self.prefix = prefix
        self.defaults = defaults
    }
    private var ownerKey: String { prefix + ".glance.owner" }
    private var doneKey: String { prefix + ".glance.enrolledAt" }
    private var proofKey: String { prefix + ".glance.proof" }
    private var withdrawnKey: String { prefix + ".glance.withdrawn" }

    /// `owner` names the account and role on this phone only (it is never sent). `proof` is what the server checks; `headers`
    /// carries the app's own session where it needs one. True when the widgets should draw again.
    /// One at a time: two callers never enroll the same key side by side, and a sign-out in between cancels what was asked before it.
    func enroll(owner: String, proof: [String: String], headers: [String: String] = [:], now: Date = Date()) async -> Bool {
        let asked = generation
        let before = running
        let task = Task { () -> Bool in
            _ = await before?.value
            return await self.perform(owner: owner, proof: proof, headers: headers, now: now, asked: asked)
        }
        running = task
        return await task.value
    }

    private func perform(owner: String, proof: [String: String], headers: [String: String], now: Date, asked: Int) async -> Bool {
        guard asked == generation else { return false }
        if let known = defaults.string(forKey: ownerKey), known != owner { await withdraw() }
        let mine = generation
        await flushWithdrawn()
        guard mine == generation else { return false }
        let last = defaults.object(forKey: doneKey) as? Date
        let digest = Self.digest(proof)
        if source.vault.text(.key) != nil, defaults.string(forKey: proofKey) == digest, let last, now.timeIntervalSince(last) < Self.renewAfter, now >= last { return false }
        let key = source.vault.text(.key) ?? GlanceKey.make()
        var body = proof
        body["key"] = key
        guard var r = source.request("enroll", key: nil, body: body, timeout: 20) else { return false }
        for (name, value) in headers { r.setValue(value, forHTTPHeaderField: name) }
        let status = await source.send(r)?.0 ?? 0
        guard (200..<300).contains(status) else { return false }
        // Signed out while the server was answering: the key it just accepted is withdrawn, never kept.
        guard mine == generation else { remember(withdrawn: key); await flushWithdrawn(); return false }
        source.vault.set(.key, text: key)
        defaults.set(owner, forKey: ownerKey)
        defaults.set(now, forKey: doneKey)
        defaults.set(digest, forKey: proofKey)
        return true
    }

    private static func digest(_ proof: [String: String]) -> String {
        let text = proof.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: "\n")
        return SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    func withdraw() async {
        generation += 1
        if let key = source.forget() { remember(withdrawn: key) }
        defaults.removeObject(forKey: ownerKey)
        defaults.removeObject(forKey: doneKey)
        defaults.removeObject(forKey: proofKey)
        await flushWithdrawn()
    }

    private func remember(withdrawn key: String) {
        var list = defaults.stringArray(forKey: withdrawnKey) ?? []
        if !list.contains(key) { list.append(key) }
        defaults.set(Array(list.suffix(10)), forKey: withdrawnKey)
    }

    /// Withdrawn keys are told to the server until it answers.
    private func flushWithdrawn() async {
        for key in defaults.stringArray(forKey: withdrawnKey) ?? [] {
            guard let r = source.request("revoke", key: key, body: [:]), let status = await source.send(r)?.0,
                  (200..<300).contains(status) || status == 401 else { continue }
            let left = (defaults.stringArray(forKey: withdrawnKey) ?? []).filter { $0 != key }
            if left.isEmpty { defaults.removeObject(forKey: withdrawnKey) } else { defaults.set(left, forKey: withdrawnKey) }
        }
    }
}

/// iOS 17 to 25: the server's silent refresh. The app keeps the APNs token it already receives; it never asks for one.
enum GlanceSilent {
    private static let tokenKey = "glance.device"
    static func received(deviceToken: Data) { UserDefaults.standard.set(deviceToken.map { String(format: "%02x", $0) }.joined(), forKey: tokenKey) }
    /// Nil on iOS 26 and later, where the widgets have their own push.
    static var deviceToken: String? {
        if #available(iOS 26.0, macOS 26.0, *) { return nil }
        return UserDefaults.standard.string(forKey: tokenKey)
    }
    static func isRefresh(_ userInfo: [AnyHashable: Any]) -> Bool { (userInfo["glance"] as? Int) == 1 }
}

// WidgetKit's push types arrive with the Swift 6.2 SDKs; an older Xcode builds everything else.
#if canImport(WidgetKit) && compiler(>=6.2)
/// What an app's `WidgetPushHandler` calls: the token is kept for the next reading, which carries it to the server.
@available(iOS 26.0, macOS 26.0, *)
enum GlancePush {
    static func changed<Reading>(_ info: WidgetPushInfo, source: GlanceSource<Reading>) {
        source.vault.set(.push, text: info.token.map { String(format: "%02x", $0) }.joined())
        Task { _ = await source.refresh() }
    }
}
#endif
