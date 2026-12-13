import SwiftUI
import WatchKit

// MARK: - The one thing that taps: a followed launch opening
//
// Every tap goes through the kit's single function `WatchKitHaptic.fire` (quiet hours 22:00-07:00 by the kit's default,
// once per opening). Nothing here taps on a schedule of its own. The cue is played when the app is on screen, when the iPhone
// sends a reading, and when the system grants the background refresh this asks for at the next opening (the system decides
// the exact moment and may be late: a cue more than 30 seconds old is consumed, never played).

@MainActor
final class MajalWristHaptics {
    static let shared = MajalWristHaptics()
    private static let takenKey = "majal.wrist.taken"
    private var loop: Task<Void, Never>?

    private var taken: Set<String> {
        get { Set(UserDefaults.standard.stringArray(forKey: Self.takenKey) ?? []) }
        set { UserDefaults.standard.set(Array(newValue.sorted().suffix(200)), forKey: Self.takenKey) }
    }

    /// Plays what is due now (once each), then asks for the next wake-up.
    func runDue(now: Date = Date()) async {
        guard let s = WatchVault.read(), s.status == .signedIn, MajalWrist.isTrusted(s, at: now) else { return }
        let cues = MajalWristCues.cues(for: s)
        let r = MajalWristCues.resume(cues, at: now, taken: taken)
        if !r.consume.isEmpty { taken.formUnion(r.consume.map(\.id)) }
        if let play = r.play {
            WatchKitHaptic.fire(play.kind, eventID: play.id, at: now, zone: s.timeZone)
        }
        if let wake = MajalWristCues.nextWake(cues, after: now, taken: taken) {
            WKApplication.shared().scheduleBackgroundRefresh(withPreferredDate: wake, userInfo: nil) { _ in }
        }
    }

    /// While the app is on screen: wait for the next cue and run again.
    func watchWhileVisible() {
        loop?.cancel()
        loop = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                await self.runDue()
                let cues = MajalWristCues.cues(for: WatchVault.read())
                let wait = MajalWristCues.nextWake(cues, after: Date(), taken: self.taken)?.timeIntervalSinceNow ?? 60
                try? await Task.sleep(nanoseconds: UInt64(min(max(wait, 1), 300) * 1_000_000_000))
            }
        }
    }

    func stopWatching() { loop?.cancel(); loop = nil }
}
