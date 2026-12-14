// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
// App target only (the widget extension never starts or ends anything).
#if os(iOS) && canImport(ActivityKit)
import ActivityKit
import Foundation
import os

/// What one app knows that the kit does not.
@available(iOS 16.2, *)
@MainActor protocol LiveHost: AnyObject {
    associatedtype Attributes: ActivityAttributes
    func liveKey(_ attributes: Attributes) -> String
    /// The body that registers this card's update token; nil while not enough is known (nobody signed in).
    func registration(_ activity: Activity<Attributes>, token: String) -> [String: String]?
    /// The body that registers the push-to-start token; nil while not enough is known.
    func startRegistration(token: String) -> [String: String]?
    /// The person swiped the card away (not the app, not the server).
    func dismissedByPerson(key: String)
}

struct LivePaths {
    var register: String
    var unregister: String
    var registerStart: String? = nil
    var removeStart: String? = nil
    /// Prefix of the UserDefaults keys (one per app and per activity type).
    var prefix: String
}

@available(iOS 16.2, *)
@MainActor
final class LiveCoordinator<Host: LiveHost> where Host.Attributes.ContentState: Sendable {
    typealias Attributes = Host.Attributes
    private weak var host: Host?
    private let paths: LivePaths
    private let transport: LiveTransport
    let outbox: LiveOutbox
    private let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "app", category: "LiveActivity")
    private var started = false
    private var tokenTasks: [String: Task<Void, Never>] = [:]
    private var watched: Set<String> = []
    private var endedByApp: Set<String> = []
    private var retryNotBefore: [String: Date] = [:]
    private var cooldownRetries: Set<String> = []
    private var retryTasks: [String: Task<Void, Never>] = [:]
    private var refused: Set<String> = []

    private var registryKey: String { paths.prefix + ".tokens" }
    private var startKey: String { paths.prefix + ".startToken" }
    private func retryKey(_ id: String) -> String { paths.prefix + ".retry." + id }

    init(host: Host, paths: LivePaths, transport: LiveTransport) {
        self.host = host
        self.paths = paths
        self.transport = transport
        self.outbox = LiveOutbox(transport: transport, key: paths.prefix + ".outbox")
    }

    var enabled: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }
    var activities: [Activity<Attributes>] { Activity<Attributes>.activities }

    private func phase(_ state: ActivityState) -> LivePhase {
        switch state {
        case .active: return .active
        case .ended: return .ended
        case .dismissed: return .dismissed
        case .stale: return .stale
        default: return .stale   // `pending` (a card scheduled for later) counts as live
        }
    }

    func cards() -> [LiveCard] {
        guard let host else { return [] }
        return activities.map { LiveCard(id: $0.id, key: host.liveKey($0.attributes), phase: phase($0.activityState)) }
    }

    func activity(_ id: String?) -> Activity<Attributes>? { activities.first { $0.id == id } }

    // MARK: Launch

    /// Call once from `didFinishLaunching` (a push-to-start or a token update launches the app in the background).
    func start() {
        guard !started else { return }
        started = true
        reconcileAtLaunch()
        // Cards that exist now and every later one, including those the server starts.
        for a in activities { watch(a) }
        Task { [weak self] in
            for await activity in Activity<Attributes>.activityUpdates {
                self?.watch(activity)
                self?.reconcileAtLaunch()
            }
        }
        Task { [weak self] in
            for await on in ActivityAuthorizationInfo().activityEnablementUpdates {
                guard let self else { return }
                if on { self.refreshStartRegistration() } else { self.endAll(); self.removeStartRegistration() }
            }
        }
        if #available(iOS 17.2, *), paths.registerStart != nil {
            Task { [weak self] in
                for await token in Activity<Attributes>.pushToStartTokenUpdates {
                    self?.keepStartToken(liveHex(token))
                }
            }
        }
        flush()
    }

    private func reconcileAtLaunch() {
        let all = cards()
        let plan = LiveReconcile.atLaunch(all)
        for id in plan.end { end(activity(id)) }
        let registry = LiveRegistry.load(key: registryKey)
        for id in LiveReconcile.orphans(registered: registry.activityIDs, cards: all) { unregister(id) }
    }

    private func watch(_ activity: Activity<Attributes>) {
        let id = activity.id
        guard activity.activityState != .ended, activity.activityState != .dismissed, watched.insert(id).inserted else { return }
        observeToken(activity)
        Task { [weak self] in
            // The system removing a card it had already ended is not a swipe.
            var ended = false
            for await state in activity.activityStateUpdates {
                guard let self else { return }
                switch state {
                case .dismissed:
                    if !ended, !self.endedByApp.contains(id), let host = self.host { host.dismissedByPerson(key: host.liveKey(activity.attributes)) }
                    self.unregister(id)
                case .ended:
                    ended = true
                    // Ended by the server or the system: the card keeps its time; only the token goes.
                    self.unregister(id)
                default: break
                }
            }
        }
    }

    // MARK: Start, update, end

    /// Requests a card. Failures are logged, never swallowed.
    func request(_ attributes: Attributes, content: ActivityContent<Attributes.ContentState>) {
        do {
            let activity = try Activity.request(attributes: attributes, content: content, pushType: .token)
            watch(activity)
        } catch {
            log.error("Live Activity request failed: \(String(describing: error), privacy: .public)")
        }
    }

    func update(_ activity: Activity<Attributes>, content: ActivityContent<Attributes.ContentState>) {
        watch(activity)
        observeToken(activity)
        Task {
            // The card first: a server told the new language before the card has it could push over an older state.
            await activity.update(content)
            // The token is the same but the body may not be (the language): `register` sends it only when it changed.
            if let token = activity.pushToken, !refused.contains(activity.id), !cooldownRetries.contains(activity.id),
               (retryDate(activity.id) ?? .distantPast) <= Date() {
                _ = await register(activity, token: liveHex(token))
            }
        }
    }

    /// Ends a live card: with `final` it stays for `linger` seconds, otherwise it goes at once.
    /// Returns the «unregister» on its way, for a caller that must wait for it (a button run in the background).
    @discardableResult
    func end(_ activity: Activity<Attributes>?, final: Attributes.ContentState? = nil, linger: TimeInterval = 0) -> Task<Void, Never>? {
        guard let activity else { return nil }
        endedByApp.insert(activity.id)
        let unregistering = unregister(activity.id)
        guard phase(activity.activityState).isLive else { return unregistering }
        Task {
            if let final {
                let policy: ActivityUIDismissalPolicy = linger > 0 ? .after(Date().addingTimeInterval(linger)) : .immediate
                await activity.end(ActivityContent(state: final, staleDate: nil), dismissalPolicy: policy)
            } else {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
        return unregistering
    }

    /// Everything goes now, lingering cards too (another person, or the feature switched off).
    func endAll() {
        for a in activities {
            endedByApp.insert(a.id)
            unregister(a.id)
            Task { await a.end(nil, dismissalPolicy: .immediate) }
        }
        for id in LiveRegistry.load(key: registryKey).activityIDs { unregister(id) }
    }

    /// Drops one activity's token, here and at the server. Does not touch the card.
    @discardableResult
    func unregister(_ activityID: String) -> Task<Void, Never>? {
        tokenTasks.removeValue(forKey: activityID)?.cancel()
        cancelCooldownRetry(activityID)
        clearRetryDate(activityID)
        registered[activityID] = nil
        var registry = LiveRegistry.load(key: registryKey)
        guard let entry = registry.remove(activityID) else { return nil }
        registry.save(key: registryKey)
        let body = ["activityId": activityID, "token": entry.token]
        return Task { [outbox, path = paths.unregister] in
            await outbox.enqueue(path, body)
            await outbox.flush()
        }
    }

    func flush() { Task { [outbox] in await outbox.flush() } }

    // MARK: Update tokens

    private func observeToken(_ activity: Activity<Attributes>) {
        let id = activity.id
        guard tokenTasks[id] == nil, !refused.contains(id) else { return }
        if let retryDate = retryDate(id), retryDate > Date() {
            if cooldownRetries.contains(id) { scheduleActivityRetry(activity) }
            return
        }
        clearRetryDate(id)
        tokenTasks[id] = Task { [weak self] in
            // A failed registration ends the task; the next `update` of this card starts it again.
            defer { if !Task.isCancelled { self?.tokenTasks[id] = nil } }
            if let token = activity.pushToken, await self?.register(activity, token: liveHex(token)) != true { return }
            for await token in activity.pushTokenUpdates {
                if Task.isCancelled { break }
                if await self?.register(activity, token: liveHex(token)) != true { return }
            }
        }
    }

    private func register(_ activity: Activity<Attributes>, token: String) async -> Bool {
        let id = activity.id
        // A card the app has ended registers no more, even while the system still calls it live.
        guard !endedByApp.contains(id), !token.isEmpty, let host, let body = host.registration(activity, token: token) else { return false }
        if registered[id] == body { return true }
        guard await post(paths.register, body, id: id) else {
            scheduleActivityRetry(activity)
            return false
        }
        guard !Task.isCancelled, !endedByApp.contains(id), phase(activity.activityState).isLive else {
            // Ended while the registration was on its way: take it back.
            await outbox.enqueue(paths.unregister, ["activityId": id, "token": token])
            await outbox.flush()
            return false
        }
        registered[id] = body
        var registry = LiveRegistry.load(key: registryKey)
        registry.record(activityID: id, key: host.liveKey(activity.attributes), token: token)
        registry.save(key: registryKey)
        return true
    }
    /// The body the server last took for each card during this run.
    private var registered: [String: [String: String]] = [:]

    private func cancelCooldownRetry(_ id: String) {
        cooldownRetries.remove(id)
        retryTasks.removeValue(forKey: id)?.cancel()
    }

    /// Transient cooldowns survive a background launch or process restart; the timer itself is best effort while running.
    private func retryDate(_ id: String) -> Date? {
        if let date = retryNotBefore[id] { return date }
        guard let seconds = UserDefaults.standard.object(forKey: retryKey(id)) as? TimeInterval else { return nil }
        let date = Date(timeIntervalSince1970: seconds)
        retryNotBefore[id] = date
        cooldownRetries.insert(id)
        return date
    }

    private func clearRetryDate(_ id: String) {
        cancelCooldownRetry(id)
        retryNotBefore[id] = nil
        UserDefaults.standard.removeObject(forKey: retryKey(id))
    }

    /// If registration stopped on a transient cooldown, restart token observation even when the card state never changes.
    private func scheduleCooldownRetry(_ id: String, at date: Date, operation: @escaping @MainActor () -> Void) {
        guard cooldownRetries.contains(id), retryTasks[id] == nil else { return }
        let delay = max(0, date.timeIntervalSinceNow)
        retryTasks[id] = Task { [weak self] in
            do { try await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000)) } catch { return }
            guard let self, !Task.isCancelled else { return }
            self.retryTasks[id] = nil
            guard self.cooldownRetries.contains(id) else { return }
            if date.timeIntervalSinceNow > 0 {
                self.scheduleCooldownRetry(id, at: date, operation: operation)
                return
            }
            operation()
        }
    }

    private func scheduleActivityRetry(_ activity: Activity<Attributes>) {
        let id = activity.id
        guard !endedByApp.contains(id), let date = retryDate(id) else { return }
        scheduleCooldownRetry(id, at: date) { [weak self] in
            guard let self, !self.endedByApp.contains(id) else { return }
            self.observeToken(activity)
        }
    }

    private func deferRetry(_ id: String, for verdict: LiveRetry.Verdict) {
        guard let delay = LiveRetry.deferredCooldown(for: verdict) else { return }
        let date = Date().addingTimeInterval(delay)
        retryNotBefore[id] = date
        cooldownRetries.insert(id)
        UserDefaults.standard.set(date.timeIntervalSince1970, forKey: retryKey(id))
    }

    private func post(_ path: String, _ body: [String: String], id: String) async -> Bool {
        var attempt = 0
        while !Task.isCancelled {
            let status = await transport.post(path, body)
            if let status, (200..<300).contains(status) {
                cancelCooldownRetry(id)
                clearRetryDate(id)
                return true
            }
            attempt += 1
            switch LiveRetry.verdict(status: status, attempt: attempt) {
            case .rejected:
                cancelCooldownRetry(id)
                log.error("token registration rejected (\(status ?? 0))")
                UserDefaults.standard.removeObject(forKey: retryKey(id))
                retryNotBefore[id] = Date().addingTimeInterval(LiveRetry.rejectedCooldown)
                return false
            case .throttled:
                deferRetry(id, for: .throttled)
                return false
            case .capped:
                cancelCooldownRetry(id)
                clearRetryDate(id)
                refused.insert(id)
                return false
            case .exhausted:
                log.error("token registration gave up after \(attempt) attempts")
                deferRetry(id, for: .exhausted)
                return false
            case .retry(let after):
                do { try await Task.sleep(nanoseconds: UInt64(after * 1_000_000_000)) } catch { return false }
            }
        }
        return false
    }

    // MARK: Push-to-start token

    private var startRegisteredBody: [String: String]?
    private var removingStart: Task<Void, Never>?

    private func scheduleStartRetry() {
        guard let date = retryNotBefore["start"] else { return }
        scheduleCooldownRetry("start", at: date) { [weak self] in
            guard let self else { return }
            self.startRegisteredBody = nil
            self.refreshStartRegistration()
        }
    }

    private func keepStartToken(_ token: String) {
        UserDefaults.standard.set(token, forKey: startKey)
        refreshStartRegistration()
    }

    /// Call whenever what `startRegistration` needs may have appeared or changed (sign-in, a new order, the language).
    func refreshStartRegistration() {
        guard let path = paths.registerStart, enabled, let host,
              let token = UserDefaults.standard.string(forKey: startKey),
              let body = host.startRegistration(token: token), body != startRegisteredBody else { return }
        if let date = retryDate("start"), date > Date() {
            scheduleStartRetry()
            return
        }
        cancelCooldownRetry("start")
        clearRetryDate("start")
        startRegisteredBody = body
        Task { [weak self, removingStart] in
            // After a switch of person the removal goes first, or it could undo this registration.
            await removingStart?.value
            guard let self else { return }
            if await self.post(path, body, id: "start") == false {
                self.startRegisteredBody = nil
                self.scheduleStartRetry()
                return
            }
            // A removal still waiting for a connection is for the person before: it must not undo this one. Not when a
            // newer removal or registration came while this one was on its way.
            if self.startRegisteredBody == body, let removal = self.paths.removeStart { await self.outbox.drop(removal) }
        }
    }

    /// Stop the server starting cards on this device (sign-out, or the feature switched off). The system's token is
    /// kept here so a later sign-in can register it again.
    func removeStartRegistration(extra: [String: String] = [:]) {
        startRegisteredBody = nil
        cancelCooldownRetry("start")
        clearRetryDate("start")
        guard let path = paths.removeStart, let token = UserDefaults.standard.string(forKey: startKey) else { return }
        var body = extra
        body["token"] = token
        removingStart = Task { [outbox] in
            await outbox.enqueue(path, body)
            await outbox.flush()
        }
    }
}
#endif
