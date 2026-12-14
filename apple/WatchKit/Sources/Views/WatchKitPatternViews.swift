#if os(watchOS)
import SwiftUI

// MARK: - The reusable pieces: one hero each, nothing that moves every second except the system's own count
//
// Always-On: with `isLuminanceReduced` the live count is replaced by a still coarse value and rings stop drawing.

// MARK: Deadline counter face (three colours)

struct WatchDeadlineFace: View {
    let deadline: Date
    let readAt: Date
    let now: Date
    let words: WatchKitWords
    let zone: TimeZone
    /// The word for a moment that has come (e.g. «حان الآن»).
    let reachedText: String
    var near: TimeInterval = 24 * 3600

    @Environment(\.isLuminanceReduced) private var dimmed
    @Environment(\.watchKitTheme) private var theme

    private var tone: WatchTone { WatchDeadline.tone(deadline: deadline, now: now, near: near) }

    var body: some View {
        let color = theme.color(for: tone)
        switch WatchKitFreshness.counter(to: deadline, now: now, readAt: readAt) {
        case .counting(let range):
            if dimmed {
                Text(WatchDeadline.coarse(deadline.timeIntervalSince(now), words: words))
                    .font(.system(.title2, design: .rounded).weight(.semibold))
                    .foregroundStyle(color)
            } else {
                Text(timerInterval: range, countsDown: true)
                    .font(.system(.title2, design: .rounded).weight(.semibold).monospacedDigit())
                    .foregroundStyle(color)
                    .clockDirection()
            }
        case .reached:
            Text(reachedText)
                .font(.system(.title3, design: .rounded).weight(.semibold))
                .foregroundStyle(theme.color(for: .late))
        case .unavailable:
            Text(WatchKitFreshness.updatedLine(readAt, now: now, zone: zone, words: words))
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }
}

// MARK: «Count waiting» badge

struct WatchCountBadge: View {
    let count: Int
    var oldestAge: TimeInterval?
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        let heat = WatchWaiting.heat(count: count, oldestAge: oldestAge)
        Text(verbatim: WatchWaiting.shown(count))
            .font(.system(.title2, design: .rounded).weight(.bold).monospacedDigit())
            .foregroundStyle(.black)
            .padding(.horizontal, 10)
            .padding(.vertical, 2)
            .background { Capsule().fill(theme.color(for: heat)) }
            .clockDirection()
    }
}

// MARK: Queue position arc

struct WatchQueueArc: View {
    let position: WatchQueuePosition
    let words: WatchKitWords
    @Environment(\.isLuminanceReduced) private var dimmed
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        ZStack {
            Circle().stroke(Color.white.opacity(0.15), lineWidth: 8)
            Circle()
                .trim(from: 0, to: position.fraction)
                .stroke(position.isTurn ? theme.highlight : theme.accent, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Text(words.ahead(position.ahead))
                .font(.system(position.isTurn ? .headline : .title2, design: .rounded).weight(.bold))
                .minimumScaleFactor(0.6)
                .lineLimit(2)
                .multilineTextAlignment(.center)
                .padding(10)
        }
        .opacity(dimmed ? 0.8 : 1)
    }
}

// MARK: Numbered steps

struct WatchStepsView: View {
    let steps: WatchSteps
    let words: WatchKitWords
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(words.step(steps.current, of: steps.total))
                .font(.caption2.weight(.semibold))
                .foregroundStyle(theme.accent)
            ProgressView(value: steps.fraction)
                .tint(theme.highlight)
        }
    }
}

// MARK: Approval track

struct WatchApprovalTrackView: View {
    let track: WatchApprovalTrack
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        HStack(spacing: 6) {
            ForEach(Array(track.stations.enumerated()), id: \.offset) { index, station in
                mark(station)
                if index < track.count - 1 {
                    Rectangle().fill(Color.white.opacity(0.25)).frame(height: 2)
                }
            }
        }
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private func mark(_ station: WatchApprovalTrack.Station) -> some View {
        switch station {
        case .done: Circle().fill(theme.accent).frame(width: 10, height: 10)
        case .current: Circle().fill(theme.highlight).frame(width: 14, height: 14)
        case .returned: Circle().fill(theme.late).frame(width: 14, height: 14)
        case .upcoming: Circle().strokeBorder(theme.accent, lineWidth: 2).frame(width: 10, height: 10)
        }
    }
}

// MARK: Group progress «س من ص»

struct WatchGroupProgressView: View {
    let progress: WatchGroupProgress
    let words: WatchKitWords
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(progress.text(words))
                .font(.system(.title3, design: .rounded).weight(.semibold).monospacedDigit())
                .foregroundStyle(progress.isComplete ? theme.highlight : .primary)
            ProgressView(value: progress.fraction)
                .tint(progress.isComplete ? theme.highlight : theme.accent)
        }
    }
}

// MARK: Timer with silent haptics

/// Runs the cues of a timer: waits for each moment and taps once through the kit's single haptic function.
@MainActor
final class WatchKitTimerRunner: ObservableObject {
    @Published private(set) var startedAt: Date?
    private var task: Task<Void, Never>?
    private var taken: Set<String> = []

    /// Cues are user-started taps: once per event id, not silenced by quiet hours (the person started the timer).
    /// If the app wakes late, only the one current cue plays; a cue that passed more than `WatchTimerCues.staleAfter` ago never does.
    func start(_ cues: WatchTimerCues, at start: Date = Date()) {
        stop()
        startedAt = start
        taken = []
        task = Task { [weak self] in
            for cue in cues.cues {
                let wait = start.addingTimeInterval(cue.at).timeIntervalSinceNow
                if wait > 0 { try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000)) }
                guard !Task.isCancelled, let self else { return }
                let r = cues.resume(at: Date().timeIntervalSince(start), taken: self.taken)
                self.taken.formUnion(r.consume.map(\.id))
                if let play = r.play { WatchKitHaptic.play(play.kind, .userStarted(play.id)) }
            }
        }
    }

    func stop() {
        task?.cancel()
        task = nil
        startedAt = nil
    }
}

struct WatchKitTimerView: View {
    let cues: WatchTimerCues
    let startedAt: Date
    @Environment(\.isLuminanceReduced) private var dimmed
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        if dimmed {
            Image(systemName: "timer").font(.title2).foregroundStyle(theme.accent)
        } else {
            VStack(spacing: 4) {
                Text(timerInterval: startedAt...startedAt.addingTimeInterval(max(cues.target, 1)), countsDown: false)
                    .font(.system(.title2, design: .rounded).weight(.semibold).monospacedDigit())
                    .foregroundStyle(theme.highlight)
                    .clockDirection()
                ProgressView(timerInterval: startedAt...startedAt.addingTimeInterval(max(cues.target, 1)), countsDown: false) {
                    EmptyView()
                } currentValueLabel: {
                    EmptyView()
                }
                .tint(theme.accent)
            }
        }
    }
}

// MARK: Open on the phone

/// «افتح على الآيفون»: one tap marks the route as the watch's current activity, so the iPhone offers it (Handoff).
struct WatchOpenOnPhone: View {
    let route: String
    let activityType: String
    let words: WatchKitWords
    @State private var active = false

    var body: some View {
        Button {
            active = true
            // The activity is offered for a moment, then withdrawn, so the next tap offers it again.
            Task { try? await Task.sleep(nanoseconds: 30_000_000_000); active = false }
        } label: {
            Label(words.openOnPhone, systemImage: "iphone")
        }
        .userActivity(activityType, isActive: active) { activity in
            activity.isEligibleForHandoff = true
            activity.userInfo = [WatchHandoff.routeKey: WatchHandoff.route(route) ?? ""]
            activity.title = words.openOnPhone
        }
    }
}
// MARK: Quiet hours, chosen by the person (default 22:00–07:00; kept on this watch only)

/// One row for an app's list: «وقت الهدوء 22:00–07:00», opening the screen below.
struct WatchKitQuietHoursLink: View {
    let arabic: Bool
    @State private var quiet = WatchQuietHours.chosen()

    var body: some View {
        NavigationLink {
            WatchKitQuietHoursSettings(arabic: arabic)
        } label: {
            Label {
                VStack(alignment: .leading, spacing: 2) {
                    Text(arabic ? "وقت الهدوء" : "Quiet hours")
                    Text(quiet.enabled ? quiet.span : (arabic ? "متوقف" : "Off"))
                        .font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                }
            } icon: {
                Image(systemName: "moon.zzz")
            }
        }
        .onAppear { quiet = WatchQuietHours.chosen() }
    }
}

/// The same row for a page that has no navigation stack around it (a vertical TabView): the screen opens as a sheet.
struct WatchKitQuietHoursButton: View {
    let arabic: Bool
    @State private var open = false
    @State private var quiet = WatchQuietHours.chosen()

    var body: some View {
        Button { open = true } label: {
            Label {
                VStack(alignment: .leading, spacing: 2) {
                    Text(arabic ? "وقت الهدوء" : "Quiet hours")
                    Text(quiet.enabled ? quiet.span : (arabic ? "متوقف" : "Off"))
                        .font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                }
            } icon: {
                Image(systemName: "moon.zzz")
            }
        }
        .sheet(isPresented: $open, onDismiss: { quiet = WatchQuietHours.chosen() }) {
            NavigationStack { WatchKitQuietHoursSettings(arabic: arabic) }
        }
    }
}

/// The person picks when the watch stays still. A tap that falls in these hours is skipped, never saved for later.
struct WatchKitQuietHoursSettings: View {
    let arabic: Bool
    @State private var quiet = WatchQuietHours.chosen()

    var body: some View {
        Form {
            Toggle(arabic ? "وقت الهدوء" : "Quiet hours", isOn: $quiet.enabled)
            if quiet.enabled {
                Picker(arabic ? "من" : "From", selection: $quiet.startMinute) { hours }
                Picker(arabic ? "إلى" : "Until", selection: $quiet.endMinute) { hours }
            }
            Text(arabic ? "لا تهتز الساعة في هذا الوقت." : "The watch won't tap in these hours.")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .navigationTitle(arabic ? "الهدوء" : "Quiet")
        .onChange(of: quiet) { _, chosen in WatchQuietHours.choose(chosen) }
    }

    @ViewBuilder private var hours: some View {
        ForEach(0..<24, id: \.self) { h in
            Text(WatchQuietHours.clock(h * 60)).monospacedDigit().tag(h * 60)
        }
    }
}

#endif
