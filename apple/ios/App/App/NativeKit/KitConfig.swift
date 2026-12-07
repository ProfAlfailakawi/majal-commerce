import Foundation

// MARK: - NativeKit (shared across the apps' native SwiftUI screens)
//
// Self-contained Swift files: nothing here knows which app it is in. Each app
// hands over its identity once, at launch, through `KitConfig.current`. The same
// files are copied into every project by shellkit/NativeKit/install.sh.

/// What makes one app different from another: address, colours, cache name and
/// where its server says who is signed in.
struct KitConfig {
    var appName: String
    var baseURL: URL
    /// "#RRGGBB" values. The accent is the brand colour; backgrounds are the page's own.
    var accentLight: String
    var accentDark: String
    var backgroundLight: String
    var backgroundDark: String
    /// Folder name for this app's offline cache.
    var cacheNamespace: String
    /// The endpoint that answers «who am I» and the path to a stable user id inside its JSON.
    var identityPath = "/api/auth/me"
    var identityKeyPath = ["user", "SystemUserId"]
    var loginPath = "/api/auth/login"
    var logoutPath = "/api/auth/logout"
    var sessionCookieName = "session_id"

    /// The language of the kit's own words (errors, empty and loading states). The app sets it from the page's language;
    /// Arabic until it says otherwise.
    nonisolated(unsafe) static var english = false
    static func say(_ ar: String, _ en: String) -> String { english ? en : ar }

    nonisolated(unsafe) static var current = KitConfig(
        appName: "App", baseURL: URL(string: "https://example.invalid")!,
        accentLight: "#2C5E4F", accentDark: "#5FA08A",
        backgroundLight: "#F2F3EF", backgroundDark: "#141513", cacheNamespace: "app")
}

extension KitConfig {
    /// The locale the screens speak: Arabic words with Latin digits (the page prints numbers the same way, so a count
    /// never reads one way on a native screen and another on the web), or English.
    static func locale(english: Bool) -> Locale { Locale(identifier: english ? "en" : "ar-u-nu-latn") }
}
