import Foundation
import CryptoKit
import Security

// MARK: - Offline cache

/// The last good answer of each read, on disk, so a screen opens at once and still
/// shows something with no network. One folder per person: when the person changes the
/// folder is erased, so nothing of the previous account can be read.
///
/// At rest every file is AES-GCM sealed with a random 256-bit key that lives only in the Keychain
/// (`ThisDeviceOnly`, after first unlock), so a copied or backed-up cache folder is unreadable.
/// A file written before the seal existed (plain JSON) is a miss and is removed, never trusted.
final class KitStore {
    struct Entry<T> { let value: T; let savedAt: Date }

    private struct Envelope<T: Codable>: Codable { let savedAt: Date; let payload: T }

    private let root: URL
    private let lock = NSLock()

    /// Who the cache belongs to. nil = nobody: reads miss, writes are dropped.
    var identity: String?

    /// Where the sealing key comes from. The default is the Keychain; tests hand in a fixed key.
    private let keyProvider: () -> SymmetricKey

    init(namespace: String, directory: URL? = nil, keyProvider: (() -> SymmetricKey)? = nil) {
        self.keyProvider = keyProvider ?? { KitStoreKey.shared.key(service: "kit.store.\(namespace)") }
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
        if let data = try? Self.encoder().encode(Envelope(savedAt: date, payload: value)),
           let sealed = try? AES.GCM.seal(data, using: keyProvider()).combined {
            try? sealed.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
    }

    func load<T: Codable>(_ type: T.Type = T.self, key: String) -> Entry<T>? {
        guard let identity else { return nil }
        lock.lock(); defer { lock.unlock() }
        let url = file(key, identity: identity)
        guard let sealed = try? Data(contentsOf: url) else { return nil }
        guard let box = try? AES.GCM.SealedBox(combined: sealed),
              let data = try? AES.GCM.open(box, using: keyProvider()),
              let env = try? Self.decoder().decode(Envelope<T>.self, from: data) else {
            // Plain JSON from before the seal, a damaged file, or a file sealed with another key: a miss, and it goes.
            try? FileManager.default.removeItem(at: url)
            return nil
        }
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

/// The cache's sealing key: random, made once per install, kept in the Keychain and never written anywhere else.
/// If the Keychain is unavailable (an unsigned build, a locked device) a key held in memory is used: the cache then
/// simply does not survive the launch, which is a miss, never a leak.
final class KitStoreKey {
    static let shared = KitStoreKey()
    private let lock = NSLock()
    private var memory: [String: SymmetricKey] = [:]

    func key(service: String) -> SymmetricKey {
        lock.lock(); defer { lock.unlock() }
        if let k = memory[service] { return k }
        // A unit-test run keeps its key in memory: no stray items in the developer's keychain.
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil || NSClassFromString("XCTestCase") != nil {
            let k = SymmetricKey(size: .bits256); memory[service] = k; return k
        }
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                   kSecAttrService as String: service, kSecAttrAccount as String: "seal"]
        var q = base
        q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data, d.count == 32 {
            let k = SymmetricKey(data: d); memory[service] = k; return k
        }
        let fresh = SymmetricKey(size: .bits256)
        var add = base
        add[kSecValueData as String] = fresh.withUnsafeBytes { Data($0) }
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        if SecItemAdd(add as CFDictionary, nil) == errSecDuplicateItem {
            // Raced or unreadable: replace it, so a later launch reads the key that sealed the files.
            SecItemDelete(base as CFDictionary); SecItemAdd(add as CFDictionary, nil)
        }
        memory[service] = fresh
        return fresh
    }
}
