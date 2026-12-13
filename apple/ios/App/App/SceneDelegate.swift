import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        // SwiftUI shell (tab bar / sidebar) around the single Capacitor web view.
        #if DEBUG
        // Debug-only comparison switch: launch with `-NativeShellOff YES` to see the previous root.
        window?.rootViewController = UserDefaults.standard.bool(forKey: "NativeShellOff")
            ? MainViewController() : ShellHostingController()
        #else
        window?.rootViewController = ShellHostingController()
        #endif
        window?.makeKeyAndVisible()
        MajalCompanion.shared.start()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
        // Launched from a Home Screen quick action or a Spotlight result (see ShellModel).
        if let item = connectionOptions.shortcutItem { _ = ShellModel.handle(shortcut: item) }
        for activity in connectionOptions.userActivities where !MajalWatchLink.open(activity: activity) && !MajalCompanion.shared.handle(activity: activity) && !Self.openWebLink(activity) { _ = ShellModel.handle(activity: activity) }
        // majal://open/<screen> (widgets) is the shell's own; every other URL goes on as before.
        for context in connectionOptions.urlContexts { _ = MajalCompanion.shared.handle(url: context.url) }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        let others = URLContexts.filter { !MajalCompanion.shared.handle(url: $0.url) }
        if !others.isEmpty { SceneDelegateProxy.shared.scene(scene, openURLContexts: others) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        if MajalWatchLink.open(activity: userActivity) || MajalCompanion.shared.handle(activity: userActivity) || Self.openWebLink(userActivity) || ShellModel.handle(activity: userActivity) { return }
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    /// A tapped https://majal.web.app link (universal link) opens in the app's web view.
    private static func openWebLink(_ activity: NSUserActivity) -> Bool {
        guard activity.activityType == NSUserActivityTypeBrowsingWeb, let url = activity.webpageURL else { return false }
        return ShellModel.shared.bridge.openWebLink(url)
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        completionHandler(ShellModel.handle(shortcut: shortcutItem))
    }
}
