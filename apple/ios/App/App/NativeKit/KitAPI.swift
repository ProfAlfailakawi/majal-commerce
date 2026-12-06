import Foundation

// MARK: - Errors

/// Every failure a screen has to tell apart. The Arabic text is what the person reads.
enum KitError: Error, Equatable, LocalizedError {
    case offline
    case timeout
    case unauthorized
    case forbidden(String?)
    case notFound
    /// 409: something changed under the reader's hands (`code` such as "stale-view").
    case conflict(String?, code: String?)
    case server(Int, String?)
    case decoding(String)
    case cancelled
    case invalidURL

    var errorDescription: String? { message }

    var message: String {
        let say = KitConfig.say
        switch self {
        case .offline: return say("لا يوجد اتصال بالإنترنت.", "No internet connection.")
        case .timeout: return say("استغرق الاتصال وقتاً أطول من المعتاد.", "The connection took longer than usual.")
        case .unauthorized: return say("انتهت الجلسة. ادخل مرة أخرى.", "Your session ended. Sign in again.")
        case .forbidden(let m): return m ?? say("ليست لديك صلاحية لهذا الإجراء.", "You do not have permission for this action.")
        case .notFound: return say("لم يُعثر على المطلوب.", "Not found.")
        case .conflict(let m, _): return m ?? say("تغيّر شيء أثناء عملك. حدّث الشاشة وأعد المحاولة.", "Something changed while you worked. Refresh and try again.")
        case .server(_, let m): return m ?? say("تعذّر على الخادم إكمال الطلب.", "The server could not complete the request.")
        case .decoding: return say("وصلت بيانات لا يفهمها التطبيق.", "The app received data it does not understand.")
        case .cancelled: return say("أُلغي الطلب.", "The request was cancelled.")
        case .invalidURL: return say("عنوان غير صالح.", "Invalid address.")
        }
    }

    /// Worth trying again by itself (GET only): the network blinked or the server was busy.
    var isTransient: Bool {
        switch self {
        case .offline, .timeout: return true
        case .server(let code, _): return [502, 503, 504].contains(code)
        default: return false
        }
    }

    /// A reading can still be shown from the cache for these.
    var allowsStaleFallback: Bool { isTransient || { if case .server = self { return true }; return false }() }
}

// MARK: - Client

/// A small JSON client over the session's `URLSession`: async/await, classified errors,
/// retry for reads, and a server-sent-events reader.
final class KitAPI {
    let session: KitSession
    /// Seconds before the first retry; doubles each time. Tests make it tiny.
    var backoff: TimeInterval = 0.4

    init(session: KitSession) { self.session = session }

    // MARK: URL building

    func url(_ path: String, query: [String: String] = [:]) throws -> URL {
        var comps = URLComponents(url: session.config.baseURL, resolvingAgainstBaseURL: false)
        let p = path.hasPrefix("/") ? path : "/" + path
        // Keep any query that is part of the path; add the dictionary after it.
        if let q = p.firstIndex(of: "?") {
            comps?.path = String(p[..<q])
            comps?.percentEncodedQuery = String(p[p.index(after: q)...])
        } else {
            comps?.path = p
        }
        if !query.isEmpty {
            var items = comps?.queryItems ?? []
            for (k, v) in query.sorted(by: { $0.key < $1.key }) { items.append(URLQueryItem(name: k, value: v)) }
            comps?.queryItems = items
        }
        guard let url = comps?.url else { throw KitError.invalidURL }
        return url
    }

    func request(_ method: String, _ path: String, query: [String: String] = [:], body: Data? = nil) throws -> URLRequest {
        var req = URLRequest(url: try url(path, query: query))
        req.httpMethod = method
        req.timeoutInterval = 25
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue("ar", forHTTPHeaderField: "Accept-Language")
        if let body {
            req.httpBody = body
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        // CSRF: a token cookie, when the server issues one, is echoed back in the header.
        if method != "GET", let token = session.csrfToken { req.setValue(token, forHTTPHeaderField: "X-CSRF-Token") }
        return req
    }

    // MARK: Reads and writes

    func get<T: Decodable>(_ path: String, query: [String: String] = [:], as type: T.Type = T.self, retries: Int = 2) async throws -> T {
        let (data, _) = try await perform("GET", path, query: query, body: nil, retries: retries)
        return try Self.decode(type, from: data)
    }

    func send<T: Decodable>(_ method: String, _ path: String, json: [String: Any]? = nil, as type: T.Type = T.self) async throws -> T {
        let body = try json.map { try JSONSerialization.data(withJSONObject: $0) }
        let (data, _) = try await perform(method, path, query: [:], body: body, retries: 0)
        return try Self.decode(type, from: data)
    }

    /// A write whose answer the screen does not read.
    func sendIgnoringBody(_ method: String, _ path: String, json: [String: Any]? = nil) async throws {
        let body = try json.map { try JSONSerialization.data(withJSONObject: $0) }
        _ = try await perform(method, path, query: [:], body: body, retries: 0)
    }

    func raw(_ path: String, query: [String: String] = [:]) async throws -> Data {
        try await perform("GET", path, query: query, body: nil, retries: 2).0
    }

    static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        if data.isEmpty, let empty = KitEmpty() as? T { return empty }
        do { return try JSONDecoder().decode(type, from: data) }
        catch { throw KitError.decoding(String(describing: error)) }
    }

    private func perform(_ method: String, _ path: String, query: [String: String], body: Data?, retries: Int) async throws -> (Data, HTTPURLResponse) {
        var attempt = 0
        while true {
            do {
                try Task.checkCancellation()
                return try await once(method, path, query: query, body: body)
            } catch let error as KitError {
                guard method == "GET", error.isTransient, attempt < retries else { throw error }
                attempt += 1
                try await Task.sleep(nanoseconds: UInt64(backoff * pow(2, Double(attempt - 1)) * 1_000_000_000))
            } catch is CancellationError {
                throw KitError.cancelled
            }
        }
    }

    private func once(_ method: String, _ path: String, query: [String: String], body: Data?) async throws -> (Data, HTTPURLResponse) {
        let req = try request(method, path, query: query, body: body)
        let data: Data, response: URLResponse
        do { (data, response) = try await session.urlSession.data(for: req) }
        catch { throw Self.classify(error) }
        guard let http = response as? HTTPURLResponse else { throw KitError.server(0, nil) }
        if (200..<300).contains(http.statusCode) { return (data, http) }
        throw Self.classify(status: http.statusCode, body: data, session: session)
    }

    // MARK: Classification (pure, tested)

    static func classify(_ error: Error) -> KitError {
        if let kit = error as? KitError { return kit }
        if error is CancellationError { return .cancelled }
        let ns = error as NSError
        guard ns.domain == NSURLErrorDomain else { return .server(0, error.localizedDescription) }
        switch ns.code {
        case NSURLErrorCancelled: return .cancelled
        case NSURLErrorTimedOut: return .timeout
        case NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorCannotFindHost,
             NSURLErrorCannotConnectToHost, NSURLErrorDNSLookupFailed, NSURLErrorDataNotAllowed,
             NSURLErrorInternationalRoamingOff, NSURLErrorSecureConnectionFailed:
            return .offline
        default: return .server(0, nil)
        }
    }

    /// The server answers errors as `{"error": "نص", "code": "..."}`.
    static func classify(status: Int, body: Data, session: KitSession?) -> KitError {
        let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        let message = (object?["error"] as? String) ?? (object?["message"] as? String)
        let code = object?["code"] as? String
        switch status {
        case 401:
            Task { @MainActor in session?.sessionExpired() }
            return .unauthorized
        case 403: return .forbidden(message)
        case 404: return .notFound
        case 409: return .conflict(message, code: code)
        default: return .server(status, message)
        }
    }

    // MARK: Server-sent events

    /// Reads `text/event-stream` and reconnects after a drop, with growing pauses, until the
    /// task is cancelled. A 401 ends the stream; everything else is retried.
    func events(_ path: String, query: [String: String] = [:]) -> AsyncThrowingStream<KitSSEEvent, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                var failures = 0
                while !Task.isCancelled {
                    do {
                        var req = try request("GET", path, query: query)
                        req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                        req.timeoutInterval = 3600
                        let (bytes, response) = try await session.urlSession.bytes(for: req)
                        guard let http = response as? HTTPURLResponse else { throw KitError.server(0, nil) }
                        guard http.statusCode == 200 else { throw Self.classify(status: http.statusCode, body: Data(), session: session) }
                        failures = 0
                        var parser = KitSSEParser()
                        var line = [UInt8]()
                        for try await byte in bytes {
                            if byte == 10 {
                                if let event = parser.feed(String(decoding: line, as: UTF8.self)) { continuation.yield(event) }
                                line.removeAll(keepingCapacity: true)
                            } else { line.append(byte) }
                        }
                    } catch let error as KitError where error == .unauthorized || error == .forbidden(nil) {
                        continuation.finish(throwing: error); return
                    } catch is CancellationError {
                        break
                    } catch { /* dropped: reconnect */ }
                    failures += 1
                    let pause = min(30, pow(2, Double(min(failures, 5))))
                    try? await Task.sleep(nanoseconds: UInt64(pause * 1_000_000_000))
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}

/// A response with no body (`{}` is fine too).
struct KitEmpty: Decodable { init() {}; init(from decoder: Decoder) throws {} }

// MARK: - SSE parsing

struct KitSSEEvent: Equatable {
    var event: String
    var data: String
    var id: String?
}

/// Feed it one line at a time (without the newline). A blank line ends an event.
struct KitSSEParser {
    private var event = "message"
    private var data: [String] = []
    private var id: String?

    mutating func feed(_ rawLine: String) -> KitSSEEvent? {
        var line = rawLine
        if line.hasSuffix("\r") { line.removeLast() }
        if line.isEmpty {
            defer { event = "message"; data = []; id = nil }
            guard !data.isEmpty else { return nil }
            return KitSSEEvent(event: event, data: data.joined(separator: "\n"), id: id)
        }
        if line.hasPrefix(":") { return nil }   // comment / keep-alive
        let name: String, value: String
        if let colon = line.firstIndex(of: ":") {
            name = String(line[..<colon])
            var v = String(line[line.index(after: colon)...])
            if v.hasPrefix(" ") { v.removeFirst() }
            value = v
        } else { name = line; value = "" }
        switch name {
        case "event": event = value
        case "data": data.append(value)
        case "id": id = value
        default: break
        }
        return nil
    }
}
