// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
#if canImport(SwiftUI)
import SwiftUI

// Rule 7: one page where the person chooses which cards and which alerts. Generic: the app injects the kinds and the
// words, owns the navigation around it, and themes it (only system colours and semantic styles here, no logo).
// It is not mounted anywhere by the kit. Mount it once per app, never as a second copy of a control the screen already has.

/// Seconds-free time of day, as minutes since midnight, for the quiet-hours pickers.
enum LiveMinuteOfDay {
    static func date(_ minute: Int, calendar: Calendar = .current, reference: Date = Date()) -> Date {
        let m = ((minute % 1440) + 1440) % 1440
        return calendar.date(bySettingHour: m / 60, minute: m % 60, second: 0, of: reference) ?? reference
    }
    static func minute(of date: Date, calendar: Calendar = .current) -> Int {
        let parts = calendar.dateComponents([.hour, .minute], from: date)
        return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
    }
}

/// One kind of card the app can show, as the person sees it in the list.
struct LiveControlKind: Identifiable, Equatable {
    var kind: String
    var title: String
    var detail: String?
    /// An SF Symbol name, optional.
    var symbol: String?
    /// False for a card that never makes a sound: it appears only in the cards list.
    var hasAlert: Bool
    /// False for a card that cannot be switched off but whose sound can (NAHJ's emergency stop): it appears only in the sound list.
    var hasCard: Bool
    var id: String { kind }

    init(kind: String, title: String, detail: String? = nil, symbol: String? = nil, hasAlert: Bool = true, hasCard: Bool = true) {
        self.kind = kind
        self.title = title
        self.detail = detail
        self.symbol = symbol
        self.hasAlert = hasAlert
        self.hasCard = hasCard
    }
}

struct LiveControlStrings: Equatable {
    var title: String
    var cardsHeader: String
    var cardsFooter: String
    var alertsHeader: String
    var alertsFooter: String
    var quietHeader: String
    var quietToggle: String
    var quietFrom: String
    var quietTo: String
    var quietFooter: String
    var fallbackToggle: String
    var fallbackFooter: String

    static let arabic = LiveControlStrings(
        title: "البطاقات والتنبيهات",
        cardsHeader: "البطاقات",
        cardsFooter: "بطاقة تظهر على شاشة القفل عند حدث يهمّك، وتختفي حين ينتهي.",
        alertsHeader: "التنبيهات",
        alertsFooter: "صوت واحد فقط في اللحظة الحاسمة. غير ذلك يتحدّث بصمت.",
        quietHeader: "ساعات الهدوء",
        quietToggle: "تفعيل ساعات الهدوء",
        quietFrom: "من",
        quietTo: "إلى",
        quietFooter: "في هذه الساعات تتحدّث البطاقة بصمت، بلا تنبيه.",
        fallbackToggle: "إشعار عادي عند تعطيل البطاقة",
        fallbackFooter: "إن عطّلت البطاقة يصلك إشعار واحد فقط عند اللحظة الحاسمة.")

    static let english = LiveControlStrings(
        title: "Cards and alerts",
        cardsHeader: "Cards",
        cardsFooter: "A card appears on the Lock Screen for an event that matters to you, and goes when it is over.",
        alertsHeader: "Alerts",
        alertsFooter: "One sound only, at the decisive moment. Everything else updates silently.",
        quietHeader: "Quiet hours",
        quietToggle: "Use quiet hours",
        quietFrom: "From",
        quietTo: "To",
        quietFooter: "In these hours a card updates silently, with no alert.",
        fallbackToggle: "Ordinary notification when cards are off",
        fallbackFooter: "If you turn a card off, you get one ordinary notification at the decisive moment only.")
}

/// The page's state. The app creates one, loads `settings` from `LiveCalmStore`, and saves them in `onChange`.
@MainActor
final class LiveControlCenterModel: ObservableObject {
    @Published var settings: LiveCalmSettings {
        didSet { if settings != oldValue { onChange(settings) } }
    }
    let kinds: [LiveControlKind]
    let english: Bool
    let strings: LiveControlStrings
    private let onChange: (LiveCalmSettings) -> Void

    init(kinds: [LiveControlKind], settings: LiveCalmSettings = LiveCalmSettings(), english: Bool,
         strings: LiveControlStrings? = nil, onChange: @escaping (LiveCalmSettings) -> Void) {
        self.kinds = kinds
        self.settings = settings
        self.english = english
        self.strings = strings ?? (english ? .english : .arabic)
        self.onChange = onChange
    }

    func cardBinding(_ kind: String) -> Binding<Bool> {
        Binding(get: { self.settings.cardAllowed(kind: kind) }, set: { self.settings.setCard(kind, on: $0) })
    }
    func alertBinding(_ kind: String) -> Binding<Bool> {
        Binding(get: { self.settings.alertsAllowed(kind: kind) }, set: { self.settings.setAlerts(kind, on: $0) })
    }
    var quietEnabled: Binding<Bool> {
        Binding(get: { self.settings.quiet.enabled }, set: { self.settings.quiet.enabled = $0 })
    }
    var quietStart: Binding<Date> {
        Binding(get: { LiveMinuteOfDay.date(self.settings.quiet.startMinute) },
                set: { self.settings.quiet.startMinute = LiveMinuteOfDay.minute(of: $0) })
    }
    var quietEnd: Binding<Date> {
        Binding(get: { LiveMinuteOfDay.date(self.settings.quiet.endMinute) },
                set: { self.settings.quiet.endMinute = LiveMinuteOfDay.minute(of: $0) })
    }
    var fallbackEnabled: Binding<Bool> {
        Binding(get: { self.settings.fallback.enabled }, set: { self.settings.fallback.enabled = $0 })
    }
}

struct LiveControlCenterView: View {
    @ObservedObject var model: LiveControlCenterModel

    init(model: LiveControlCenterModel) { self.model = model }

    var body: some View {
        Form {
            Section {
                ForEach(model.kinds.filter(\.hasCard)) { kind in
                    row(kind, isOn: model.cardBinding(kind.kind))
                }
            } header: {
                Text(verbatim: model.strings.cardsHeader)
            } footer: {
                Text(verbatim: model.strings.cardsFooter)
            }

            let alertKinds = model.kinds.filter(\.hasAlert)
            if !alertKinds.isEmpty {
                Section {
                    ForEach(alertKinds) { kind in
                        row(kind, isOn: model.alertBinding(kind.kind))
                    }
                } header: {
                    Text(verbatim: model.strings.alertsHeader)
                } footer: {
                    Text(verbatim: model.strings.alertsFooter)
                }
            }

            Section {
                Toggle(isOn: model.quietEnabled) { Text(verbatim: model.strings.quietToggle) }
                if model.settings.quiet.enabled {
                    DatePicker(selection: model.quietStart, displayedComponents: .hourAndMinute) {
                        Text(verbatim: model.strings.quietFrom)
                    }
                    DatePicker(selection: model.quietEnd, displayedComponents: .hourAndMinute) {
                        Text(verbatim: model.strings.quietTo)
                    }
                }
            } header: {
                Text(verbatim: model.strings.quietHeader)
            } footer: {
                Text(verbatim: model.strings.quietFooter)
            }

            Section {
                Toggle(isOn: model.fallbackEnabled) { Text(verbatim: model.strings.fallbackToggle) }
            } footer: {
                Text(verbatim: model.strings.fallbackFooter)
            }
        }
        .navigationTitle(Text(verbatim: model.strings.title))
        // The direction follows the language of the words, with Latin digits in both (as the cards do).
        .environment(\.layoutDirection, model.english ? .leftToRight : .rightToLeft)
        .environment(\.locale, Locale(identifier: model.english ? "en_US" : "ar_KW@numbers=latn"))
    }

    @ViewBuilder
    private func row(_ kind: LiveControlKind, isOn: Binding<Bool>) -> some View {
        Toggle(isOn: isOn) {
            VStack(alignment: .leading, spacing: 2) {
                if let symbol = kind.symbol {
                    Label { Text(verbatim: kind.title) } icon: { Image(systemName: symbol) }
                } else {
                    Text(verbatim: kind.title)
                }
                if let detail = kind.detail {
                    Text(verbatim: detail).font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
    }
}
#endif
