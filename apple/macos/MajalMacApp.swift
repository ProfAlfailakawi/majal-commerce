import AppKit
import SwiftUI

// MARK: - مجال for macOS
//
// One window: the account's sections in a sidebar, native screens where the app has them
// (the same SwiftUI screens and logic as iPhone and iPad, compiled from apple/ios/App/App),
// and the site's own pages for everything else, in the same window.

final class MacAppDelegate: NSObject, NSApplicationDelegate {
    func applicationWillFinishLaunching(_ notification: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        Task { @MainActor in ShellModel.shared.applyAppearance() }
    }
    /// A one-window app: closing the window ends it (the session stays in the system WebKit store).
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }
}

@main
struct MajalMacApp: App {
    @NSApplicationDelegateAdaptor(MacAppDelegate.self) private var delegate
    @StateObject private var model: ShellModel
    @StateObject private var menuStatus = MacMenuStatus.shared
    @State private var showsMenuBarStatus = UserDefaults.standard.object(forKey: MacMenuStatus.key) as? Bool ?? true

    init() {
        // The kit's identity (colours, address) before anything draws.
        _ = MajalNative.shared
        _model = StateObject(wrappedValue: ShellModel.shared)
    }

    var body: some Scene {
        // `Window`, not `WindowGroup`: there is one web session, so there is one window and no «New Window».
        Window(ShellBrand.name, id: "main") {
            MacRoot(model: model, bridge: model.bridge)
                .frame(minWidth: 940, minHeight: 620)
        }
        .defaultSize(width: 1280, height: 820)
        .windowToolbarStyle(.unified)
        .commands { MajalCommands(model: model, bridge: model.bridge) }

        Settings {
            MacSettings(model: model, bridge: model.bridge, showsMenuBarStatus: $showsMenuBarStatus)
        }

        // The account's live status in the menu bar (orders to fulfil, approvals, launches) while the app runs.
        MenuBarExtra(isInserted: $showsMenuBarStatus) {
            MacMenuBarPanel(status: menuStatus, model: model)
        } label: {
            MacMenuBarLabel(status: menuStatus)
        }
        .menuBarExtraStyle(.window)
    }
}

// MARK: - Menu bar

struct MajalCommands: Commands {
    @ObservedObject var model: ShellModel
    @ObservedObject var bridge: MacWebController

    private var blocked: Bool { bridge.inCheckout || bridge.failure != nil || model.destinations.isEmpty }

    var body: some Commands {
        SidebarCommands()
        ToolbarCommands()

        CommandGroup(replacing: .printItem) {
            Button("طباعة…") { (bridge.popup ?? bridge).printPage() }
                .keyboardShortcut("p", modifiers: .command)
        }

        CommandGroup(after: .textEditing) {
            Button("بحث سريع في مجال") { model.openSearch() }
                .keyboardShortcut("f", modifiers: .command)
                .disabled(blocked || !model.canSearch)
        }

        CommandGroup(before: .sidebar) {
            Button("تحديث") { model.refresh() }
                .keyboardShortcut("r", modifiers: .command)
            Button("إعادة تحميل الصفحة") { bridge.reload() }
                .keyboardShortcut("r", modifiers: [.command, .shift])
            Divider()
            Button("تكبير الصفحة") { bridge.zoom(by: 0.1) }
                .keyboardShortcut("+", modifiers: .command)
            Button("تصغير الصفحة") { bridge.zoom(by: -0.1) }
                .keyboardShortcut("-", modifiers: .command)
            Button("الحجم الفعلي") { bridge.resetZoom() }
                .keyboardShortcut("0", modifiers: .command)
            Divider()
        }

        CommandMenu("انتقال") {
            ForEach(Array(model.destinations.prefix(9).enumerated()), id: \.element.id) { index, item in
                if let key = MacSidebarLogic.shortcut(at: index) {
                    Button(item.label) { model.choose(item.id) }
                        .keyboardShortcut(KeyEquivalent(key), modifiers: .command)
                        .disabled(blocked)
                }
            }
            if model.destinations.count > 9 {
                Menu("أقسام أخرى") {
                    ForEach(model.destinations.dropFirst(9)) { item in
                        Button(item.label) { model.choose(item.id) }.disabled(blocked)
                    }
                }
            }
            Divider()
            Button("السابق") { bridge.back() }
                .keyboardShortcut("[", modifiers: .command)
                .disabled(!bridge.canGoBack)
            Button("التالي") { bridge.forward() }
                .keyboardShortcut("]", modifiers: .command)
                .disabled(!bridge.canGoForward)
            Divider()
            Button("الحساب والإعدادات في مجال") { model.openAccount() }
                .keyboardShortcut("a", modifiers: [.command, .shift])
                .disabled(blocked)
            Button("فتح الصفحة في المتصفح") { bridge.openInBrowser() }
                .keyboardShortcut("o", modifiers: [.command, .shift])
        }

        CommandGroup(replacing: .help) {
            Button("موقع مجال") { NSWorkspace.shared.open(MacWebController.home) }
        }
    }
}

// MARK: - Settings (⌘,)

struct MacSettings: View {
    @ObservedObject var model: ShellModel
    @ObservedObject var bridge: MacWebController
    @AppStorage(ShellModel.restoreKey) private var restore = true
    @Binding var showsMenuBarStatus: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            VStack(alignment: .leading, spacing: 10) {
                Text("المظهر").font(.system(size: 13, weight: .semibold))
                HStack(spacing: 12) {
                    MacThemeCard(title: "تلقائي", caption: "يتبع النظام", mode: "auto", model: model)
                    MacThemeCard(title: "نهاري", caption: "فاتح دائماً", mode: "light", model: model)
                    MacThemeCard(title: "ليلي", caption: "داكن دائماً", mode: "dark", model: model)
                }
                Text("يُحفظ اختيارك في مجال نفسه، فيطابق التطبيق الموقع.")
                    .font(.system(size: 11)).foregroundStyle(.secondary)
            }
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                Text("عند الفتح").font(.system(size: 13, weight: .semibold))
                Toggle("العودة إلى آخر قسم كنت فيه", isOn: $restore)
                Toggle("إظهار حالتك في شريط القوائم", isOn: $showsMenuBarStatus)
            }
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                Text("حجم صفحات الموقع").font(.system(size: 13, weight: .semibold))
                HStack(spacing: 10) {
                    Button { bridge.zoom(by: -0.1) } label: { Image(systemName: "minus") }
                        .accessibilityLabel("تصغير")
                    Text("\(Int((bridge.pageZoom * 100).rounded()))%")
                        .font(.system(size: 13, weight: .medium).monospacedDigit())
                        .frame(width: 52)
                        .environment(\.layoutDirection, .leftToRight)
                    Button { bridge.zoom(by: 0.1) } label: { Image(systemName: "plus") }
                        .accessibilityLabel("تكبير")
                    Button("الحجم الفعلي") { bridge.resetZoom() }
                    Spacer()
                }
                Text("الشاشات الأصلية تتبع حجم النص في إعدادات النظام.")
                    .font(.system(size: 11)).foregroundStyle(.secondary)
            }
            Divider()
            HStack {
                Text("\(ShellBrand.name) \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")")
                    .font(.system(size: 11).monospacedDigit()).foregroundStyle(.secondary)
                Spacer()
            }
        }
        .padding(24)
        .frame(width: 460)
        .tint(KitTheme.accent)
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, KitConfig.locale(english: false))
        .onChange(of: showsMenuBarStatus) { value in
            UserDefaults.standard.set(value, forKey: MacMenuStatus.key)
        }
    }
}

/// A small picture of the window in each appearance.
struct MacThemeCard: View {
    let title: String
    let caption: String
    let mode: String
    @ObservedObject var model: ShellModel
    @State private var hovering = false

    private var selected: Bool { model.themeChoice == mode }

    private func preview(dark: Bool) -> some View {
        ZStack(alignment: .topLeading) {
            (dark ? ShellBrand.ink : ShellBrand.cream)
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 4) {
                    Circle().fill(dark ? ShellBrand.gold : ShellBrand.goldDeep).frame(width: 7, height: 7)
                    ForEach(0..<3, id: \.self) { i in
                        Capsule().fill((dark ? Color.white : Color.black).opacity(i == 0 ? 0.5 : 0.18)).frame(width: i == 1 ? 18 : 24, height: 3)
                    }
                }
                .padding(7)
                .frame(maxHeight: .infinity, alignment: .top)
                .background((dark ? ShellBrand.inkRaised : Color(kitHex: "#F1ECE0")))
                VStack(alignment: .leading, spacing: 5) {
                    Capsule().fill(dark ? ShellBrand.gold : ShellBrand.goldDeep).frame(width: 30, height: 4)
                    RoundedRectangle(cornerRadius: 3).fill((dark ? Color.white : Color.black).opacity(0.10)).frame(height: 16)
                    RoundedRectangle(cornerRadius: 3).fill((dark ? Color.white : Color.black).opacity(0.07)).frame(height: 10)
                }
                .padding(7)
            }
        }
    }

    var body: some View {
        Button { model.setTheme(mode) } label: {
            VStack(spacing: 7) {
                Group {
                    if mode == "auto" {
                        ZStack {
                            preview(dark: false)
                            preview(dark: true).mask(alignment: .trailing) { GeometryReader { g in Rectangle().frame(width: g.size.width / 2).frame(maxWidth: .infinity, alignment: .trailing) } }
                        }
                    } else {
                        preview(dark: mode == "dark")
                    }
                }
                .environment(\.layoutDirection, .rightToLeft)
                .frame(width: 118, height: 72)
                .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous)
                    .strokeBorder(selected ? KitTheme.accent : Color.primary.opacity(hovering ? 0.3 : 0.14), lineWidth: selected ? 2 : 1))
                .shadow(color: .black.opacity(hovering ? 0.16 : 0.08), radius: hovering ? 8 : 4, y: 2)
                VStack(spacing: 1) {
                    Text(title).font(.system(size: 12, weight: selected ? .semibold : .regular))
                    Text(caption).font(.system(size: 10.5)).foregroundStyle(.secondary)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
        .accessibilityLabel("المظهر: \(title)، \(caption)")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
