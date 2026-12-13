import Foundation
import Security

// MARK: - Where the watch keeps the newest snapshot
//
// One generic-password keychain item in an access group that the watch app and its widget extension both
// list in their entitlements (`keychain-access-groups`). That is how the complications read what the app
// received, without an App Group. `$(AppIdentifierPrefix)` groups are covered by the team's own prefix,
// which every automatic provisioning profile already carries: nothing has to be registered.
// The item stays on this watch (…ThisDeviceOnly) and is readable after the first unlock, so a complication
// can refresh while the watch is locked. The app writes; the widget extension only reads.

/// What keeps the snapshot (the keychain on the watch, memory in tests).
protocol WatchKitStore {
    func read() -> WatchSnapshot?
    /// Replaces the kept snapshot. Returns false when the store refused it.
    @discardableResult func write(_ snapshot: WatchSnapshot) -> Bool
}

enum WatchVault {
    private static let service = "watch.snapshot"
    private static let account = "today"

    /// The store the watch app and its widgets use.
    static let shared: WatchKitStore = VaultStore()

    /// From Info.plist (`WatchKeychainGroup`, `$(AppIdentifierPrefix)` expanded at build time). Nil in unsigned builds.
    static var accessGroup: String? {
        guard let g = Bundle.main.object(forInfoDictionaryKey: "WatchKeychainGroup") as? String,
              !g.isEmpty, !g.contains("$(") else { return nil }
        return g
    }

    private static func query() -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: service,
                                kSecAttrAccount as String: account]
        if let g = accessGroup { q[kSecAttrAccessGroup as String] = g }
        return q
    }

    static func read() -> WatchSnapshot? {
        var q = query()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return WatchSnapshot.decoded(data)
    }

    /// Replaces the kept snapshot. Returns false when the keychain refused it.
    @discardableResult
    static func write(_ snapshot: WatchSnapshot) -> Bool {
        guard let data = snapshot.encoded() else { return false }
        let update: [String: Any] = [kSecValueData as String: data]
        var status = SecItemUpdate(query() as CFDictionary, update as CFDictionary)
        if status == errSecItemNotFound {
            var add = query()
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, nil)
        }
        return status == errSecSuccess
    }

    private struct VaultStore: WatchKitStore {
        func read() -> WatchSnapshot? { WatchVault.read() }
        @discardableResult func write(_ snapshot: WatchSnapshot) -> Bool { WatchVault.write(snapshot) }
    }
}

/// A store in memory: tests, and the rule «the newest wins» without a keychain.
final class WatchKitMemoryStore: WatchKitStore {
    private let lock = NSLock()
    private var kept: WatchSnapshot?
    /// Set to make the next writes fail, as a locked keychain does.
    var refusesWrites = false

    init(_ kept: WatchSnapshot? = nil) { self.kept = kept }

    func read() -> WatchSnapshot? {
        lock.lock(); defer { lock.unlock() }
        return kept
    }

    @discardableResult func write(_ snapshot: WatchSnapshot) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard !refusesWrites else { return false }
        kept = snapshot
        return true
    }
}

// MARK: - What arrives, from any queue: the newest wins

enum WatchKitInbox {
    private static let lock = NSLock()

    /// Keeps `new` when it is newer than the kept snapshot. Returns whether it was kept, what was kept before,
    /// and whether it says something the watch did not already say (then the faces are reloaded).
    static func absorb(_ new: WatchSnapshot, into store: WatchKitStore) -> (kept: Bool, before: WatchSnapshot?, changed: Bool) {
        lock.lock()
        defer { lock.unlock() }
        let before = store.read()
        guard new.isNewer(than: before), store.write(new) else { return (false, before, false) }
        return (true, before, !new.sameContent(as: before))
    }
}
