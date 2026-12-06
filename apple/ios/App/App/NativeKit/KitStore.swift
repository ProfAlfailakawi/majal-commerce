import Foundation
import CryptoKit

// MARK: - Offline cache

/// The last good answer of each read, on disk, so a screen opens at once and still
/// shows something with no network. One folder per person: when the person changes the
/// folder is erased, so nothing of the previous account can be read.
final class KitStore {
    struct Entry<T> { let value: T; let savedAt: Date }

    private struct Envelope<T: Codable>: Codable { let savedAt: Date; let payload: T }

    private let root: URL
    private let lock = NSLock()

    /// Who the cache belongs to. nil = nobody: reads miss, writes are dropped.
    var identity: String?

    init(namespace: String, directory: URL? = nil) {
        let base = directory ?? FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        root = base.appendingPathComponent("NativeKit", isDirectory: true).appendingPathComponent(namespace, isDirectory: true)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    private func folder(for identity: String) -> URL {
        let digest = SHA256.hash(data: Data(identity.utf8)).map { String(format: "%02x", $0) }.joined()
        return root.appendingPathComponent(String(digest.prefix(24)), isDirectory: true)
    }

    private func file(_ key: String, identity: String) -> URL {
        let digest = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder(for: identity).appendingPathComponent(String(digest.prefix(32)) + ".json")
    }

    private static func encoder() -> JSONEncoder { let e = JSONEncoder(); e.dateEncodingStrategy = .secondsSince1970; return e }
    private static func decoder() -> JSONDecoder { let d = JSONDecoder(); d.dateDecodingStrategy = .secondsSince1970; return d }

    func save<T: Codable>(_ value: T, key: String, at date: Date = Date()) {
        guard let identity else { return }
        lock.lock(); defer { lock.unlock() }
        let url = file(key, identity: identity)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let data = try? Self.encoder().encode(Envelope(savedAt: date, payload: value)) {
            try? data.write(to: url, options: .atomic)
        }
    }

    func load<T: Codable>(_ type: T.Type = T.self, key: String) -> Entry<T>? {
        guard let identity else { return nil }
        lock.lock(); defer { lock.unlock() }
        guard let data = try? Data(contentsOf: file(key, identity: identity)),
              let env = try? Self.decoder().decode(Envelope<T>.self, from: data) else { return nil }
        return Entry(value: env.payload, savedAt: env.savedAt)
    }

    func remove(key: String) {
        guard let identity else { return }
        lock.lock(); defer { lock.unlock() }
        try? FileManager.default.removeItem(at: file(key, identity: identity))
    }

    /// Erase the current person's folder.
    func erase() {
        guard let identity else { return }
        lock.lock(); defer { lock.unlock() }
        try? FileManager.default.removeItem(at: folder(for: identity))
    }

    /// Erase everyone's.
    func eraseAll() {
        lock.lock(); defer { lock.unlock() }
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    /// Folders on disk (tests).
    var folderCount: Int {
        (try? FileManager.default.contentsOfDirectory(atPath: root.path).count) ?? 0
    }
}
