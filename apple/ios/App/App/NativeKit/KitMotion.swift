import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

// MARK: - Motion: calm, and silent about it when the person asked for less

enum KitMotion {
    static let spring = Animation.spring(response: 0.42, dampingFraction: 0.86)
    static let quick = Animation.easeOut(duration: 0.18)
    static let appear = Animation.easeOut(duration: 0.28)

    /// `nil` when Reduce Motion is on (SwiftUI then applies the change at once).
    static func animation(_ base: Animation, reduce: Bool) -> Animation? { reduce ? nil : base }
}

/// Fades and lifts a block in the first time it appears. With Reduce Motion: no movement at all.
struct KitReveal: ViewModifier {
    var delay: Double = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false
    func body(content: Content) -> some View {
        content
            .opacity(shown || reduceMotion ? 1 : 0)
            .offset(y: shown || reduceMotion ? 0 : 8)
            .onAppear {
                guard !shown else { return }
                withAnimation(KitMotion.appear.delay(delay)) { shown = true }
            }
    }
}

/// A soft press: the control sinks a little under the finger (none with Reduce Motion).
struct KitPress: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.92 : 1)
            .animation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

/// A calm entrance for a whole screen when it takes the place of another: a soft fade and a short lift, never a slide.
/// It plays when the screen is first put on screen (a destination chosen in the sidebar, a tab's first visit), never when
/// a pushed screen is popped back to it, and not at all with Reduce Motion.
struct KitPageEnter: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false
    func body(content: Content) -> some View {
        content
            .opacity(shown || reduceMotion ? 1 : 0)
            .offset(y: shown || reduceMotion ? 0 : 6)
            .onAppear {
                guard !shown else { return }
                withAnimation(KitMotion.appear) { shown = true }
            }
    }
}

extension View {
    func kitReveal(delay: Double = 0) -> some View { modifier(KitReveal(delay: delay)) }
    func kitPageEnter() -> some View { modifier(KitPageEnter()) }
}

// MARK: - Haptics: one vocabulary. No sound anywhere.

enum KitHaptics {
    static func select() {
        #if canImport(UIKit) && !os(macOS)
        UISelectionFeedbackGenerator().selectionChanged()
        #endif
    }
    static func tap() {
        #if canImport(UIKit) && !os(macOS)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        #endif
    }
    static func success() {
        #if canImport(UIKit) && !os(macOS)
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        #endif
    }
    static func warning() {
        #if canImport(UIKit) && !os(macOS)
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
        #endif
    }
    static func error() {
        #if canImport(UIKit) && !os(macOS)
        UINotificationFeedbackGenerator().notificationOccurred(.error)
        #endif
    }
}
