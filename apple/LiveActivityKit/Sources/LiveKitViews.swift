// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
#if os(iOS) && canImport(WidgetKit)
import SwiftUI
import WidgetKit

// MARK: - Accessibility, Always-On and Dynamic Type helpers for a Live Activity's views

extension View {
    /// Numbers roll to their new value instead of jumping.
    func liveNumeric() -> some View { monospacedDigit().contentTransition(.numericText()) }

    /// A Live Activity is capped at 160 points: text grows up to the first accessibility size, then the layout
    /// (see `DynamicTypeSize.isAccessibilitySize`) drops its secondary lines.
    func liveTypeCap() -> some View { dynamicTypeSize(...DynamicTypeSize.accessibility1) }

    /// The direction follows the language the words were written in, on every region (the Dynamic Island does not
    /// inherit it), with Latin digits in both languages.
    func liveDirection(english: Bool) -> some View {
        environment(\.layoutDirection, english ? .leftToRight : .rightToLeft)
            .environment(\.locale, Locale(identifier: english ? "en_US_POSIX" : "ar_KW@numbers=latn"))
    }

    /// The whole view is one sentence to VoiceOver.
    func liveSpoken(_ sentence: String) -> some View {
        accessibilityElement(children: .ignore).accessibilityLabel(Text(verbatim: sentence))
    }
}

/// Always-On display: quieter colours and no saturated fills.
enum LiveDim {
    static func color(_ color: Color, _ reduced: Bool) -> Color { reduced ? color.opacity(0.65) : color }
    static func background(_ color: Color, _ reduced: Bool) -> Color { reduced ? .black : color }
}

/// Phase 10: passes the system's `widgetRenderingMode` to the kit's cards as `LiveRenderStyle`. Apple documents that mode for widgets;
/// whether a Live Activity ever reports `accented` or `vibrant` is not confirmed, so on a Live Activity this is a harmless no-op
/// (it stays `.fullColor`) unless the system sets it. Put it once around the card.
struct LiveRenderStyleReader<Content: View>: View {
    @Environment(\.widgetRenderingMode) private var mode
    @ViewBuilder var content: () -> Content
    var body: some View {
        content().environment(\.liveRenderStyle, mode == .accented ? .accented : (mode == .vibrant ? .vibrant : .fullColor))
    }
}

/// Chooses the designed small view (Apple Watch Smart Stack, CarPlay) or the Lock Screen view.
struct LiveFamily<Small: View, Full: View>: View {
    @ViewBuilder var small: () -> Small
    @ViewBuilder var full: () -> Full
    var body: some View {
        if #available(iOS 18.0, *) {
            Reader(small: small, full: full)
        } else {
            full()
        }
    }

    @available(iOS 18.0, *)
    private struct Reader: View {
        @Environment(\.activityFamily) private var family
        var small: () -> Small
        var full: () -> Full
        var body: some View {
            if family == .small { small() } else { full() }
        }
    }
}

extension WidgetConfiguration {
    /// Declares the designed small family where the system has it (iOS 18+).
    func liveSmallFamily() -> some WidgetConfiguration {
        if #available(iOS 18.0, *) {
            return supplementalActivityFamilies([.small])
        } else {
            return self
        }
    }
}
#endif
