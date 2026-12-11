import AppIntents
import Foundation

// MARK: - Intents that open the app, shared by the app and the widget extension
//
// The interactive widget's buttons (iOS 17), the Control Center controls (iOS 18) and Siri name these intents, so they are
// compiled into both targets. They declare a foreground mode, so the system runs them in the app, where AppDelegate has
// installed `MajalIntentRouter.handler`: the destination goes through the same validated link as a widget tap
// (`MajalCompanion.handle(url:)`, only sections the page published for the signed-in account). They never open the cart,
// checkout or payment. Nothing is written or sent; no dialog, nothing spoken.

@MainActor
enum MajalIntentRouter {
    static var handler: ((String) -> Void)? {
        didSet { if let h = handler, let id = pending { pending = nil; h(id) } }
    }
    private static var pending: String?

    static func open(_ id: String) {
        if let h = handler { h(id) } else { pending = id }
    }
}

/// «مجال الآن»: a host's orders to hand over, an administrator's approvals, or the launches.
@available(iOS 16.0, *)
struct OpenMajalNowIntent: AppIntent {
    static let title: LocalizedStringResource = "افتح مجال الآن"
    static let description = IntentDescription("يفتح مجال على ما يهمّك الآن: الطلبات للتنفيذ، أو الموافقات، أو الإطلاقات.")
    static var openAppWhenRun: Bool { true }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    func perform() async throws -> some IntentResult {
        let id = MajalQuickOpen.destination(MajalShared.readBriefing())
        await MainActor.run { MajalIntentRouter.open(id) }
        return .result()
    }
}

/// The launches open now and coming soon.
@available(iOS 16.0, *)
struct OpenMajalLaunchesIntent: AppIntent {
    static let title: LocalizedStringResource = "إطلاقات مجال"
    static let description = IntentDescription("يفتح الإطلاقات المتاحة الآن والقادمة.")
    static var openAppWhenRun: Bool { true }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    func perform() async throws -> some IntentResult {
        await MainActor.run { MajalIntentRouter.open(MajalQuickOpen.launches) }
        return .result()
    }
}

/// A host's launch room: the paid orders waiting to be handed over.
@available(iOS 16.0, *)
struct OpenMajalFulfilmentIntent: AppIntent {
    static let title: LocalizedStringResource = "طلبات للتنفيذ في مجال"
    static let description = IntentDescription("يفتح غرفة الإطلاق: الطلبات المدفوعة بانتظار التسليم (للمضيف).")
    static var openAppWhenRun: Bool { true }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    func perform() async throws -> some IntentResult {
        await MainActor.run { MajalIntentRouter.open(MajalQuickOpen.fulfil) }
        return .result()
    }
}

/// An administrator's approval queues.
@available(iOS 16.0, *)
struct OpenMajalApprovalsIntent: AppIntent {
    static let title: LocalizedStringResource = "موافقات مجال"
    static let description = IntentDescription("يفتح طوابير الموافقة (للإدارة).")
    static var openAppWhenRun: Bool { true }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    func perform() async throws -> some IntentResult {
        await MainActor.run { MajalIntentRouter.open(MajalQuickOpen.approvals) }
        return .result()
    }
}

#if canImport(ActivityKit) && os(iOS)
import ActivityKit

/// «إخفاء» inside the Live Activity: ends the card now and keeps this launch (or this fulfilment queue) hidden until it ends
/// (MajalLiveDismissal). Runs in the app's process, in the background: the app does not open.
@available(iOS 17.0, *)
struct HideMajalLiveCardIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "إخفاء بطاقة مجال"
    static let description = IntentDescription("يخفي بطاقة الإطلاق أو الطلبات من شاشة القفل حتى ينتهي الحدث.")
    static var isDiscoverable: Bool { false }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }

    @Parameter(title: "البطاقة")
    var key: String?

    init() {}
    init(key: String) { self.key = key }

    func perform() async throws -> some IntentResult {
        // The app's own controller does the work (it also tells the server to stop pushing to the card's token).
        if let run = MajalLiveHideHook.run { await run(key); return .result() }
        for activity in Activity<MajalLiveAttributes>.activities where key == nil || activity.attributes.identity.key == key {
            UserDefaults.standard.set(activity.attributes.identity.key, forKey: MajalLiveDismissal.key(kind: activity.attributes.identity.kind))
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        return .result()
    }
}

/// Installed by the app at launch (`MajalLive.start()`); empty in the widget extension, where the intent only ends the card.
enum MajalLiveHideHook {
    nonisolated(unsafe) static var run: (@Sendable (String?) async -> Void)?
}
#endif
