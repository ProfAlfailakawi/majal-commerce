import Foundation
#if canImport(WatchConnectivity)
import WatchConnectivity

// MARK: - The wire, both ends
//
// iPhone: `WatchKitPhoneLink` sends what the app's `source` hands it. Three paths carry the same snapshot:
//   • the application context: the latest state, kept by the system and handed to the watch app when it next
//     runs (only the newest one is ever delivered);
//   • a complication transfer, only when what the watch's faces would show right now has changed: it wakes the
//     watch app in the background so the face moves without opening anything (the system allows a limited
//     number a day);
//   • an answer to the watch app's own request when it opens, built from the same stored reading.
// Watch: `WatchReceiver` takes any of the three, the newest wins, and reloads the faces when the day changed.
// The watch makes no network calls and has no login.

#if os(iOS)
@MainActor
final class WatchKitPhoneLink: NSObject {
    static let shared = WatchKitPhoneLink()

    /// What the app may tell the watch right now (nil: nothing readable, the watch keeps what it has).
    var source: (@MainActor (Date) -> WatchSnapshot?)?
    /// A button pressed on the watch (any message that is not the request for the day). The app acts on it only if it
    /// knows it; the watch then gets the app's new reading as the answer. Nil: buttons are ignored.
    var onCommand: (@MainActor ([String: Any]) -> Void)?
    private var pending: DispatchWorkItem?

    private override init() { super.init() }

    private var session: WCSession? { WCSession.isSupported() ? WCSession.default : nil }

    /// At launch, before anything else: the app may have been started in the background only to answer the watch.
    func activate() {
        guard let s = session, s.delegate == nil else { return }
        s.delegate = self
        s.activate()
    }

    /// Several changes in a row (an account switch is a sign-out and a reading) leave as one.
    func schedulePush() {
        pending?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.push() }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: work)
    }

    /// Whether a snapshot is worth sending after `last` (the one the system holds): something changed, or a
    /// fresher «last update» is due (every quarter hour).
    nonisolated static func worthSending(_ next: WatchSnapshot, after last: WatchSnapshot?) -> Bool {
        guard let last else { return true }
        return !(next.sameContent(as: last) && next.readAt.timeIntervalSince(last.readAt) < 15 * 60)
    }

    private func push() {
        guard let s = session, s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { return }
        let now = Date()
        guard let next = source?(now) else { return }
        let last = WatchSnapshot.from(payload: s.applicationContext)
        guard Self.worthSending(next, after: last), let payload = next.payload else { return }
        do {
            try s.updateApplicationContext(payload)
        } catch {
            NSLog("[Watch] context not sent: %@", String(describing: error))
        }
        if s.isComplicationEnabled, s.remainingComplicationUserInfoTransfers > 0,
           WatchSnapshot.focusChanged(from: last, to: next, at: now) {
            s.transferCurrentComplicationUserInfo(payload)
        }
    }
}

extension WatchKitPhoneLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        guard activationState == .activated else { return }
        Task { @MainActor in WatchKitPhoneLink.shared.schedulePush() }
    }

    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}

    /// Another watch was paired: start again with it.
    nonisolated func sessionDidDeactivate(_ session: WCSession) { session.activate() }

    /// The watch app was installed (or removed), or a complication was put on the face.
    nonisolated func sessionWatchStateDidChange(_ session: WCSession) {
        Task { @MainActor in WatchKitPhoneLink.shared.schedulePush() }
    }

    /// The watch app opened and asks for the day: the answer is the stored reading, never a network call.
    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any],
                             replyHandler: @escaping ([String: Any]) -> Void) {
        let isRequest = message[WatchSnapshot.requestKey] != nil
        Task { @MainActor in
            let link = WatchKitPhoneLink.shared
            if !isRequest {
                guard let act = link.onCommand else { replyHandler([:]); return }
                act(message)
            }
            replyHandler(link.source?(Date())?.payload ?? [:])   // empty: no snapshot
        }
    }

    /// A button sent with no wish for an answer.
    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        guard message[WatchSnapshot.requestKey] == nil else { return }
        Task { @MainActor in
            WatchKitPhoneLink.shared.onCommand?(message)
            WatchKitPhoneLink.shared.schedulePush()
        }
    }
}
#endif

#if os(watchOS)
import SwiftUI
import WatchKit
import WidgetKit

/// What an app tells the receiver once, at launch.
enum WatchKitConfig {
    /// The widget kinds to reload when the day changes (all timelines are reloaded; these are re-ranked in the Smart Stack).
    nonisolated(unsafe) static var relevanceKinds: [String] = []
    /// Debug only: a day to show instead of waiting for the iPhone (the app decides when to return one).
    nonisolated(unsafe) static var debugSeed: (() -> WatchSnapshot?)?
    /// The light tap when a changed reading arrives on screen. An app whose reading changes at every press (a player)
    /// turns it off and taps only at its own moments.
    nonisolated(unsafe) static var tapOnArrival = true
}

@MainActor
final class WatchReceiver: NSObject, ObservableObject {
    static let shared = WatchReceiver()

    /// The newest snapshot (nil until the first one arrives).
    @Published private(set) var snapshot: WatchSnapshot?
    private var lastAsked: Date = .distantPast
    /// A reading that answers the person's own press is shown without the arrival tap.
    private var pressedUntil: Date = .distantPast

    private override init() {
        snapshot = WatchVault.read()
        super.init()
        #if DEBUG
        if let demo = WatchKitConfig.debugSeed?() {
            _ = Self.absorb(demo)
            snapshot = demo
        }
        #endif
    }

    private var session: WCSession? { WCSession.isSupported() ? WCSession.default : nil }

    func activate() {
        guard let s = session, s.delegate == nil else { return }
        s.delegate = self
        s.activate()
    }

    /// The app is on screen: ask the iPhone for its reading of the day (at most once a minute). The answer is
    /// the iPhone app's stored reading; it is what fills a watch that missed an update, or was just installed.
    func ask() {
        guard let s = session, s.activationState == .activated, s.isReachable,
              Date().timeIntervalSince(lastAsked) > 60 else { return }
        lastAsked = Date()
        s.sendMessage([WatchSnapshot.requestKey: 1], replyHandler: { reply in
            WatchReceiver.receive(reply)
        }, errorHandler: { error in
            NSLog("[Watch] no answer from the iPhone: %@", String(describing: error))
        })
    }

    /// The iPhone can be reached now (a button acts only while it can).
    var reachable: Bool {
        guard let s = session else { return false }
        return s.activationState == .activated && s.isReachable
    }

    /// A button for the iPhone app's `onCommand`: sent now or not at all (a press never waits to act late). The answer is
    /// the iPhone's new reading. Never the request key.
    @discardableResult
    func send(_ command: [String: Any]) -> Bool {
        guard command[WatchSnapshot.requestKey] == nil, let s = session, s.activationState == .activated, s.isReachable else { return false }
        pressedUntil = Date().addingTimeInterval(5)
        s.sendMessage(command, replyHandler: { reply in
            WatchReceiver.receive(reply)
        }, errorHandler: { error in
            NSLog("[Watch] the iPhone did not take the button: %@", String(describing: error))
        })
        return true
    }

    fileprivate func askIfOnScreen() {
        if WKApplication.shared().applicationState == .active { ask() }
    }

    /// The system woke the app for data from the iPhone: stay until all of it has arrived (ten seconds at most).
    func drain() async {
        activate()
        guard let s = session else { return }
        var tries = 0
        while tries < 50, s.activationState != .activated || s.hasContentPending {
            try? await Task.sleep(nanoseconds: 200_000_000)
            tries += 1
        }
    }

    fileprivate func show(_ new: WatchSnapshot, before: WatchSnapshot?) {
        snapshot = new
        // One light tap when a new day, or a change in it, arrives while the app is on screen. Nothing else taps.
        if WatchKitConfig.tapOnArrival, Date() >= pressedUntil,
           !new.sameContent(as: before), WKApplication.shared().applicationState == .active {
            WatchKitHaptic.play(.reminder, .onScreen)
        }
    }

    /// Keeps `new` in the watch's keychain when it is the newest, and reloads the faces when it says something new.
    nonisolated static func absorb(_ new: WatchSnapshot) -> (kept: Bool, before: WatchSnapshot?) {
        let r = WatchKitInbox.absorb(new, into: WatchVault.shared)
        if r.kept, r.changed {
            WidgetCenter.shared.reloadAllTimelines()
            for kind in WatchKitConfig.relevanceKinds { WidgetCenter.shared.invalidateRelevance(ofKind: kind) }
        }
        return (r.kept, r.before)
    }

    /// Any payload from the iPhone, on WatchConnectivity's own queue.
    nonisolated static func receive(_ payload: [String: Any]) {
        guard let new = WatchSnapshot.from(payload: payload) else { return }
        let result = absorb(new)
        guard result.kept else { return }
        Task { @MainActor in WatchReceiver.shared.show(new, before: result.before) }
    }
}

extension WatchReceiver: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        guard activationState == .activated else { return }
        WatchReceiver.receive(session.receivedApplicationContext)
        Task { @MainActor in WatchReceiver.shared.askIfOnScreen() }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        WatchReceiver.receive(applicationContext)
    }

    /// Complication transfers arrive here.
    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        WatchReceiver.receive(userInfo)
    }
}
#endif
#endif
