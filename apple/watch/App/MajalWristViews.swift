import SwiftUI

// MARK: - One screen (level ب): the one thing this role waits for, a second line at most, and «افتح على الآيفون»
//
// A consumer: the launch they follow (a countdown, then «مفتوح الآن») or their order's status.
// A creator: what waits for their decision, and how much of their launch's cap is sold (a share).
// A facility owner: what waits for their decision, and the orders to hand over.
// Operations, chef, support: the orders to hand over and how long the oldest has waited.
// A supervisor: the decisions waiting in the queues.
// One hero per screen; nothing redraws each second except the system's own count, which stops on the dimmed Always-On display.

struct MajalRootView: View {
    @ObservedObject private var receiver = WatchReceiver.shared
    @Environment(\.scenePhase) private var scenePhase
    private let text = MajalWristText.current

    var body: some View {
        TimelineView(.everyMinute) { context in
            MainPage(snapshot: receiver.snapshot, now: context.date, text: text)
        }
        .containerBackground(MajalWristStyle.field, for: .navigation)
        .tint(MajalWristStyle.brass)
        .watchKitTheme(MajalWristStyle.theme)
        .watchLanguage(arabic: text.arabic)
        .onAppear { receiver.ask(); MajalWristHaptics.shared.watchWhileVisible() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { receiver.ask(); MajalWristHaptics.shared.watchWhileVisible() } else { MajalWristHaptics.shared.stopWatching() }
        }
        .onChange(of: receiver.snapshot) { _, _ in Task { await MajalWristHaptics.shared.runDue() } }
    }
}

private struct MainPage: View {
    let snapshot: WatchSnapshot?
    let now: Date
    let text: MajalWristText
    private let handoff = WatchHandoff.activityType(bundleID: "com.dralfailakawi.majal")

    var body: some View {
        let face = MajalWrist.face(snapshot, at: now)
        let role = MajalWrist.facts(of: snapshot).role
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    hero(face)
                    if let extra = MajalWrist.extra(snapshot, at: now) {
                        ExtraRow(face: extra, now: now, text: text)
                    }
                    if let route = MajalWrist.route(for: face, role: role) {
                        WatchOpenOnPhone(route: route, activityType: handoff, words: text.kit)
                    }
                    if let s = snapshot, s.status == .signedIn {
                        WatchKitUpdatedLine(readAt: s.readAt, now: now, zone: s.timeZone, words: text.kit)
                    }
                    WatchKitQuietHoursLink(arabic: text.kit.arabic)
                }
                .padding(.horizontal, 2)
            }
            .navigationTitle(text.appName)
        }
    }

    @ViewBuilder
    private func hero(_ face: MajalFace) -> some View {
        switch face {
        case .opensAt(let t):
            Card(symbol: MajalWristStyle.launchSymbol, heading: text.opensIn) {
                WatchDeadlineFace(deadline: t, readAt: snapshot?.readAt ?? now, now: now, words: text.kit, zone: snapshot?.timeZone ?? .current,
                                  reachedText: text.reached, near: 3600)
                Text(text.opensAtClock(WatchKitFreshness.clock(t, zone: snapshot?.timeZone ?? .current)))
                    .font(.footnote).foregroundStyle(.secondary)
            }
        case .openNow(let n):
            Card(symbol: MajalWristStyle.launchSymbol, heading: text.openNowTitle) {
                Text(text.openNow(n)).font(.headline).fixedSize(horizontal: false, vertical: true)
            }
        case .order(let o):
            Card(symbol: MajalWristStyle.symbol(for: face), heading: text.myOrder) {
                Text(text.order(o)).font(.system(.title3, design: .rounded).weight(.semibold))
                WatchApprovalTrackView(track: WatchApprovalTrack(count: 2, current: o == .handedOver ? 1 : 0, finished: o == .handedOver))
            }
        case .decisions(let n):
            Card(symbol: MajalWristStyle.decideSymbol, heading: text.decisionsTitle) {
                WatchCountBadge(count: n, oldestAge: nil)
                Text(text.decideOnPhone).font(.footnote).foregroundStyle(.secondary)
            }
        case .handover, .sold:
            ExtraRow(face: face, now: now, text: text, isHero: true)
        case .clear(let r):
            WatchKitStateCard(symbol: MajalWristStyle.symbol(for: face),
                              lines: r == .finance || r == .otherStaff
                                ? .init(title: text.nothingForWrist, detail: text.nothingForWristDetail, footnote: nil)
                                : .init(title: text.nothingWaits, detail: nil, footnote: nil))
        case .state(let day):
            if let lines = text.card(for: day, now: now, zone: snapshot?.timeZone ?? .current) {
                WatchKitStateCard(symbol: MajalWristStyle.symbol(for: day), lines: lines)
            }
        }
    }
}

/// The orders to hand over, or a creator's launch: as the hero, or as the screen's one second line.
private struct ExtraRow: View {
    let face: MajalFace
    let now: Date
    let text: MajalWristText
    var isHero = false
    @Environment(\.isLuminanceReduced) private var dimmed
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        switch face {
        case .handover(let n, let since):
            Card(symbol: MajalWristStyle.handoverSymbol, heading: text.handoverTitle, quiet: !isHero) {
                WatchCountBadge(count: n, oldestAge: since.map { now.timeIntervalSince($0) })
                if let since, since <= now {
                    Text(text.oldestWaiting).font(.caption2).foregroundStyle(.secondary)
                    if dimmed {
                        Text(text.kit.duration(now.timeIntervalSince(since))).font(.footnote).foregroundStyle(theme.highlight)
                    } else {
                        Text(timerInterval: since...since.addingTimeInterval(24 * 3600), countsDown: false)
                            .font(.footnote.monospacedDigit()).foregroundStyle(theme.highlight).clockDirection()
                    }
                }
            }
        case .sold(let p):
            Card(symbol: MajalWristStyle.soldSymbol, heading: text.myLaunch, quiet: !isHero) {
                Text(verbatim: p >= 100 ? text.soldOut : text.percent(p))
                    .font(.system(isHero ? .title2 : .headline, design: .rounded).weight(.semibold).monospacedDigit())
                    .foregroundStyle(theme.highlight)
                ProgressView(value: Double(min(max(p, 0), 100)) / 100).tint(theme.accent)
                Text(text.sold(p)).font(.caption2).foregroundStyle(.secondary)
            }
        default:
            EmptyView()
        }
    }
}

private struct Card<Content: View>: View {
    let symbol: String
    let heading: String
    var quiet = false
    @ViewBuilder let content: Content
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(heading, systemImage: symbol)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(theme.accent)
            content
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background { RoundedRectangle(cornerRadius: 16, style: .continuous).fill(quiet ? theme.card.opacity(0.6) : theme.card) }
    }
}
