import SwiftUI

// MARK: - The faces. Pure SwiftUI (no timeline, no keychain), so the gallery draws them on the Mac.

enum MajalFaceSize { case small, medium, large }

struct MajalHeader: View {
    let title: String
    let state: MajalGlanceState
    let now: Date
    let ink: MajalInk
    var narrow = false
    var body: some View {
        HStack(spacing: 4) {
            Text(verbatim: title).font(.caption.weight(.semibold)).foregroundStyle(ink.accent)
            Spacer(minLength: 0)
            if case .reading(_, .old, let at) = state {
                // A narrow tile keeps the age and drops the words before it.
                Label(narrow ? MajalGlanceWords.ageLine(at, now: now).replacingOccurrences(of: "آخر تحديث ", with: "") : MajalGlanceWords.ageLine(at, now: now), systemImage: "clock").font(.caption2).foregroundStyle(ink.quiet).lineLimit(1).minimumScaleFactor(0.7)
            }
        }
    }
}

/// No sign-in, or a reading too old to say anything: one calm line, no numbers.
private struct MajalQuietFace: View {
    let line: String
    let ink: MajalInk
    var body: some View {
        VStack(spacing: 8) {
            MajalWindow(openness: 0, ink: ink).frame(maxWidth: 90, maxHeight: 56)
            Text(verbatim: line).font(.subheadline.weight(.semibold)).foregroundStyle(ink.ink).multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private extension MajalGlanceState {
    var quietLine: String? {
        switch self {
        case .signedOut: return "افتح مجال لتظهر هنا"
        case .reading(_, .expired, _): return "القراءة قديمة. افتح مجال"
        default: return nil
        }
    }
}

/// «ما المهم لدوري الآن؟»
struct MajalNowFace: View {
    let state: MajalGlanceState
    let now: Date
    let size: MajalFaceSize
    let ink: MajalInk
    var action: AnyView? = nil

    var body: some View {
        if let quiet = state.quietLine { MajalQuietFace(line: quiet, ink: ink) }
        else if case .reading(let g, let age, _) = state {
            let words = MajalGlanceWords.now(g)
            VStack(alignment: .leading, spacing: 6) {
                MajalHeader(title: "مجال", state: state, now: now, ink: ink, narrow: size == .small)
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        if size == .small, words.number == nil { MajalWindow(openness: openness(g), ink: ink).frame(minHeight: 30, maxHeight: .infinity) }
                        else { Spacer(minLength: 0) }
                        if let n = words.number {
                            Text(verbatim: n).font(.system(size: size == .small ? 34 : 40, weight: .bold, design: .rounded).monospacedDigit())
                                .foregroundStyle(ink.ink).lineLimit(1).minimumScaleFactor(0.5)
                        }
                        Label { Text(verbatim: words.line).lineLimit(3).minimumScaleFactor(0.75) } icon: { Image(systemName: words.symbol) }
                            .font(words.number == nil ? .headline : .footnote.weight(.semibold)).foregroundStyle(ink.ink)
                        if let since = g.since, g.kind != "order" || g.phase == "received", g.count > 0 {
                            Text(verbatim: "الأقدم منذ \(MajalGlanceWords.countdown(to: Int(now.timeIntervalSince1970), now: Date(timeIntervalSince1970: TimeInterval(since))))")
                                .font(.caption2).foregroundStyle(ink.quiet).lineLimit(1)
                        }
                        if size != .small, let action { action }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .opacity(age == .old ? 0.62 : 1)
                    if size != .small {
                        MajalWindow(openness: openness(g), ink: ink).frame(width: 104)
                    }
                }
            }
        }
    }

    private func openness(_ g: MajalGlance) -> Double {
        switch g.kind {
        case "mine": return MajalGlanceWords.openness(g.phase == "soldout" ? "soldout" : "live", left: g.left, cap: g.cap)
        case "gates": return Double(g.count) / Double(max(1, g.cap ?? 7))
        case "order": return g.phase == "delivered" ? 1 : 0.4
        default: return g.count == 0 ? 1 : 0.5
        }
    }
}

/// «ما الإطلاق القادم؟»
struct MajalLaunchFace: View {
    let state: MajalGlanceState
    let now: Date
    let size: MajalFaceSize
    let ink: MajalInk
    var chosen: String? = nil
    var actions: AnyView? = nil

    var body: some View {
        if let quiet = state.quietLine { MajalQuietFace(line: quiet, ink: ink) }
        else if case .reading(let g, let age, _) = state {
            let pick = g.launch(chosen)
            VStack(alignment: .leading, spacing: 6) {
                MajalHeader(title: size == .small ? "مجال" : "إطلاقات مجال", state: state, now: now, ink: ink, narrow: size == .small)
                if pick.missing { Text("الإطلاق الذي اخترته لم يعد متاحاً").font(.caption2).foregroundStyle(ink.quiet).lineLimit(1) }
                if let l = pick.launch {
                    hero(l, age: age)
                } else {
                    Spacer(minLength: 0)
                    Text(verbatim: g.note != nil ? "افتح مجال لرؤية الإطلاقات" : "لا إطلاقات الآن").font(.headline).foregroundStyle(ink.ink)
                    Spacer(minLength: 0)
                }
                if size == .large {
                    let rest = g.launches.filter { $0.id != pick.launch?.id }.prefix(3)
                    ForEach(Array(rest), id: \.id) { row($0) }.opacity(age == .old ? 0.62 : 1)
                    Spacer(minLength: 0)
                }
                if size != .small, let actions { actions }
            }
        }
    }

    @ViewBuilder private func hero(_ l: MajalGlance.Launch, age: GlanceAge) -> some View {
        let window = MajalWindow(openness: MajalGlanceWords.openness(l.state, left: age == .fresh ? l.left : nil, cap: l.cap), ink: ink)
        let text = VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: l.name).font(.subheadline.weight(.semibold)).foregroundStyle(ink.ink).lineLimit(size == .small ? 1 : 2)
            HStack(spacing: 5) {
                Text(verbatim: MajalGlanceWords.stage(l, now: now)).font(.footnote.weight(.semibold)).foregroundStyle(ink.accent)
                if l.state == "soon", let at = l.opensAt, Double(at) > now.timeIntervalSince1970 {
                    Text(verbatim: MajalGlanceWords.countdown(to: at, now: now)).font(.footnote.weight(.bold).monospacedDigit()).foregroundStyle(ink.ink)
                }
            }
            .lineLimit(1).minimumScaleFactor(0.7)
            // An old count is not repeated as if it were current.
            if age == .fresh, let left = MajalGlanceWords.remaining(l) { Text(verbatim: left).font(.caption2.monospacedDigit()).foregroundStyle(ink.quiet).lineLimit(1) }
        }
        .opacity(age == .old ? 0.62 : 1)
        if size == .medium {
            HStack(spacing: 12) {
                text.frame(maxWidth: .infinity, alignment: .leading)
                window.frame(width: 104)
            }
        } else {
            window.frame(maxHeight: size == .large ? 130 : .infinity)
            text
        }
    }

    private func row(_ l: MajalGlance.Launch) -> some View {
        HStack(spacing: 10) {
            MajalWindow(openness: MajalGlanceWords.openness(l.state, left: l.left, cap: l.cap), ink: ink).frame(width: 36, height: 30)
            Text(verbatim: l.name).font(.footnote.weight(.semibold)).foregroundStyle(ink.ink).lineLimit(1)
            Spacer(minLength: 4)
            Text(verbatim: l.state == "soon" && l.opensAt.map { Double($0) > now.timeIntervalSince1970 } == true
                 ? MajalGlanceWords.countdown(to: l.opensAt!, now: now) : MajalGlanceWords.stage(l, now: now))
                .font(.caption.weight(.semibold).monospacedDigit()).foregroundStyle(ink.accent).lineLimit(1)
        }
    }
}
