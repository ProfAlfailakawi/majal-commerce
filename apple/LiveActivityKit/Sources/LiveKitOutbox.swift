// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation

// MARK: - Talking to the app's server without the WebView

/// One POST of a flat JSON object straight from native code: it works in a background launch, from a Live Activity
/// button and before any page has loaded.
struct LiveTransport: Sendable {
    var baseURL: URL
    /// Returns the HTTP status, or nil when no answer came.
    var send: @Sendable (URLRequest) async -> Int? = { request in
        guard let (_, response) = try? await URLSession.shared.data(for: request) else { return nil }
        return (response as? HTTPURLResponse)?.statusCode
    }

    func post(_ path: String, _ body: [String: String]) async -> Int? {
        guard let url = URL(string: path, relativeTo: baseURL) else { return 400 }
        var request = URLRequest(url: url.absoluteURL, timeoutInterval: 20)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return await send(request)
    }
}

/// «Stop pushing to this token» must not be lost: it is written down first, then sent, and sent again at the next
/// launch until the server takes it (or refuses it for good).
actor LiveOutbox {
    struct Item: Codable, Equatable { var path: String; var body: [String: String]; var createdAt: Date = Date() }
    /// A token older than this is dead anyway.
    static let keep: TimeInterval = 24 * 60 * 60

    private let transport: LiveTransport
    private let key: String
    private let defaults: UserDefaults
    private let attemptsPerFlush: Int
    private let pause: @Sendable (TimeInterval) async -> Void
    private var flushing: Task<Void, Never>?

    init(transport: LiveTransport, key: String, suite: String? = nil, attemptsPerFlush: Int = 4,
         pause: @escaping @Sendable (TimeInterval) async -> Void = { try? await Task.sleep(nanoseconds: UInt64($0 * 1_000_000_000)) }) {
        self.transport = transport
        self.key = key
        self.defaults = suite.flatMap { UserDefaults(suiteName: $0) } ?? .standard
        self.attemptsPerFlush = attemptsPerFlush
        self.pause = pause
    }

    var pending: [Item] {
        guard let data = defaults.data(forKey: key), let items = try? JSONDecoder().decode([Item].self, from: data) else { return [] }
        return items
    }

    private func write(_ items: [Item]) {
        if items.isEmpty { defaults.removeObject(forKey: key); return }
        if let data = try? JSONEncoder().encode(items) { defaults.set(data, forKey: key) }
    }

    func enqueue(_ path: String, _ body: [String: String]) {
        var items = pending.filter { !($0.path == path && $0.body == body) }
        items.append(Item(path: path, body: body))
        write(Array(items.suffix(40)))
    }

    /// Takes a queued item back before it is sent (what it would undo has been replaced).
    func drop(_ path: String) { write(pending.filter { $0.path != path }) }

    /// A caller that arrives while a flush is under way waits for that one, which also sends what was just queued.
    func flush() async {
        if let flushing { return await flushing.value }
        let task = Task { await drain() }
        flushing = task
        await task.value
    }

    private func drain() async {
        defer { flushing = nil }
        var attempt = 0
        while let item = pending.first(where: { Date().timeIntervalSince($0.createdAt) < Self.keep }) {
            let status = await transport.post(item.path, item.body)
            var done = false
            if let status, (200..<300).contains(status) {
                done = true
            } else {
                attempt += 1
                switch LiveRetry.verdict(status: status, attempt: attempt) {
                case .rejected, .capped: done = true
                case .throttled: return
                case .exhausted: return
                case .retry(let after):
                    guard attempt < attemptsPerFlush else { return }
                    await pause(after)
                }
            }
            if done { write(pending.filter { $0 != item }); attempt = 0 }
        }
        write([])
    }
}
