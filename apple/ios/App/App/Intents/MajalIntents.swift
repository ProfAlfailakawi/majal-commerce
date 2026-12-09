import AppIntents
import SwiftUI

// MARK: - App Intents and App Shortcuts (Shortcuts, Siri, Spotlight, Action button)
//
// Every intent opens the app on a section through the validated link the widgets use (only sections the page published for
// the signed-in account; see Shared/MajalOpenIntents.swift). Nothing is bought, paid, written or sent: the cart, checkout
// and payment stay on the page. No dialog, nothing spoken. Arabic phrases are in ar.lproj/AppShortcuts.strings.

@available(iOS 16.0, *)
struct MajalScreenEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "قسم في مجال"
    static let defaultQuery = MajalScreenQuery()

    /// The page's own dock id (stable for an account and role).
    let id: String
    let title: String
    let symbol: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(title)", image: .init(systemName: symbol))
    }

    init(_ d: MajalDestinationItem) { id = d.id; title = d.label; symbol = d.symbol }
}

@available(iOS 16.0, *)
struct MajalScreenQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [MajalScreenEntity] {
        let all = MajalDestinationStore.load()
        return identifiers.compactMap { id in all.first { $0.id == id } }.map(MajalScreenEntity.init)
    }
    func suggestedEntities() async throws -> [MajalScreenEntity] { MajalDestinationStore.load().map(MajalScreenEntity.init) }
    func entities(matching string: String) async throws -> [MajalScreenEntity] {
        MajalDestinationStore.matching(string, in: MajalDestinationStore.load()).map(MajalScreenEntity.init)
    }
}

/// Opens one of the account's sections; without one, where the account stands now.
@available(iOS 16.0, *)
struct OpenMajalScreenIntent: AppIntent {
    static let title: LocalizedStringResource = "افتح قسمًا في مجال"
    static let description = IntentDescription("يفتح مجال على قسم من أقسام حسابك.")
    static var openAppWhenRun: Bool { true }
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @Parameter(title: "القسم")
    var screen: MajalScreenEntity?

    static var parameterSummary: some ParameterSummary { Summary("افتح \(\.$screen)") }

    init() {}
    init(screen: MajalScreenEntity) { self.screen = screen }

    func perform() async throws -> some IntentResult {
        let id = screen?.id ?? MajalQuickOpen.destination(MajalShared.readBriefing())
        await MainActor.run { MajalIntentRouter.open(id) }
        return .result()
    }
}

@available(iOS 16.0, *)
struct MajalShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenMajalNowIntent(), phrases: [
            "Open \(.applicationName) now",
            "What's new in \(.applicationName)",
        ], shortTitle: "مجال الآن", systemImageName: "storefront")
        AppShortcut(intent: OpenMajalLaunchesIntent(), phrases: [
            "Open \(.applicationName) launches",
            "Launches in \(.applicationName)",
        ], shortTitle: "الإطلاقات", systemImageName: "sparkles")
        AppShortcut(intent: OpenMajalFulfilmentIntent(), phrases: [
            "Orders to fulfil in \(.applicationName)",
            "Open the launch room in \(.applicationName)",
        ], shortTitle: "للتنفيذ", systemImageName: "shippingbox")
        AppShortcut(intent: OpenMajalApprovalsIntent(), phrases: [
            "Open approvals in \(.applicationName)",
        ], shortTitle: "الموافقات", systemImageName: "checkmark.seal")
        AppShortcut(intent: OpenMajalScreenIntent(), phrases: [
            "Open \(\.$screen) in \(.applicationName)",
        ], shortTitle: "افتح قسمًا", systemImageName: "square.grid.2x2")
    }
}

/// The shell calls this when the account's sections change, so Siri's parameterised phrase follows them.
enum MajalIntentsRefresh {
    static func destinationsChanged() {
        if #available(iOS 16.0, *) { MajalShortcuts.updateAppShortcutParameters() }
    }
}
