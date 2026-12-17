// GlanceKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation
import Security

/// The small keychain drawer the app and its widgets share (no App Group). Values never leave this device.
struct GlanceVault: @unchecked Sendable {
    var service: String
    var accessGroup: String?

    enum Slot: String { case key = "glance.key", reading = "glance.reading", push = "glance.push" }

    private func query(_ slot: Slot) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: service, kSecAttrAccount as String: slot.rawValue]
        if let accessGroup { q[kSecAttrAccessGroup as String] = accessGroup }
        return q
    }

    func data(_ slot: Slot) -> Data? {
        var q = query(slot)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }

    @discardableResult func set(_ slot: Slot, _ data: Data?) -> Bool {
        guard let data else {
            let s = SecItemDelete(query(slot) as CFDictionary)
            return s == errSecSuccess || s == errSecItemNotFound
        }
        let s = SecItemUpdate(query(slot) as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        guard s == errSecItemNotFound else { return s == errSecSuccess }
        var add = query(slot)
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    func text(_ slot: Slot) -> String? { data(slot).flatMap { String(data: $0, encoding: .utf8) } }
    @discardableResult func set(_ slot: Slot, text: String?) -> Bool { set(slot, text.map { Data($0.utf8) }) }
}
