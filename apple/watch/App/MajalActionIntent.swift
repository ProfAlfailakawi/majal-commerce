import AppIntents

// MARK: - The Action button (Apple Watch Ultra), phase 10
//
// One shortcut the person can give to the Action button (the watch's Settings, Action Button). It only opens the watch app on
// its first page, where the item that matters now is first. It changes nothing, sends nothing to the iPhone, and says nothing aloud.

struct OpenMajalNowIntent: AppIntent {
    static let title: LocalizedStringResource = "افتح ما ينتظرني · Open what is waiting"
    static let description = IntentDescription("يفتح تطبيق الساعة على ما ينتظرك الآن. · Opens the watch app on what is waiting for you now.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult { .result() }
}

struct MajalWatchShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenMajalNowIntent(), phrases: ["افتح ما ينتظرني في \(.applicationName)", "Open what is waiting in \(.applicationName)"],
                    shortTitle: "ما ينتظرني", systemImageName: "bag")
    }
}
