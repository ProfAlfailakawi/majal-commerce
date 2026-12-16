// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import Foundation

// Phase 3: the shared patterns (plan section 7), pure logic. No ActivityKit, no UI, no network, no sound, no image:
// everything here runs in `swift test`. The views that draw these models are in `LiveKitPatternViews.swift`.
//
// Privacy: no model here holds a name, an amount, an address or free text from a person. The only strings are the ones the
// app passes in (a stage name, a station name, a title), and the app decides what may reach the Lock Screen.
// Payment: nothing here has an action, a link or an amount. A card that follows a payment-adjacent status is read-only.

// MARK: - Shared vocabulary

/// How loud a moment is. The theme maps it to a colour; the Always-On display dims it.
enum LiveTone: Equatable, Sendable {
    case calm, attention, urgent, done, muted

    /// A glyph that says "look" without colour, drawn only in the tinted and clear styles (where every colour becomes one colour).
    var cueSymbol: String? {
        switch self {
        case .attention: return "exclamationmark.circle"
        case .urgent: return "exclamationmark.triangle.fill"
        case .calm, .done, .muted: return nil
        }
    }
}

/// Three bands that warm with waiting time (queue pattern).
enum LiveHeat: Int, Comparable, Codable, CaseIterable, Sendable {
    case calm = 0, warm, hot
    static func < (a: LiveHeat, b: LiveHeat) -> Bool { a.rawValue < b.rawValue }
    var tone: LiveTone {
        switch self {
        case .calm: return .calm
        case .warm: return .attention
        case .hot: return .urgent
        }
    }
}

/// The shapes that carry progress (charter section 4.2). The app picks one in its `LiveTheme`.
enum LiveProgressStyle: String, CaseIterable, Sendable {
    case dotsTrail, heatTiles, giantRing, orbitRing, severityBadge, drainGauge, timelineNow, audioWave, numberedSteps
}

/// Which pattern a summary came from.
enum LivePatternKind: String, CaseIterable, Sendable {
    case longJob, sharedCard, queue, approvalPath, deadline, audio
}

/// What every progress shape needs, whatever the pattern. A shape draws only what it understands.
struct LiveProgressData: Equatable, Sendable {
    /// 0...1, or nil when the amount is unknown (never drawn as an empty bar that looks frozen).
    var fraction: Double?
    /// Number of stations / steps / dots, 0 when the pattern has none. `step` is the current one, 0-based.
    var steps: Int = 0
    var step: Int = 0
    var heat: LiveHeat = .calm
    /// Where «now» sits on a timeline, 0...1. nil: no mark.
    var markFraction: Double?
    /// Moving (playing, working) or still. A still wave is flat.
    var active: Bool = true
    /// The orbit ring's moon has stopped on the ring (it is stuck), instead of moving on.
    var stuck: Bool = false
    /// A numbered path that was sent back: the step is drawn as returned, not lit.
    var returned: Bool = false

    init(fraction: Double? = nil, steps: Int = 0, step: Int = 0, heat: LiveHeat = .calm, markFraction: Double? = nil,
         active: Bool = true, stuck: Bool = false, returned: Bool = false) {
        self.fraction = fraction
        self.steps = steps
        self.step = step
        self.heat = heat
        self.markFraction = markFraction
        self.active = active
        self.stuck = stuck
        self.returned = returned
    }

    /// The fraction to draw: given, or derived from the step, or nil.
    var resolvedFraction: Double? {
        if let f = fraction, f.isFinite { return LiveShapeMath.clamp01(f) }
        if steps > 1 { return LiveShapeMath.clamp01(Double(min(max(step, 0), steps - 1)) / Double(steps - 1)) }
        return nil
    }
}

/// What one card says, as plain values. Every surface (Lock Screen, island, Always-On, watch, stand) is drawn from this, so
/// «one hero per card» is structural: there is exactly one `hero`.
struct LivePatternSummary: Equatable, Sendable {
    var pattern: LivePatternKind
    /// The one big element: a number, a time, a status word.
    var hero: String
    /// A short label for the card (a stage name). Smaller than the hero. Dropped on the small family.
    var title: String?
    /// One more small line. Dropped at accessibility text sizes and on the small family.
    var footnote: String?
    /// The compact island's one value: a few characters, no words (`"42%"`, `"3"`, `"12:30"`).
    var compactValue: String
    /// When set, the compact island and the minimal island show this SF Symbol instead of the value (done, overdue).
    var compactGlyph: String?
    var tone: LiveTone
    var progress: LiveProgressData
    /// The priority chip «و2 غيرها», from `LivePatternSummary.withChip`.
    var chip: String?
    /// The number is old (rule 13): drawn dimmed and never as current.
    var isOld: Bool = false
    /// One word for the state a colour or a shape shows («عاجل», «Near»), so it is not carried by colour alone.
    var stateWord: String?

    /// The card as one sentence, for VoiceOver: title, hero, state, footnote, chip. Shapes and symbols add nothing to it.
    func spoken(english: Bool) -> String {
        [title, hero, stateWord, footnote, chip].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: english ? ", " : "، ")
    }

    func withChip(from pick: LivePick, english: Bool) -> LivePatternSummary {
        var copy = self
        copy.chip = pick.chip(english: english)
        return copy
    }
}

protocol LivePatternModel {
    func summary(now: Date, english: Bool) -> LivePatternSummary
}

/// Words the patterns add themselves. Latin digits in both languages.
enum LiveWords {
    static func pick(_ english: Bool, _ ar: String, _ en: String) -> String { english ? en : ar }
}

// MARK: - Number and time text (Latin digits, never `0:00`)

enum LiveFormat {
    static func percent(_ fraction: Double) -> Int { Int((LiveShapeMath.clamp01(fraction) * 100).rounded(.down)) }

    /// «2d 4h» / «3h 5m» / «12:30». A value under one second is nil: that is `reached`, not `0:00`.
    static func remaining(_ seconds: TimeInterval, english: Bool) -> String? {
        guard seconds.isFinite, seconds >= 1 else { return nil }
        if seconds >= 86_400 {
            let d = Int(seconds / 86_400), h = Int(seconds.truncatingRemainder(dividingBy: 86_400) / 3600)
            return english ? "\(d)d \(h)h" : "\(d)ي \(h)س"
        }
        if seconds >= 3600 {
            let h = Int(seconds / 3600), m = Int(seconds.truncatingRemainder(dividingBy: 3600) / 60)
            return english ? "\(h)h \(m)m" : "\(h)س \(m)د"
        }
        return LiveCountdown.clock(seconds)
    }

    /// The one value of the compact island: «2d», «3h», «12:30». No spaces, no words.
    static func remainingShort(_ seconds: TimeInterval, english: Bool) -> String? {
        guard seconds.isFinite, seconds >= 1 else { return nil }
        if seconds >= 86_400 { let d = Int(seconds / 86_400); return english ? "\(d)d" : "\(d)ي" }
        if seconds >= 3600 { let h = Int(seconds / 3600); return english ? "\(h)h" : "\(h)س" }
        return LiveCountdown.clock(seconds)
    }

    /// A position in an item, `m:ss` or `h:mm:ss`, counting up. `0:00` is true here (the item has not moved yet).
    static func elapsed(_ seconds: TimeInterval) -> String {
        let s = Int(min(max(0, seconds.isFinite ? seconds : 0), 359_999).rounded(.down))
        let (h, m, r) = (s / 3600, (s % 3600) / 60, s % 60)
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, r) : String(format: "%d:%02d", m, r)
    }

    /// How long something has waited: «12 min», «3 h», «2 d». Under one minute is «<1 min».
    static func age(_ seconds: TimeInterval, english: Bool) -> String {
        guard seconds.isFinite, seconds >= 60 else { return english ? "<1 min" : "أقل من دقيقة" }
        if seconds < 3600 { let m = Int(seconds / 60); return english ? "\(m) min" : "\(m) د" }
        if seconds < 86_400 { let h = Int(seconds / 3600); return english ? "\(h) h" : "\(h) س" }
        let d = Int(seconds / 86_400)
        return english ? "\(d) d" : "\(d) ي"
    }
}

// MARK: - Shape geometry (pure, so the shapes are testable)

enum LiveShapeMath {
    static func clamp01(_ v: Double) -> Double { v.isFinite ? min(1, max(0, v)) : 0 }

    /// x of a point at `fraction` along a line of `width`. In a right-to-left layout the line runs the other way.
    static func x(_ fraction: Double, width: Double, rtl: Bool) -> Double {
        let x = clamp01(fraction) * width
        return rtl ? width - x : x
    }

    /// Centres of `count` evenly spaced points on a line, first to last, flowing with the reading direction.
    static func centers(count: Int, width: Double, inset: Double, rtl: Bool) -> [Double] {
        guard count > 0 else { return [] }
        let usable = max(0, width - 2 * inset)
        return (0..<count).map { i in
            let f = count == 1 ? 0.5 : Double(i) / Double(count - 1)
            let x = inset + f * usable
            return rtl ? width - x : x
        }
    }

    /// Angle (degrees, 0 = up, clockwise) where an arc of `fraction` ends.
    static func arcEndDegrees(_ fraction: Double) -> Double { clamp01(fraction) * 360 }

    /// Offset from the ring's centre of a moon that has travelled `fraction` of the way round, clockwise from the top.
    static func orbitOffset(_ fraction: Double, radius: Double) -> (dx: Double, dy: Double) {
        let a = arcEndDegrees(fraction) * .pi / 180
        return (radius * sin(a), -radius * cos(a))
    }

    /// How many of the three tiles are lit for a heat band (one at least: a card with something waiting is never dark).
    static func litTiles(_ heat: LiveHeat) -> Int { heat.rawValue + 1 }

    /// Bar heights 0...1 of the audio wave. Deterministic (no randomness, no animation): a still wave is flat and low.
    static func waveHeights(count: Int, active: Bool) -> [Double] {
        guard count > 0 else { return [] }
        return (0..<count).map { i in
            active ? 0.35 + 0.65 * abs(sin(Double(i) * 1.7 + 0.6)) : 0.22
        }
    }

    /// Width of what is left in a draining gauge.
    static func drainWidth(remaining fraction: Double, width: Double) -> Double { clamp01(fraction) * width }
}

// MARK: - (1) Long job: named stages and a percentage, then «ready»

struct LiveLongJob: Equatable, Sendable {
    /// Stage names, in order (the app's words, for example «قراءة», «مطابقة», «معاينة»).
    var stages: [String]
    /// The current stage, 0-based.
    var stage: Int
    /// How far inside the current stage, 0...1, or nil when the stage cannot say.
    var stageFraction: Double?
    var isReady: Bool
    /// After this the numbers are old (rule 13). nil: the card makes no promise.
    var staleDate: Date?

    init(stages: [String], stage: Int = 0, stageFraction: Double? = nil, isReady: Bool = false, staleDate: Date? = nil) {
        self.stages = stages
        self.stage = stage
        self.stageFraction = stageFraction
        self.isReady = isReady
        self.staleDate = staleDate
    }

    var stageCount: Int { max(1, stages.count) }
    var currentStage: Int { min(max(stage, 0), stageCount - 1) }
    var stageName: String? { stages.indices.contains(currentStage) ? stages[currentStage] : nil }

    enum State: Equatable {
        /// Working, and the amount is not known yet. Shown as the stage («2/5»), never as «0%».
        case indeterminate(stage: Int, of: Int)
        case working(percent: Int, stage: Int, of: Int)
        /// The last numbers are old: shown dimmed and marked, or not at all (`percent` nil) when they are very old.
        case stale(percent: Int?, stage: Int, of: Int)
        case ready
    }

    /// 0...1 overall, nil when nothing can be said yet. Never 1 before `isReady`.
    var overallFraction: Double? {
        guard let stageFraction, stageFraction.isFinite else { return nil }
        let inside = LiveShapeMath.clamp01(stageFraction)
        let value = (Double(currentStage) + inside) / Double(stageCount)
        return value <= 0 ? nil : min(value, 0.99)
    }

    func state(now: Date, policy: LiveLifetimePolicy = LiveLifetimePolicy()) -> State {
        if isReady { return .ready }
        let percent = overallFraction.map { LiveFormat.percent($0) }.flatMap { $0 > 0 ? $0 : nil }
        switch LiveFreshness.display(staleDate: staleDate, now: now, policy: policy) {
        case .fresh:
            if let percent { return .working(percent: min(percent, 99), stage: currentStage + 1, of: stageCount) }
            return .indeterminate(stage: currentStage + 1, of: stageCount)
        case .old: return .stale(percent: percent, stage: currentStage + 1, of: stageCount)
        case .hidden: return .stale(percent: nil, stage: currentStage + 1, of: stageCount)
        }
    }
}

extension LiveLongJob: LivePatternModel {
    func summary(now: Date, english: Bool) -> LivePatternSummary {
        let steps = stageCount
        let progress = LiveProgressData(fraction: overallFraction, steps: steps, step: currentStage)
        switch state(now: now) {
        case .ready:
            return LivePatternSummary(pattern: .longJob, hero: LiveWords.pick(english, "جاهز", "Ready"), title: nil, footnote: nil,
                                      compactValue: "", compactGlyph: "checkmark", tone: .done,
                                      progress: LiveProgressData(fraction: 1, steps: steps, step: steps - 1))
        case let .indeterminate(stage, of):
            return LivePatternSummary(pattern: .longJob, hero: "\(stage)/\(of)", title: stageName, footnote: nil,
                                      compactValue: "\(stage)/\(of)", tone: .calm, progress: progress)
        case let .working(percent, _, _):
            return LivePatternSummary(pattern: .longJob, hero: "\(percent)%", title: stageName,
                                      footnote: nil, compactValue: "\(percent)%", tone: .calm, progress: progress)
        case let .stale(percent, stage, of):
            let note = LiveWords.pick(english, "آخر تحديث قديم", "Last update is old")
            var p = progress
            p.active = false
            if percent == nil {
                // Very old data must not retain a graphical estimate either.
                p = LiveProgressData(active: false)
            }
            let hero = percent.map { "\($0)%" } ?? "\(stage)/\(of)"
            return LivePatternSummary(pattern: .longJob, hero: hero, title: stageName, footnote: note,
                                      compactValue: percent == nil ? "—" : hero, tone: .muted, progress: p, isOld: true)
        }
    }
}

// MARK: - (2) Shared card: the same state for every participant

struct LiveSharedCard: Equatable, Sendable {
    enum Status: String, Equatable, Sendable { case open, inProgress, complete, closed }
    /// How many take part. A count: no names, ever.
    var participants: Int
    /// How many have finished their part, nil when the card is only a head-count.
    var completed: Int?
    var status: Status

    init(participants: Int, completed: Int? = nil, status: Status = .open) {
        self.participants = max(0, participants)
        self.completed = completed.map { min(max(0, $0), max(0, participants)) }
        self.status = status
    }

    /// The shared state as one string. Every participant's phone must show the same card, so the server compares and pushes this.
    var fingerprint: String { "\(status.rawValue)|\(participants)|\(completed.map(String.init) ?? "-")" }

    var fraction: Double? {
        guard let completed, participants > 0 else { return nil }
        return Double(completed) / Double(participants)
    }
}

extension LiveSharedCard: LivePatternModel {
    /// Depends only on the shared fields, not on who is looking.
    func summary(now: Date, english: Bool) -> LivePatternSummary {
        let progress = LiveProgressData(fraction: fraction, steps: participants, step: completed ?? 0,
                                        active: status == .open || status == .inProgress)
        switch status {
        case .complete:
            return LivePatternSummary(pattern: .sharedCard, hero: LiveWords.pick(english, "اكتمل", "Complete"), title: nil, footnote: nil,
                                      compactValue: "", compactGlyph: "checkmark", tone: .done,
                                      progress: LiveProgressData(fraction: 1, steps: participants, step: max(0, participants - 1)))
        case .closed:
            return LivePatternSummary(pattern: .sharedCard, hero: LiveWords.pick(english, "أُغلق", "Closed"), title: nil, footnote: nil,
                                      compactValue: "", compactGlyph: "lock.fill", tone: .muted,
                                      progress: LiveProgressData(fraction: fraction, steps: participants, step: completed ?? 0, active: false))
        case .open, .inProgress:
            if let completed {
                return LivePatternSummary(pattern: .sharedCard, hero: "\(completed)/\(participants)",
                                          title: LiveWords.pick(english, "أنجزوا", "Done"), footnote: nil,
                                          compactValue: "\(completed)/\(participants)", tone: .calm, progress: progress)
            }
            return LivePatternSummary(pattern: .sharedCard, hero: "\(participants)",
                                      title: LiveWords.pick(english, "انضموا", "Joined"), footnote: nil,
                                      compactValue: "\(participants)", tone: .calm, progress: progress)
        }
    }
}

// MARK: - (3) Queue waiting for you: count, oldest wait, a colour that warms in three bands

struct LiveHeatPolicy: Equatable, Sendable {
    /// The wait after which the queue is «warm» and «hot». The app sets its own; these are only the defaults.
    var warmAfter: TimeInterval = 10 * 60
    var hotAfter: TimeInterval = 30 * 60

    func heat(waited: TimeInterval) -> LiveHeat {
        let warm = max(0, warmAfter), hot = max(warm, hotAfter)
        if waited >= hot { return .hot }
        if waited >= warm { return .warm }
        return .calm
    }
}

struct LiveQueue: Equatable, Sendable {
    var count: Int
    /// When the oldest waiting item started waiting. nil: unknown (the card stays calm, with no age line).
    var oldestSince: Date?
    var policy: LiveHeatPolicy
    var staleDate: Date?

    init(count: Int, oldestSince: Date? = nil, policy: LiveHeatPolicy = LiveHeatPolicy(), staleDate: Date? = nil) {
        self.count = max(0, count)
        self.oldestSince = oldestSince
        self.policy = policy
        self.staleDate = staleDate
    }

    /// Nothing waits: the card has no reason to exist (charter rule 4). The app decides when to end it; an empty read can
    /// be a failed read, so the app must not end on one empty answer alone.
    var isEmpty: Bool { count == 0 }

    func waited(now: Date) -> TimeInterval? { oldestSince.map { max(0, now.timeIntervalSince($0)) } }
    func heat(now: Date) -> LiveHeat { waited(now: now).map { policy.heat(waited: $0) } ?? .calm }

    /// When the colour next changes, so a server or the app can schedule one update. nil: it is already hot, or unknown.
    func nextHeatChange(now: Date) -> Date? {
        guard let oldestSince else { return nil }
        switch heat(now: now) {
        case .calm: return oldestSince.addingTimeInterval(max(0, policy.warmAfter))
        case .warm: return oldestSince.addingTimeInterval(max(max(0, policy.warmAfter), policy.hotAfter))
        case .hot: return nil
        }
    }
}

extension LiveQueue: LivePatternModel {
    func summary(now: Date, english: Bool) -> LivePatternSummary {
        let heat = heat(now: now)
        let old = LiveFreshness.display(staleDate: staleDate, now: now) != .fresh
        var footnote = waited(now: now).map {
            LiveWords.pick(english, "الأقدم منذ \(LiveFormat.age($0, english: false))", "Oldest \(LiveFormat.age($0, english: true))")
        }
        if old { footnote = LiveWords.pick(english, "آخر تحديث قديم", "Last update is old") }
        return LivePatternSummary(
            pattern: .queue, hero: "\(count)", title: LiveWords.pick(english, "بانتظارك", "Waiting for you"),
            footnote: footnote, compactValue: "\(count)", tone: old ? .muted : heat.tone,
            progress: LiveProgressData(heat: heat, active: !old), isOld: old,
            stateWord: old ? nil : (heat == .hot ? LiveWords.pick(english, "عاجل", "Urgent") : (heat == .warm ? LiveWords.pick(english, "يطول انتظاره", "Waiting longer") : nil)))
    }
}

// MARK: - (4) Approval path: stations, the current one lit (tracking only: no action)

struct LiveApprovalPath: Equatable, Sendable {
    enum Outcome: Equatable, Sendable {
        case inProgress
        /// Sent back at the current station, with notes.
        case returned
        case approved
    }
    enum StationState: Equatable, Sendable { case done, current, upcoming, returned }

    var stations: [String]
    var current: Int
    var outcome: Outcome

    init(stations: [String], current: Int = 0, outcome: Outcome = .inProgress) {
        self.stations = stations
        self.current = current
        self.outcome = outcome
    }

    var count: Int { max(1, stations.count) }
    var currentIndex: Int { min(max(current, 0), count - 1) }
    var currentName: String? { stations.indices.contains(currentIndex) ? stations[currentIndex] : nil }

    func states() -> [StationState] {
        (0..<count).map { i in
            switch outcome {
            case .approved: return .done
            case .inProgress, .returned:
                if i < currentIndex { return .done }
                if i == currentIndex { return outcome == .returned ? .returned : .current }
                return .upcoming
            }
        }
    }
}

extension LiveApprovalPath: LivePatternModel {
    func summary(now: Date, english: Bool) -> LivePatternSummary {
        let n = count, at = currentIndex
        let steps = LiveProgressData(steps: n, step: at, returned: outcome == .returned)
        switch outcome {
        case .approved:
            return LivePatternSummary(pattern: .approvalPath, hero: LiveWords.pick(english, "تم الاعتماد", "Approved"), title: nil, footnote: nil,
                                      compactValue: "", compactGlyph: "checkmark", tone: .done,
                                      progress: LiveProgressData(steps: n, step: n - 1))
        case .returned:
            return LivePatternSummary(pattern: .approvalPath, hero: LiveWords.pick(english, "أُعيد بملاحظات", "Returned"),
                                      title: currentName, footnote: LiveWords.pick(english, "المحطة \(at + 1) من \(n)", "Station \(at + 1) of \(n)"),
                                      compactValue: "", compactGlyph: "arrow.uturn.backward", tone: .attention, progress: steps)
        case .inProgress:
            return LivePatternSummary(pattern: .approvalPath, hero: currentName ?? "\(at + 1)/\(n)",
                                      title: LiveWords.pick(english, "عند", "At"),
                                      footnote: LiveWords.pick(english, "المحطة \(at + 1) من \(n)", "Station \(at + 1) of \(n)"),
                                      compactValue: "\(at + 1)/\(n)", tone: .calm, progress: steps)
        }
    }
}

// MARK: - (5) Deadline counter: three zones, and never «0:00»

struct LiveDeadlinePolicy: Equatable, Sendable {
    /// Inside this long before the target the zone is «near». The app sets its own (the plan says 24 hours for a project).
    var nearWithin: TimeInterval = 24 * 3600
}

enum LiveDeadlineZone: Int, Comparable, Equatable, Sendable {
    case comfortable = 0, near, overdue
    static func < (a: LiveDeadlineZone, b: LiveDeadlineZone) -> Bool { a.rawValue < b.rawValue }
    var tone: LiveTone {
        switch self {
        case .comfortable: return .calm
        case .near: return .attention
        case .overdue: return .urgent
        }
    }
}

struct LiveDeadline: Equatable, Sendable {
    /// When the counting began (for the timeline's «now» mark). nil: the timeline has no mark.
    var since: Date?
    var target: Date?
    var policy: LiveDeadlinePolicy

    init(since: Date? = nil, target: Date?, policy: LiveDeadlinePolicy = LiveDeadlinePolicy()) {
        self.since = since
        self.target = target
        self.policy = policy
    }

    func zone(now: Date) -> LiveDeadlineZone {
        switch LiveCountdown.display(target: target, now: now) {
        case .reached: return .overdue
        case .unknown: return .comfortable
        case let .remaining(left): return left <= max(0, policy.nearWithin) ? .near : .comfortable
        }
    }

    /// Where «now» sits between `since` and the target, 0...1. nil when it cannot be said.
    func markFraction(now: Date) -> Double? {
        guard let since, let target, target > since else { return nil }
        return LiveShapeMath.clamp01(now.timeIntervalSince(since) / target.timeIntervalSince(since))
    }

    /// When the zone next changes, so a server or the app can schedule one update. nil when it will not change again.
    func nextZoneChange(now: Date) -> Date? {
        guard let target else { return nil }
        switch zone(now: now) {
        case .comfortable: return target.addingTimeInterval(-max(0, policy.nearWithin))
        case .near: return target.addingTimeInterval(-0.5)   // the display flips to «past due» when under one second is left
        case .overdue: return nil
        }
    }

    /// The card must have been rewritten or ended by then, or the system's timer text would sit at «0:00».
    func mustRewriteBy() -> Date? { target.map { LiveCountdown.mustRewriteBy(target: $0) } }
}

extension LiveDeadline: LivePatternModel {
    func summary(now: Date, english: Bool) -> LivePatternSummary {
        let zone = zone(now: now)
        var progress = LiveProgressData(fraction: markFraction(now: now), markFraction: markFraction(now: now))
        switch LiveCountdown.display(target: target, now: now) {
        case let .remaining(left):
            let text = LiveFormat.remaining(left, english: english) ?? ""
            if let f = progress.fraction { progress.fraction = 1 - f }   // a draining gauge shows what is left
            return LivePatternSummary(pattern: .deadline, hero: text, title: LiveWords.pick(english, "باقي", "Left"), footnote: nil,
                                      compactValue: LiveFormat.remainingShort(left, english: english) ?? "", tone: zone.tone, progress: progress,
                                      stateWord: zone == .near ? LiveWords.pick(english, "قريب", "Near") : nil)
        case .reached:
            progress.fraction = 0
            progress.markFraction = progress.markFraction == nil ? nil : 1
            return LivePatternSummary(pattern: .deadline, hero: LiveWords.pick(english, "انتهى الموعد", "Past due"), title: nil, footnote: nil,
                                      compactValue: "", compactGlyph: "exclamationmark", tone: .urgent, progress: progress)
        case .unknown:
            return LivePatternSummary(pattern: .deadline, hero: "—", title: nil, footnote: nil, compactValue: "—", tone: .muted,
                                      progress: LiveProgressData(), isOld: true)
        }
    }
}

// MARK: - (6) Audio: play and pause, ±15, next, sleep timer. The kit makes no sound; the app supplies the intents.

enum LiveAudioControl: String, CaseIterable, Sendable {
    case back15, playPause, forward15, next, sleep

    /// SF Symbol names (system symbols only: no image of ours).
    func symbol(isPlaying: Bool) -> String {
        switch self {
        case .back15: return "gobackward.15"
        case .playPause: return isPlaying ? "pause.fill" : "play.fill"
        case .forward15: return "goforward.15"
        case .next: return "forward.end.fill"
        case .sleep: return "moon.zzz.fill"
        }
    }
}

struct LiveSleepTimer: Equatable, Sendable {
    enum Mode: Equatable, Sendable { case off, at(Date), endOfItem }
    var mode: Mode = .off
    /// The presets an app offers, in minutes. The end of the current item is a separate choice.
    static let presetMinutes = [5, 10, 15, 30, 45, 60]

    static func after(minutes: Int, from now: Date) -> LiveSleepTimer {
        minutes > 0 ? LiveSleepTimer(mode: .at(now.addingTimeInterval(Double(minutes) * 60))) : LiveSleepTimer()
    }

    var isActive: Bool { mode != .off }

    /// Seconds left, nil when off, at the end of the item, or when it has run out (it then ends playback, not shows `0:00`).
    func remaining(now: Date) -> TimeInterval? {
        guard case let .at(date) = mode else { return nil }
        let left = date.timeIntervalSince(now)
        return left >= 1 ? left : nil
    }

    /// True when the timer was set and its time has come.
    func hasFired(now: Date) -> Bool {
        if case let .at(date) = mode { return date.timeIntervalSince(now) < 1 }
        return false
    }
}

struct LiveAudio: Equatable, Sendable {
    /// The item's title (the app decides what may show: an article's title only, never its text).
    var title: String?
    var position: TimeInterval
    var duration: TimeInterval?
    var isPlaying: Bool
    var hasNext: Bool
    var sleep: LiveSleepTimer
    /// When `position` was true. While playing, the position moves on from it, so the card never freezes.
    var positionAsOf: Date?

    static let skipSeconds: TimeInterval = 15

    init(title: String? = nil, position: TimeInterval, duration: TimeInterval? = nil, isPlaying: Bool, hasNext: Bool = false,
         sleep: LiveSleepTimer = LiveSleepTimer(), positionAsOf: Date? = nil) {
        self.title = title
        self.position = position
        self.duration = duration
        self.isPlaying = isPlaying
        self.hasNext = hasNext
        self.sleep = sleep
        self.positionAsOf = positionAsOf
    }

    func currentPosition(now: Date) -> TimeInterval {
        var p = max(0, position.isFinite ? position : 0)
        if isPlaying, let asOf = positionAsOf { p += max(0, now.timeIntervalSince(asOf)) }
        if let duration, duration.isFinite { p = min(p, max(0, duration)) }
        return p
    }

    /// Where a skip of `delta` seconds lands (clamped to the item).
    func skipped(by delta: TimeInterval, now: Date) -> TimeInterval {
        let p = currentPosition(now: now) + delta
        return min(max(0, p), duration.map { max(0, $0) } ?? .infinity)
    }

    func isEnabled(_ control: LiveAudioControl) -> Bool {
        control == .next ? hasNext : true
    }

    func remaining(now: Date) -> TimeInterval? {
        guard let duration, duration.isFinite else { return nil }
        let left = duration - currentPosition(now: now)
        return left >= 1 ? left : nil
    }

    /// The item has played to its end (a known length, less than a second left). The card says so; it never jumps back to the full length.
    func isFinished(now: Date) -> Bool {
        guard let duration, duration.isFinite, duration >= 1 else { return false }
        return remaining(now: now) == nil
    }

    /// Playing, but nobody said when `position` was true: the card cannot move it on honestly, so it shows no time at all
    /// (a frozen number would look current). An app that plays must pass `positionAsOf`.
    var positionIsUnknown: Bool { isPlaying && positionAsOf == nil }
}

extension LiveAudio: LivePatternModel {
    func summary(now: Date, english: Bool) -> LivePatternSummary {
        if positionIsUnknown {
            return LivePatternSummary(pattern: .audio, hero: "—", title: title ?? LiveWords.pick(english, "يعمل", "Playing"), footnote: nil,
                                      compactValue: "—", tone: .muted, progress: LiveProgressData(active: false), isOld: true)
        }
        if isFinished(now: now) {
            return LivePatternSummary(pattern: .audio, hero: LiveWords.pick(english, "انتهى", "Finished"), title: title, footnote: nil,
                                      compactValue: "", compactGlyph: "checkmark", tone: .done,
                                      progress: LiveProgressData(fraction: 1, active: false))
        }
        let pos = currentPosition(now: now)
        let fraction = duration.flatMap { $0 > 0 ? pos / $0 : nil }
        let progress = LiveProgressData(fraction: fraction, active: isPlaying)
        let value = remaining(now: now).flatMap { LiveCountdown.clock($0) } ?? LiveFormat.elapsed(pos)
        var footnote: String?
        if let left = sleep.remaining(now: now), let clock = LiveCountdown.clock(left) {
            footnote = LiveWords.pick(english, "نوم بعد \(clock)", "Sleep in \(clock)")
        } else if sleep.mode == .endOfItem {
            footnote = LiveWords.pick(english, "نوم عند نهاية المقطع", "Sleep at the end")
        }
        return LivePatternSummary(pattern: .audio, hero: value, title: title ?? LiveWords.pick(english, isPlaying ? "يعمل" : "متوقف", isPlaying ? "Playing" : "Paused"),
                                  footnote: footnote, compactValue: value, tone: isPlaying ? .calm : .muted, progress: progress)
    }
}

// MARK: - (7) Handoff to the widget: after the card ends, what the widget shows next

struct LiveWidgetNext: Equatable, Sendable {
    /// What the widget shows after the card. Counts and dates only: no text a person wrote.
    enum Content: Equatable, Sendable {
        case countdown(to: Date)
        case count(Int)
        /// Quiet: nothing is waiting.
        case calm
    }
    /// The widget's kind id (a static label, the same rules as a metrics kind).
    var widgetKind: String
    var content: Content
    /// After this the widget must not show `content` any more.
    var showUntil: Date?
    /// An SF Symbol name for the widget, if the app wants one.
    var symbol: String?
}

enum LiveHandoffPlan: Equatable, Sendable {
    /// Reload the widget `widgetKind` at `at`, with `content`.
    case reload(widgetKind: String, at: Date, content: LiveWidgetNext.Content)
    case none(Reason)
    enum Reason: Equatable, Sendable { case cardStillLive, nothingNext, badWidgetKind, expired }
}

enum LiveHandoff {
    /// The widget continues where the card stops: it reloads when the card's final state leaves the screen.
    /// Never hands over a countdown whose time has come or a content past its `showUntil` (rule 13: no `0:00`).
    static func plan(cardIsFinal: Bool, finalAt: Date?, next: LiveWidgetNext?, now: Date,
                     policy: LiveLifetimePolicy = LiveLifetimePolicy()) -> LiveHandoffPlan {
        guard cardIsFinal else { return .none(.cardStillLive) }
        guard let next else { return .none(.nothingNext) }
        guard LiveMetrics.cleanKind(next.widgetKind) != nil else { return .none(.badWidgetKind) }
        if let until = next.showUntil, until <= now { return .none(.expired) }
        if case let .countdown(date) = next.content, LiveCountdown.display(target: date, now: now) == .reached { return .none(.expired) }
        let reloadAt = finalAt.map { LiveLifetime.dismissalDate(finalAt: $0, now: now, policy: policy) } ?? now
        return .reload(widgetKind: next.widgetKind, at: max(now, reloadAt), content: next.content)
    }
}

// MARK: - (8) Broadcast: one batch to a group (model only; the server does the sending)

/// A broadcast channel, one per group (a committee). Its id is a static label, never a person's id or name.
struct LiveBroadcastChannel: Equatable, Sendable {
    let id: String
    /// `allowed`: the channels the app registered. When given, any other id is refused: the shape check alone lets a plain word
    /// that happens to be a name through.
    init?(_ raw: String, allowed: Set<String>? = nil) {
        guard let clean = LiveMetrics.cleanKind(raw) else { return nil }
        if let allowed, !allowed.contains(clean) { return nil }
        id = clean
    }
}

enum LiveBroadcastDecision: Equatable, Sendable {
    case send
    case skip(Reason)
    enum Reason: Equatable, Sendable { case duplicate, older, tooSoon(retryAt: Date) }
}

/// Remembers, per channel, the last batch that went out, so one event sends one batch and a burst is coalesced.
struct LiveBroadcastGate: Codable, Equatable, Sendable {
    private var lastSequence: [String: Int] = [:]
    private var lastSentAt: [String: Date] = [:]
    static let maxChannels = 64

    init() {}

    /// `sequence` rises with each new state of the channel (the server's counter). Same or lower: not sent again.
    /// A newer state inside `minInterval` of the last batch waits (`tooSoon`): the group is not spammed.
    func decide(channel: LiveBroadcastChannel, sequence: Int, now: Date, minInterval: TimeInterval = 5) -> LiveBroadcastDecision {
        if let last = lastSequence[channel.id] {
            if sequence == last { return .skip(.duplicate) }
            if sequence < last { return .skip(.older) }
        }
        if let stored = lastSentAt[channel.id] {
            let at = min(stored, now)   // a time in the future (clock skew) counts as now: the wait is never longer than `minInterval`
            if now.timeIntervalSince(at) < minInterval { return .skip(.tooSoon(retryAt: at.addingTimeInterval(minInterval))) }
        }
        return .send
    }

    /// Records a batch that went out. When the table is full the channel that sent least recently is forgotten, so the newest
    /// channel is always remembered (the gate never fails open: a channel it cannot remember would be sent twice).
    /// Returns true when an older channel was forgotten to make room.
    @discardableResult
    mutating func recordSent(channel: LiveBroadcastChannel, sequence: Int, now: Date) -> Bool {
        var evicted = false
        if lastSequence[channel.id] == nil, lastSequence.count >= Self.maxChannels {
            let oldest = lastSentAt.min { ($0.value, $0.key) < ($1.value, $1.key) }?.key
                ?? lastSequence.keys.sorted().first
            if let oldest { lastSequence[oldest] = nil; lastSentAt[oldest] = nil; evicted = true }
        }
        lastSequence[channel.id] = max(sequence, lastSequence[channel.id] ?? sequence)
        lastSentAt[channel.id] = now
        return evicted
    }

    /// Splits a recipient list into batches no larger than `maximum` (a platform or cost limit the app knows). Keeps order, drops
    /// repeats, and never returns an empty batch.
    static func batches<T: Hashable>(_ recipients: [T], maximum: Int) -> [[T]] {
        guard maximum > 0 else { return [] }
        var seen = Set<T>(), unique: [T] = []
        for r in recipients where seen.insert(r).inserted { unique.append(r) }
        return stride(from: 0, to: unique.count, by: maximum).map { Array(unique[$0..<min($0 + maximum, unique.count)]) }
    }
}

// MARK: - (9) Stand mode: the giant layout read from far away

enum LiveStandScale {
    /// The hero's font size in points for a stand screen of this size. The text is fitted so it never wraps or clips: the
    /// narrower the screen or the longer the hero, the smaller (never below `floor`, never above `ceiling`).
    static func heroSize(width: Double, height: Double, characters: Int, floor: Double = 56, ceiling: Double = 420) -> Double {
        let n = Double(max(1, characters))
        let byHeight = height * 0.45
        let byWidth = (width * 0.86) / (n * 0.58)   // a digit is about 0.58 em wide in the rounded system font
        return min(ceiling, max(floor, min(byHeight, byWidth)))
    }
}
