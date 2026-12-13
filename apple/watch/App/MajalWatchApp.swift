import SwiftUI
import WatchKit

// MARK: - مجال on Apple Watch
//
// A read-only companion of the iPhone app: one screen, the face and the Smart Stack card. No sign-in and no network: the iPhone
// hands over a ready reading (`MajalWatchLink` there, the kit's `WatchReceiver` here). No decision, no order and nothing that
// costs anything is made from the wrist: every such step opens on the iPhone. See apple/watch/README.md.

@main
struct MajalWatchApp: App {
    init() {
        WatchKitConfig.relevanceKinds = [MajalWristKinds.face, MajalWristKinds.stack]
        #if DEBUG
        // `-MajalWristSample consumer|open|order|creator|owner|kitchen|supervisor|finance|waiting|stale|signedout`: a demo reading for review on a simulator.
        WatchKitConfig.debugSeed = {
            guard let name = UserDefaults.standard.string(forKey: "MajalWristSample") else { return nil }
            return MajalWristSample.snapshot(name, at: Date())
        }
        #endif
        WatchReceiver.shared.activate()
    }

    var body: some Scene {
        WindowGroup {
            MajalRootView()
        }
        // The system wakes the app for data from the iPhone (a complication transfer) and for the refresh the opening cue asks for.
        .backgroundTask(.watchConnectivity) {
            await WatchReceiver.shared.drain()
            await MajalWristHaptics.shared.runDue()
        }
        .backgroundTask(.appRefresh) { _ in
            await MajalWristHaptics.shared.runDue()
        }
    }
}
