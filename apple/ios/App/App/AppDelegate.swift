import UIKit
import TipKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        if #available(iOS 17.0, *) { try? Tips.configure() }
        // Widget buttons, Control Center controls and Siri open sections through the same validated link as a widget tap.
        MajalIntentRouter.handler = { id in _ = MajalCompanion.shared.handle(url: MajalLink.url(id)) }
        // The Live Activity listens from the first moment: a push-to-start or a token update can launch the app in the background.
        MajalLive.shared.start()
        // The Apple Watch: the session listens from the first moment (the watch may wake the app only to ask for a reading).
        MajalWatchLink.shared.activate()
        return true
    }

    // APNs hands the device token to the app delegate; forward it to @capacitor/push-notifications
    // so the web page receives it through the "registration" event.
    func application(_ application: UIApplication,
                     didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        GlanceSilent.received(deviceToken: deviceToken)
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    /// iOS 17 to 25: the server's silent «the widgets' reading changed». It carries no data.
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any],
                     fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        guard GlanceSilent.isRefresh(userInfo) else { return completionHandler(.noData) }
        Task { @MainActor in completionHandler(await MajalWidgetLink.shared.refresh(force: true) ? .newData : .noData) }
    }

    func application(_ application: UIApplication,
                     didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }

    // Menu bar on the Mac and the ⌘ shortcut list on iPad: see ShellMenu.
    override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        ShellMenu.build(builder)
    }

    @objc func shellOpen(_ sender: UICommand) {
        guard let id = sender.propertyList as? String else { return }
        ShellModel.shared.open(id)
    }
}
