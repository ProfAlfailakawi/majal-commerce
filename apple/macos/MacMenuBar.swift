import AppKit
import SwiftUI

// MARK: - Menu bar: the account's live status
//
// The same reading the iPhone widget shows (MajalBriefing, built by the native screens from what they loaded): a host's orders
// waiting to be handed over, an administrator's approvals, or the launches open now. It follows every new reading while the app
// runs, polls nothing and needs no network of its own. Counts and a public launch name only: no customer, phone or amount. The
// buttons open sections, never the cart, checkout or payment. Signing out empties it. Turned off in Settings.

@MainActor
final class MacMenuStatus: ObservableObject {
    static let shared = MacMenuStatus()
    static let key = "mac.menuBarStatus"
    @Published private(set) var briefing: MajalBriefing?

    func set(_ b: MajalBriefing?) { if briefing != b { briefing = b } }
}

struct MacMenuBarLabel: View {
    @ObservedObject var status: MacMenuStatus
    var body: some View {
        if let n = MajalQuickOpen.badge(status.briefing) {
            Label("\(n)", systemImage: "storefront").labelStyle(.titleAndIcon).monospacedDigit()
                .accessibilityLabel("مجال: \(n)")
        } else {
            Image(systemName: "storefront").accessibilityLabel("مجال")
        }
    }
}

struct MacMenuBarPanel: View {
    @ObservedObject var status: MacMenuStatus
    @ObservedObject var model: ShellModel
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: MajalQuickOpen.symbol(status.briefing)).foregroundStyle(KitTheme.accent)
                Text(ShellBrand.name).font(.headline)
                Spacer()
                if let at = status.briefing?.updatedAt {
                    Text(at.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(Locale(identifier: "ar_KW@numbers=latn"))))
                        .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                        .help("آخر قراءة")
                }
            }
            if let b = status.briefing, !b.account.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text(b.headline).font(.title3.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                    if !b.detail.isEmpty { Text(b.detail).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
                }
                HStack(spacing: 18) {
                    stat(b.primary, b.primaryLabel)
                    if !b.secondaryLabel.isEmpty { stat(b.secondary, b.secondaryLabel) }
                }
            } else {
                Text("افتح قسمك في نافذة مجال لتظهر حالتك هنا.")
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Divider()
            HStack(spacing: 8) {
                Button { show(MajalQuickOpen.destination(status.briefing)) } label: {
                    Label(MajalQuickOpen.label(status.briefing), systemImage: MajalQuickOpen.symbol(status.briefing))
                }
                .buttonStyle(.borderedProminent).tint(KitTheme.accent)
                if MajalQuickOpen.destination(status.briefing) != MajalQuickOpen.launches {
                    Button { show(MajalQuickOpen.launches) } label: { Label("الإطلاقات", systemImage: "sparkles") }
                }
                Spacer()
                Button { model.refresh() } label: { Image(systemName: "arrow.clockwise") }
                    .help("تحديث")
            }
        }
        .padding(16)
        .frame(width: 320)
        .environment(\.layoutDirection, .rightToLeft)
    }

    private func stat(_ n: Int, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(verbatim: String(n)).font(.title2.weight(.bold).monospacedDigit())
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    /// Brings the one window forward and opens the section there (only one the account has: ShellModel.open waits for sign-in).
    private func show(_ id: String) {
        openWindow(id: "main")
        NSApp.activate(ignoringOtherApps: true)
        model.open(id)
    }
}
