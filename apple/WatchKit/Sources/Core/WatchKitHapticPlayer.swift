import Foundation
#if os(watchOS)
import WatchKit

// MARK: - The one place a tap is made
//
// Every haptic of every watch app goes through `WatchKitHaptic.play`. A guard test fails the build of the
// pull request if any other file calls `WKInterfaceDevice`.

enum WatchKitHaptic {
    private static let ledgerKey = "watchkit.haptic.ledger"
    private static let lock = NSLock()

    /// The system's own pattern for each kind: a notification for the call, the light click for the reminder
    /// (the tap the schedule app has always made), success for «تم».
    static func hapticType(for kind: WatchHapticKind) -> WKHapticType {
        switch kind {
        case .call: return .notification
        case .reminder: return .click
        case .done: return .success
        }
    }

    /// When a tap may be made.
    enum Delivery {
        /// A tap that belongs to an event: once per event id, never in quiet hours, never in Focus/Sleep.
        case event(String, zone: TimeZone, quiet: WatchQuietHours, systemQuiet: Bool)
        /// A tap the person asked for by starting a timer: once per event id (the ledger), but quiet hours and Focus do not silence it.
        case userStarted(String)
        /// The app is on screen in the person's hand: one light tap per arrival, quiet hours do not apply.
        case onScreen
    }

    /// The single function that taps (the only `WKInterfaceDevice` call in the family). Returns what was decided.
    @discardableResult
    static func play(_ kind: WatchHapticKind, _ delivery: Delivery, at now: Date = Date()) -> WatchHapticVerdict {
        let verdict: WatchHapticVerdict
        switch delivery {
        case .onScreen:
            verdict = .play
        case .userStarted(let eventID):
            lock.lock()
            defer { lock.unlock() }
            var ledger = UserDefaults.standard.data(forKey: ledgerKey).flatMap { try? JSONDecoder().decode(WatchHapticLedger.self, from: $0) }
                ?? WatchHapticLedger()
            verdict = WatchHapticPolicy.take(eventID: eventID, at: now, zone: .current, quiet: WatchQuietHours(enabled: false), systemQuiet: false, ledger: &ledger)
            if verdict == .play, let data = try? JSONEncoder().encode(ledger) { UserDefaults.standard.set(data, forKey: ledgerKey) }
        case .event(let eventID, let zone, let quiet, let systemQuiet):
            lock.lock()
            defer { lock.unlock() }
            var ledger = UserDefaults.standard.data(forKey: ledgerKey).flatMap { try? JSONDecoder().decode(WatchHapticLedger.self, from: $0) }
                ?? WatchHapticLedger()
            verdict = WatchHapticPolicy.take(eventID: eventID, at: now, zone: zone, quiet: quiet, systemQuiet: systemQuiet, ledger: &ledger)
            if verdict == .play, let data = try? JSONEncoder().encode(ledger) { UserDefaults.standard.set(data, forKey: ledgerKey) }
        }
        if verdict == .play { WKInterfaceDevice.current().play(hapticType(for: kind)) }
        return verdict
    }

    /// Taps once for `eventID` unless it already did, or it is quiet.
    @discardableResult
    static func fire(_ kind: WatchHapticKind, eventID: String, at now: Date = Date(), zone: TimeZone = .current,
                     quiet: WatchQuietHours = .standard, systemQuiet: Bool = false) -> WatchHapticVerdict {
        play(kind, .event(eventID, zone: zone, quiet: quiet, systemQuiet: systemQuiet), at: now)
    }
}
#endif
