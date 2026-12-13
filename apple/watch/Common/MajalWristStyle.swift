import SwiftUI

// MARK: - مجال's identity on the watch
//
// The app's own tokens (DESIGN.md, the night theme: ink #18243a, deep ink #0b1220, brass #c7a55b, light brass #e8c880), the same
// values `MajalPalette` gives the iPhone widgets: brass for a touch of colour on the black ground, ink for the card fill.
// No new colours.

enum MajalWristStyle {
    static let brass = Color(red: 199 / 255, green: 165 / 255, blue: 91 / 255)
    static let lightBrass = Color(red: 232 / 255, green: 200 / 255, blue: 128 / 255)
    static let ink = Color(red: 24 / 255, green: 36 / 255, blue: 58 / 255)
    static let deep = Color(red: 11 / 255, green: 18 / 255, blue: 32 / 255)

    static var field: LinearGradient {
        LinearGradient(colors: [ink, deep], startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    static let launchSymbol = "sparkles"
    static let orderSymbol = "bag"
    static let decideSymbol = "checkmark.seal"
    static let handoverSymbol = "shippingbox"
    static let soldSymbol = "chart.pie"

    static func symbol(for face: MajalFace) -> String {
        switch face {
        case .opensAt, .openNow: return launchSymbol
        case .order(let o): return o == .handedOver ? "checkmark.circle" : orderSymbol
        case .decisions: return decideSymbol
        case .handover: return handoverSymbol
        case .sold: return soldSymbol
        case .clear: return "checkmark.circle"
        case .state(let day): return symbol(for: day)
        }
    }

    static func symbol(for day: WatchDay) -> String {
        switch day {
        case .waiting: return "iphone"
        case .signedOut: return "person.crop.circle.badge.exclamationmark"
        case .stale, .partial: return "clock.arrow.circlepath"
        case .weekend, .empty, .finished: return "checkmark.circle"
        case .focus: return launchSymbol
        }
    }

    static let theme = WatchKitTheme(accent: brass, highlight: lightBrass, card: ink.opacity(0.85))
}

/// The widget kinds, shared by the app (which reloads them) and the widget extension (which draws them).
enum MajalWristKinds {
    static let face = "MajalWatchFace"
    static let stack = "MajalWatchStack"
}
