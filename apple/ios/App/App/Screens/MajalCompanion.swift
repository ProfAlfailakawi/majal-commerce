import UIKit
import WidgetKit
import Combine
@preconcurrency import CoreSpotlight
import UserNotifications

/// Everything that lives outside the app's own screens: the widget's reading, Spotlight entries for what the person
/// has, Handoff of the section they are on, notification action buttons, and `majal://open/<screen>` links.
/// No audio, no speech: only what the person sees on screen. Home Screen quick actions and the destinations'
/// Spotlight entries stay with the shell (ShellModel).
@MainActor
final class MajalCompanion {
    static let shared = MajalCompanion()
    static let spotlightDomain = "majal.data"
    private var lastBriefing: MajalBriefing?
    private var activity: NSUserActivity?
    private var bag = Set<AnyCancellable>()
    private var started = false

    /// Once, when the scene connects: categories for notification buttons, and Handoff follows the section on screen.
    func start() {
        guard !started else { return }
        started = true
        MajalNotify.install()
        ShellModel.shared.$active.removeDuplicates()
            .sink { [weak self] id in self?.advertise(id) }
            .store(in: &bag)
    }

    // MARK: A new reading

    /// nil means «nothing to say from this screen» (another role's screen, no person): the reading already there is left alone.
    /// Signing out or changing account is `forget()`.
    func update(_ b: MajalBriefing?) {
        guard let b else { return }
        MajalWidgetLink.shared.update(account: b.account, role: b.role)
        // A different person than the one the widget shows must never see it: replace it whole.
        var previous = lastBriefing
        previous?.updatedAt = b.updatedAt
        guard previous != b else { return }
        lastBriefing = b
        MajalShared.writeBriefing(b)
        WidgetCenter.shared.reloadAllTimelines()
        MajalWatchLink.shared.briefingChanged()
    }

    /// Signed out (or another account): nothing of the last person remains outside the app.
    func forget(keepWidget: Bool = false) {
        MajalLive.shared.forget()
        MajalWatchLink.shared.signedOut()
        MajalLiveDismissal.clear()
        lastBriefing = nil
        MajalShared.clear()
        if keepWidget { MajalWidgetLink.shared.sessionEnded() } else { MajalWidgetLink.shared.signedOut() }
        WidgetCenter.shared.reloadAllTimelines()
        CSSearchableIndex.default().deleteSearchableItems(withDomainIdentifiers: [Self.spotlightDomain]) { _ in }
        activity?.invalidate(); activity = nil
    }

    // MARK: Spotlight (what the person's own screens already hold; the previous list goes first)

    func index(_ items: [MajalSpotItem]) {
        let mapped = items.prefix(60).map { i -> CSSearchableItem in
            let a = CSSearchableItemAttributeSet(contentType: .content)
            a.title = i.title; a.contentDescription = i.detail; a.keywords = i.keywords
            let it = CSSearchableItem(uniqueIdentifier: i.uid, domainIdentifier: Self.spotlightDomain, attributeSet: a)
            it.expirationDate = Date().addingTimeInterval(14 * 24 * 3600)
            return it
        }
        CSSearchableIndex.default().deleteSearchableItems(withDomainIdentifiers: [Self.spotlightDomain]) { _ in
            if !mapped.isEmpty { CSSearchableIndex.default().indexSearchableItems(mapped) { _ in } }
        }
    }

    // MARK: Handoff (the section only: never a record, so nothing private rides along)

    static var activityType: String { MajalHandoff.activityType }

    private func advertise(_ id: String?) {
        let shell = ShellModel.shared
        guard let id, shell.signedIn, let item = shell.destinations.first(where: { $0.id == id }) else {
            activity?.invalidate(); activity = nil
            return
        }
        let a = NSUserActivity(activityType: Self.activityType)
        a.title = item.label
        a.userInfo = ["id": id]
        a.requiredUserInfoKeys = ["id"]
        a.isEligibleForHandoff = true
        a.isEligibleForSearch = false
        a.isEligibleForPublicIndexing = false
        a.webpageURL = MajalHandoff.webURL(for: id, base: MajalConfig.baseURL)
        a.becomeCurrent()
        activity?.invalidate()
        activity = a
    }

    // MARK: Entering from outside

    /// `majal://open/<id>` (widgets): opens a destination once the person is signed in. Unknown ids are ignored.
    func handle(url: URL) -> Bool {
        guard url.scheme == MajalLink.scheme else { return false }
        if let id = MajalLink.destination(from: url) { open(id) }
        return true
    }

    /// A Handoff continuation or a Spotlight result of this file's own. Anything else is left to the shell.
    func handle(activity: NSUserActivity) -> Bool {
        if activity.activityType == Self.activityType {
            if let id = activity.userInfo?["id"] as? String { open(id) }
            return true
        }
        if activity.activityType == CSSearchableItemActionType,
           let uid = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String, let target = MajalSpot.target(forUID: uid) {
            go(target)
            return true
        }
        return false
    }

    private func open(_ id: String) {
        let shell = ShellModel.shared
        shell.whenSignedIn { if let ok = MajalLink.allowed(id, among: shell.destinations.map(\.id)) { shell.open(ok) } }
    }

    private func go(_ target: MajalSpotTarget) {
        let shell = ShellModel.shared
        shell.whenSignedIn {
            guard let ok = MajalLink.allowed(target.destination, among: shell.destinations.map(\.id)) else { return }
            shell.open(ok)
            MajalCompanion.afterOpen(target)
        }
    }
}

// MARK: Notification buttons

extension MajalNotify {
    /// Registers the categories once. A button only shows when the server's push names its category; older pushes are unchanged.
    @MainActor static func install() {
        let arabic = Locale.preferredLanguages.first?.hasPrefix("ar") ?? true
        let set = Set(categories(arabic: arabic).map { c in
            UNNotificationCategory(identifier: c.id,
                                   actions: c.actions.map { UNNotificationAction(identifier: $0.id, title: $0.title, options: [.foreground]) },
                                   intentIdentifiers: [], options: [])
        })
        UNUserNotificationCenter.current().setNotificationCategories(set)
    }
}

// MARK: What a Spotlight result opens beyond the destination

extension MajalCompanion {
    /// A launch opens the market; ordering and payment stay on the page.
    static func afterOpen(_ target: MajalSpotTarget) {}
}
