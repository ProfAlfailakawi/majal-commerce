#if os(watchOS)
import SwiftUI

// MARK: - The wrist's look: black ground, one accent, the app's own colours for a touch only
//
// Black background always (the watch is dark; Always-On dims it further). Latin digits, right to left in
// Arabic, system type that follows the person's text size. An app passes its brand tokens once, through
// `WatchKitTheme`, and keeps the names of everything else.

struct WatchKitTheme {
    /// The app's colour for what comes next and for small marks.
    var accent: Color
    /// The app's colour for what is happening now.
    var highlight: Color
    /// The card fill on the black ground.
    var card: Color
    var comfortable = Color(red: 0.36, green: 0.78, blue: 0.55)
    var near = Color(red: 0.95, green: 0.72, blue: 0.25)
    var late = Color(red: 0.95, green: 0.38, blue: 0.35)

    static let standard = WatchKitTheme(accent: Color(red: 0.37, green: 0.75, blue: 0.65), highlight: Color(red: 0.89, green: 0.74, blue: 0.46),
                                        card: Color.white.opacity(0.10))

    func color(for tone: WatchTone) -> Color {
        switch tone {
        case .comfortable: return comfortable
        case .near: return near
        case .late: return late
        }
    }

    func color(for heat: WatchHeat) -> Color {
        switch heat {
        case .cool: return accent
        case .warm: return near
        case .hot: return late
        }
    }
}

private struct WatchKitThemeKey: EnvironmentKey {
    static let defaultValue = WatchKitTheme.standard
}

extension EnvironmentValues {
    var watchKitTheme: WatchKitTheme {
        get { self[WatchKitThemeKey.self] }
        set { self[WatchKitThemeKey.self] = newValue }
    }
}

extension WatchKitWords {
    /// Clock digits stay Latin in Arabic, as on the web and the iPhone apps.
    var locale: Locale { arabic ? Locale(identifier: "ar-KW@numbers=latn") : Locale.current }
    var direction: LayoutDirection { arabic ? .rightToLeft : .leftToRight }
}

extension View {
    /// The watch's language for everything under it: Arabic right to left with Latin digits, or English.
    func watchLanguage(arabic: Bool) -> some View {
        environment(\.layoutDirection, arabic ? .rightToLeft : .leftToRight)
            .environment(\.locale, arabic ? Locale(identifier: "ar-KW@numbers=latn") : Locale.current)
    }

    /// A live count («1:24:10») always reads left to right, inside Arabic too.
    func clockDirection() -> some View { environment(\.layoutDirection, .leftToRight) }

    func watchKitTheme(_ theme: WatchKitTheme) -> some View { environment(\.watchKitTheme, theme) }
}
#endif
