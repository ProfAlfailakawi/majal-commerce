// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
#if canImport(SwiftUI) && os(iOS)
import SwiftUI
import UIKit
#if canImport(ActivityKit)
import ActivityKit
#endif

// The «شاشة القفل» page: one look in every app. A picture of the card first, then one main switch, then only what applies.
// The app injects its colour, its words about the card, the picture of its card and, when it has more than one choice to
// offer, the `LiveControlCenterModel`. The page never shows a switch that would do nothing.

/// The words that are the same in every app.
struct LiveScreenStrings: Equatable {
    var title, master, on, off, systemOff, systemOffDetail, openSettings, kinds, sounds, sound, quiet, quietNote, from, to,
        hideToday, hidden, preview, deviceSound, deviceSoundNote, deviceQuietNote: String

    static let arabic = LiveScreenStrings(
        title: "شاشة القفل", master: "إظهار على شاشة القفل", on: "مفعّلة", off: "متوقفة",
        systemOff: "الأنشطة المباشرة مغلقة", systemOffDetail: "فعّلها من إعدادات الآيفون لهذا التطبيق حتى تظهر البطاقة.",
        openSettings: "فتح الإعدادات", kinds: "ما الذي يظهر", sounds: "التنبيه", sound: "صوت عند اللحظة الحاسمة",
        quiet: "ساعات الهدوء", quietNote: "تتحدّث البطاقة بصمت", from: "من", to: "إلى",
        hideToday: "إخفاء بطاقة اليوم فقط", hidden: "أُخفيت لليوم", preview: "مثال",
        deviceSound: "صوت التنبيهات", deviceSoundNote: "يشمل إشعارات هذا الجهاز", deviceQuietNote: "تصل التنبيهات بصمت")

    static let english = LiveScreenStrings(
        title: "Lock Screen", master: "Show on the Lock Screen", on: "On", off: "Off",
        systemOff: "Live Activities are turned off", systemOffDetail: "Turn them on for this app in iPhone Settings to see the card.",
        openSettings: "Open Settings", kinds: "What appears", sounds: "Alert", sound: "Sound at the decisive moment",
        quiet: "Quiet hours", quietNote: "The card updates silently", from: "From", to: "To",
        hideToday: "Hide today's card only", hidden: "Hidden for today", preview: "Example",
        deviceSound: "Alert sound", deviceSoundNote: "Includes this device's notifications", deviceQuietNote: "Alerts arrive silently")
}

struct LiveScreenPage<Preview: View>: View {
    private let english: Bool
    private let tint: Color
    /// One line under the picture: what appears, and when.
    private let summary: String
    /// What the card never shows.
    private let privacy: String?
    private let master: Binding<Bool>
    private let model: LiveControlCenterModel?
    /// Non-nil only while a card is up.
    private let hideToday: (() -> Void)?
    private let preview: Preview
    /// The kind whose sound switch also rules the ordinary notifications (nil: the sound is the card's alone).
    private let notificationSound: String?
    private var words: LiveScreenStrings { english ? .english : .arabic }

    @State private var systemAllows = true
    @State private var hiddenNow = false
    @Environment(\.scenePhase) private var phase
    @Environment(\.colorScheme) private var scheme

    /// An app with one choice: the main switch is the app's own stored flag.
    init(english: Bool, tint: Color, summary: String, privacy: String? = nil, isOn: Binding<Bool>,
         hideToday: (() -> Void)? = nil, @ViewBuilder preview: () -> Preview) {
        self.english = english
        self.tint = tint
        self.summary = summary
        self.privacy = privacy
        self.master = isOn
        self.model = nil
        self.hideToday = hideToday
        self.preview = preview()
        self.notificationSound = nil
    }

    fileprivate init(english: Bool, tint: Color, summary: String, privacy: String?, master: Binding<Bool>,
                     model: LiveControlCenterModel, notificationSound: String?, hideToday: (() -> Void)?, preview: Preview) {
        self.english = english
        self.tint = tint
        self.summary = summary
        self.privacy = privacy
        self.master = master
        self.model = model
        self.hideToday = hideToday
        self.preview = preview
        self.notificationSound = notificationSound
    }

    var body: some View {
        Group {
            if let model {
                Observed(model: model) { content }
            } else {
                content
            }
        }
        .navigationTitle(Text(verbatim: words.title))
        .navigationBarTitleDisplayMode(.inline)
        .environment(\.layoutDirection, english ? .leftToRight : .rightToLeft)
        .environment(\.locale, Locale(identifier: english ? "en_US" : "ar_KW@numbers=latn"))
        .onAppear(perform: readSystem)
        .onChange(of: phase) { _ in readSystem() }
    }

    private var isOn: Bool { master.wrappedValue }

    private var content: some View {
        ScrollView {
            VStack(spacing: 16) {
                stage
                if !systemAllows { systemCard }
                card {
                    Toggle(isOn: master.animation(.easeInOut(duration: 0.2))) {
                        row(symbol: "lock.iphone", title: words.master, detail: nil)
                    }
                }
                if isOn, let model { choices(model) }
                // Sound and quiet hours that also rule ordinary notifications stay, whatever the cards are.
                if let model, isOn || notificationSound != nil { sounds(model) }
                if isOn, systemAllows, let hideToday {
                    Button {
                        hideToday()
                        withAnimation { hiddenNow = true }
                    } label: {
                        Label { Text(verbatim: hiddenNow ? words.hidden : words.hideToday) } icon: {
                            Image(systemName: hiddenNow ? "checkmark" : "eye.slash")
                        }
                        .font(.body.weight(.medium))
                        .frame(maxWidth: .infinity, minHeight: 24)
                        .padding(14)
                        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.primary)
                    .disabled(hiddenNow)
                }
                if let privacy {
                    Label { Text(verbatim: privacy) } icon: { Image(systemName: "lock.fill") }
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 8)
                }
            }
            .tint(tint)
            .padding(16)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .background(Color(uiColor: .systemGroupedBackground).ignoresSafeArea())
    }

    /// A small Lock Screen with the app's card on it. It dims and loses the card's colour when nothing will appear.
    private var stage: some View {
        let live = isOn && systemAllows
        return VStack(spacing: 14) {
            HStack(spacing: 6) {
                Circle().fill(live ? Color.green : Color.white.opacity(0.5)).frame(width: 7, height: 7)
                Text(verbatim: live ? words.on : words.off).font(.footnote.weight(.semibold))
                Spacer()
                Text(verbatim: words.preview).font(.caption).opacity(0.7)
            }
            .foregroundStyle(.white)
            preview
                .frame(maxWidth: .infinity)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .environment(\.colorScheme, .dark)
                .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
                .saturation(live ? 1 : 0)
                .opacity(live ? 1 : 0.4)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            Text(verbatim: summary)
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.9))
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(16)
        .background {
            ZStack {
                tint
                // The dark appearance's accents are light: more black keeps the stage calm and the white words clear.
                LinearGradient(colors: scheme == .dark ? [.black.opacity(0.5), .black.opacity(0.82)] : [.black.opacity(0.25), .black.opacity(0.7)],
                               startPoint: .top, endPoint: .bottom)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
        .animation(.easeInOut(duration: 0.25), value: live)
    }

    private var systemCard: some View {
        card {
            VStack(alignment: .leading, spacing: 10) {
                row(symbol: "exclamationmark.triangle.fill", title: words.systemOff, detail: words.systemOffDetail, color: .orange)
                Button {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                } label: {
                    Text(verbatim: words.openSettings).font(.body.weight(.semibold)).frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
            }
        }
    }

    @ViewBuilder
    private func choices(_ model: LiveControlCenterModel) -> some View {
        let cards = model.kinds.filter(\.hasCard)
        // With one kind the main switch already says it.
        if cards.count > 1 {
            section(words.kinds) {
                ForEach(Array(cards.enumerated()), id: \.element.id) { index, kind in
                    if index > 0 { Divider() }
                    Toggle(isOn: model.cardBinding(kind.kind)) {
                        row(symbol: kind.symbol ?? "rectangle", title: kind.title, detail: kind.detail)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func sounds(_ model: LiveControlCenterModel) -> some View {
        let audible = model.settings.soundRows(alerting: model.kinds.filter(\.hasAlert).map(\.kind),
                                               cardless: Set(model.kinds.filter { !$0.hasCard }.map(\.kind)),
                                               notificationKind: notificationSound)
        if !audible.isEmpty {
            section(words.sounds) {
                ForEach(Array(audible.enumerated()), id: \.element) { index, id in
                    if index > 0 { Divider() }
                    let kind = model.kinds.first { $0.kind == id }
                    Toggle(isOn: model.alertBinding(id)) {
                        if id == notificationSound {
                            row(symbol: "bell.fill", title: words.deviceSound, detail: words.deviceSoundNote)
                        } else {
                            row(symbol: "bell.fill", title: audible.count > 1 || kind?.hasCard == false ? kind?.title ?? words.sound : words.sound, detail: nil)
                        }
                    }
                }
                Divider()
                Toggle(isOn: model.quietEnabled.animation()) {
                    row(symbol: "moon.fill", title: words.quiet, detail: notificationSound == nil ? words.quietNote : words.deviceQuietNote)
                }
                if model.settings.quiet.enabled {
                    DatePicker(selection: model.quietStart, displayedComponents: .hourAndMinute) { Text(verbatim: words.from) }
                    DatePicker(selection: model.quietEnd, displayedComponents: .hourAndMinute) { Text(verbatim: words.to) }
                }
            }
        }
    }

    private func section<C: View>(_ title: String, @ViewBuilder content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(verbatim: title).font(.footnote.weight(.semibold)).foregroundStyle(.secondary).padding(.horizontal, 6)
                .accessibilityAddTraits(.isHeader)
            card(content)
        }
    }

    private func card<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 12, content: content)
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    private func row(symbol: String, title: String, detail: String?, color: Color? = nil) -> some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 32, height: 32)
                .background(color ?? tint, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: title)
                if let detail { Text(verbatim: detail).font(.footnote).foregroundStyle(.secondary) }
            }
        }
    }

    private func readSystem() {
        #if canImport(ActivityKit)
        if #available(iOS 16.1, *) { systemAllows = ActivityAuthorizationInfo().areActivitiesEnabled }
        #endif
    }

    private struct Observed<C: View>: View {
        @ObservedObject var model: LiveControlCenterModel
        @ViewBuilder var content: () -> C
        var body: some View { content() }
    }
}

extension LiveScreenPage {
    /// An app with several kinds, sounds or quiet hours: the main switch is `LiveCalmSettings.allOff`.
    /// `notificationSound`: the kind whose sound switch (and the quiet hours) also silence the app's ordinary notifications.
    @MainActor
    init(tint: Color, summary: String, privacy: String? = nil, model: LiveControlCenterModel, notificationSound: String? = nil,
         hideToday: (() -> Void)? = nil, @ViewBuilder preview: () -> Preview) {
        self.init(english: model.english, tint: tint, summary: summary, privacy: privacy,
                  master: Binding(get: { !model.settings.allOff }, set: { model.settings.allOff = !$0 }),
                  model: model, notificationSound: notificationSound, hideToday: hideToday, preview: preview())
    }
}
#endif
