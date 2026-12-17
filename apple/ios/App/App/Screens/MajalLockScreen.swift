import SwiftUI

/// «شاشة القفل» (خيار واحد). The page is LiveActivityKit's; the picture is the real card with made-up numbers: no name,
/// no amount, no address. It offers only what the signed-in role can receive, and says so in the role's own words.
struct MajalLockScreenPage: View {
    @ObservedObject private var native = MajalNative.shared
    @State private var on = MajalLiveSwitch.isOn
    @State private var hasCard = false

    var body: some View {
        if #available(iOS 16.2, *) {
            let english = ShellLang.english
            LiveScreenPage(
                english: english,
                tint: Color("ShellAccent"),
                summary: summary(english: english),
                privacy: english ? "No person's name, amount or address appears on the card." : "لا يظهر على البطاقة اسم شخص ولا مبلغ ولا عنوان.",
                isOn: Binding(get: { on }, set: { value in
                    on = value
                    MajalLive.shared.setOn(value)
                    hasCard = value && MajalLive.shared.hasCard
                }),
                hideToday: hasCard ? { Task { await MajalLive.shared.hide(key: nil); hasCard = MajalLive.shared.hasCard } } : nil
            ) {
                MajalPatternCard(state: sample, surface: .lockScreen, english: english)
                    .background(MajalPalette.deep, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            }
            .onAppear { on = MajalLiveSwitch.isOn; hasCard = MajalLive.shared.hasCard }
        }
    }

    private func summary(english: Bool) -> String {
        let role = native.role
        if MRole.isAdmin(role) {
            return english ? "Appears when decisions are waiting for you: how many, and for how long."
                           : "تظهر حين تنتظرك قرارات: كم عددها ومنذ متى تنتظر."
        }
        if role == "HOST_OWNER" {
            return english ? "Appears when something waits for your decision, or about your launch's readiness."
                           : "تظهر حين ينتظرك قرار، ولمتابعة جاهزية الإطلاق."
        }
        if role == "HOST_MARKETING" {
            return english ? "Appears before the next opening, with how many are waiting."
                           : "تظهر قبل فتح الإطلاق القادم بعدد المنتظرين."
        }
        if role == "CREATOR" {
            return english ? "Appears for a decision waiting for you, your open launch, a product under review, or your order."
                           : "تظهر لقرار ينتظرك، أو إطلاقك المفتوح، أو منتج قيد المراجعة، أو طلبك."
        }
        return english ? "Appears before a launch you follow opens, and for your order until you receive it."
                       : "تظهر قبل فتح إطلاق تتابعه، ولطلبك حتى تستلمه."
    }

    private var sample: MajalLiveState {
        let role = native.role
        let decides = MRole.isAdmin(role) || role == "HOST_OWNER" || role == "CREATOR"
        let kind = decides ? "decide" : role == "HOST_MARKETING" ? "waitlist" : "order"
        return MajalLiveState(kind: kind, phase: decides ? "queue" : kind == "waitlist" ? "waiting" : "received", title: "",
                              opensAt: kind == "waitlist" ? Date().addingTimeInterval(45 * 60) : nil, sold: 0, cap: 0,
                              count: decides ? 3 : kind == "waitlist" ? 12 : 0, alerts: 0,
                              since: decides ? Date().addingTimeInterval(-2 * 3600) : nil)
    }

    /// Whether this person can get a card at all: signed in, a role the server sends one to, on a device that shows them.
    /// Host staff other than the owner and marketing get none on the iPhone today, so they are offered no switch.
    static func available(signedIn: Bool, demo: Bool, role: String?) -> Bool {
        guard signedIn, !demo, !MRole.isHost(role) || role == "HOST_OWNER" || role == "HOST_MARKETING" else { return false }
        if ProcessInfo.processInfo.isiOSAppOnMac { return false }
        if UIDevice.current.userInterfaceIdiom == .pad { if #available(iOS 17.0, *) { return true } else { return false } }
        if #available(iOS 16.2, *) { return true }
        return false
    }
}
