import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

// MARK: - Theme: colours, type, radii, spacing, shadows — taken from the app's own identity

extension Color {
    /// "#RRGGBB" (or "RRGGBB").
    init(kitHex hex: String) {
        let (r, g, b) = KitColor.components(hex)
        self.init(.sRGB, red: r, green: g, blue: b, opacity: 1)
    }

    /// Follows light/dark without an asset catalog.
    static func kitDynamic(light: String, dark: String) -> Color {
        #if canImport(UIKit)
        return Color(UIColor { trait in
            let (r, g, b) = KitColor.components(trait.userInterfaceStyle == .dark ? dark : light)
            return UIColor(red: r, green: g, blue: b, alpha: 1)
        })
        #else
        return Color(NSColor(name: nil) { appearance in
            let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            let (r, g, b) = KitColor.components(isDark ? dark : light)
            return NSColor(srgbRed: r, green: g, blue: b, alpha: 1)
        })
        #endif
    }
}

enum KitColor {
    static func components(_ hex: String) -> (Double, Double, Double) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return (0, 0, 0) }
        return (Double((v >> 16) & 0xFF) / 255, Double((v >> 8) & 0xFF) / 255, Double(v & 0xFF) / 255)
    }
}

/// The person's choice: follow the device, or fixed light / dark.
enum KitThemeMode: String, CaseIterable, Identifiable {
    case auto, light, dark
    var id: String { rawValue }
    var title: String { self == .auto ? "تلقائي" : self == .light ? "نهاري" : "ليلي" }
    var colorScheme: ColorScheme? { self == .light ? .light : self == .dark ? .dark : nil }
    static func from(_ raw: String?) -> KitThemeMode { KitThemeMode(rawValue: raw ?? "") ?? .auto }
}

/// Neutral and status colours an app may replace to keep its own identity ("#RRGGBB" light/dark pairs).
/// nil fields keep the kit's defaults. Set once at launch: `KitTheme.palette = KitPalette(...)`.
struct KitPalette {
    var surface: (String, String)? = nil
    var surfaceRaised: (String, String)? = nil
    var separator: (String, String)? = nil
    var textPrimary: (String, String)? = nil
    var textSecondary: (String, String)? = nil
    var success: (String, String)? = nil
    var warning: (String, String)? = nil
    var danger: (String, String)? = nil
    var info: (String, String)? = nil
}

enum KitTheme {
    nonisolated(unsafe) static var palette = KitPalette()
    private static func pick(_ o: (String, String)?, _ l: String, _ d: String) -> Color {
        let v = o ?? (l, d)
        return .kitDynamic(light: v.0, dark: v.1)
    }
    // Brand
    static var accent: Color { .kitDynamic(light: KitConfig.current.accentLight, dark: KitConfig.current.accentDark) }
    static var accentSoft: Color { accent.opacity(0.12) }
    /// The brand colour itself in both appearances: for fills that carry white text.
    static var brand: Color { Color(kitHex: KitConfig.current.accentLight) }
    // Surfaces
    static var background: Color { .kitDynamic(light: KitConfig.current.backgroundLight, dark: KitConfig.current.backgroundDark) }
    static var surface: Color { pick(palette.surface, "#FFFFFF", "#1E201D") }
    static var surfaceRaised: Color { pick(palette.surfaceRaised, "#F7F8F5", "#262925") }
    static var separator: Color { pick(palette.separator, "#E1E4DD", "#33362F") }
    // Text
    static var textPrimary: Color { pick(palette.textPrimary, "#171C1A", "#ECEFE9") }
    static var textSecondary: Color { pick(palette.textSecondary, "#5B635E", "#A3ABA5") }
    // Meaning (never decorative)
    static var success: Color { pick(palette.success, "#2E7D5B", "#58B88C") }
    static var warning: Color { pick(palette.warning, "#A66A00", "#E0A53C") }
    static var danger: Color { pick(palette.danger, "#B3261E", "#F0867F") }
    static var info: Color { pick(palette.info, "#2F5F8A", "#7FB0DD") }

    // Metrics
    enum Space { static let xs: CGFloat = 4, s: CGFloat = 8, m: CGFloat = 12, l: CGFloat = 16, xl: CGFloat = 24 }
    enum Radius { static let s: CGFloat = 8, m: CGFloat = 14, l: CGFloat = 20 }

    // Type: system fonts only, so Dynamic Type and Arabic shaping come for free.
    static func title() -> Font { .system(.title2, design: .rounded).weight(.bold) }
    static func headline() -> Font { .system(.headline, design: .rounded) }
    static func number(_ style: Font.TextStyle = .title2) -> Font { .system(style, design: .rounded).weight(.bold).monospacedDigit() }
}

/// The same card everywhere: surface, a hairline that catches light along its top edge, and a two-layer shadow for depth.
struct KitCard: ViewModifier {
    var padding: CGFloat = KitTheme.Space.l
    @Environment(\.colorScheme) private var scheme
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous)
        content
            .padding(padding)
            .background(
                shape.fill(LinearGradient(colors: [KitTheme.surface, KitTheme.surface.opacity(scheme == .dark ? 0.94 : 0.97)], startPoint: .top, endPoint: .bottom))
            )
            .overlay(shape.strokeBorder(
                LinearGradient(colors: [KitTheme.accent.opacity(scheme == .dark ? 0.30 : 0.18), KitTheme.separator.opacity(0.7)], startPoint: .top, endPoint: .bottom),
                lineWidth: 0.6))
            .shadow(color: .black.opacity(scheme == .dark ? 0.35 : 0.05), radius: 12, y: 6)
            .shadow(color: .black.opacity(scheme == .dark ? 0.25 : 0.04), radius: 2, y: 1)
    }
}

extension View {
    func kitCard(padding: CGFloat = KitTheme.Space.l) -> some View { modifier(KitCard(padding: padding)) }
    /// The screen's own backdrop, edge to edge: the app's background with a soft wash of its brand colour from the top.
    func kitBackdrop() -> some View { background(KitBackdrop().ignoresSafeArea()) }
}

struct KitBackdrop: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        ZStack(alignment: .top) {
            KitTheme.background
            RadialGradient(colors: [KitTheme.accent.opacity(scheme == .dark ? 0.16 : 0.10), .clear], center: .top, startRadius: 0, endRadius: 420)
                .frame(height: 460)
                .allowsHitTesting(false)
        }
    }
}

/// A small coloured label: status, tone, count.
struct KitChip: View {
    let text: String
    var tint: Color = KitTheme.accent
    var filled = false
    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 9).padding(.vertical, 3)
            .foregroundStyle(filled ? Color.white : tint)
            .background(Capsule().fill(filled ? tint : tint.opacity(0.14)))
            .lineLimit(2)
            .fixedSize(horizontal: false, vertical: true)
    }
}
