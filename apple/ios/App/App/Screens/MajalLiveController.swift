import Foundation
#if canImport(ActivityKit) && os(iOS)
import ActivityKit
#endif

/// Majal's Live Activity, on the shared LiveActivityKit (apple/LiveActivityKit). The app starts and updates the card while
/// it runs; the server updates it in between (an update token per card) and starts it an hour before a launch the person
/// follows or waits for (a push-to-start token). A consumer sees a launch (a countdown, then the stock, then «sold out»);
/// a host's staff see the paid orders waiting to be handed over and how long the oldest has waited.
/// It never carries a name, a phone or an amount. No audio, no speech.
@MainActor
final class MajalLive {
    static let shared = MajalLive()
    /// Phase 7: the key of the card chosen as this person's one card when it is a Phase 7 kind. While it is set, the Phase 1
    /// readings (a followed launch, the fulfilment queue) stand down: one card on the Lock Screen.
    private(set) var chosenCardKey: String?
    /// The card that ended on its own (sold out, queue cleared) stays on the Lock Screen this long.
    static let lingerAfterEnd: TimeInterval = 8 * 60
    /// What the market and the war room know refreshes when the app loads them or the server pushes; past this the card is marked possibly out of date.
    static let staleAfter: TimeInterval = 30 * 60

    #if canImport(ActivityKit) && os(iOS)
    private var hostBox: AnyObject?
    @available(iOS 16.2, *)
    private var host: MajalLiveHost {
        if let h = hostBox as? MajalLiveHost { return h }
        let h = MajalLiveHost()
        hostBox = h
        return h
    }
    #endif

    /// Call once from `didFinishLaunching`: a push-to-start or a token update launches the app in the background, and the
    /// coordinator must already be listening. Also installs the card's «إخفاء» button.
    func start() {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return }
        host.coordinator.start()
        MajalLiveHideHook.run = { [weak self] key in await self?.hide(key: key) }
        // Switched off stays off after a relaunch, and a card the server had already sent on its way ends on arrival.
        if !MajalLiveSwitch.isOn { stopEverywhere() }
        Task {
            for await card in Activity<MajalLiveAttributes>.activityUpdates where !MajalLiveSwitch.isOn { host.coordinator.end(card) }
        }
        #endif
    }

    /// Keys of the cards of this kind that are up now (a card the server started counts, so the app keeps it).
    func runningKeys(kind: String) -> Set<String> {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return [] }
        return Set(host.coordinator.cards().filter { $0.phase.isLive }.map(\.key).filter { Self.kind(ofKey: $0) == kind })
        #else
        return []
        #endif
    }

    /// `kind` is the kind of activity this reading is about; a plan of nil means that event is over (or never was).
    /// `final` is the last word to show when it ended on its own (sold out, queue cleared).
    func sync(kind: String, plan: MajalLiveBuild.Plan?, final: (String) -> MajalLiveState?) {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return }
        let c = host.coordinator
        guard MajalLiveSwitch.isOn else { c.endAll(); return }
        c.refreshStartRegistration()
        // A card that already ended is never ended again (it keeps its time); a stale one is live and is updated, not rebuilt.
        let live = c.activities.filter { $0.attributes.identity.kind == kind && Self.isLive($0.activityState) }
        // Phase 7 chose a different card for this person: this reading stands down (the other card is the one card).
        if plan != nil, chosenCardKey != nil {
            for a in live { c.end(a) }
            return
        }
        // The person hid this event's card («إخفاء» on the card): not started again until the event ends or another takes its place.
        let hiddenKey = MajalLiveDismissal.key(kind: kind)
        let hidden = UserDefaults.standard.string(forKey: hiddenKey)
        let decision = MajalLiveDismissal.decide(planKey: plan?.identity.key, hidden: hidden)
        if decision.hidden != hidden { UserDefaults.standard.set(decision.hidden, forKey: hiddenKey) }
        if plan != nil, !decision.show {
            for a in live { c.end(a) }
            return
        }
        guard c.enabled, let plan else {
            for a in live {
                let state = c.enabled ? final(a.attributes.identity.key) : nil
                c.end(a, final: state, linger: state == nil ? 0 : Self.lingerAfterEnd)
            }
            return
        }
        for other in live where other.attributes.identity.key != plan.identity.key { c.end(other) }
        let same = live.filter { $0.attributes.identity.key == plan.identity.key }
        let content = Self.content(plan.state)
        if let current = same.first(where: { $0.activityState == .active }) ?? same.first {
            for extra in same where extra.id != current.id { c.end(extra) }
            // Always update, even with an unchanged reading: it moves the stale date forward, so a reading the app just confirmed is not marked out of date.
            c.update(current, content: content)
        } else {
            c.request(MajalLiveAttributes(identity: plan.identity), content: content)
        }
        #endif
    }

    /// Signed out or another account: nothing of the last person stays on the Lock Screen, and the server stops starting cards here.
    func forget() {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return }
        chosenCardKey = nil
        host.coordinator.endAll()
        host.coordinator.removeStartRegistration()
        #endif
    }

    /// The «شاشة القفل» switch.
    func setOn(_ on: Bool) {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return }
        MajalLiveSwitch.set(on, .standard)
        guard on else { chosenCardKey = nil; stopEverywhere(); return }
        host.coordinator.refreshStartRegistration()
        // A moment already under way comes back now, not at the next reading.
        Task { await refreshCards() }
        #endif
    }

    /// Whether a card is up right now.
    var hasCard: Bool {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return false }
        return host.coordinator.activities.contains { Self.isLive($0.activityState) }
        #else
        return false
        #endif
    }

    #if canImport(ActivityKit) && os(iOS)
    /// Ends every card and takes back the token the server would start the next one with.
    @available(iOS 16.2, *)
    private func stopEverywhere() {
        host.coordinator.endAll()
        host.coordinator.removeStartRegistration()
    }
    #endif

    /// «إخفاء»: the card goes at once, this launch (or the queue) stays hidden until it ends, and the server is told.
    func hide(key: String?) async {
        #if canImport(ActivityKit) && os(iOS)
        guard #available(iOS 16.2, *) else { return }
        let c = host.coordinator
        for a in c.activities where key == nil || a.attributes.identity.key == key {
            Self.rememberHide(key: a.attributes.identity.key)
            let unregistering = c.end(a)
            await a.end(nil, dismissalPolicy: .immediate)
            await unregistering?.value
        }
        #endif
    }

    // The Phase 7 card types (MajalLiveCards, MajalLiveCardsReply) live in Shared/MajalLiveCards.swift, which the Mac target does not
    // compile. The Mac has no Live Activity, so everything that touches them is iOS-only and `refreshCards` is a no-op there.
    #if canImport(ActivityKit) && os(iOS)
    static func kind(ofKey key: String) -> String { MajalLiveCards.kind(ofKey: key) }

    // MARK: Phase 7: the one card, from the server's pick

    private static func eventKeyStore(_ key: String) -> String { "majal.live.event." + key }

    /// «إخفاء»: what is remembered is the EVENT (a Phase 1 card's key, or a Phase 7 card's event key), so a new event of the same card shows again.
    static func rememberHide(key: String) {
        let event = UserDefaults.standard.string(forKey: eventKeyStore(key)) ?? key
        UserDefaults.standard.set(event, forKey: MajalLiveDismissal.key(kind: kind(ofKey: key)))
    }

    private static func hiddenEvents() -> [String: String] {
        var out: [String: String] = [:]
        for kind in MajalLiveCards.metricKinds {
            if let v = UserDefaults.standard.string(forKey: MajalLiveDismissal.key(kind: kind)) { out[kind] = v }
        }
        return out
    }
    #endif

    /// Reads the server's pick (the first of everything this person waits for) and keeps ONE card on the Lock Screen.
    /// A failed reading changes nothing. Starts a Phase 7 card only when the system allows Live Activities (a person who
    /// switched them off, or never allowed them, gets nothing; a device that already holds a Phase 1 card keeps it unless a
    /// better moment exists).
    func refreshCards() async {
        #if canImport(ActivityKit) && os(iOS)
        let native = MajalNative.shared
        guard native.isSignedIn, !native.demo else { return }
        guard let reply: MajalLiveCardsReply = try? await native.api.get("/api/v1/live-activity/cards", retries: 0) else {
            // A failed reading changes no card on the Lock Screen, but it must not keep Phase 1 stood down for a card that may be gone.
            chosenCardKey = nil
            return
        }
        syncCards(reply)
        // The Apple Watch reads the same answer: a count, a share or a status word, never a title.
        MajalWatchLink.shared.cardsRead(reply)
        #endif
    }

    #if canImport(ActivityKit) && os(iOS)
    func syncCards(_ reply: MajalLiveCardsReply) {
        guard #available(iOS 16.2, *) else { return }
        let c = host.coordinator
        guard MajalLiveSwitch.isOn else { chosenCardKey = nil; c.endAll(); return }
        c.refreshStartRegistration()
        let live = c.activities.filter { Self.isLive($0.activityState) }
        let held = live.filter { !MajalLiveCards.isNew($0.attributes.identity.kind) }.map { (key: $0.attributes.identity.key, state: $0.content.state) }
        let server = reply.card.map { (key: $0.key, eventKey: $0.eventKey, state: $0.state) }
        // Nothing is waiting any more: whatever was hidden is forgotten with the event.
        if reply.card == nil { for kind in MajalLiveCards.metricKinds { UserDefaults.standard.removeObject(forKey: MajalLiveDismissal.key(kind: kind)) } }
        let pick = MajalLiveCards.arbitrate(server: server, held: held, hidden: Self.hiddenEvents())
        let wins = server.map { MajalLiveCards.isNew($0.state.kind) && pick.primary?.key == $0.key } ?? false
        guard wins, let card = reply.card, c.enabled else {
            chosenCardKey = nil
            // A Phase 7 card that is not the person's first any more (or is over, or was hidden) goes.
            for a in live where MajalLiveCards.isNew(a.attributes.identity.kind) && a.attributes.identity.key != pick.primary?.key { c.end(a) }
            return
        }
        chosenCardKey = card.key
        UserDefaults.standard.set(card.eventKey, forKey: Self.eventKeyStore(card.key))
        for other in live where other.attributes.identity.key != card.key { c.end(other) }
        let same = live.filter { $0.attributes.identity.key == card.key }
        var state = card.state
        if pick.othersCount > 0 { state.others = pick.othersCount }
        let content = Self.content(state)
        if let current = same.first(where: { $0.activityState == .active }) ?? same.first {
            for extra in same where extra.id != current.id { c.end(extra) }
            c.update(current, content: content)
        } else {
            c.request(MajalLiveAttributes(identity: MajalLiveIdentity(key: card.key, kind: card.kind)), content: content)
        }
    }

    @available(iOS 16.2, *)
    static func isLive(_ state: ActivityState) -> Bool { state == .active || state == .stale }

    /// The card's content with its stale date (a countdown goes stale when the sale opens) and the weight that picks it for the Island.
    @available(iOS 16.2, *)
    static func content(_ state: MajalLiveState, now: Date = Date()) -> ActivityContent<MajalLiveState> {
        let stale: Date = state.phase == "soon" ? (state.opensAt ?? now.addingTimeInterval(staleAfter)) : now.addingTimeInterval(staleAfter)
        return ActivityContent(state: state, staleDate: stale, relevanceScore: MajalLiveBuild.relevance(state))
    }
    #endif
}

#if canImport(ActivityKit) && os(iOS)
private let majalLiveRegisterPath = "/api/v1/live-activity/register"
private let majalLiveStartPath = "/api/v1/live-activity/start-token"

/// What Majal knows that the kit does not: which card is whose, and how to register a token.
@available(iOS 16.2, *)
@MainActor
final class MajalLiveHost: LiveHost {
    typealias Attributes = MajalLiveAttributes

    private static let deviceKey = "majal.live.device"

    private(set) lazy var coordinator = LiveCoordinator(
        host: self,
        paths: LivePaths(register: majalLiveRegisterPath, unregister: "/api/v1/live-activity/unregister",
                         registerStart: majalLiveStartPath, removeStart: "/api/v1/live-activity/start-token/remove", prefix: "majal.live"),
        transport: LiveTransport(baseURL: MajalConfig.baseURL, send: MajalLiveHost.send))

    /// A signed-in card goes through the page (the session is an HttpOnly cookie and the CSRF token lives in the page).
    /// A card the server started carries a ticket instead, which works with no page (the app may be launched in the
    /// background); unregistering needs neither, the token is the secret.
    nonisolated private static func send(_ request: URLRequest) async -> Int? {
        let path = request.url?.path ?? ""
        let body = MajalWebTransport.body(of: request) ?? ""
        let viaPage = path == majalLiveStartPath || (path == majalLiveRegisterPath && !body.contains("\"ticket\""))
        if viaPage {
            switch await MajalWebTransport.run(request) {
            case .success(let status, _, _): return status
            case .failure: return nil
            }
        }
        guard let (_, response) = try? await URLSession.shared.data(for: request) else { return nil }
        return (response as? HTTPURLResponse)?.statusCode
    }

    func liveKey(_ attributes: MajalLiveAttributes) -> String { attributes.identity.key }

    func registration(_ activity: Activity<MajalLiveAttributes>, token: String) -> [String: String]? {
        guard MajalLiveSwitch.isOn else { return nil }
        let identity = activity.attributes.identity
        var body = ["activityId": activity.id, "token": token, "key": identity.key]
        if let ticket = identity.ticket, !ticket.isEmpty { body["ticket"] = ticket; return body }
        // Which phone holds this card: lets the server still start the card on this person's other phone.
        body["deviceId"] = Self.deviceID()
        // Signed in on this device, and a person who can have a card at all (an administrator has only the «waiting for you» card).
        let native = MajalNative.shared
        guard native.isSignedIn, !native.demo, !MRole.isAdmin(native.role) || identity.key == "decide" else { return nil }
        return body
    }

    func startRegistration(token: String) -> [String: String]? {
        let native = MajalNative.shared
        // Only a consumer is sent cards by the server; staff and administrators have none to start.
        guard MajalLiveSwitch.isOn, native.isSignedIn, !native.demo, !MRole.isHost(native.role), !MRole.isAdmin(native.role) else { return nil }
        return ["token": token, "deviceId": Self.deviceID()]
    }

    func dismissedByPerson(key: String) { MajalLive.rememberHide(key: key) }

    private static func deviceID() -> String {
        if let id = UserDefaults.standard.string(forKey: deviceKey) { return id }
        let id = UUID().uuidString
        UserDefaults.standard.set(id, forKey: deviceKey)
        return id
    }
}
#endif
