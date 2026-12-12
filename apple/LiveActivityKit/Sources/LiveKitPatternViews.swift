// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
#if canImport(SwiftUI)
import SwiftUI

// Phase 3: the views of the shared patterns. They compile on iOS 16 and macOS 13 (no ActivityKit, no WidgetKit), so the
// gallery can render them on the Mac. An app puts them inside its own ActivityConfiguration regions; nothing here is in an
// app target yet.
//
// Rules the views keep:
// - ONE hero per card (`LivePatternSummary.hero`); everything else is smaller.
// - The compact island is an icon and one value, no words.
// - Colours come from the app's `LiveTheme` or from system semantic colours. No image, no logo: the symbol is an SF Symbol
//   name the app passes in.
// - Latin digits, the layout direction follows the language, text grows to the first accessibility size and then the
//   secondary lines go (a Live Activity is 160 points tall at most).
// - No continuous motion: the shapes are still; only the numbers roll (`contentTransition`).
// - No action, link or text of ours reaches a payment: the accessory slot is whatever the app puts in it.

// MARK: - Theme: the app's identity

/// What an app injects so its cards look like it: accent colour, symbol and progress shape.
struct LiveTheme: Equatable, Sendable {
    var accent: Color
    /// An SF Symbol name (a system symbol: never the app's logo).
    var symbol: String
    var progress: LiveProgressStyle
    var warm: Color
    var hot: Color
    var done: Color
    /// A season's touch (Phase 10): one small symbol and a tint. nil is the default; set it with `LiveTheme.seasoned(_:)`.
    var season: LiveSeasonVisual?

    init(accent: Color = .accentColor, symbol: String = "circle.fill", progress: LiveProgressStyle = .drainGauge,
         warm: Color = .orange, hot: Color = .red, done: Color = .green, season: LiveSeasonVisual? = nil) {
        self.accent = accent
        self.symbol = symbol
        self.progress = progress
        self.warm = warm
        self.hot = hot
        self.done = done
        self.season = season
    }

    static let neutral = LiveTheme()

    func color(_ tone: LiveTone) -> Color {
        switch tone {
        case .calm: return accent
        case .attention: return warm
        case .urgent: return hot
        case .done: return done
        case .muted: return .gray
        }
    }
}

/// Where a card is drawn. The same summary is drawn on each.
enum LiveSurface: String, CaseIterable, Sendable {
    /// The Lock Screen banner.
    case lockScreen
    /// The Dynamic Island, long press.
    case expanded
    /// The Dynamic Island, two sides of the camera: an icon and one value.
    case compact
    /// The Dynamic Island when two activities share it: one thing.
    case minimal
    /// The Lock Screen dimmed (Always-On display).
    case alwaysOn
    /// The small family (Apple Watch Smart Stack, CarPlay).
    case small
    /// The phone on a stand, read from far away.
    case stand

    /// The size the gallery draws it at, in points. `lockScreen` and `expanded` stay inside the system's 160 point cap.
    var designSize: CGSize {
        switch self {
        case .lockScreen: return CGSize(width: 360, height: 120)
        case .expanded: return CGSize(width: 360, height: 128)
        case .compact: return CGSize(width: 190, height: 37)
        case .minimal: return CGSize(width: 37, height: 37)
        case .alwaysOn: return CGSize(width: 360, height: 120)
        case .small: return CGSize(width: 180, height: 92)
        case .stand: return CGSize(width: 640, height: 360)
        }
    }

    /// The island, the Always-On display and the watch are dark whatever the phone's appearance.
    var forcesDark: Bool {
        switch self {
        case .expanded, .compact, .minimal, .alwaysOn, .small: return true
        case .lockScreen, .stand: return false
        }
    }
}

// MARK: - Compact and minimal island: separate regions, because ActivityKit supplies them separately

/// The compact island's leading region: the app's symbol. No words.
struct LiveCompactLeading: View {
    let summary: LivePatternSummary
    let theme: LiveTheme
    @Environment(\.liveRenderStyle) private var style
    var body: some View {
        // Tinted and clear: one colour for everything, so an alert is told by its glyph (the cue) and not by colour.
        Image(systemName: style.isFullColor ? theme.symbol : (summary.tone.cueSymbol ?? theme.symbol))
            .font(.system(size: 15, weight: .semibold)).foregroundStyle(style.color(theme.color(summary.tone)))
    }
}

/// The compact island's trailing region: one value (or one glyph for done and overdue). No words.
struct LiveCompactTrailing: View {
    let summary: LivePatternSummary
    let theme: LiveTheme
    @Environment(\.liveRenderStyle) private var style
    var body: some View {
        if let glyph = summary.compactGlyph {
            Image(systemName: glyph).font(.system(size: 16, weight: .bold)).foregroundStyle(style.color(theme.color(summary.tone)))
        } else {
            Text(verbatim: summary.compactValue)
                .font(.system(size: 16, weight: .semibold, design: .rounded)).foregroundStyle(style.color(theme.color(summary.tone)))
                .lineLimit(1).minimumScaleFactor(0.6).monospacedDigit()
        }
    }
}

/// The minimal island (two activities share it): one thing.
struct LiveMinimal: View {
    let summary: LivePatternSummary
    let theme: LiveTheme
    @Environment(\.liveRenderStyle) private var style
    var body: some View {
        Image(systemName: summary.compactGlyph ?? (style.isFullColor ? nil : summary.tone.cueSymbol) ?? theme.symbol)
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(style.color(theme.color(summary.tone)))
    }
}

// MARK: - The one renderer

/// Draws a `LivePatternSummary` for a surface. It has no frame, background or forced environment of its own: it takes the width the
/// system gives the region, follows the layout direction and colour scheme of its environment (the app or the gallery sets them),
/// and caps text at the first accessibility size. For the island's compact and minimal regions use `LiveCompactLeading`,
/// `LiveCompactTrailing` and `LiveMinimal`; `.compact` and `.minimal` here only compose them for previews.
/// `accessory` is the action slot, shown on the Lock Screen, expanded island and stand only.
struct LivePatternView<Accessory: View>: View {
    let summary: LivePatternSummary
    let theme: LiveTheme
    let surface: LiveSurface
    let english: Bool
    let accessory: Accessory

    init(summary: LivePatternSummary, theme: LiveTheme, surface: LiveSurface, english: Bool,
         @ViewBuilder accessory: () -> Accessory) {
        self.summary = summary
        self.theme = theme
        self.surface = surface
        self.english = english
        self.accessory = accessory()
    }

    var body: some View {
        LivePatternBody(summary: summary, theme: theme, surface: surface, accessory: accessory)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            // One sentence, not a pile of shapes and numbers.
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: summary.spoken(english: english)))
    }
}

/// The drawing. Separate from `LivePatternView` so the Dynamic Type cap applies before `@ScaledMetric` reads the size.
struct LivePatternBody<Accessory: View>: View {
    let summary: LivePatternSummary
    let theme: LiveTheme
    let surface: LiveSurface
    let accessory: Accessory

    @Environment(\.colorScheme) private var scheme
    @Environment(\.layoutDirection) private var direction
    @Environment(\.liveRenderStyle) private var style
    @Environment(\.liveCelebrationPhase) private var celebration
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Grows with the person's text size (up to the cap above); every font and fixed size is multiplied by it.
    @ScaledMetric(relativeTo: .body) private var unit: CGFloat = 1

    private var dimmed: Bool { surface == .alwaysOn }
    private var rtl: Bool { direction == .rightToLeft }
    private var onDark: Bool { dimmed || surface.forcesDark || scheme == .dark }
    private var tint: Color { dim(styled(theme.color(summary.tone))) }
    private func dim(_ c: Color) -> Color { dimmed ? c.opacity(0.65) : c }
    /// Tinted and clear looks (Phase 10, best effort): the system draws everything in one colour, so ours becomes the plain text colour
    /// (legible on a light or a dark background whatever the system does) and the tone is carried by the state word, the glyph and the
    /// shape, never by colour alone. Full colour is untouched.
    private func styled(_ c: Color, level: Double = 1) -> Color { style.color(c, level: level) }
    /// The season's colour for this surface and appearance, or the tint when none or when the system recolours everything.
    private var seasonColor: Color? {
        guard let season = theme.season, style.isFullColor else { return nil }
        return dim(onDark ? season.dark.color : season.light.color)
    }
    private var primary: Color { dimmed ? Color.white.opacity(0.75) : (surface.forcesDark ? .white : .primary) }
    private var secondary: Color { dimmed ? Color.white.opacity(0.5) : (surface.forcesDark ? Color(white: 0.7) : .secondary) }
    private var track: Color { secondary.opacity(0.3) }
    private var s: CGFloat { min(unit, 1.6) }

    var body: some View {
        switch surface {
        case .compact:
            HStack(spacing: 0) {
                LiveCompactLeading(summary: summary, theme: theme)
                Spacer(minLength: 70)   // the camera sits between the two regions
                LiveCompactTrailing(summary: summary, theme: theme)
            }
            .padding(.horizontal, 14)
        case .minimal: LiveMinimal(summary: summary, theme: theme)
        case .small: small
        case .lockScreen, .expanded, .alwaysOn: full(scale: 1)
        case .stand: full(scale: 2.4)
        }
    }

    // MARK: Small family: the hero and a thin shape; no title and no footnote

    private var small: some View {
        HStack(spacing: 10) {
            if theme.progress == .giantRing || theme.progress == .orbitRing {
                LiveRingShape(style: theme.progress, data: summary.progress, color: tint, track: track,
                              symbol: theme.symbol, rtl: rtl, lineWidth: 6)
                    .frame(width: 52, height: 52)
            } else {
                Image(systemName: theme.symbol).font(.system(size: 20 * s, weight: .semibold)).foregroundStyle(tint)
            }
            VStack(alignment: .leading, spacing: 6) {
                heroText(size: 28 * min(s, 1.3))
                if !isRing { bar(height: 10) }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
    }

    // MARK: Lock Screen, expanded island, Always-On and stand

    private var isRing: Bool { theme.progress == .giantRing || theme.progress == .orbitRing }

    /// The full card. When the region is too short it gives up the footnote first, then the title, never the hero or the shape.
    private func full(scale: CGFloat) -> some View {
        ViewThatFits(in: .vertical) {
            card(scale: scale, title: true, footnote: true)
            card(scale: scale, title: true, footnote: false)
            card(scale: scale, title: false, footnote: false)
        }
    }

    private func card(scale: CGFloat, title: Bool, footnote: Bool) -> some View {
        let pad = 14 * scale
        let text = scale * s
        let heroSize: CGFloat = surface == .stand
            ? CGFloat(LiveStandScale.heroSize(width: 640 - 2 * Double(pad) - 190, height: 360, characters: summary.hero.count, floor: 40, ceiling: 140))
            : (surface == .expanded ? 30 : 34) * min(s, 1.3)
        return VStack(alignment: .leading, spacing: 8 * scale) {
            HStack(alignment: .center, spacing: 12 * scale) {
                lead(scale: scale)
                VStack(alignment: .leading, spacing: 2 * scale) {
                    if title, let t = summary.title {
                        Text(verbatim: t).font(.system(size: 12 * text, weight: .medium)).foregroundStyle(secondary).lineLimit(1)
                    }
                    if theme.progress != .giantRing { heroText(size: heroSize) }
                    if footnote, let f = summary.footnote {
                        Text(verbatim: f).font(.system(size: 11 * text)).foregroundStyle(secondary).lineLimit(1)
                    }
                }
                Spacer(minLength: 8 * scale)
                if !style.isFullColor, let cue = summary.tone.cueSymbol {
                    // No colour to tell an alert by: an extra glyph says it (never the only cue: the shape and any state word stay).
                    Image(systemName: cue).font(.system(size: 14 * text, weight: .bold)).foregroundStyle(primary).accessibilityHidden(true)
                }
                if let season = theme.season {
                    Image(systemName: season.symbol).font(.system(size: 13 * text, weight: .semibold))
                        .foregroundStyle(seasonColor ?? secondary).accessibilityHidden(true)
                }
                if let chip = summary.chip { chipView(chip, scale: text) }
            }
            if showsBar { bar(height: 16 * scale) }
            if Accessory.self != EmptyView.self { accessory.frame(maxWidth: .infinity, alignment: .leading) }
        }
        .padding(.horizontal, pad)
        .padding(.vertical, 10 * scale)
        .frame(maxWidth: .infinity, alignment: .leading)
        .opacity(summary.isOld ? 0.85 : 1)
    }

    private var showsBar: Bool { !isRing && theme.progress != .severityBadge }

    /// The leading element: the app's symbol, or the shape that carries the progress for the ring and badge styles.
    @ViewBuilder private func lead(scale: CGFloat) -> some View {
        let peak = celebration == .peak
        // The giant ring already fills the banner's height (84 points in 120), so it gets a small bounce and no halo: a halo would be clipped.
        let big = theme.progress == .giantRing
        leadShape(scale: scale)
            // The one celebration moment, on every face (glyph, ring, badge): a soft halo and a small bounce, then rest. Never continuous.
            .background(Circle().fill(tint.opacity(peak && !big ? 0.30 : 0)).scaleEffect(peak && !big ? 1.3 : 1))
            .scaleEffect(peak ? (big ? 1.05 : 1.14) : 1)
            .animation(reduceMotion ? nil : .spring(response: 0.35, dampingFraction: 0.55), value: celebration)
    }

    @ViewBuilder private func leadShape(scale: CGFloat) -> some View {
        switch theme.progress {
        case .giantRing:
            ZStack {
                LiveRingShape(style: .giantRing, data: summary.progress, color: tint, track: track,
                              symbol: theme.symbol, rtl: rtl, lineWidth: 8 * scale)
                heroText(size: 22 * scale * min(s, 1.3)).padding(10 * scale)
            }
            .frame(width: 84 * scale * s, height: 84 * scale * s)
        case .orbitRing:
            LiveRingShape(style: .orbitRing, data: summary.progress, color: tint, track: track,
                          symbol: theme.symbol, rtl: rtl, lineWidth: 4 * scale)
                .frame(width: 58 * scale * s, height: 58 * scale * s)
        case .severityBadge:
            LiveSeverityBadge(symbol: summary.compactGlyph ?? theme.symbol, color: tint, scale: scale * s)
        default:
            Image(systemName: summary.compactGlyph ?? theme.symbol)
                .font(.system(size: 20 * scale * s, weight: .semibold)).foregroundStyle(tint)
                .frame(width: 36 * scale * s, height: 36 * scale * s)
                .background(Circle().fill((seasonColor ?? tint).opacity(dimmed ? 0.1 : (seasonColor == nil ? 0.16 : 0.24))))
        }
    }

    private func heroText(size: CGFloat) -> some View {
        Text(verbatim: summary.hero)
            .font(.system(size: size, weight: .bold, design: .rounded))
            .foregroundStyle(summary.isOld ? secondary : primary)
            .lineLimit(1).minimumScaleFactor(0.45)
            .monospacedDigit()
            .contentTransition(.numericText())
    }

    private func chipView(_ text: String, scale: CGFloat) -> some View {
        Text(verbatim: text)
            .font(.system(size: 11 * scale, weight: .semibold)).foregroundStyle(tint)
            .padding(.horizontal, 8 * scale).padding(.vertical, 3 * scale)
            .background(Capsule().fill(tint.opacity(0.16)))
    }

    @ViewBuilder private func bar(height: CGFloat) -> some View {
        switch theme.progress {
        case .dotsTrail:
            LiveDotsTrail(data: summary.progress, color: tint, track: track, symbol: theme.symbol, rtl: rtl).frame(height: height)
        case .heatTiles:
            LiveHeatTiles(heat: summary.progress.heat, calm: dim(styled(theme.accent, level: 0.5)), warm: dim(styled(theme.warm, level: 0.75)),
                          hot: dim(styled(theme.hot)), track: track)
                .frame(height: height)
        case .timelineNow:
            LiveTimelineNow(data: summary.progress, color: tint, track: track, rtl: rtl).frame(height: height)
        case .audioWave:
            LiveAudioWave(data: summary.progress, color: tint, track: track, rtl: rtl).frame(height: height)
        case .numberedSteps:
            LiveNumberedSteps(data: summary.progress, color: tint, returned: dim(styled(theme.warm)), track: track, rtl: rtl, textColor: primary)
                .frame(height: max(height, 22))
        case .drainGauge, .giantRing, .orbitRing, .severityBadge:
            LiveDrainGauge(fraction: summary.progress.resolvedFraction, color: tint, track: track, rtl: rtl).frame(height: height)
        }
    }
}

extension LivePatternView where Accessory == EmptyView {
    init(summary: LivePatternSummary, theme: LiveTheme, surface: LiveSurface, english: Bool) {
        self.init(summary: summary, theme: theme, surface: surface, english: english) { EmptyView() }
    }
}

extension View {
    /// The direction and digits of the language the card's words are written in (the Dynamic Island does not inherit them).
    /// An app applies it once, around the card; the gallery does the same.
    func liveCardLanguage(english: Bool) -> some View {
        environment(\.layoutDirection, english ? .leftToRight : .rightToLeft)
            .environment(\.locale, Locale(identifier: english ? "en_US_POSIX" : "ar_KW@numbers=latn"))
    }
}

// MARK: - The patterns, as view builders

/// (1) Long job. The summary never shows a frozen «0%» and never shows 100% before `isReady`.
@MainActor
func LiveLongJobView(_ model: LiveLongJob, theme: LiveTheme, surface: LiveSurface, english: Bool, now: Date,
                     pick: LivePick? = nil) -> LivePatternView<EmptyView> {
    LivePatternView(summary: chip(model.summary(now: now, english: english), pick, english), theme: theme, surface: surface, english: english)
}

/// (2) Shared card: the same state for every participant.
@MainActor
func LiveSharedCardView(_ model: LiveSharedCard, theme: LiveTheme, surface: LiveSurface, english: Bool, now: Date,
                        pick: LivePick? = nil) -> LivePatternView<EmptyView> {
    LivePatternView(summary: chip(model.summary(now: now, english: english), pick, english), theme: theme, surface: surface, english: english)
}

/// (3) Queue waiting for you. `action` is the action slot (the app's own `Button(intent:)`).
@MainActor
func LiveQueueView<Action: View>(_ model: LiveQueue, theme: LiveTheme, surface: LiveSurface, english: Bool, now: Date,
                                 pick: LivePick? = nil, @ViewBuilder action: () -> Action) -> LivePatternView<Action> {
    LivePatternView(summary: chip(model.summary(now: now, english: english), pick, english), theme: theme, surface: surface,
                    english: english, accessory: action)
}

/// (4) Approval path (tracking only: it has no action slot).
@MainActor
func LiveApprovalPathView(_ model: LiveApprovalPath, theme: LiveTheme, surface: LiveSurface, english: Bool, now: Date,
                          pick: LivePick? = nil) -> LivePatternView<EmptyView> {
    LivePatternView(summary: chip(model.summary(now: now, english: english), pick, english), theme: theme, surface: surface, english: english)
}

/// (5) Deadline counter.
@MainActor
func LiveDeadlineView(_ model: LiveDeadline, theme: LiveTheme, surface: LiveSurface, english: Bool, now: Date,
                      pick: LivePick? = nil) -> LivePatternView<EmptyView> {
    LivePatternView(summary: chip(model.summary(now: now, english: english), pick, english), theme: theme, surface: surface, english: english)
}

/// (6) Audio. `control` makes each control: the app returns `Button(intent: MyIntent()) { glyph }` and the kit draws
/// the glyph with `LiveAudioGlyph`. The kit never plays anything.
@MainActor
func LiveAudioView<Control: View>(_ model: LiveAudio, theme: LiveTheme, surface: LiveSurface, english: Bool, now: Date,
                                  pick: LivePick? = nil, @ViewBuilder control: @escaping (LiveAudioControl) -> Control)
    -> LivePatternView<LiveAudioControls<Control>> {
    LivePatternView(summary: chip(model.summary(now: now, english: english), pick, english), theme: theme, surface: surface,
                    english: english) {
        LiveAudioControls(model: model, color: theme.color(model.isPlaying ? .calm : .muted), control: control)
    }
}

/// (9) Stand mode: any pattern on the giant layout.
@MainActor
func LiveStandView<Accessory: View>(_ summary: LivePatternSummary, theme: LiveTheme, english: Bool,
                                    @ViewBuilder accessory: () -> Accessory) -> LivePatternView<Accessory> {
    LivePatternView(summary: summary, theme: theme, surface: .stand, english: english, accessory: accessory)
}

private func chip(_ s: LivePatternSummary, _ pick: LivePick?, _ english: Bool) -> LivePatternSummary {
    pick.map { s.withChip(from: $0, english: english) } ?? s
}

// MARK: - (10) Priority chip «و2 غيرها», bound to LivePriorityEngine

/// The small chip that tells there are other moments behind this card. Draws nothing when `pick` has no others.
struct LivePriorityChip: View {
    let pick: LivePick
    let english: Bool
    var color: Color = .accentColor

    var body: some View {
        if let text = pick.chip(english: english) {
            Text(verbatim: text)
                .font(.system(size: 11, weight: .semibold)).foregroundStyle(color)
                .padding(.horizontal, 8).padding(.vertical, 3)
                .background(Capsule().fill(color.opacity(0.16)))
                .environment(\.layoutDirection, english ? .leftToRight : .rightToLeft)
        }
    }
}

// MARK: - Audio controls

/// The glyph of one audio control. The app wraps it in its own intent button.
struct LiveAudioGlyph: View {
    let control: LiveAudioControl
    let isPlaying: Bool
    let color: Color
    var enabled = true
    @Environment(\.liveRenderStyle) private var style

    var body: some View {
        Image(systemName: control.symbol(isPlaying: isPlaying))
            .font(.system(size: control == .playPause ? 24 : 18, weight: .semibold))
            .foregroundStyle(style.color(color).opacity(enabled ? 1 : 0.35))
            .frame(width: control == .playPause ? 44 : 34, height: 34)
    }
}

/// The row of controls. Controls that cannot work now (no next item) are drawn dim and are not offered.
struct LiveAudioControls<Control: View>: View {
    let model: LiveAudio
    let color: Color
    let control: (LiveAudioControl) -> Control

    var body: some View {
        HStack(spacing: 6) {
            ForEach(LiveAudioControl.allCases, id: \.self) { c in
                if model.isEnabled(c) { control(c) }
            }
        }
        // A transport row keeps the order of a tape deck (back, play, forward, next) in Arabic too.
        .environment(\.layoutDirection, .leftToRight)
    }
}

// MARK: - Shape primitives (charter section 4.2)
// In a right-to-left layout SwiftUI itself mirrors positions, offsets, alignments and shapes, so the drawing code below runs
// left-to-right and the `rtl` flag is only kept for callers that draw without a SwiftUI layout.

/// Dots on a trail with the card's symbol travelling on it (orders).
struct LiveDotsTrail: View {
    let data: LiveProgressData
    let color: Color
    let track: Color
    let symbol: String
    let rtl: Bool

    var body: some View {
        GeometryReader { geo in
            let count = max(data.steps, 5)
            let xs = LiveShapeMath.centers(count: count, width: geo.size.width, inset: 12, rtl: false)
            let f = data.resolvedFraction ?? 0
            let at = Int((f * Double(count - 1)).rounded())
            ZStack {
                ForEach(0..<count, id: \.self) { i in
                    Circle().fill(i < at ? color : track).frame(width: 6, height: 6).position(x: xs[i], y: geo.size.height / 2)
                }
                Image(systemName: symbol).font(.system(size: min(geo.size.height, 18) * 0.8, weight: .bold))
                    .foregroundStyle(color).position(x: xs[min(at, count - 1)], y: geo.size.height / 2)
            }
        }
    }
}

/// Three tiles that heat: the more that is lit, the warmer the colour (admin queue).
struct LiveHeatTiles: View {
    let heat: LiveHeat
    let calm: Color
    let warm: Color
    let hot: Color
    let track: Color

    var body: some View {
        let lit = LiveShapeMath.litTiles(heat)
        let color = heat == .hot ? hot : (heat == .warm ? warm : calm)
        HStack(spacing: 4) {
            ForEach(0..<3, id: \.self) { i in
                RoundedRectangle(cornerRadius: 4).fill(i < lit ? color : track)
            }
        }
    }
}

/// A ring that fills (a turn number, a score): the hero sits in its middle. For `.orbitRing` it is a thin ring with a moon on
/// it, the app's symbol in the middle, and the moon stops where it is when `stuck`.
struct LiveRingShape: View {
    let style: LiveProgressStyle
    let data: LiveProgressData
    let color: Color
    let track: Color
    let symbol: String
    let rtl: Bool
    let lineWidth: CGFloat

    var body: some View {
        GeometryReader { geo in
            let f = data.resolvedFraction ?? 0
            let radius = (min(geo.size.width, geo.size.height) - lineWidth) / 2
            ZStack {
                Circle().stroke(track, lineWidth: lineWidth)
                Circle().trim(from: 0, to: CGFloat(f))
                    .stroke(color, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .scaleEffect(x: rtl ? -1 : 1, y: 1)
                if style == .orbitRing {
                    let o = LiveShapeMath.orbitOffset(rtl ? 1 - f : f, radius: Double(radius))
                    Circle().fill(data.stuck ? Color.red : color).frame(width: lineWidth * 2.2, height: lineWidth * 2.2)
                        .offset(x: CGFloat(o.dx), y: CGFloat(o.dy))
                    Image(systemName: symbol).font(.system(size: radius * 0.7, weight: .semibold)).foregroundStyle(color)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .environment(\.layoutDirection, .leftToRight)   // the ring mirrors itself (above), once
        }
    }
}

/// A coloured capsule with a symbol (NAHJ severity).
struct LiveSeverityBadge: View {
    let symbol: String
    let color: Color
    let scale: CGFloat

    var body: some View {
        Image(systemName: symbol).font(.system(size: 20 * scale, weight: .bold)).foregroundStyle(.white)
            .frame(width: 44 * scale, height: 36 * scale)
            .background(RoundedRectangle(cornerRadius: 10 * scale).fill(color))
    }
}

/// A gauge that drains: what is left is coloured (a quantity that runs out).
struct LiveDrainGauge: View {
    let fraction: Double?
    let color: Color
    let track: Color
    let rtl: Bool

    var body: some View {
        GeometryReader { geo in
            let w = LiveShapeMath.drainWidth(remaining: fraction ?? 0, width: Double(geo.size.width))
            ZStack(alignment: .leading) {
                Capsule().fill(track)
                if fraction != nil, w > 0 { Capsule().fill(color).frame(width: CGFloat(w)) }
            }
        }
    }
}

/// A line with a «now» mark: how far between the start and the target it is.
struct LiveTimelineNow: View {
    let data: LiveProgressData
    let color: Color
    let track: Color
    let rtl: Bool

    var body: some View {
        GeometryReader { geo in
            let h = geo.size.height
            ZStack {
                Capsule().fill(track).frame(height: 4).position(x: geo.size.width / 2, y: h / 2)
                Circle().stroke(color, lineWidth: 2).frame(width: 8, height: 8)
                    .position(x: LiveShapeMath.x(1, width: Double(geo.size.width) - 8, rtl: false) + 4, y: h / 2)
                if let mark = data.markFraction {
                    let x = LiveShapeMath.x(mark, width: Double(geo.size.width) - 12, rtl: false) + 6
                    Capsule().fill(color).frame(width: 4, height: h * 0.85).position(x: x, y: h / 2)
                }
            }
        }
    }
}

/// A calm wave: still bars (flat when paused), the played part coloured.
struct LiveAudioWave: View {
    let data: LiveProgressData
    let color: Color
    let track: Color
    let rtl: Bool

    var body: some View {
        GeometryReader { geo in
            let n = max(8, Int(geo.size.width / 7))   // 4 point bars, 3 point gaps
            let heights = LiveShapeMath.waveHeights(count: n, active: data.active)
            let played = Int(((data.resolvedFraction ?? 0) * Double(n)).rounded(.down))
            HStack(alignment: .center, spacing: 3) {
                ForEach(0..<n, id: \.self) { i in
                    Capsule().fill(i < played ? color : track).frame(width: 4, height: max(3, geo.size.height * CGFloat(heights[i])))
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .environment(\.layoutDirection, .leftToRight)   // the wave belongs to the transport: played part on the left
        }
    }
}

/// Numbered circles joined by a line; the current one is lit, the earlier ones are filled, a returned one is flagged.
struct LiveNumberedSteps: View {
    let data: LiveProgressData
    let color: Color
    let returned: Color
    let track: Color
    let rtl: Bool
    let textColor: Color

    var body: some View {
        GeometryReader { geo in
            let n = max(1, data.steps)
            let xs = LiveShapeMath.centers(count: n, width: geo.size.width, inset: 12, rtl: false)
            let d = min(geo.size.height, 24)
            ZStack {
                Capsule().fill(track).frame(height: 2).padding(.horizontal, 12)
                ForEach(0..<n, id: \.self) { i in
                    let done = i < data.step
                    let current = i == data.step
                    ZStack {
                        if current && data.returned {
                            // Sent back: an outlined circle with a return arrow, not a lit number and not a done step.
                            Circle().stroke(returned, lineWidth: 2.5)
                            Image(systemName: "arrow.uturn.backward").font(.system(size: d * 0.46, weight: .bold)).foregroundStyle(returned)
                        } else {
                            Circle().fill(current ? color : (done ? color.opacity(0.85) : track))
                            Text(verbatim: "\(i + 1)").font(.system(size: d * 0.5, weight: .bold, design: .rounded))
                                .foregroundStyle(current || done ? Color.white : textColor.opacity(0.7))
                        }
                    }
                    .frame(width: d, height: d).position(x: xs[i], y: geo.size.height / 2)
                }
            }
        }
    }
}
#endif
