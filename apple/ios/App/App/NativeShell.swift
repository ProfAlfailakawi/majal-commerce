import SwiftUI
import UIKit
import WebKit
import TipKit
import CoreSpotlight
import UniformTypeIdentifiers

// MARK: - Native shell (SwiftUI) around مجال's web screens (generated from shellkit)
//
// The app keeps ONE Capacitor web view (MainViewController): passkeys, print,
// downloads, links and the Duo geometry bridge all live on it and keep working
// unchanged. The SwiftUI shell only adds native chrome for a signed-in teacher:
//   · compact width (iPhone, Duo closed): TabView with the system tab bar;
//   · regular width (iPad, Mac, Duo open):  NavigationSplitView with a sidebar.
// The single web view moves into whichever container is on screen.
//
// The shell never decides what a person may open. It reads the destinations the
// web app itself renders for the signed-in teacher (its dock) and, when one is
// chosen, presses that same web control. Roles, routes and rules stay in the web
// app and the server. A student (and anyone signed out) sees the page bare, as
// before: no native chrome around an exam.

struct ShellNavItem: Identifiable, Hashable {
    let id: String
    let label: String
    let badge: Int
    /// SF Symbol chosen by the web app for this destination.
    var symbol: String = "square.grid.2x2"
    /// The web app asks for this destination in the iPhone tab bar (at most four).
    var tab: Bool = false
    /// Section title in «المزيد» and the sidebar.
    var group: String = ""
}

struct ShellRequest: Equatable {
    let id: String
    let at = Date()
}

/// Where the web view currently sits; the page's stylesheet hides the web
/// controls the native chrome replaces in that position.
enum ShellPlacement: String {
    case bare = ""        // signed out, student, loading: the page as it is today
    case tabs             // root of an iPhone tab
    case stack            // pushed from «المزيد», under a native navigation bar
    case split            // detail column of the split view
}

enum ShellBrand {
    static let name = "مجال"
    static let mark = "م"
    static let primary = Color(red: 0.541, green: 0.392, blue: 0.125)
    static let deep = Color(red: 0.043, green: 0.071, blue: 0.125)
    static let menuID = "com.dralfailakawi.majal.go"
}

/// The shell's own words follow the page's language (the page publishes it in `data.locale`); an app whose page is
/// Arabic only never leaves Arabic. Menu and sidebar titles use it too.
enum ShellLang {
    nonisolated(unsafe) static var english = false
    static func t(_ ar: String, _ en: String) -> String { english ? en : ar }
}

@MainActor
final class ShellModel: ObservableObject {
    static let shared = ShellModel()

    let bridge = MainViewController()

    /// The system set the tab bar down the trailing side (iPhone Duo closed). Read by the web tabs,
    /// which then show the side bar's top capsule (ShellRailButtons) as the native screens did.
    @Published var tabsOnSide = false
    /// iPhone Duo open: the app draws its own rail (`DuoRailShell`), so no system tab bar is expected.
    @Published var customRail = false
    /// The native screen on screen offers its refresh to the rail's commands (it hides its own bar's copy there).
    @Published private(set) var railRefresh: (() -> Void)?
    private var railRefreshOwner: String?
    func setRailRefresh(_ who: String, _ action: @escaping () -> Void) { railRefreshOwner = who; railRefresh = action }
    func clearRailRefresh(_ who: String) { if railRefreshOwner == who { railRefreshOwner = nil; railRefresh = nil } }

    /// Every destination of the teacher's dock, in the web's order, «الرئيسية» first.
    @Published private(set) var destinations: [ShellNavItem] = []
    @Published private(set) var active: String?
    /// The web dock offers quick search (admin teachers).
    @Published private(set) var canSearch = false
    @Published var pageReady = false
    /// The page's language is English: the shell's words and layout direction follow it.
    @Published private(set) var english = false
    /// The page's theme choice: auto / light / dark. The native picker in «المزيد» and the sidebar sets it.
    @Published private(set) var themeChoice = "auto"
    @Published var request: ShellRequest?

    /// Signed in as a teacher = the web app renders its dock. Before that the page is shown bare.
    var signedIn: Bool { !destinations.isEmpty }

    /// The iPhone tab bar: the destinations the web app marks as tabs (at most four); the rest live under «المزيد».
    var tabs: [ShellNavItem] { Array(destinations.filter(\.tab).prefix(4)) }
    var moreItems: [ShellNavItem] { let t = Set(tabs.map(\.id)); return destinations.filter { !t.contains($0.id) } }
    /// Destinations grouped as the web app groups them, in order.
    func grouped(_ list: [ShellNavItem]) -> [(title: String, items: [ShellNavItem])] {
        var out: [(title: String, items: [ShellNavItem])] = []
        for item in list {
            if let i = out.firstIndex(where: { $0.title == item.group }) { out[i].items.append(item) }
            else { out.append((item.group, [item])) }
        }
        return out
    }

    func label(for id: String) -> String {
        if id == ShellScript.accountID { return ShellLang.t("الحساب والإعدادات", "Account & settings") }
        if id == ShellScript.lockScreenID { return ShellLang.t("شاشة القفل", "Lock Screen") }
        if id == ShellScript.searchID { return ShellLang.t("بحث سريع", "Quick search") }
        return destinations.first { $0.id == id }?.label ?? ShellBrand.name
    }

    var placement: ShellPlacement = .bare {
        didSet { if placement != oldValue { pushPlacement() } }
    }

    private var pending: [() -> Void] = []

    // MARK: Web → native

    func receive(_ body: Any) {
        guard let dict = body as? [String: Any] else { return }
        if (dict["kind"] as? String) == "ready" {
            if !pageReady { pageReady = true }
            if !railMark.isEmpty { pushRailMark() }
            if splitSearchActive { run(ShellTabRail.splitSearchScript(true)) }
            #if DEBUG
            ShellDebug.readyHook(signedIn: signedIn)
            #endif
            return
        }
        let wasSignedIn = signedIn
        let list: [ShellNavItem] = (dict["dock"] as? [[String: Any]] ?? []).compactMap { d in
            guard let id = d["id"] as? String, !id.isEmpty else { return nil }
            return ShellNavItem(id: id, label: (d["label"] as? String) ?? id, badge: (d["badge"] as? Int) ?? 0,
                                symbol: (d["symbol"] as? String) ?? "square.grid.2x2",
                                tab: (d["tab"] as? Bool) ?? false, group: (d["group"] as? String) ?? "")
        }
        MajalNative.shared.receive(data: MPageData.decode(dict["data"]))
        let english = ((dict["data"] as? [String: Any])?["locale"] as? String) == "en"
        if english != self.english { self.english = english; ShellLang.english = english; DispatchQueue.main.async { UIMenuSystem.main.setNeedsRebuild() } }
        applyTheme(dict["themePref"] as? String)
        let search = (dict["search"] as? Bool) ?? false
        if search != canSearch { canSearch = search }
        if list.map(\.id) != destinations.map(\.id) || search != canSearch {
            DispatchQueue.main.async { UIMenuSystem.main.setNeedsRebuild() }
        }
        if list != destinations { destinations = list; publishSystemEntries(list) }
        let a = dict["active"] as? String
        if a != active { active = a }
        syncSplitSearch()  // search offered or withdrawn, signed in or out
        if !wasSignedIn && signedIn {
            pageReady = true
            let queue = pending
            pending = []
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { queue.forEach { $0() } }
        }
    }

    // MARK: System entry points — Home Screen quick actions and Spotlight
    //
    // Only the destinations the page already published for the signed-in account. Signing out
    // publishes none, which clears both, so nothing of one account is left for the next.
    private static let spotlightDomain = "shell.destinations"
    private func publishSystemEntries(_ list: [ShellNavItem]) {
        let available = list.filter(\.tab) + list.filter { !$0.tab }
        let titles = ["غرفة العمليات", "الموافقات", "السوق", "المشاريع"]
        let first = titles.compactMap { title in available.first { $0.label == title } }
        let ordered = first + available.filter { item in !first.contains { $0.id == item.id } }
        UIApplication.shared.shortcutItems = ordered.prefix(4).map {
            UIApplicationShortcutItem(type: "shell.open", localizedTitle: $0.label, localizedSubtitle: nil,
                                      icon: UIApplicationShortcutIcon(systemImageName: $0.symbol),
                                      userInfo: ["id": $0.id as NSString])
        }
        // Shortcuts and Siri list the same sections (App Intents); signing out empties them too.
        MajalDestinationStore.save(ordered.map { MajalDestinationItem(id: $0.id, label: $0.label, symbol: $0.symbol) })
        MajalIntentsRefresh.destinationsChanged()
        let items = ordered.map { d -> CSSearchableItem in
            let a = CSSearchableItemAttributeSet(contentType: .content)
            a.title = d.label
            a.contentDescription = ShellBrand.name
            a.keywords = [d.label, ShellBrand.name]
            return CSSearchableItem(uniqueIdentifier: "shell:" + d.id, domainIdentifier: Self.spotlightDomain, attributeSet: a)
        }
        let index = CSSearchableIndex.default()
        index.deleteSearchableItems(withDomainIdentifiers: [Self.spotlightDomain]) { _ in
            if !items.isEmpty { index.indexSearchableItems(items, completionHandler: nil) }
        }
    }

    /// A Home Screen quick action: opens its destination once the page is signed in.
    static func handle(shortcut: UIApplicationShortcutItem) -> Bool {
        guard shortcut.type == "shell.open", let id = shortcut.userInfo?["id"] as? String else { return false }
        shared.open(id)
        return true
    }

    /// A Spotlight result for one of the destinations above.
    static func handle(activity: NSUserActivity) -> Bool {
        guard activity.activityType == CSSearchableItemActionType,
              let uid = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String, uid.hasPrefix("shell:") else { return false }
        shared.open(String(uid.dropFirst(6)))
        return true
    }

    /// The page's theme choice (account menu): «تلقائي» (follows the
    /// device) is the default. The native bars follow it so they never disagree with the page. Under
    /// «تلقائي» the window stays unspecified, so the page's prefers-color-scheme keeps tracking.
    private var appliedThemePref = ""
    private func applyTheme(_ pref: String?) {
        let p = pref ?? "auto"
        let style: UIUserInterfaceStyle = p == "dark" ? .dark : p == "auto" ? .unspecified : .light
        let windows = bridge.viewIfLoaded?.window?.windowScene?.windows ?? []
        guard p != appliedThemePref || windows.contains(where: { $0.overrideUserInterfaceStyle != style }) else { return }
        appliedThemePref = p
        if themeChoice != p { themeChoice = p }
        for w in windows { w.overrideUserInterfaceStyle = style }
    }

    /// The native theme picker: the page applies and remembers it (so the site and the app never disagree).
    func setTheme(_ pref: String) {
        let p = ["auto", "light", "dark"].contains(pref) ? pref : "auto"
        themeChoice = p
        run("window.__nativeShell && window.__nativeShell.theme(\(Self.quote(p)))")
    }

    // MARK: Native → web

    func openDestination(_ id: String) {
        defer { if id != ShellScript.searchID && id != ShellScript.accountID { DuoTabLoading.shared.track(bridge.webView) } }
        if id == ShellScript.accountID { run("window.__nativeShell && window.__nativeShell.account()") }
        else if id == ShellScript.searchID { openSearch() }
        else { run("window.__nativeShell && window.__nativeShell.dock(\(Self.quote(id)))") }
    }
    func openAccount() { openDestination(ShellScript.accountID) }
    func openSearch() { run("window.__nativeShell && window.__nativeShell.search()") }

    /// A destination asked for from outside the page (menu bar, ⌘ shortcut). Selected as a tap would be.
    func open(_ id: String) { whenSignedIn { self.request = ShellRequest(id: id) } }

    func whenSignedIn(_ action: @escaping () -> Void) {
        if signedIn { action() } else { pending.append(action) }
    }

    func pushPlacement() {
        ShellScript.placement = placement
        run("window.__nativeShell && window.__nativeShell.place(\(Self.quote(placement.rawValue)))")
    }

    func runPage(_ js: String) { run(js) }

    /// What the rail capsule draws on the page's behalf right now (html[data-native-rail]).
    private(set) var railMark = ""
    func markRail(_ mark: String) {
        guard mark != railMark else { return }
        railMark = mark
        pushRailMark()
    }
    func pushRailMark() { run(ShellTabRail.markScript(railMark)) }

    /// The split shell's sidebar (with its own «بحث») is on screen beside the page (set by `SplitShell`).
    private var splitSidebarShown = false
    private var splitSearchApplied = false
    func setSplitSidebar(_ on: Bool) {
        splitSidebarShown = on
        syncSplitSearch()
    }
    private var splitSearchActive: Bool {
        ShellTabRail.splitSearch(sidebarShown: splitSidebarShown, canSearch: canSearch, signedIn: signedIn)
    }
    /// The single owner of html[data-split-search]: the page's header search hides only while the sidebar's shows.
    private func syncSplitSearch() {
        let on = splitSearchActive
        guard on != splitSearchApplied else { return }
        splitSearchApplied = on
        run(ShellTabRail.splitSearchScript(on))
    }
    private var railOwner = ShellRailMarkOwner()
    /// A top-level web tab with this identity is on screen (its rail mark may be empty).
    func showRail(_ who: String, mark: String) { markRail(railOwner.show(who, mark: mark)) }
    /// That tab left the screen («المزيد», another tab, a native screen): its mark goes with it.
    func hideRail(_ who: String) { markRail(railOwner.hide(who)) }

    private func run(_ js: String) {
        bridge.webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    static func quote(_ s: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [s])) ?? Data("[\"\"]".utf8)
        let arr = String(decoding: data, as: UTF8.self)
        return String(arr.dropFirst().dropLast())
    }
}

// MARK: - The page script (read the web's own dock; press its own controls)

enum ShellScript {
    static let handlerName = "nativeShell"
    static let moreID = "__more"
    static let accountID = "__account"
    /// Native only: the page never hears of it.
    static let lockScreenID = "__lockscreen"
    static let searchID = "__search"
    /// Read at document start so a reload keeps the right chrome hidden.
    static var placement: ShellPlacement = .bare
    private static var handler: Handler?

    static func install(on webView: WKWebView) {
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: handlerName)
        let h = Handler()
        handler = h
        controller.add(h, name: handlerName)
        let js = source.replacingOccurrences(of: "__PLACEMENT__", with: placement.rawValue)
        controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // The first document may already be loading: run once now as well (idempotent).
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    private final class Handler: NSObject, WKScriptMessageHandler {
        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame else { return }
            let body = message.body
            Task { @MainActor in ShellModel.shared.receive(body) }
        }
    }

    // CSS: only hides the web dock the native chrome now provides, and only while
    // the page is inside the native shell (html[data-native-shell]).
    private static let source = #"""
    (function () {
      if (window.__nativeShell) return;
      var MH = window.webkit && window.webkit.messageHandlers;
      if (!MH || !MH.nativeShell) return;
      var root = document.documentElement;
      // The web app publishes its own destinations (src/native/nativeNav.ts):
      //   window.__nativeNav = { items:[{id,label,badge,symbol,tab,group}], active, themePref, search }
      //   window.__nativeNavActions = { open(id), account(), search() }
      // and fires 'native-nav' whenever they change. Signed out (or a role that gets no
      // native chrome) = no items: the page is shown bare.
      var STYLE = [".majal-section-rail"];
      function ensureStyle() {
        if (document.getElementById('native-shell-style')) return;
        var s = document.createElement('style');
        s.id = 'native-shell-style';
        s.textContent = STYLE.map(function (sel) { return 'html[data-native-shell] ' + sel + '{display:none!important}'; }).join('\n');
        (document.head || root).appendChild(s);
      }
      function place(p) {
        if (p) root.setAttribute('data-native-shell', p); else root.removeAttribute('data-native-shell');
        try { window.dispatchEvent(new CustomEvent('native-shell-place', { detail: p || '' })); } catch (e) {}
        schedule();
      }
      function read() {
        var n = window.__nativeNav || {};
        var items = Array.isArray(n.items) ? n.items : [];
        return { dock: items.map(function (i) { return { id: String(i.id), label: String(i.label || i.id), badge: Number(i.badge) || 0,
                   symbol: String(i.symbol || 'square.grid.2x2'), tab: !!i.tab, group: String(i.group || '') }; }),
                 active: items.length ? (n.active || null) : null,
                 themePref: n.themePref || null, search: !!n.search,
                 data: window.__nativeData || null };
      }
      var last = '', timer = 0;
      function send() {
        timer = 0;
        var json = JSON.stringify(read());
        if (json === last) return;
        last = json;
        post(JSON.parse(json));
      }
      function schedule() { if (!timer) timer = setTimeout(send, 80); }
      function post(msg) { try { MH.nativeShell.postMessage(msg); } catch (e) {} }
      function watchReady() {
        var tries = 0;
        (function look() {
          var r = document.getElementById('root') || document.body;
          if (r && r.firstElementChild && r.textContent.trim().length > 0) {
            requestAnimationFrame(function () { requestAnimationFrame(function () { post({ kind: 'ready' }); }); });
            return;
          }
          if (++tries < 300) setTimeout(look, 100); else post({ kind: 'ready' });
        })();
      }
      function act(name, arg) { var a = window.__nativeNavActions; if (a && typeof a[name] === 'function') { a[name](arg); schedule(); } }
      // The closed list of things a native screen may ask of the page; arguments are plain ids.
      var DATA_ACTIONS = { refresh: 0, openDrop: 1, openPassport: 2 };
      function data(name, a, b) {
        if (!Object.prototype.hasOwnProperty.call(DATA_ACTIONS, name)) return;
        var ok = /^[A-Za-z0-9_-]{1,80}$/;
        var args = [a, b].filter(function (x) { return x !== undefined; });
        for (var i = 0; i < args.length; i++) if (typeof args[i] !== 'string' || !ok.test(args[i])) return;
        var acts = window.__nativeDataActions;
        if (acts && typeof acts[name] === 'function') { try { acts[name].apply(null, args); } catch (e) {} }
        last = ''; schedule();
      }
      window.__nativeShell = {
        data: data,
        place: place,
        dock: function (id) { act('open', id); },
        search: function () { act('search'); },
        account: function () { act('account'); },
        // The native appearance picker: the page's own theme switch (window.nahjTheme, or the app's __nativeThemeSet).
        theme: function (p) {
          try { var t = window.nahjTheme; if (t && typeof t.set === 'function') { t.set(p); return; } } catch (e) {}
          try { if (typeof window.__nativeThemeSet === 'function') window.__nativeThemeSet(p); } catch (e) {}
          schedule();
        },
        refresh: function () { last = ''; schedule(); }
      };
      function start() {
        // iPhone Duo rules v1.0: this build offers every header action natively (src/design/signature.css).
        root.setAttribute('data-duo-rules', '1');
        ensureStyle();
        place('__PLACEMENT__');
        window.addEventListener('native-nav', schedule);
        window.addEventListener('native-data', schedule);
        window.addEventListener('storage', schedule);
        schedule();
        watchReady();
      }
      if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
    })();
    """#
}

// MARK: - The slot that hosts the single web view

/// A container that takes the shared web view when it appears on screen.
final class WebSlotController: UIViewController {
    var placement: ShellPlacement = .bare
    /// iPhone tabs: the page ends above the glass tab bar, so no web control sits under it.
    var stopsAtBottomBar = false
    private var bottom: NSLayoutConstraint?
    private var bottomIsOverBar = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "ShellBackground") ?? .systemBackground
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        adopt()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        adopt()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // Safety net: a slot that is on screen while the web view is nowhere takes it.
        let web = ShellModel.shared.bridge
        if view.window != nil, web.viewIfLoaded?.window == nil { adopt() }
        pinBottom()
        // A fold or a sidebar can change the page's width without a window transition reaching
        // this slot (half-open iPhone Duo kept a squeezed home page). Any real size change of
        // the web view tells the page to lay out again.
        if web.parent === self {
            let size = web.view.bounds.size
            if size.width > 0, size != lastWebSize {
                lastWebSize = size
                relayoutPage()
            }
        }
    }
    private var lastWebSize: CGSize = .zero

    /// The page stops above the tab bar only while that bar runs along the bottom. When the
    /// system sets the tabs down the side (iPhone Duo closed), the page reaches the bottom edge.
    private var bottomOverBar: Bool {
        guard stopsAtBottomBar, let bar = tabBarController?.tabBar else { return false }
        let frame = bar.convert(bar.bounds, to: view)
        return ShellTabRail.tabsAtBottom(barVisible: !bar.isHidden && bar.alpha > 0.01, inWindow: bar.window != nil,
                                         width: Double(frame.width), height: Double(frame.height),
                                         minY: Double(frame.minY), midY: Double(view.bounds.midY))
    }

    private func pinBottom() {
        // Tabs down the side (iPhone Duo closed): the web tabs show the rail's top capsule then. Positive
        // evidence only (ShellTabRail.tabsOnSide): a missing, hidden or unplaced bar never counts as «side».
        if stopsAtBottomBar, view.window != nil, !ShellModel.shared.customRail {
            let bar = tabBarController?.tabBar
            let frame = bar.map { $0.convert($0.bounds, to: view) } ?? .zero
            let side = ShellTabRail.tabsOnSide(barVisible: bar.map { !$0.isHidden && $0.alpha > 0.01 } ?? false,
                                               inWindow: bar?.window != nil,
                                               width: Double(frame.width), height: Double(frame.height))
            if ShellModel.shared.tabsOnSide != side { DispatchQueue.main.async { ShellModel.shared.tabsOnSide = side } }
        }
        let web = ShellModel.shared.bridge
        guard web.parent === self, let current = bottom else { return }
        let overBar = bottomOverBar
        if overBar == bottomIsOverBar { return }
        current.isActive = false
        let b = web.view.bottomAnchor.constraint(equalTo: overBar ? view.safeAreaLayoutGuide.bottomAnchor : view.bottomAnchor)
        b.isActive = true
        bottom = b
        bottomIsOverBar = overBar
    }

    func adopt() {
        let model = ShellModel.shared
        let web = model.bridge
        model.placement = placement
        #if DEBUG
        NSLog("[NativeShell] adopt placement=%@ already=%d", placement.rawValue, web.parent === self ? 1 : 0)
        #endif
        guard web.parent !== self else { return }
        if web.parent != nil {
            web.willMove(toParent: nil)
            web.view.removeFromSuperview()
            web.removeFromParent()
        }
        addChild(web)
        web.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web.view)
        let bottomAnchor = stopsAtBottomBar ? view.safeAreaLayoutGuide.bottomAnchor : view.bottomAnchor
        let b = web.view.bottomAnchor.constraint(equalTo: bottomAnchor)
        bottom = b
        bottomIsOverBar = stopsAtBottomBar
        NSLayoutConstraint.activate([
            // Inside the shell the page starts under the status bar, never behind it: the web
            // header has no safe-area padding of its own. Signed out, the page is shown as before.
            web.view.topAnchor.constraint(equalTo: placement == .bare ? view.topAnchor : view.safeAreaLayoutGuide.topAnchor),
            web.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            b
        ])
        web.didMove(toParent: self)
        relayoutPage()
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.relayoutPage() }
    }

    /// A page that measured itself while the web view was elsewhere (another slot, another
    /// screen of a foldable) can keep that layout: tell it, the way a window resize would.
    private func relayoutPage() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            guard let self, ShellModel.shared.bridge.parent === self else { return }
            guard let webView = ShellModel.shared.bridge.webView else { return }
            webView.setNeedsLayout()
            webView.layoutIfNeeded()
            webView.evaluateJavaScript("window.dispatchEvent(new Event('resize'))", completionHandler: nil)
        }
    }
}

struct WebSlot: UIViewControllerRepresentable {
    var placement: ShellPlacement
    var stopsAtBottomBar = false

    func makeUIViewController(context: Context) -> WebSlotController {
        let c = WebSlotController()
        c.placement = placement
        c.stopsAtBottomBar = stopsAtBottomBar
        return c
    }

    func updateUIViewController(_ c: WebSlotController, context: Context) {
        if c.placement != placement || c.stopsAtBottomBar != stopsAtBottomBar {
            c.placement = placement
            c.stopsAtBottomBar = stopsAtBottomBar
            if c.view.window != nil {
                // Re-pin with the new placement.
                let web = ShellModel.shared.bridge
                if web.parent === c {
                    web.willMove(toParent: nil); web.view.removeFromSuperview(); web.removeFromParent()
                }
                c.adopt()
            }
        }
    }
}


// MARK: - Icons for the web's destinations (visual only; unknown ones get a neutral glyph)

@MainActor
enum ShellSymbols {
    static func symbol(for id: String) -> String {
        switch id {
        case ShellScript.searchID: return "magnifyingglass"
        case ShellScript.moreID: return "ellipsis.circle"
        case ShellScript.accountID: return "person.crop.circle"
        case ShellScript.lockScreenID: return "lock.iphone"
        default: return ShellModel.shared.destinations.first { $0.id == id }?.symbol ?? "square.grid.2x2"
        }
    }
}

// MARK: - SwiftUI root

struct ShellRoot: View {
    @ObservedObject var model: ShellModel
    @Environment(\.horizontalSizeClass) private var sizeClass

    @State private var curtain = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            Group {
                if !model.signedIn {
                    WebSlot(placement: .bare).ignoresSafeArea()
                } else if sizeClass == .regular && UIDevice.current.userInterfaceIdiom != .phone {
                    SplitShell(model: model)
                } else {
                    // iPhone Duo open (regular width on a phone) gets the same rail as closed (rules v1.1).
                    TabsShell(model: model, railMode: sizeClass == .regular)
                }
            }
            .duoTabLoading()
            if curtain {
                LaunchCurtain()
                    .transition(.asymmetric(insertion: .identity,
                                            removal: reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 1.08))))
                    .zIndex(1)
            }
        }
        .onReceive(model.$pageReady) { ready in if ready { lift(after: 0.35) } }
        .onAppear { lift(after: 15) }   // never hold the page hostage
        .tint(Color("ShellAccent"))
        .duoTypeCap()
        .environment(\.layoutDirection, model.english ? .leftToRight : .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: model.english))
    }

    private func lift(after delay: Double) {
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            guard curtain else { return }
            // Reduce Motion: a plain short fade, no spring and no zoom.
            withAnimation(reduceMotion ? .easeOut(duration: 0.2) : .spring(response: 0.6, dampingFraction: 0.9)) { curtain = false }
        }
    }
}

/// Holds the OS launch frame until the page has drawn, then lifts away (no second splash).
struct LaunchCurtain: View {
    // The same flat frame the OS already shows from LaunchScreen.storyboard, so the only
    // splash the person sees is the web one. No re-drawn letter, no second logo.
    var body: some View {
        // The picture is drawn INSIDE a layout-neutral frame. A bare `scaledToFill` image reports
        // its filled size (the splash is square, so a screen-high width), which made the ZStack of
        // ShellRoot wider than the window while the curtain was up: the page was laid out and
        // clipped at that wider width, then jumped into place when the curtain lifted.
        Color.clear
            .overlay { Image("Splash").resizable().scaledToFill() }
            .clipped()
            .ignoresSafeArea()
            .accessibilityHidden(true)
    }
}

private func selectionHaptic() {
    UISelectionFeedbackGenerator().selectionChanged()
}

/// iPhone (and Duo closed): the system tab bar.
struct TabsShell: View {
    @ObservedObject var model: ShellModel
    /// iPhone Duo open: the same rail as closed, drawn by the app (rules v1.1).
    var railMode = false
    @State private var selection = ""
    @State private var morePath: [String] = []
    @State private var showNotifications = false
    @ObservedObject private var data = MajalNative.shared

    var body: some View {
        Group { if railMode { railBody } else { tabView } }
        .onDisappear { if railMode { model.customRail = false } }
        .onChange(of: railMode) { on in model.customRail = on }
        .onAppear { model.customRail = railMode }
        .onAppear { if selection.isEmpty { selection = model.tabs.first?.id ?? "" }; follow(model.active) }
        .onReceive(model.$active) { follow($0) }
        .onReceive(model.$request) { r in
            guard let r else { return }
            if model.tabs.contains(where: { $0.id == r.id }) {
                if selection == r.id { model.openDestination(r.id) } else { choose(r.id) }
            } else {
                selection = ShellScript.moreID
                morePath = [r.id]
            }
        }
    }

    private var moreBadge: Int { model.moreItems.reduce(0) { $0 + $1.badge } }

    private var railTabs: [DuoRailTab] {
        model.tabs.map { DuoRailTab(id: $0.id, symbol: ShellSymbols.symbol(for: $0.id), label: $0.label, badge: $0.badge) }
            + [DuoRailTab(id: ShellScript.moreID, symbol: ShellSymbols.symbol(for: ShellScript.moreID),
                          label: ShellLang.t("المزيد", "More"), badge: moreBadge)]
    }

    private var railBody: some View {
        DuoRailShell(tabs: railTabs, selection: selection, select: { choose($0) }) {
            // One page on screen: the app has a single web view that moves into the slot being shown.
            if selection == ShellScript.moreID {
                MoreView(model: model, path: $morePath)
            } else {
                MajalContent(model: model, id: selection, placement: .tabs).id(selection)
            }
        } commands: {
            MajalRailCommands(model: model, showNotifications: { showNotifications = true })
        }
        .sheet(isPresented: $showNotifications) {
            MajalNotificationsSheet(open: { id in
                if let ok = MajalLink.allowed(id, among: model.destinations.map(\.id)) { model.open(ok) }
            })
        }
    }

    private var tabView: some View {
        TabView(selection: Binding(get: { selection }, set: choose)) {
            ForEach(model.tabs) { item in
                MajalContent(model: model, id: item.id, placement: .tabs, stopsAtBottomBar: true)
                    .tabItem { Label(item.label, systemImage: ShellSymbols.symbol(for: item.id)) }
                    .tag(item.id)
                    .badge(item.badge)
            }
            MoreView(model: model, path: $morePath)
                .tabItem { Label(ShellLang.t("المزيد", "More"), systemImage: ShellSymbols.symbol(for: ShellScript.moreID)) }
                .tag(ShellScript.moreID)
                .badge(moreBadge)
        }
    }

    private func choose(_ new: String) {
        if new == selection {
            if new == ShellScript.moreID { morePath = [] }   // re-tap: back to the list
            return
        }
        selection = new
        selectionHaptic()
        if new == ShellScript.moreID { morePath = [] } else { model.openDestination(new) }
    }

    /// The page moved on its own (a card, a link): the tab follows, without navigating again.
    private func follow(_ active: String?) {
        guard let active, selection != ShellScript.moreID, active != selection,
              model.tabs.contains(where: { $0.id == active }) else { return }
        selection = active
    }
}

/// «المزيد»: the rest of the teacher's destinations, search, and the account.
struct MoreView: View {
    @ObservedObject var model: ShellModel
    @Binding var path: [String]
    /// The quick-access tip shows on this visit (the very first visit of «المزيد» only).
    @State private var showsTip: Bool?
    @ObservedObject private var data = MajalNative.shared

    var body: some View {
        NavigationStack(path: $path) {
            List {
                // The tip is the first row of this list, inline: it never covers the page or the bar.
                if showsTip == true {
                    Section {
                        AppQuickAccessTipRow { showsTip = false }
                            .listRowInsets(EdgeInsets())
                            .listRowBackground(Color.clear)
                    }
                }
                ForEach(model.grouped(model.moreItems), id: \.title) { g in
                    Section(g.title) {
                        ForEach(g.items) { item in
                            NavigationLink(value: item.id) { ShellRow(item: item) }
                        }
                    }
                }
                if model.canSearch {
                    Section {
                        NavigationLink(value: ShellScript.searchID) {
                            ShellRow(item: ShellNavItem(id: ShellScript.searchID, label: ShellLang.t("بحث سريع", "Quick search"), badge: 0))
                        }
                    }
                }
                Section { ThemePickerRow(model: model) }
                if MajalLockScreenPage.available(signedIn: data.isSignedIn, demo: data.demo, role: data.role) {
                    Section {
                        NavigationLink(value: ShellScript.lockScreenID) {
                            ShellRow(item: ShellNavItem(id: ShellScript.lockScreenID, label: model.label(for: ShellScript.lockScreenID), badge: 0))
                        }
                    }
                }
                Section {
                    NavigationLink(value: ShellScript.accountID) {
                        ShellRow(item: ShellNavItem(id: ShellScript.accountID, label: ShellLang.t("الحساب والإعدادات", "Account & settings"), badge: 0), neutral: true)
                    }
                } footer: {
                    Text(ShellLang.english ? "Appearance, account and sign out — as in the website's account menu." : "الحساب والإعدادات — كما في الموقع.")
                }
            }
            .navigationTitle(ShellLang.t("المزيد", "More"))
            .onAppear { if showsTip == nil { showsTip = AppQuickAccessTipRow.claim() } }
            .onDisappear { if showsTip == true { AppQuickAccessTipRow.finish(); showsTip = false } }
            .onChange(of: path) { p in if !p.isEmpty, showsTip == true { AppQuickAccessTipRow.finish(); showsTip = false } }
            .navigationDestination(for: String.self) { id in
                if id == ShellScript.lockScreenID { MajalLockScreenPage() } else {
                MajalContent(model: model, id: id, placement: .stack, stopsAtBottomBar: true)
                    .environment(\.majalEmbedded, true)
                    .navigationTitle(model.label(for: id))
                    .navigationBarTitleDisplayMode(.inline)
                    .onAppear {
                        selectionHaptic()
                        // The account sheet and search open over the page the teacher was on.
                        model.openDestination(id)
                    }
                    // A new screen asked for while another is pushed is a new view, so it opens too.
                    .id(id)
                }
            }
        }
    }
}

/// «المظهر»: تلقائي (يتبع الجهاز) / نهاري / ليلي. The page applies and remembers it; the bars follow.
struct ThemePickerRow: View {
    @ObservedObject var model: ShellModel
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(ShellLang.t("المظهر", "Appearance"), systemImage: "circle.lefthalf.filled")
                .font(.subheadline.weight(.semibold))
            Picker(ShellLang.t("المظهر", "Appearance"), selection: Binding(get: { model.themeChoice }, set: { model.setTheme($0) })) {
                Text(ShellLang.t("تلقائي", "Auto")).tag("auto")
                Text(ShellLang.t("نهاري", "Light")).tag("light")
                Text(ShellLang.t("ليلي", "Dark")).tag("dark")
            }
            .pickerStyle(.segmented)
            .onChange(of: model.themeChoice) { _ in selectionHaptic() }
        }
        .padding(.vertical, 4)
    }
}

struct ShellRow: View {
    let item: ShellNavItem
    var neutral = false
    var body: some View {
        HStack(spacing: 12) {
            IconTile(symbol: ShellSymbols.symbol(for: item.id), neutral: neutral)
            Text(item.label)
            Spacer(minLength: 8)
            if item.badge > 0 {
                Text(item.badge > 99 ? "99+" : "\(item.badge)")
                    .font(.caption.weight(.semibold).monospacedDigit())
                    .padding(.horizontal, 7).padding(.vertical, 2)
                    .background(Capsule().fill(Color.accentColor))
                    .foregroundStyle(.white)
                    .accessibilityLabel(ShellLang.t("\(item.badge) جديدة", "\(item.badge) new"))
            }
        }
    }
}

/// iPad, Mac and Duo open: a sidebar with every destination.
struct SplitShell: View {
    @ObservedObject var model: ShellModel
    @State private var visibility: NavigationSplitViewVisibility = .all
    @State private var hingeSidebarWidth: CGFloat?
    @State private var width: CGFloat = 0
    @ObservedObject private var data = MajalNative.shared
    @State private var showNotifications = false
    /// «شاشة القفل» is the app's own page: it takes the detail column without asking the web page to move.
    @State private var showsLockScreen = false

    /// Too narrow for the sidebar and the page side by side (an iPad in portrait, a narrow
    /// Stage Manager window): the sidebar slides over the page, so it gives the page back once
    /// a destination is chosen. A hinge always keeps both columns. 900: an 11" iPad in portrait
    /// (834) slides the sidebar over; an iPhone Duo opened flat (951) keeps both columns.
    private var overlaysPage: Bool { Self.overlays(width: width, hinge: hingeSidebarWidth) }
    private static func overlays(width: CGFloat, hinge: CGFloat?) -> Bool { width > 0 && width < 900 && hinge == nil }

    var body: some View {
        NavigationSplitView(columnVisibility: $visibility) {
            List(selection: Binding(get: { showsLockScreen ? ShellScript.lockScreenID : model.active }, set: choose)) {
                ForEach(model.grouped(model.destinations), id: \.title) { g in
                    Section(g.title) {
                        ForEach(g.items) { item in ShellRow(item: item).tag(Optional(item.id)) }
                    }
                }
                Section { ThemePickerRow(model: model) }
                Section {
                    if MajalLockScreenPage.available(signedIn: data.isSignedIn, demo: data.demo, role: data.role) {
                        ShellRow(item: ShellNavItem(id: ShellScript.lockScreenID, label: model.label(for: ShellScript.lockScreenID), badge: 0))
                            .tag(Optional(ShellScript.lockScreenID))
                    }
                    ShellRow(item: ShellNavItem(id: ShellScript.accountID, label: ShellLang.t("الحساب والإعدادات", "Account & settings"), badge: 0), neutral: true)
                        .tag(Optional(ShellScript.accountID))
                }
            }
            .navigationTitle(ShellBrand.name)
            .toolbar {
                if model.canSearch {
                    ToolbarItem(placement: .primaryAction) { searchButton }
                }
                if data.isSignedIn && !data.demo {
                    ToolbarItem(placement: .primaryAction) { bellButton }
                }
            }
            .navigationSplitViewColumnWidth(min: 240, ideal: hingeSidebarWidth ?? 280, max: max(340, hingeSidebarWidth ?? 0))
        } detail: {
            if showsLockScreen {
                NavigationStack { MajalLockScreenPage() }
            } else {
                // Top and bottom, plus a thin screen-edge side: the sidebar reports itself as a wide side
                // safe area, so the page still stops at it rather than run underneath (SplitDetailEdges).
                GeometryReader { g in
                    MajalContent(model: model, id: model.active ?? "", placement: .split, ignoredEdges: SplitDetailEdges.ignored(g.safeAreaInsets))
                }
                    // Rule q6: no floating button. While the sidebar is away its button lives in a title bar above the page,
                    // with the sidebar's own search and bell (or sign-in for a visitor).
                    .duoMenuBar(shown: visibility == .detailOnly && !data.hasNativeBar(for: model.active),
                                title: model.label(for: model.active ?? ""),
                                open: { selectionHaptic(); withAnimation(.easeInOut(duration: 0.25)) { visibility = .all } },
                                trailing: {
                                    if model.canSearch { searchButton }
                                    if data.isSignedIn && !data.demo {
                                        bellButton
                                    } else if data.settled && !data.isSignedIn {
                                        Button { selectionHaptic(); model.openAccount() } label: { Image(systemName: "person.crop.circle") }
                                            .accessibilityLabel(ShellLang.t("دخول", "Sign in"))
                                    }
                                })
            }
        }
        .navigationSplitViewStyle(.balanced)
        // The shell's «بحث» (sidebar, or the title bar when the sidebar is away) stands in for the page header's.
        .onAppear { model.setSplitSidebar(true) }
        .sheet(isPresented: $showNotifications) {
            MajalNotificationsSheet(open: { id in
                if let ok = MajalLink.allowed(id, among: model.destinations.map(\.id)) { model.open(ok) }
            })
        }
        .onDisappear { model.setSplitSidebar(false) }
        .background(HingeReader(sidebarWidth: $hingeSidebarWidth))
        .background(GeometryReader { g in
            Color.clear
                .onAppear {
                    width = g.size.width
                    if overlaysPage { visibility = .detailOnly }
                    // A split view ignores a visibility set before its first layout: say it again once laid out.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                        if overlaysPage { visibility = .detailOnly }
                    }
                }
                .onChange(of: g.size.width) { w in
                    width = w
                    visibility = Self.overlays(width: w, hinge: hingeSidebarWidth) ? .detailOnly : .all
                }
                .onChange(of: hingeSidebarWidth) { h in
                    visibility = Self.overlays(width: g.size.width, hinge: h) ? .detailOnly : .all
                }
        })
        .onReceive(model.$request) { r in
            guard let r else { return }
            choose(r.id)
        }
        // The page moved on its own (a card, a link), or the account changed: the lock screen page steps aside.
        .onChange(of: model.active) { _ in showsLockScreen = false }
        .onChange(of: data.account) { _ in showsLockScreen = false }
    }

    private var searchButton: some View {
        Button { model.openSearch() } label: { Image(systemName: "magnifyingglass") }
            .accessibilityLabel(ShellLang.t("بحث سريع", "Quick search"))
    }

    private var bellButton: some View {
        Button { selectionHaptic(); showNotifications = true } label: { Image(systemName: data.unread > 0 ? "bell.badge" : "bell") }
            .accessibilityLabel(data.unread > 0 ? ShellLang.t("الإشعارات، \(data.unread) غير مقروءة", "Notifications, \(data.unread) unread") : ShellLang.t("الإشعارات", "Notifications"))
    }

    private func choose(_ id: String?) {
        guard let id else { return }
        if id == ShellScript.lockScreenID {
            selectionHaptic()
            showsLockScreen = true
            if overlaysPage { withAnimation(.easeInOut(duration: 0.25)) { visibility = .detailOnly } }
            return
        }
        let leavingLockScreen = showsLockScreen
        showsLockScreen = false
        if id != ShellScript.accountID && id == model.active {
            if leavingLockScreen && overlaysPage { withAnimation(.easeInOut(duration: 0.25)) { visibility = .detailOnly } }
            return
        }
        selectionHaptic()
        model.openDestination(id)
        if overlaysPage { withAnimation(.easeInOut(duration: 0.25)) { visibility = .detailOnly } }
    }
}

/// The split view's detail column carries a side safe area on both sides: the sidebar's side is a wide inset (240 pt
/// or more), the other side is the screen's own edge. A half-open iPhone Duo reports about 20 pt there, and a page
/// that stopped at it left a pure-black strip down that edge. The page runs to a thin screen-edge inset instead (the
/// web view keeps its text inside the safe area itself); the sidebar's side still stops the page, and so does the
/// open Duo's clock column (about 84 pt), which stays the page's own reserve.
enum SplitDetailEdges {
    static let screenEdgeMax: CGFloat = 32
    static func ignored(_ insets: EdgeInsets) -> Edge.Set {
        var edges: Edge.Set = .vertical
        if insets.leading > 0 && insets.leading <= screenEdgeMax { edges.insert(.leading) }
        if insets.trailing > 0 && insets.trailing <= screenEdgeMax { edges.insert(.trailing) }
        return edges
    }
}

/// iPhone Duo open: when the screen reports a vertical division (the hinge), the
/// sidebar ends exactly at it, so the hinge falls between the two columns and
/// never across a control. Verified against the iOS 27.2 SDK: UIView.reservedRegions(kind: .division).
struct HingeReader: UIViewRepresentable {
    @Binding var sidebarWidth: CGFloat?

    func makeUIView(context: Context) -> Probe { Probe { sidebarWidth = $0 } }
    func updateUIView(_ uiView: Probe, context: Context) {}

    final class Probe: UIView {
        let report: (CGFloat?) -> Void
        private var lastValue: CGFloat?? = .none
        init(report: @escaping (CGFloat?) -> Void) {
            self.report = report
            super.init(frame: .zero)
            isUserInteractionEnabled = false
        }
        required init?(coder: NSCoder) { fatalError() }

        override func layoutSubviews() {
            super.layoutSubviews()
            var width: CGFloat?
            if #available(iOS 27.1, *) {
                let bounds: CGRect = self.bounds
                var best: CGRect?
                for region in reservedRegions(kind: .division) where region.isActive {
                    let r: CGRect = region.frame.intersection(bounds)
                    guard r.height > r.width, r.width > 0 else { continue }
                    if best == nil || r.height > best!.height { best = r }
                }
                if let d = best {
                    // RTL: the sidebar sits on the right of the hinge.
                    let rtl: Bool = effectiveUserInterfaceLayoutDirection == .rightToLeft
                    let w: CGFloat = rtl ? bounds.maxX - d.maxX : d.minX
                    if w >= 200 { width = w }
                }
            }
            if case .some(let previous) = lastValue, previous == width { return }
            lastValue = .some(width)
            DispatchQueue.main.async { [report] in report(width) }
        }
    }
}


/// One quiet tile per destination: the brand colour for every screen, neutral grey for the account row.
struct IconTile: View {
    let symbol: String
    var neutral = false
    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 29
    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: side * 0.5, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: side, height: side)
            .background(
                RoundedRectangle(cornerRadius: side * 0.26, style: .continuous)
                    .fill((neutral ? Color.gray : ShellBrand.primary).gradient)
            )
            .accessibilityHidden(true)
    }
}

/// Root view controller for the scene.
final class ShellHostingController: UIHostingController<ShellRoot> {
    init() {
        super.init(rootView: ShellRoot(model: ShellModel.shared))
        // The page handles the keyboard itself, as it did before the shell.
        if #available(iOS 16.4, *) { safeAreaRegions = .container }
    }
    @MainActor required dynamic init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.semanticContentAttribute = .forceRightToLeft
        view.backgroundColor = UIColor(named: "ShellBackground") ?? .systemBackground
    }
}

// MARK: - Menu bar (Mac) and keyboard shortcuts (iPad, Mac)

/// «انتقال» in the Mac menu bar, also listed when ⌘ is held on an iPad keyboard: ⌘1…⌘7 for the
/// teacher's destinations, ⌘K for quick search. Rebuilt whenever the destinations change.
@MainActor
enum ShellMenu {
    static let identifier = UIMenu.Identifier(ShellBrand.menuID)

    static func build(_ builder: UIMenuBuilder) {
        let model = ShellModel.shared
        guard builder.system == .main, model.signedIn else { return }
        let items: [UIMenuElement] = model.destinations.prefix(9).enumerated().map { i, item in
            UIKeyCommand(title: item.label, image: UIImage(systemName: ShellSymbols.symbol(for: item.id)),
                         action: #selector(AppDelegate.shellOpen(_:)), input: "\(i + 1)",
                         modifierFlags: .command, propertyList: item.id)
        }
        var tools: [UIMenuElement] = []
        if model.canSearch {
            tools.append(UIKeyCommand(title: ShellLang.t("بحث سريع", "Quick search"), image: UIImage(systemName: "magnifyingglass"),
                                      action: #selector(AppDelegate.shellOpen(_:)), input: "k",
                                      modifierFlags: .command, propertyList: ShellScript.searchID))
        }
        tools.append(UICommand(title: ShellLang.t("الحساب والإعدادات", "Account & settings"), image: UIImage(systemName: "person.crop.circle"),
                               action: #selector(AppDelegate.shellOpen(_:)), propertyList: ShellScript.accountID))
        let menu = UIMenu(title: ShellLang.t("انتقال", "Go"), identifier: identifier, children: [
            UIMenu(options: .displayInline, children: items),
            UIMenu(options: .displayInline, children: tools)
        ])
        builder.remove(menu: identifier)
        builder.insertSibling(menu, afterMenu: .view)
    }
}

#if DEBUG
/// Debug-only hooks for simulator review; not compiled into release builds.
@MainActor
enum ShellDebug {
    static func readyHook(signedIn: Bool) {
        _ = signedIn
    }
}
#endif

@available(iOS 17.0, *)
struct AppQuickAccessTip: Tip {
    var title: Text { Text("أقسام إضافية") }
    var message: Text? { Text("استكشف المنتجات والطلبات ومساحة المورد من أقسام التطبيق.") }
    var image: Image? { Image(systemName: "ellipsis.circle") }
    /// Once, ever: closed, or the hinted «المزيد» opened, it does not come back.
    var options: [any TipOption] { [Tips.MaxDisplayCount(1)] }
}

/// The quick-access tip as the first inline row of «المزيد». Once only: the first visit of the list
/// marks it done (so it never shows again), and closing it, tapping it, opening a row or leaving the
/// list invalidates it. Inline, not a popover: it never covers the page or the tab bar and never
/// stands in the way of a `.sheet`.
struct AppQuickAccessTipRow: View {
    static let doneKey = "tip.quickAccess.done"
    let dismiss: () -> Void

    /// The first appearance of «المزيد» ever: this visit shows the tip, and it is recorded as done now.
    @MainActor
    static func claim() -> Bool {
        guard #available(iOS 17.0, *) else { return false }
        let defaults = UserDefaults.standard
        guard !defaults.bool(forKey: doneKey) else { return false }
        defaults.set(true, forKey: doneKey)
        return true
    }

    @MainActor
    static func finish() {
        if #available(iOS 17.0, *) { AppQuickAccessTip().invalidate(reason: .actionPerformed) }
    }

    var body: some View {
        if #available(iOS 17.0, *) {
            TipView(AppQuickAccessTip())
                .contentShape(Rectangle())
                .onTapGesture { Self.finish(); dismiss() }
        }
    }
}

// MARK: - The side bar's top capsule (iPhone Duo closed), as in الجدول

/// Search and notifications next to a screen's «المزيد» menu, the way الجدول lays out its
/// toolbar. On iPhone Duo closed the system sets the tab bar down the trailing side and stacks
/// this group in its own glass capsule at the top, above the tabs. A button shows only when the
/// page offers it, and the bell never repeats a tab that is already in the tab bar.
struct ShellRailButtons: View {
    /// Off where the screen already has its own bell (مجال).
    var bell = true
    @ObservedObject private var shell = ShellModel.shared

    private var alerts: ShellNavItem? { Self.alertsItem(in: shell) }

    static func alertsItem(in shell: ShellModel) -> ShellNavItem? {
        let keys = ["notification", "alert", "inbox", "bell", "إشعار", "تنبيه"]
        return shell.destinations.first { item in
            !shell.tabs.contains(where: { $0.id == item.id })
                && keys.contains { item.id.lowercased().contains($0) || item.label.contains($0) }
        }
    }

    /// How many buttons this capsule draws right now (plus any the caller adds next to it).
    static func drawnCount(bell: Bool = true, extra: Int = 0, shell: ShellModel = .shared) -> Int {
        ShellTabRail.drawn(search: shell.canSearch, alerts: bell && alertsItem(in: shell) != nil, extra: extra)
    }
    /// The page's mark for what the capsule draws (see ShellTabRail.mark). `ownBell`: a bell the caller draws.
    static func railMark(bell: Bool = true, ownBell: Bool = false, shell: ShellModel = .shared) -> String {
        ShellTabRail.mark(tabsOnSide: shell.tabsOnSide, search: shell.canSearch,
                          bell: ownBell || (bell && alertsItem(in: shell) != nil))
    }

    var body: some View {
        if shell.canSearch {
            Button {
                UISelectionFeedbackGenerator().selectionChanged()
                shell.openSearch()
            } label: { Image(systemName: "magnifyingglass") }
            .accessibilityLabel("بحث")
        }
        if bell, let alerts {
            Button {
                UISelectionFeedbackGenerator().selectionChanged()
                shell.open(alerts.id)
            } label: { Image(systemName: alerts.badge > 0 ? "bell.badge" : "bell") }
            .accessibilityLabel(alerts.badge > 0 ? "\(alerts.label)، \(alerts.badge) جديدة" : alerts.label)
        }
    }
}

/// Duo open rail commands, symbol-only: refresh (while a native screen is up), search, then the bell
/// (or sign-in for a visitor). The same functions the closed rail's top capsule carries; each shows once.
struct MajalRailCommands: View {
    @ObservedObject var model: ShellModel
    var showNotifications: () -> Void
    @ObservedObject private var data = MajalNative.shared

    var body: some View {
        if let refresh = model.railRefresh {
            Button { selectionHaptic(); refresh() } label: { Image(systemName: "arrow.clockwise") }
                .accessibilityLabel(ShellLang.t("تحديث", "Refresh"))
        }
        ShellRailButtons(bell: false)
        if data.isSignedIn {
            Button { selectionHaptic(); showNotifications() } label: {
                Image(systemName: data.unread > 0 ? "bell.badge" : "bell")
            }
            .accessibilityLabel(data.unread > 0 ? ShellLang.t("الإشعارات، \(data.unread) غير مقروءة", "Notifications, \(data.unread) unread") : ShellLang.t("الإشعارات", "Notifications"))
        } else if data.settled {
            Button { selectionHaptic(); model.openAccount() } label: { Image(systemName: "person.crop.circle") }
                .accessibilityLabel(ShellLang.t("دخول", "Sign in"))
        }
    }
}

/// On iOS 26 and later: the options button stands in its own glass circle at the top of the side
/// bar, with search and alerts in a capsule beneath it, then the tabs. Earlier systems keep one group.
struct ShellRailSpacer: ToolbarContent {
    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            ToolbarSpacer(.fixed, placement: .primaryAction)
        }
    }
}
