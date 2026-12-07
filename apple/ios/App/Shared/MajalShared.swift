import Foundation
import Security
import SwiftUI

// MARK: - Shared between the app and its widget extension
//
// No App Group: that capability cannot be registered through the App Store Connect API. The app and the widget
// extension share one keychain access group instead; its `$(AppIdentifierPrefix)` form is covered by the team
// wildcard that every automatic profile already carries, so no portal registration is needed.

enum MajalShared {
    static let account = "briefing"
    static let service = "com.dralfailakawi.majal.shared"

    /// Resolved from Info.plist (`$(AppIdentifierPrefix)` is expanded at build time). Nil in unsigned builds.
    static var accessGroup: String? {
        guard let g = Bundle.main.object(forInfoDictionaryKey: "MajalSharedKeychainGroup") as? String,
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

    static func readBriefing() -> MajalBriefing? {
        var q = query()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        let d = JSONDecoder(); d.dateDecodingStrategy = .secondsSince1970
        return try? d.decode(MajalBriefing.self, from: data)
    }

    static func writeBriefing(_ b: MajalBriefing) {
        let e = JSONEncoder(); e.dateEncodingStrategy = .secondsSince1970
        guard let data = try? e.encode(b) else { return }
        let update: [String: Any] = [kSecValueData as String: data]
        if SecItemUpdate(query() as CFDictionary, update as CFDictionary) == errSecItemNotFound {
            var add = query()
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(add as CFDictionary, nil)
        }
    }

    static func clear() { SecItemDelete(query() as CFDictionary) }

    /// Before the app has written anything the widget speaks the device's language.
    static var deviceIsArabic: Bool { Locale.preferredLanguages.first?.hasPrefix("ar") ?? false }
}

/// The app's own colours (its accent and a deeper shade of it), not new ones. White text on both is above 4.5:1.
enum MajalPalette {
    static let accent = Color(red: 24 / 255, green: 36 / 255, blue: 58 / 255)
    static let deep = Color(red: 11 / 255, green: 18 / 255, blue: 32 / 255)
    static let tint = Color(red: 199 / 255, green: 165 / 255, blue: 91 / 255)

    static var field: LinearGradient {
        LinearGradient(colors: [accent, deep], startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}
