import SwiftUI
#if canImport(WidgetKit)
import WidgetKit
#endif

// MARK: - The widgets' signature: a violet showroom window. A launch is a curtain drawing open.

struct MajalInk: Equatable {
    var light: Bool
    /// The system took the colours away (tinted, clear, StandBy at night).
    var plain = false
    var ground: Color { light ? Color(red: 0.957, green: 0.937, blue: 0.976) : Color(red: 0.106, green: 0.078, blue: 0.145) }
    var groundDeep: Color { light ? Color(red: 0.906, green: 0.871, blue: 0.945) : Color(red: 0.063, green: 0.047, blue: 0.090) }
    var ink: Color { plain ? .primary : light ? Color(red: 0.145, green: 0.098, blue: 0.220) : Color(red: 0.960, green: 0.940, blue: 0.985) }
    var quiet: Color { ink.opacity(0.72) }
    var accent: Color { plain ? .primary : light ? Color(red: 0.416, green: 0.275, blue: 0.608) : Color(red: 0.737, green: 0.616, blue: 0.902) }
    var velvet: Color { plain ? Color.primary.opacity(0.45) : light ? Color(red: 0.416, green: 0.275, blue: 0.608) : Color(red: 0.373, green: 0.247, blue: 0.549) }
    var velvetShade: Color { plain ? Color.primary.opacity(0.22) : light ? Color(red: 0.290, green: 0.180, blue: 0.447) : Color(red: 0.239, green: 0.149, blue: 0.376) }
    var glow: Color { plain ? Color.primary.opacity(0.14) : light ? Color(red: 1.0, green: 0.933, blue: 0.761) : Color(red: 0.984, green: 0.855, blue: 0.573) }
}

/// One drape, gathered at its outer side. `drawn` is how much of the window it still covers (1 meets the middle).
private struct MajalDrape: Shape {
    var drawn: CGFloat
    var trailingSide: Bool
    var animatableData: CGFloat { get { drawn } set { drawn = newValue } }
    func path(in r: CGRect) -> Path {
        let half = r.width / 2
        let top = max(half * 0.34, half * min(1, 0.55 + 0.45 * drawn))
        let waist = max(half * 0.16, half * drawn * drawn)
        let hem = max(half * 0.26, half * min(1, 0.2 + 0.8 * drawn))
        var p = Path()
        p.move(to: CGPoint(x: 0, y: 0))
        p.addLine(to: CGPoint(x: top, y: 0))
        p.addQuadCurve(to: CGPoint(x: waist, y: r.height * 0.62), control: CGPoint(x: top, y: r.height * 0.42))
        p.addQuadCurve(to: CGPoint(x: hem, y: r.height), control: CGPoint(x: waist, y: r.height * 0.84))
        // A scalloped hem.
        let step = hem / 3
        for i in (0..<3).reversed() {
            p.addQuadCurve(to: CGPoint(x: step * CGFloat(i), y: r.height), control: CGPoint(x: step * (CGFloat(i) + 0.5), y: r.height - min(6, r.height * 0.09)))
        }
        p.closeSubpath()
        return trailingSide ? p.applying(CGAffineTransform(a: -1, b: 0, c: 0, d: 1, tx: r.width, ty: 0)) : p
    }
}

private struct MajalValance: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: .zero)
        p.addLine(to: CGPoint(x: r.width, y: 0))
        p.addLine(to: CGPoint(x: r.width, y: r.height * 0.55))
        let step = r.width / 5
        for i in (0..<5).reversed() {
            p.addQuadCurve(to: CGPoint(x: step * CGFloat(i), y: r.height * 0.55), control: CGPoint(x: step * (CGFloat(i) + 0.5), y: r.height * 1.25))
        }
        p.closeSubpath()
        return p
    }
}

/// The window. Meaning never rests on it alone: the words beside it say the same.
struct MajalWindow: View {
    let openness: Double
    let ink: MajalInk
    var body: some View {
        GeometryReader { geo in
            let drawn = CGFloat(1 - min(max(openness, 0), 1) * 0.84)
            ZStack(alignment: .top) {
                Rectangle().fill(ink.velvetShade.opacity(ink.plain ? 0.3 : 0.16))
                if openness > 0 {
                    Ellipse().fill(RadialGradient(colors: [ink.glow, ink.glow.opacity(0)], center: .center, startRadius: 1, endRadius: geo.size.width * 0.5))
                        .frame(width: geo.size.width, height: geo.size.height * 0.9).offset(y: geo.size.height * 0.2)
                    // The stage the launch stands on.
                    Capsule().fill(ink.accent.opacity(0.55)).frame(width: geo.size.width * 0.42, height: 3).offset(y: geo.size.height * 0.82)
                }
                ForEach([false, true], id: \.self) { side in
                    MajalDrape(drawn: drawn, trailingSide: side)
                        .fill(LinearGradient(colors: [ink.velvet, ink.velvetShade, ink.velvet, ink.velvetShade], startPoint: .leading, endPoint: .trailing))
                }
                MajalValance().fill(ink.velvetShade).frame(height: max(6, geo.size.height * 0.16))
            }
        }
        .environment(\.layoutDirection, .leftToRight)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .widgetAccentableIfPossible()
        .accessibilityHidden(true)
    }
}

extension View {
    @ViewBuilder func widgetAccentableIfPossible() -> some View {
        #if canImport(WidgetKit)
        if #available(iOS 16.0, macOS 13.0, *) { widgetAccentable() } else { self }
        #else
        self
        #endif
    }
}
