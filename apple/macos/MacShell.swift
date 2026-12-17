import AppKit
import SwiftUI
import WebKit
import Combine

// MARK: - The Mac shell's model
//
// The same contract as the iPhone and iPad shell (apple/ios/App/App/NativeShell.swift), on AppKit:
// the shell never decides what a person may open. It lists the destinations the page itself
// publishes for the account on screen (`window.__nativeNav`, src/components/Navbar.tsx) and, when
// one is chosen, calls the page's own handler. Roles, routes and rules stay in the site and the server.
//
// The type names match the iOS shell on purpose: the native screens (apple/ios/App/App/Screens)
// are compiled into this target unchanged and talk to `ShellModel.shared`.

struct ShellNavItem: Identifiable, Hashable {
    let id: String
    let label: String
    let badge: Int
    /// SF Symbol chosen by the page for this destination.
    var symbol: String = "square.grid.2x2"
    var tab: Bool = false
    /// Section title in the sidebar.
    var group: String = ""
}

struct ShellRequest: Equatable {
    let id: String
    let at = Date()
}

/// The Mac window always shows the page beside a sidebar: `split`, or `bare` before the page has published anything.
enum ShellPlacement: String {
    case bare = ""
    case tabs
    case stack
    case split
}

enum ShellBrand {
    static let name = "مجال"
    /// The page's own tokens (src/index.css): ink ground, gold.
    static let ink = Color(kitHex: "#0B1220")
    static let inkRaised = Color(kitHex: "#111A2C")
    static let gold = Color(kitHex: "#C7A55B")
    static let goldDeep = Color(kitHex: "#8A6A2C")
    static let cream = Color(kitHex: "#F7F4EC")
}

/// The page is Arabic only; the shell follows it.
enum ShellLang {
    nonisolated(unsafe) static var english = false
    static func t(_ ar: String, _ en: String) -> String { english ? en : ar }
}

@MainActor
final class ShellModel: ObservableObject {
    static let shared = ShellModel()

    /// The window's web view and everything around it (the name the shared screens know it by).
    let bridge = MacWebController()

    /// Every destination the page offers this account, in the page's order.
    @Published private(set) var destinations: [ShellNavItem] = []
    /// The destination the page is on.
    @Published private(set) var active: String?
    @Published private(set) var canSearch = false
    /// The page has drawn something.
    @Published var pageReady = false
    @Published private(set) var english = false
    /// auto / light / dark, as the page keeps it.
    @Published private(set) var themeChoice: String
    @Published var request: ShellRequest?
    /// What the detail column shows: a destination, or the account / search of the page.
    @Published private(set) var detail: String?

    /// The page has published its destinations (a visitor gets the public ones too).
    var signedIn: Bool { !destinations.isEmpty }

    private var pending: [() -> Void] = []
    private var pendingTheme: String?
    private var lastChoice: ShellRequest?
    private var restoredOnce = false
    private var bag = Set<AnyCancellable>()
    private static let themeKey = "majal.mac.theme"
    private static let sectionKey = "majal.mac.section"
    static let restoreKey = "majal.mac.restore"

    var placement: ShellPlacement = .bare {
        didSet { if placement != oldValue { pushPlacement() } }
    }

    init() {
        UserDefaults.standard.register(defaults: [Self.restoreKey: true])
        let saved = UserDefaults.standard.string(forKey: Self.themeKey) ?? "auto"
        themeChoice = ["auto", "light", "dark"].contains(saved) ? saved : "auto"
        // Published changes of the web container redraw whoever watches the shell.
        bridge.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }.store(in: &bag)
    }

    var restores: Bool { UserDefaults.standard.bool(forKey: Self.restoreKey) }

    /// The window toolbar's «بحث سريع» (shown whenever search is offered, beside the signed-in sidebar) stands in
    /// for the page header's copy: one search per screen (html[data-split-search], ShellTabRail.splitSearch).
    private var splitSearchApplied = false
    private func syncSplitSearch(force: Bool = false) {
        let on = ShellTabRail.splitSearch(sidebarShown: true, canSearch: canSearch, signedIn: signedIn)
        guard force || on != splitSearchApplied else { return }
        splitSearchApplied = on
        run(ShellTabRail.splitSearchScript(on))
    }

    // MARK: Page → native

    func receive(_ body: Any) {
        guard let dict = body as? [String: Any] else { return }
        if (dict["kind"] as? String) == "ready" {
            if !pageReady { pageReady = true }
            syncSplitSearch(force: true)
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
        reconcileTheme(dict["themePref"] as? String)
        let search = (dict["search"] as? Bool) ?? false
        if search != canSearch { canSearch = search }
        if list != destinations { destinations = list }
        let a = dict["active"] as? String
        if a != active {
            active = a
            // The page moved on its own (a card, a link): the sidebar follows.
            // A section («HOST:WAR_ROOM») just chosen passes through its surface («HOST») first: wait for it.
            let passing = lastChoice.map { Date().timeIntervalSince($0.at) < 2 && a != nil && $0.id != a && $0.id.hasPrefix((a ?? "") + ":") } ?? false
            if let a, restoredOnce, !passing { setDetail(a, remember: true) }
        }
        syncSplitSearch()
        if signedIn { restoreOnce() }
        if !wasSignedIn && signedIn {
            pageReady = true
            let queue = pending
            pending = []
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { queue.forEach { $0() } }
        }
        // The account's destinations changed under the selection (signed out, another role).
        if let d = detail, d != ShellScript.accountID, d != ShellScript.searchID, !destinations.contains(where: { $0.id == d }) {
            setDetail(active ?? destinations.first?.id, remember: false)
        }
    }

    /// Once per launch, when the page first lists its destinations: back to the section the person left.
    private func restoreOnce() {
        guard !restoredOnce else { return }
        restoredOnce = true
        let ids = destinations.map(\.id)
        let remembered = restores ? UserDefaults.standard.string(forKey: Self.sectionKey) : nil
        let target = MacSidebarLogic.restored(remembered, among: ids, active: active)
        setDetail(target, remember: false)
        if let target, target != active { lastChoice = ShellRequest(id: target); openDestination(target) }
    }

    private func setDetail(_ id: String?, remember: Bool) {
        if detail != id { detail = id }
        if remember, let id, id != ShellScript.accountID, id != ShellScript.searchID {
            UserDefaults.standard.set(id, forKey: Self.sectionKey)
        }
    }

    // MARK: Theme (the page keeps the choice; the window follows it)

    private func reconcileTheme(_ pref: String?) {
        let p = ["auto", "light", "dark"].contains(pref ?? "") ? pref! : "auto"
        if let mine = pendingTheme {
            // A choice made while the page could not hear it (offline, still loading): say it again.
            pendingTheme = nil
            if mine != p { run("window.__nativeShell && window.__nativeShell.theme(\(Self.quote(mine)))"); return }
        }
        if themeChoice != p { themeChoice = p; UserDefaults.standard.set(p, forKey: Self.themeKey) }
        applyAppearance()
    }

    func applyAppearance() {
        let wanted: NSAppearance? = themeChoice == "dark" ? NSAppearance(named: .darkAqua) : themeChoice == "light" ? NSAppearance(named: .aqua) : nil
        if NSApp.appearance?.name != wanted?.name { NSApp.appearance = wanted }
    }

    func setTheme(_ pref: String) {
        let p = ["auto", "light", "dark"].contains(pref) ? pref : "auto"
        themeChoice = p
        UserDefaults.standard.set(p, forKey: Self.themeKey)
        applyAppearance()
        if pageReady, signedIn { run("window.__nativeShell && window.__nativeShell.theme(\(Self.quote(p)))") } else { pendingTheme = p }
    }

    // MARK: Native → page

    /// A sidebar row, a menu command, a ⌘ shortcut.
    func choose(_ id: String?) {
        guard let id, !bridge.inCheckout else { return }
        let isOverlay = id == ShellScript.accountID || id == ShellScript.searchID
        if !isOverlay, id == detail, id == active { return }
        lastChoice = ShellRequest(id: id)
        setDetail(id, remember: true)
        openDestination(id)
    }

    func openDestination(_ id: String) {
        if id == ShellScript.accountID { run("window.__nativeShell && window.__nativeShell.account()") }
        else if id == ShellScript.searchID { run("window.__nativeShell && window.__nativeShell.search()") }
        else { run("window.__nativeShell && window.__nativeShell.dock(\(Self.quote(id)))") }
    }

    func openSearch() { choose(ShellScript.searchID) }
    func openAccount() { choose(ShellScript.accountID) }

    /// A destination asked for by a native screen (a notification's action, «انتقل إلى…»).
    func open(_ id: String) { whenSignedIn { self.choose(id) } }

    func whenSignedIn(_ action: @escaping () -> Void) {
        if signedIn { action() } else { pending.append(action) }
    }

    func label(for id: String?) -> String {
        guard let id else { return ShellBrand.name }
        if id == ShellScript.accountID { return "الحساب والإعدادات" }
        if id == ShellScript.searchID { return "بحث سريع" }
        return destinations.first { $0.id == id }?.label ?? ShellBrand.name
    }

    /// ⌘R: the native screen on show reads again (and the page with it); a web section reloads.
    func refresh() {
        if MajalNative.shared.hasNativeBar(for: detail), bridge.failure == nil, !bridge.inCheckout {
            MajalNative.shared.dataChanged()
        } else {
            bridge.reload()
        }
    }

    func pushPlacement() {
        ShellScript.placement = placement
        run("window.__nativeShell && window.__nativeShell.place(\(Self.quote(placement.rawValue)))")
    }

    func runPage(_ js: String) { run(js) }

    private func run(_ js: String) {
        // Only ever the site's own page: a gateway's page is never scripted.
        guard bridge.policy.isFirstParty(bridge.web.url), !bridge.inCheckout else { return }
        bridge.web.evaluateJavaScript(js, completionHandler: nil)
    }

    static func quote(_ s: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [s])) ?? Data("[\"\"]".utf8)
        let arr = String(decoding: data, as: UTF8.self)
        return String(arr.dropFirst().dropLast())
    }
}

// MARK: - The page script
//
// The same script the iOS shell injects (NativeShell.swift `ShellScript.source`): it reads
// `window.__nativeNav` / `window.__nativeData`, posts them, and offers `window.__nativeShell`.
// One addition for the Mac: it runs on the site's own host only, because here a payment gateway
// can occupy the same web view.

@MainActor
enum ShellScript {
    static let handlerName = "nativeShell"
    static let moreID = "__more"
    static let accountID = "__account"
    static let searchID = "__search"
    static var placement: ShellPlacement = .split
    private static var handler: Handler?

    static func install(on webView: WKWebView) {
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: handlerName)
        let h = Handler(host: MajalConfig.baseURL.host ?? "", webView: webView)
        handler = h
        controller.add(h, name: handlerName)
        let js = source
            .replacingOccurrences(of: "__PLACEMENT__", with: placement.rawValue)
            .replacingOccurrences(of: "__HOST__", with: MajalConfig.baseURL.host ?? "")
        controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    private final class Handler: NSObject, WKScriptMessageHandler {
        let host: String
        weak var webView: WKWebView?
        init(host: String, webView: WKWebView) { self.host = host; self.webView = webView }
        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            // The window's own web view, its main frame, the site's own origin. A pop-up shares this
            // content controller and must not speak for the window.
            guard message.frameInfo.isMainFrame, message.webView === webView,
                  message.frameInfo.securityOrigin.host == host, message.frameInfo.securityOrigin.protocol == "https" else { return }
            let body = message.body
            Task { @MainActor in ShellModel.shared.receive(body) }
        }
    }

    private static let source = #"""
    (function () {
      if (window.__nativeShell) return;
      if (location.protocol !== 'https:' || location.hostname !== '__HOST__') return;
      var MH = window.webkit && window.webkit.messageHandlers;
      if (!MH || !MH.nativeShell) return;
      var root = document.documentElement;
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
        theme: function (p) {
          try { if (typeof window.__nativeThemeSet === 'function') window.__nativeThemeSet(p); } catch (e) {}
          schedule();
        },
        refresh: function () { last = ''; schedule(); }
      };
      function start() {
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

/// Takes the window's web view when it comes on screen. A native screen draws over it (MajalHost);
/// the page underneath stays alive, because the native screens' requests travel through it.
struct WebSlot: NSViewRepresentable {
    var placement: ShellPlacement
    var stopsAtBottomBar = false

    func makeNSView(context: Context) -> SlotView {
        let v = SlotView()
        v.placement = placement
        return v
    }

    func updateNSView(_ v: SlotView, context: Context) {
        v.placement = placement
        if v.window != nil { v.adopt() }
    }

    final class SlotView: NSView {
        var placement: ShellPlacement = .split

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if window != nil { adopt() }
        }

        override func layout() {
            super.layout()
            // Safety net: a slot on screen while the web view sits nowhere takes it.
            if window != nil, ShellModel.shared.bridge.web.window == nil { adopt() }
        }

        func adopt() {
            let model = ShellModel.shared
            let web = model.bridge.web
            model.placement = placement
            guard web.superview !== self else { return }
            web.removeFromSuperview()
            web.frame = bounds
            web.autoresizingMask = [.width, .height]
            addSubview(web)
        }
    }
}

// MARK: - Outside the app's own window
//
// On iPhone the companion feeds the widgets, Spotlight and the Live Activity. On the Mac the reading feeds only the menu
// bar's status (MacMenuBar.swift), in memory; nothing of the account is written outside the app, and it leaves with the account.

@MainActor
final class MajalCompanion {
    static let shared = MajalCompanion()
    /// nil means «nothing to say from this screen»: the reading already there is left alone (as on iPhone).
    func update(_ b: MajalBriefing?) { if let b { MacMenuStatus.shared.set(b) } }
    func index(_ items: [MajalSpotItem]) {}
    func forget(keepWidget: Bool = false) { MacMenuStatus.shared.set(nil) }   // no widgets on the Mac
}
