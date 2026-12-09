import Foundation

// MARK: - What the widgets show (a reading of what the person's own screens already show)
//
// Written by the app, read by the widget extension. It holds no token, cookie or password, and no names:
// counts and a short line only (a Lock Screen is a poor place for anything more). Foundation only, so tests run it.

struct MajalBriefing: Codable, Equatable {
    var account: String
    var role: String
    var updatedAt: Date
    /// The one line that matters now, and the quieter line under it (already in the person's language).
    var headline: String
    var detail: String
    /// Up to two numbers with their labels.
    var primary: Int
    var primaryLabel: String
    var secondary: Int
    var secondaryLabel: String
    /// Destination the widget opens (`majal://open/<id>`).
    var destination: String
    /// The language the lines were written in: the widget lays itself out the same way.
    var arabic: Bool

    init(account: String, role: String, updatedAt: Date, headline: String, detail: String, primary: Int, primaryLabel: String,
         secondary: Int, secondaryLabel: String, destination: String, arabic: Bool) {
        self.account = account; self.role = role; self.updatedAt = updatedAt; self.headline = headline; self.detail = detail
        self.primary = primary; self.primaryLabel = primaryLabel; self.secondary = secondary; self.secondaryLabel = secondaryLabel
        self.destination = destination; self.arabic = arabic
    }

    /// A newer app may add fields and an older widget must still read it: everything has a fallback.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        account = (try? c.decode(String.self, forKey: .account)) ?? ""
        role = (try? c.decode(String.self, forKey: .role)) ?? ""
        updatedAt = (try? c.decode(Date.self, forKey: .updatedAt)) ?? Date(timeIntervalSince1970: 0)
        headline = (try? c.decode(String.self, forKey: .headline)) ?? ""
        detail = (try? c.decode(String.self, forKey: .detail)) ?? ""
        primary = (try? c.decode(Int.self, forKey: .primary)) ?? 0
        primaryLabel = (try? c.decode(String.self, forKey: .primaryLabel)) ?? ""
        secondary = (try? c.decode(Int.self, forKey: .secondary)) ?? 0
        secondaryLabel = (try? c.decode(String.self, forKey: .secondaryLabel)) ?? ""
        destination = (try? c.decode(String.self, forKey: .destination)) ?? ""
        arabic = (try? c.decode(Bool.self, forKey: .arabic)) ?? true
    }
    enum Keys: String, CodingKey { case account, role, updatedAt, headline, detail, primary, primaryLabel, secondary, secondaryLabel, destination, arabic }
}

enum MajalLink {
    static let scheme = "majal"
    /// A destination id can hold «/», «:» or «?»: it travels percent-encoded so the URL always parses and round-trips.
    static func url(_ destination: String) -> URL {
        let safe = destination.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
        return URL(string: "\(scheme)://open/\(safe)") ?? URL(string: "\(scheme)://open")!
    }
    /// `majal://open/<id>` -> `<id>`; nothing for any other shape.
    static func destination(from url: URL) -> String? {
        guard url.scheme == scheme, url.host == "open" else { return nil }
        let raw = url.path.hasPrefix("/") ? String(url.path.dropFirst()) : url.path
        return raw.isEmpty ? nil : raw
    }
    /// Only destinations this app knows; a link can never name anything else.
    static func allowed(_ id: String, among known: [String]) -> String? { known.contains(id) ? id : nil }
}

/// https://majal.web.app links (universal links). Same paths the site's apple-app-site-association
/// claims (hosting/.well-known): home (incl. shared launch links `/?drop=`) and the legal pages.
/// Payment returns, the API and files never open here: they stay in the browser.
enum MajalWebLink {
    static let host = "majal.web.app"
    static let paths: Set<String> = ["/", "/terms", "/privacy", "/refund", "/compliance"]
    static func accepts(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", url.host?.lowercased() == host else { return false }
        var path = url.path.isEmpty ? "/" : url.path
        while path.count > 1 && path.hasSuffix("/") { path.removeLast() }
        return paths.contains(path)
    }
}
