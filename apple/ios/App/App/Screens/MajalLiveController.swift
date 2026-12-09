import Foundation
#if canImport(ActivityKit) && os(iOS)
import ActivityKit
#endif

/// Starts, updates and ends Majal's Live Activity from the app only: no push token, no server, no App Group.
/// A consumer sees a launch they follow (a countdown, then the stock); a host's staff see the paid orders waiting to be handed over.
/// It starts only on those real events and ends when they end. It never carries a name, a phone or an amount. No audio, no speech.
@MainActor
final class MajalLive {
    static let shared = MajalLive()
    /// What the market and the war room know only refreshes when the app loads them; past this the system marks the activity as possibly out of date.
    private static let staleAfter: TimeInterval = 30 * 60
    private static let lingerAfterEnd: TimeInterval = 8 * 60

    /// `kind` is the kind of activity this reading is about; a plan of nil means that event is over (or never was).
    /// `final` is the last word to show when it ended on its own (sold out, queue cleared).
    func sync(kind: String, plan: MajalLiveBuild.Plan?, final: (String) -> MajalLiveState?) {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return }
        for gone in Activity<MajalLiveAttributes>.activities where gone.activityState != .active {
            Task { await gone.end(nil, dismissalPolicy: .immediate) }
        }
        let running = Activity<MajalLiveAttributes>.activities.filter { $0.activityState == .active && $0.attributes.identity.kind == kind }
        // The person hid this event's card («إخفاء» on the card): not started again until the event ends or another takes its place.
        let hiddenKey = MajalLiveDismissal.key(kind: kind)
        let hidden = UserDefaults.standard.string(forKey: hiddenKey)
        let decision = MajalLiveDismissal.decide(planKey: plan?.identity.key, hidden: hidden)
        if decision.hidden != hidden { UserDefaults.standard.set(decision.hidden, forKey: hiddenKey) }
        if plan != nil, !decision.show {
            for a in running { end(a, final: nil) }
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled, let plan else {
            for a in running { end(a, final: final(a.attributes.identity.key)) }
            return
        }
        for other in running where other.attributes.identity.key != plan.identity.key { end(other, final: nil) }
        let same = running.filter { $0.attributes.identity.key == plan.identity.key }
        let stale: Date = plan.state.phase == "soon" ? (plan.state.opensAt ?? Date().addingTimeInterval(Self.staleAfter)) : Date().addingTimeInterval(Self.staleAfter)
        let content = ActivityContent(state: plan.state, staleDate: stale)
        if let current = same.first {
            for extra in same.dropFirst() { end(extra, final: nil) }
            // Always update, even with an unchanged reading: it moves the stale date forward, so a reading the app just confirmed is not marked out of date.
            Task { await current.update(content) }
        } else {
            do {
                _ = try Activity.request(attributes: MajalLiveAttributes(identity: plan.identity), content: content, pushType: nil)
            } catch {
                NSLog("[MajalLive] request failed: %@", String(describing: error))
            }
        }
        #endif
    }

    /// Signed out or another account: nothing of the last person stays on the Lock Screen.
    func forget() {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return }
        for a in Activity<MajalLiveAttributes>.activities { end(a, final: nil) }
        #endif
    }

    #if canImport(ActivityKit) && os(iOS)
    @available(iOS 16.2, *)
    private func end(_ a: Activity<MajalLiveAttributes>, final: MajalLiveState?) {
        Task {
            if let final {
                await a.end(ActivityContent(state: final, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(Self.lingerAfterEnd)))
            } else {
                await a.end(nil, dismissalPolicy: .immediate)
            }
        }
    }
    #endif
}
