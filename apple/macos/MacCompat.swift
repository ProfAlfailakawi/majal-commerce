import SwiftUI

// MARK: - iOS-only modifiers the shared screens use
//
// The native screens are written for iPhone and iPad. Where they call something that does not
// exist on macOS, the call resolves to one of these and does nothing: a Mac window has no large
// navigation titles and no software keyboard.

struct NavigationBarItem {
    enum TitleDisplayMode { case automatic, inline, large }
}

enum MacKeyboardType { case `default`, numberPad, decimalPad, phonePad, emailAddress, URL, asciiCapable }

extension View {
    func navigationBarTitleDisplayMode(_ mode: NavigationBarItem.TitleDisplayMode) -> some View { self }
    func keyboardType(_ type: MacKeyboardType) -> some View { self }
}
