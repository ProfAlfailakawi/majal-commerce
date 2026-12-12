import Foundation

// MARK: - What the Live Activity shows (a reading of what the person's own screens already show)
//
// Written by the app and drawn by the widget extension. Foundation only, so the unit tests run it.
// It holds NO customer, phone, address or amount: a launch's public name, counts and times only.
// The app starts, updates and ends the activity while it runs; the server updates it between runs and may start it (push-to-start).

struct MajalLiveState: Codable, Hashable {
    /// launch: a launch by a creator the person follows, about to open or open now (a consumer).
    /// fulfil: paid orders waiting to be handed over (a host's staff).
    /// Phase 7: order | decide | gates | mine | review | verify | waitlist (see MajalLiveCards.swift).
    var kind: String
    /// soon | live | soldout (launch); queue | clear (fulfil).
    /// Phase 7: received | delivered (order); queue | clear (decide); gates | ready; live | soldout (mine); pending | approved | returned (review);
    /// pending | verified | action (verify); waiting (waitlist).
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
    /// fulfil: when the oldest paid order still waiting was paid for (a count-up on the card). Nil from an older server.
    var since: Date?
    /// Phase 7: how many other moments wait behind this one («و2 غيرها»). Absent from an older server and from Phase 1 cards.
    var others: Int?
    /// Phase 7: a path card's current station (0-based: 1 is «under review», 2 the decision) and how many stations it has (review, verify).
    var step: Int?
    var steps: Int?
    /// Phase 10: when a final «delivered» order card's ending really happened (the order's own update time on the server, never the time
    /// of the push or of the render). Only this lets the card play its one celebration, and only if it is seconds old. Absent from an older
    /// server and from every other card: then nothing celebrates.
    var finalAt: Date?

    var remaining: Int? { cap > 0 ? max(0, cap - sold) : nil }
    /// 0...1 of the cap sold; 0 without a cap.
    var soldShare: Double { cap > 0 ? min(1, max(0, Double(sold) / Double(cap))) : 0 }
}

/// The attributes' fixed part: a different key is a different activity («launch:<id>» or «fulfil»).
struct MajalLiveIdentity: Codable, Hashable {
    var key: String
    var kind: String
    /// Set only on a card the server started: lets the app register that card's update token from a background launch
    /// (no signed-in page). It proves one thing, that this device was sent this card; the server checks it.
    var ticket: String?
}
