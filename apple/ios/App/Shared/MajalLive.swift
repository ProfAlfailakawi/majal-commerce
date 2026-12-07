import Foundation

// MARK: - What the Live Activity shows (a reading of what the person's own screens already show)
//
// Written by the app and drawn by the widget extension. Foundation only, so the unit tests run it.
// It holds NO customer, phone, address or amount: a launch's public name, counts and times only.
// The activity is started, updated and ended locally by the app (no push token, no server, no App Group).

struct MajalLiveState: Codable, Hashable {
    /// launch: a launch by a creator the person follows, about to open or open now (a consumer).
    /// fulfil: paid orders waiting to be handed over (a host's staff).
    var kind: String
    /// soon | live | soldout (launch); queue | clear (fulfil).
    var phase: String
    /// The launch's public name (empty for a fulfilment queue).
    var title: String
    /// When the launch opens (phase soon).
    var opensAt: Date?
    /// A capped launch: units sold of the cap (cap 0 = no cap).
    var sold: Int
    var cap: Int
    /// fulfil: orders waiting, and the capacity alerts.
    var count: Int
    var alerts: Int

    var remaining: Int? { cap > 0 ? max(0, cap - sold) : nil }
    /// 0...1 of the cap sold; 0 without a cap.
    var soldShare: Double { cap > 0 ? min(1, max(0, Double(sold) / Double(cap))) : 0 }
}

/// The attributes' fixed part: a different key is a different activity («launch:<id>» or «fulfil»).
struct MajalLiveIdentity: Codable, Hashable {
    var key: String
    var kind: String
}
