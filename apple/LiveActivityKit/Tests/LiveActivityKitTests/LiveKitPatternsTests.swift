// LiveActivityKit — shared across the apps. Do not edit in one repository only: see README.md.
import XCTest
@testable import LiveActivityKit
#if canImport(SwiftUI)
import SwiftUI
#endif

final class LiveKitPatternsTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    private func at(_ s: TimeInterval) -> Date { t0.addingTimeInterval(s) }

    // MARK: shape math

    func testShapeMathClampsAndMirrors() {
        XCTAssertEqual(LiveShapeMath.clamp01(-1), 0)
        XCTAssertEqual(LiveShapeMath.clamp01(2), 1)
        XCTAssertEqual(LiveShapeMath.clamp01(.nan), 0)
        XCTAssertEqual(LiveShapeMath.x(0.25, width: 100, rtl: false), 25)
        XCTAssertEqual(LiveShapeMath.x(0.25, width: 100, rtl: true), 75)
        let ltr = LiveShapeMath.centers(count: 3, width: 100, inset: 10, rtl: false)
        XCTAssertEqual(ltr, [10, 50, 90])
        XCTAssertEqual(LiveShapeMath.centers(count: 3, width: 100, inset: 10, rtl: true), [90, 50, 10])
        XCTAssertEqual(LiveShapeMath.centers(count: 1, width: 100, inset: 10, rtl: false), [50])
        XCTAssertEqual(LiveShapeMath.centers(count: 0, width: 100, inset: 10, rtl: false), [])
        XCTAssertEqual(LiveShapeMath.arcEndDegrees(0.5), 180)
        let top = LiveShapeMath.orbitOffset(0, radius: 10)
        XCTAssertEqual(top.dx, 0, accuracy: 1e-9); XCTAssertEqual(top.dy, -10, accuracy: 1e-9)
        let right = LiveShapeMath.orbitOffset(0.25, radius: 10)
        XCTAssertEqual(right.dx, 10, accuracy: 1e-9); XCTAssertEqual(right.dy, 0, accuracy: 1e-9)
        XCTAssertEqual(LiveShapeMath.litTiles(.calm), 1)
        XCTAssertEqual(LiveShapeMath.litTiles(.hot), 3)
        XCTAssertEqual(LiveShapeMath.drainWidth(remaining: 0.5, width: 80), 40)
        let still = LiveShapeMath.waveHeights(count: 5, active: false)
        XCTAssertEqual(Set(still).count, 1, "a paused wave is flat")
        let moving = LiveShapeMath.waveHeights(count: 30, active: true)
        XCTAssertTrue(moving.allSatisfy { $0 > 0 && $0 <= 1 })
        XCTAssertEqual(moving, LiveShapeMath.waveHeights(count: 30, active: true), "no randomness")
    }

    func testProgressDataResolvesFromTheStep() {
        XCTAssertEqual(LiveProgressData(fraction: 0.4).resolvedFraction, 0.4)
        XCTAssertEqual(LiveProgressData(fraction: 7).resolvedFraction, 1)
        XCTAssertEqual(LiveProgressData(steps: 5, step: 2).resolvedFraction, 0.5)
        XCTAssertEqual(LiveProgressData(steps: 5, step: 99).resolvedFraction, 1)
        XCTAssertNil(LiveProgressData().resolvedFraction)
        XCTAssertNil(LiveProgressData(steps: 1).resolvedFraction)
    }

    func testFormatsUseLatinDigitsAndNeverZeroZero() {
        XCTAssertEqual(LiveFormat.remaining(754, english: true), "12:34")
        XCTAssertEqual(LiveFormat.remaining(3 * 3600 + 5 * 60, english: true), "3h 5m")
        XCTAssertEqual(LiveFormat.remaining(3 * 3600 + 5 * 60, english: false), "3س 5د")
        XCTAssertEqual(LiveFormat.remaining(2 * 86_400 + 4 * 3600, english: false), "2ي 4س")
        XCTAssertEqual(LiveFormat.remainingShort(3 * 3600 + 5 * 60, english: true), "3h")
        XCTAssertEqual(LiveFormat.remainingShort(2 * 86_400, english: false), "2ي")
        XCTAssertEqual(LiveFormat.remainingShort(90, english: true), "1:30")
        XCTAssertNil(LiveFormat.remainingShort(0.2, english: true))
        XCTAssertNil(LiveFormat.remaining(0.5, english: true))
        XCTAssertNil(LiveFormat.remaining(0, english: false))
        XCTAssertNil(LiveFormat.remaining(.nan, english: false))
        XCTAssertEqual(LiveFormat.elapsed(0), "0:00")
        XCTAssertEqual(LiveFormat.elapsed(3725), "1:02:05")
        XCTAssertEqual(LiveFormat.age(30, english: true), "<1 min")
        XCTAssertEqual(LiveFormat.age(12 * 60, english: false), "12 د")
        XCTAssertEqual(LiveFormat.age(3 * 3600, english: true), "3 h")
        XCTAssertEqual(LiveFormat.age(2 * 86_400, english: true), "2 d")
        XCTAssertEqual(LiveFormat.percent(0.999), 99)
        XCTAssertEqual(LiveFormat.percent(-3), 0)
    }

    // MARK: (1) long job

    func testLongJobNeverShowsAFrozenZeroPercent() {
        let job = LiveLongJob(stages: ["a", "b", "c", "d"], stage: 0)
        XCTAssertNil(job.overallFraction)
        XCTAssertEqual(job.state(now: t0), .indeterminate(stage: 1, of: 4))
        XCTAssertEqual(job.summary(now: t0, english: true).hero, "1/4")
        // 0 inside stage 0 is still «unknown», not 0%
        XCTAssertEqual(LiveLongJob(stages: ["a", "b"], stage: 0, stageFraction: 0).state(now: t0), .indeterminate(stage: 1, of: 2))
        // a tiny amount rounds to 0%: still shown as the stage
        XCTAssertEqual(LiveLongJob(stages: Array(repeating: "s", count: 50), stage: 0, stageFraction: 0.01).state(now: t0), .indeterminate(stage: 1, of: 50))
    }

    func testLongJobPercentIsOverallAndNeverHundredBeforeReady() {
        let job = LiveLongJob(stages: ["a", "b", "c", "d"], stage: 1, stageFraction: 0.5)
        XCTAssertEqual(job.state(now: t0), .working(percent: 37, stage: 2, of: 4))
        let almost = LiveLongJob(stages: ["a", "b"], stage: 1, stageFraction: 1)
        XCTAssertEqual(almost.state(now: t0), .working(percent: 99, stage: 2, of: 2))
        XCTAssertEqual(almost.summary(now: t0, english: false).hero, "99%")
        let beyond = LiveLongJob(stages: ["a", "b"], stage: 9, stageFraction: 5)
        XCTAssertEqual(beyond.state(now: t0), .working(percent: 99, stage: 2, of: 2))
        let ready = LiveLongJob(stages: ["a", "b"], stage: 1, isReady: true)
        XCTAssertEqual(ready.state(now: t0), .ready)
        let s = ready.summary(now: t0, english: false)
        XCTAssertEqual(s.hero, "جاهز")
        XCTAssertEqual(s.tone, .done)
        XCTAssertEqual(s.compactGlyph, "checkmark")
        XCTAssertEqual(s.progress.resolvedFraction, 1)
    }

    func testLongJobWithoutMeasuredProgressDoesNotInventAPercentage() {
        let job = LiveLongJob(stages: ["a", "b", "c"], stage: 1)
        XCTAssertNil(job.overallFraction)
        XCTAssertEqual(job.state(now: t0), .indeterminate(stage: 2, of: 3))
        XCTAssertEqual(job.summary(now: t0, english: true).hero, "2/3")
        XCTAssertNil(LiveLongJob(stages: ["a", "b"], stage: 1, stageFraction: .nan).overallFraction)
    }

    func testLongJobGoesOldAndThenHidesTheNumber() {
        let job = LiveLongJob(stages: ["a", "b"], stage: 1, stageFraction: 0.5, staleDate: at(100))
        XCTAssertEqual(job.state(now: at(50)), .working(percent: 75, stage: 2, of: 2))
        XCTAssertEqual(job.state(now: at(101)), .stale(percent: 75, stage: 2, of: 2))
        XCTAssertEqual(job.state(now: at(100 + 31 * 60)), .stale(percent: nil, stage: 2, of: 2))
        let old = job.summary(now: at(200), english: true)
        XCTAssertTrue(old.isOld)
        XCTAssertEqual(old.tone, .muted)
        XCTAssertEqual(old.footnote, "Last update is old")
        XCTAssertFalse(old.progress.active)
        let hidden = job.summary(now: at(100 + 31 * 60), english: true)
        XCTAssertEqual(hidden.compactValue, "—")
        XCTAssertFalse(hidden.hero.contains("%"))
        XCTAssertNil(hidden.progress.resolvedFraction)
        XCTAssertEqual(hidden.progress.steps, 0)
        // a ready job is ready even past its stale date
        XCTAssertEqual(LiveLongJob(stages: ["a"], isReady: true, staleDate: at(-1)).state(now: t0), .ready)
        // bad input does not crash
        XCTAssertEqual(LiveLongJob(stages: [], stage: -4).state(now: t0), .indeterminate(stage: 1, of: 1))
    }

    // MARK: (2) shared card

    func testSharedCardIsTheSameForEveryParticipantAndHasNoNames() {
        let a = LiveSharedCard(participants: 5, completed: 3, status: .inProgress)
        let b = LiveSharedCard(participants: 5, completed: 3, status: .inProgress)
        XCTAssertEqual(a.fingerprint, b.fingerprint)
        XCTAssertEqual(a.summary(now: t0, english: false), b.summary(now: at(5), english: false))
        XCTAssertEqual(a.summary(now: t0, english: false).hero, "3/5")
        XCTAssertNotEqual(a.fingerprint, LiveSharedCard(participants: 5, completed: 4, status: .inProgress).fingerprint)
        XCTAssertEqual(LiveSharedCard(participants: 6).summary(now: t0, english: true).hero, "6")
        XCTAssertEqual(LiveSharedCard(participants: 6).summary(now: t0, english: true).title, "Joined")
    }

    func testSharedCardClampsAndEnds() {
        let c = LiveSharedCard(participants: -2, completed: 9)
        XCTAssertEqual(c.participants, 0)
        XCTAssertEqual(c.completed, 0)
        XCTAssertNil(c.fraction)
        XCTAssertEqual(LiveSharedCard(participants: 4, completed: 9, status: .open).completed, 4)
        let done = LiveSharedCard(participants: 4, completed: 4, status: .complete).summary(now: t0, english: false)
        XCTAssertEqual(done.hero, "اكتمل"); XCTAssertEqual(done.tone, .done)
        let closed = LiveSharedCard(participants: 4, completed: 2, status: .closed).summary(now: t0, english: true)
        XCTAssertEqual(closed.hero, "Closed"); XCTAssertEqual(closed.tone, .muted); XCTAssertFalse(closed.progress.active)
    }

    // MARK: (3) queue

    func testQueueHeatWarmsInThreeBands() {
        let q = { (waited: TimeInterval) in LiveQueue(count: 3, oldestSince: self.t0.addingTimeInterval(-waited)) }
        XCTAssertEqual(q(5 * 60).heat(now: t0), .calm)
        XCTAssertEqual(q(10 * 60).heat(now: t0), .warm)
        XCTAssertEqual(q(29 * 60).heat(now: t0), .warm)
        XCTAssertEqual(q(30 * 60).heat(now: t0), .hot)
        XCTAssertEqual(LiveQueue(count: 3).heat(now: t0), .calm, "unknown age stays calm")
        XCTAssertLessThan(LiveHeat.calm, LiveHeat.hot)
        XCTAssertEqual(LiveHeat.warm.tone, .attention)
        // a policy with hot before warm cannot invert the bands
        XCTAssertEqual(LiveHeatPolicy(warmAfter: 600, hotAfter: 60).heat(waited: 300), .calm)
        XCTAssertEqual(LiveHeatPolicy(warmAfter: 600, hotAfter: 60).heat(waited: 700), .hot)
    }

    func testQueueSummaryAndNextChange() {
        let q = LiveQueue(count: 4, oldestSince: at(-14 * 60))
        let s = q.summary(now: t0, english: true)
        XCTAssertEqual(s.hero, "4"); XCTAssertEqual(s.compactValue, "4")
        XCTAssertEqual(s.footnote, "Oldest 14 min")
        XCTAssertEqual(s.progress.heat, .warm); XCTAssertEqual(s.tone, .attention)
        XCTAssertEqual(q.summary(now: t0, english: false).footnote, "الأقدم منذ 14 د")
        XCTAssertEqual(LiveQueue(count: 1, oldestSince: at(-60)).nextHeatChange(now: t0), at(-60 + 600))
        XCTAssertEqual(q.nextHeatChange(now: t0), at(-14 * 60 + 1800))
        XCTAssertNil(LiveQueue(count: 1, oldestSince: at(-3600)).nextHeatChange(now: t0))
        XCTAssertNil(LiveQueue(count: 1).nextHeatChange(now: t0))
        XCTAssertTrue(LiveQueue(count: -3).isEmpty)
        // an old number is shown as old, never as current
        let old = LiveQueue(count: 4, oldestSince: at(-14 * 60), staleDate: at(-1)).summary(now: t0, english: true)
        XCTAssertTrue(old.isOld); XCTAssertEqual(old.tone, .muted); XCTAssertEqual(old.footnote, "Last update is old")
    }

    // MARK: (4) approval path

    func testApprovalPathLightsOneStation() {
        let p = LiveApprovalPath(stations: ["a", "b", "c", "d"], current: 1)
        XCTAssertEqual(p.states(), [.done, .current, .upcoming, .upcoming])
        XCTAssertEqual(LiveApprovalPath(stations: ["a", "b", "c"], current: 1, outcome: .returned).states(), [.done, .returned, .upcoming])
        XCTAssertEqual(LiveApprovalPath(stations: ["a", "b"], current: 0, outcome: .approved).states(), [.done, .done])
        XCTAssertEqual(LiveApprovalPath(stations: ["a", "b"], current: 9).currentIndex, 1)
        XCTAssertEqual(LiveApprovalPath(stations: [], current: -3).states(), [.current])
        let s = p.summary(now: t0, english: true)
        XCTAssertEqual(s.hero, "b"); XCTAssertEqual(s.compactValue, "2/4"); XCTAssertEqual(s.footnote, "Station 2 of 4")
        XCTAssertEqual(s.progress.step, 1); XCTAssertEqual(s.progress.steps, 4)
        let back = LiveApprovalPath(stations: ["a", "b"], current: 1, outcome: .returned).summary(now: t0, english: false)
        XCTAssertEqual(back.hero, "أُعيد بملاحظات"); XCTAssertTrue(back.progress.returned); XCTAssertEqual(back.tone, .attention)
        XCTAssertEqual(LiveApprovalPath(stations: ["a"], outcome: .approved).summary(now: t0, english: true).tone, .done)
    }

    // MARK: (5) deadline

    func testDeadlineThreeZonesAndTheirChanges() {
        let d = LiveDeadline(since: at(-1000), target: at(10 * 3600))
        let far = LiveDeadline(since: at(-1000), target: at(3 * 86_400))
        XCTAssertEqual(far.zone(now: t0), .comfortable)
        XCTAssertEqual(far.nextZoneChange(now: t0), at(2 * 86_400))
        XCTAssertEqual(d.zone(now: t0), .near, "10 hours is inside 24 hours")
        XCTAssertEqual(d.nextZoneChange(now: t0), at(10 * 3600 - 0.5), "the display flips when under a second is left")
        XCTAssertEqual(d.zone(now: at(10 * 3600 - 0.5)), .overdue)
        XCTAssertEqual(d.zone(now: at(10 * 3600)), .overdue)
        XCTAssertNil(d.nextZoneChange(now: at(10 * 3600 + 1)))
        XCTAssertEqual(d.mustRewriteBy(), at(10 * 3600 + 5))
        XCTAssertLessThan(LiveDeadlineZone.comfortable, .overdue)
        XCTAssertEqual(LiveDeadline(target: nil).zone(now: t0), .comfortable)
        let tight = LiveDeadline(target: at(3600), policy: LiveDeadlinePolicy(nearWithin: 600))
        XCTAssertEqual(tight.zone(now: t0), .comfortable)
        XCTAssertEqual(tight.zone(now: at(3000)), .near)
    }

    func testDeadlineNeverShowsZeroZero() {
        let d = LiveDeadline(since: at(-100), target: at(1))
        XCTAssertEqual(d.summary(now: t0, english: true).hero, "0:01")
        // half a second left, the moment itself, and long past are all «past due», never a clock
        for now in [at(0.5), at(1), at(5000)] {
            let s = d.summary(now: now, english: true)
            XCTAssertEqual(s.hero, "Past due")
            XCTAssertEqual(s.tone, .urgent)
            XCTAssertEqual(s.compactGlyph, "exclamationmark")
            XCTAssertFalse(s.hero.contains("0:00"))
            XCTAssertEqual(s.progress.fraction, 0)
        }
        XCTAssertEqual(LiveDeadline(target: at(-5)).summary(now: t0, english: false).hero, "انتهى الموعد")
        let unknown = LiveDeadline(target: nil).summary(now: t0, english: false)
        XCTAssertEqual(unknown.hero, "—"); XCTAssertTrue(unknown.isOld)
    }

    func testDeadlineTimelineAndGauge() {
        let d = LiveDeadline(since: at(-3 * 86_400), target: at(86_400))
        XCTAssertEqual(try XCTUnwrap(d.markFraction(now: t0)), 0.75, accuracy: 1e-9)
        let s = d.summary(now: t0, english: true)
        XCTAssertEqual(try XCTUnwrap(s.progress.markFraction), 0.75, accuracy: 1e-9)
        XCTAssertEqual(try XCTUnwrap(s.progress.fraction), 0.25, accuracy: 1e-9, "the gauge shows what is left")
        XCTAssertEqual(s.hero, "1d 0h")
        XCTAssertNil(LiveDeadline(target: at(10)).markFraction(now: t0))
        XCTAssertNil(LiveDeadline(since: at(10), target: at(5)).markFraction(now: t0))
        XCTAssertEqual(LiveDeadline(since: at(-10), target: at(10)).markFraction(now: at(500)), 1)
    }

    // MARK: (6) audio

    func testAudioPositionMovesOnWhilePlayingAndStopsWhenPaused() {
        let playing = LiveAudio(position: 100, duration: 300, isPlaying: true, positionAsOf: t0)
        XCTAssertEqual(playing.currentPosition(now: at(20)), 120)
        XCTAssertEqual(playing.currentPosition(now: at(9000)), 300, "never past the end")
        XCTAssertEqual(LiveAudio(position: 100, duration: 300, isPlaying: false, positionAsOf: t0).currentPosition(now: at(20)), 100)
        XCTAssertEqual(LiveAudio(position: -5, isPlaying: false).currentPosition(now: t0), 0)
        XCTAssertEqual(LiveAudio(position: .nan, isPlaying: false).currentPosition(now: t0), 0)
    }

    func testAudioSkipsClampToTheItem() {
        let a = LiveAudio(position: 100, duration: 300, isPlaying: false)
        XCTAssertEqual(a.skipped(by: LiveAudio.skipSeconds, now: t0), 115)
        XCTAssertEqual(a.skipped(by: -LiveAudio.skipSeconds, now: t0), 85)
        XCTAssertEqual(LiveAudio(position: 5, duration: 300, isPlaying: false).skipped(by: -15, now: t0), 0)
        XCTAssertEqual(LiveAudio(position: 295, duration: 300, isPlaying: false).skipped(by: 15, now: t0), 300)
        XCTAssertEqual(LiveAudio(position: 5, isPlaying: false).skipped(by: 15, now: t0), 20, "an unknown length cannot clamp the end")
        XCTAssertEqual(LiveAudio.skipSeconds, 15)
    }

    func testAudioControlsSymbolsAndAvailability() {
        XCTAssertEqual(LiveAudioControl.playPause.symbol(isPlaying: true), "pause.fill")
        XCTAssertEqual(LiveAudioControl.playPause.symbol(isPlaying: false), "play.fill")
        XCTAssertEqual(LiveAudioControl.back15.symbol(isPlaying: true), "gobackward.15")
        XCTAssertEqual(LiveAudioControl.forward15.symbol(isPlaying: true), "goforward.15")
        XCTAssertFalse(LiveAudio(position: 0, isPlaying: true, hasNext: false).isEnabled(.next))
        XCTAssertTrue(LiveAudio(position: 0, isPlaying: true, hasNext: true).isEnabled(.next))
        XCTAssertTrue(LiveAudio(position: 0, isPlaying: true).isEnabled(.sleep))
    }

    func testSleepTimerNeverShowsZeroZero() {
        let timer = LiveSleepTimer.after(minutes: 15, from: t0)
        XCTAssertEqual(timer.remaining(now: at(60)), 14 * 60)
        XCTAssertTrue(timer.isActive)
        XCTAssertNil(timer.remaining(now: at(15 * 60 - 0.5)), "under a second left is not a clock")
        XCTAssertTrue(timer.hasFired(now: at(15 * 60)))
        XCTAssertFalse(timer.hasFired(now: at(60)))
        XCTAssertFalse(LiveSleepTimer.after(minutes: 0, from: t0).isActive)
        XCTAssertNil(LiveSleepTimer(mode: .endOfItem).remaining(now: t0))
        XCTAssertFalse(LiveSleepTimer(mode: .endOfItem).hasFired(now: t0))
        XCTAssertEqual(LiveSleepTimer.presetMinutes, [5, 10, 15, 30, 45, 60])
    }

    func testAudioSummaryHasOneHeroAndTheSleepLine() {
        let a = LiveAudio(title: "T", position: 600, duration: 1500, isPlaying: true, hasNext: true,
                          sleep: .after(minutes: 15, from: t0), positionAsOf: t0)
        let s = a.summary(now: t0, english: true)
        XCTAssertEqual(s.hero, "15:00")
        XCTAssertEqual(s.title, "T")
        XCTAssertEqual(s.footnote, "Sleep in 15:00")
        XCTAssertEqual(try XCTUnwrap(s.progress.fraction), 0.4, accuracy: 1e-9)
        XCTAssertTrue(s.progress.active)
        let paused = LiveAudio(position: 600, duration: 1500, isPlaying: false, sleep: LiveSleepTimer(mode: .endOfItem)).summary(now: t0, english: false)
        XCTAssertEqual(paused.title, "متوقف")
        XCTAssertEqual(paused.footnote, "نوم عند نهاية المقطع")
        XCTAssertFalse(paused.progress.active)
        XCTAssertEqual(LiveAudio(position: 0, isPlaying: false).summary(now: t0, english: true).hero, "0:00", "elapsed time is not a frozen countdown")
    }

    func testAudioFinishesInsteadOfJumpingBackToTheFullLength() {
        let done = LiveAudio(title: "T", position: 299.5, duration: 300, isPlaying: true, positionAsOf: t0)
        XCTAssertTrue(done.isFinished(now: t0))
        let s = done.summary(now: t0, english: true)
        XCTAssertEqual(s.hero, "Finished"); XCTAssertEqual(s.compactGlyph, "checkmark"); XCTAssertEqual(s.tone, .done)
        XCTAssertEqual(LiveAudio(position: 400, duration: 300, isPlaying: false).summary(now: t0, english: false).hero, "انتهى")
        XCTAssertFalse(LiveAudio(position: 10, duration: 300, isPlaying: false).isFinished(now: t0))
        XCTAssertFalse(LiveAudio(position: 10, isPlaying: false).isFinished(now: t0), "an unknown length never finishes")
        XCTAssertFalse(LiveAudio(position: 0, duration: 0.5, isPlaying: false).isFinished(now: t0))
    }

    func testAudioPlayingWithoutATimestampShowsNoTime() {
        let a = LiveAudio(position: 100, duration: 300, isPlaying: true, positionAsOf: nil)
        XCTAssertTrue(a.positionIsUnknown)
        let s = a.summary(now: t0, english: true)
        XCTAssertEqual(s.hero, "—"); XCTAssertTrue(s.isOld)
        XCTAssertFalse(LiveAudio(position: 100, duration: 300, isPlaying: false).positionIsUnknown, "paused: the position is true")
    }

    func testTheSpokenSentenceHasTheHeroTheStateAndNothingElse() {
        let q = LiveQueue(count: 9, oldestSince: at(-47 * 60)).summary(now: t0, english: true).withChip(from: LivePriorityEngine.pick([
            LiveCandidate(key: "a", kind: "x", priority: .needsYou), LiveCandidate(key: "b", kind: "x", priority: .followOnly)]), english: true)
        XCTAssertEqual(q.spoken(english: true), "Waiting for you, 9, Urgent, Oldest 47 min, +1 more")
        XCTAssertEqual(LiveDeadline(target: at(5 * 3600)).summary(now: t0, english: false).spoken(english: false), "باقي، 5س 0د، قريب")
        XCTAssertEqual(LiveLongJob(stages: ["a"], isReady: true).summary(now: t0, english: true).spoken(english: true), "Ready")
    }

    // MARK: (7) handoff to the widget

    func testHandoffReloadsTheWidgetWhenTheFinalCardLeaves() {
        let next = LiveWidgetNext(widgetKind: "next.lecture", content: .count(3), showUntil: at(86_400), symbol: "calendar")
        XCTAssertEqual(LiveHandoff.plan(cardIsFinal: false, finalAt: nil, next: next, now: t0), .none(.cardStillLive))
        XCTAssertEqual(LiveHandoff.plan(cardIsFinal: true, finalAt: t0, next: nil, now: t0), .none(.nothingNext))
        let plan = LiveHandoff.plan(cardIsFinal: true, finalAt: t0, next: next, now: t0)
        XCTAssertEqual(plan, .reload(widgetKind: "next.lecture", at: at(10 * 60), content: .count(3)), "after the 10 minute linger")
        // a final time that is unknown reloads now
        XCTAssertEqual(LiveHandoff.plan(cardIsFinal: true, finalAt: nil, next: next, now: t0), .reload(widgetKind: "next.lecture", at: t0, content: .count(3)))
        // the linger is the policy's, and capped
        let long = LiveHandoff.plan(cardIsFinal: true, finalAt: t0, next: next, now: t0, policy: LiveLifetimePolicy(finalLinger: 99 * 3600))
        XCTAssertEqual(long, .reload(widgetKind: "next.lecture", at: at(30 * 60), content: .count(3)))
    }

    func testHandoffNeverHandsOverAnExpiredOrBadThing() {
        let past = LiveWidgetNext(widgetKind: "w", content: .countdown(to: at(-1)), showUntil: nil, symbol: nil)
        XCTAssertEqual(LiveHandoff.plan(cardIsFinal: true, finalAt: t0, next: past, now: t0), .none(.expired))
        let ending = LiveWidgetNext(widgetKind: "w", content: .calm, showUntil: at(-5), symbol: nil)
        XCTAssertEqual(LiveHandoff.plan(cardIsFinal: true, finalAt: t0, next: ending, now: t0), .none(.expired))
        let bad = LiveWidgetNext(widgetKind: "Ali Hassan", content: .calm, showUntil: nil, symbol: nil)
        XCTAssertEqual(LiveHandoff.plan(cardIsFinal: true, finalAt: t0, next: bad, now: t0), .none(.badWidgetKind))
        let future = LiveWidgetNext(widgetKind: "w", content: .countdown(to: at(3600)), showUntil: nil, symbol: nil)
        XCTAssertEqual(LiveHandoff.plan(cardIsFinal: true, finalAt: t0, next: future, now: t0), .reload(widgetKind: "w", at: at(600), content: .countdown(to: at(3600))))
    }

    // MARK: (8) broadcast

    func testBroadcastChannelIsAStaticLabelNotAPerson() {
        XCTAssertEqual(LiveBroadcastChannel("committee.4")?.id, "committee.4")
        XCTAssertNil(LiveBroadcastChannel("Ahmad"))
        XCTAssertNil(LiveBroadcastChannel("user-1234"))
        XCTAssertNil(LiveBroadcastChannel(""))
        XCTAssertNil(LiveBroadcastChannel(String(repeating: "a", count: 41)))
    }

    func testBroadcastSendsOneBatchPerStateAndCoalescesBursts() throws {
        let ch = try XCTUnwrap(LiveBroadcastChannel("committee.4"))
        var gate = LiveBroadcastGate()
        XCTAssertEqual(gate.decide(channel: ch, sequence: 1, now: t0), .send)
        gate.recordSent(channel: ch, sequence: 1, now: t0)
        XCTAssertEqual(gate.decide(channel: ch, sequence: 1, now: at(60)), .skip(.duplicate))
        XCTAssertEqual(gate.decide(channel: ch, sequence: 0, now: at(60)), .skip(.older))
        XCTAssertEqual(gate.decide(channel: ch, sequence: 2, now: at(2)), .skip(.tooSoon(retryAt: at(5))))
        XCTAssertEqual(gate.decide(channel: ch, sequence: 2, now: at(5)), .send)
        gate.recordSent(channel: ch, sequence: 2, now: at(5))
        gate.recordSent(channel: ch, sequence: 1, now: at(6))   // a late write cannot lower the sequence
        XCTAssertEqual(gate.decide(channel: ch, sequence: 2, now: at(60)), .skip(.duplicate))
        let other = try XCTUnwrap(LiveBroadcastChannel("committee.5"))
        XCTAssertEqual(gate.decide(channel: other, sequence: 1, now: at(6)), .send, "channels are independent")
        // survives a relaunch
        let copy = try JSONDecoder().decode(LiveBroadcastGate.self, from: JSONEncoder().encode(gate))
        XCTAssertEqual(copy, gate)
    }

    func testBroadcastGateIsBoundedAndNeverFailsOpen() throws {
        var gate = LiveBroadcastGate()
        for i in 0..<LiveBroadcastGate.maxChannels {
            XCTAssertFalse(gate.recordSent(channel: try XCTUnwrap(LiveBroadcastChannel("c.\(i)x")), sequence: 1, now: at(Double(i))), "room: nothing forgotten")
        }
        // the 65th channel is remembered, and the one that sent least recently (c.0x) is forgotten
        let extra = try XCTUnwrap(LiveBroadcastChannel("one.more"))
        XCTAssertTrue(gate.recordSent(channel: extra, sequence: 1, now: at(1000)))
        XCTAssertEqual(gate.decide(channel: extra, sequence: 1, now: at(2000)), .skip(.duplicate), "the newest channel is never sent twice")
        XCTAssertEqual(gate.decide(channel: try XCTUnwrap(LiveBroadcastChannel("c.1x")), sequence: 1, now: at(2000)), .skip(.duplicate))
        XCTAssertEqual(gate.decide(channel: try XCTUnwrap(LiveBroadcastChannel("c.0x")), sequence: 1, now: at(2000)), .send, "only the oldest was forgotten")
        XCTAssertFalse(gate.recordSent(channel: try XCTUnwrap(LiveBroadcastChannel("c.1x")), sequence: 2, now: at(2001)), "a known channel evicts nothing")
    }

    func testBroadcastClockSkewCannotPushTheRetryFarOut() throws {
        let ch = try XCTUnwrap(LiveBroadcastChannel("committee.4"))
        var gate = LiveBroadcastGate()
        gate.recordSent(channel: ch, sequence: 1, now: at(100_000))   // a clock that was a day ahead
        XCTAssertEqual(gate.decide(channel: ch, sequence: 2, now: t0), .skip(.tooSoon(retryAt: at(5))))
    }

    func testBroadcastChannelCanBeLimitedToTheRegisteredOnes() {
        XCTAssertNotNil(LiveBroadcastChannel("committee.4", allowed: ["committee.4"]))
        XCTAssertNil(LiveBroadcastChannel("committee.5", allowed: ["committee.4"]))
        XCTAssertNil(LiveBroadcastChannel("ahmad", allowed: ["committee.4"]))
        XCTAssertNotNil(LiveBroadcastChannel("ahmad"), "the shape check alone cannot know a name: apps register their channels")
    }

    func testBroadcastBatches() {
        XCTAssertEqual(LiveBroadcastGate.batches([1, 2, 3, 4, 5], maximum: 2), [[1, 2], [3, 4], [5]])
        XCTAssertEqual(LiveBroadcastGate.batches([1, 1, 2, 2, 3], maximum: 10), [[1, 2, 3]])
        XCTAssertEqual(LiveBroadcastGate.batches([Int](), maximum: 3), [])
        XCTAssertEqual(LiveBroadcastGate.batches([1, 2], maximum: 0), [])
    }

    // MARK: (9) stand

    func testStandHeroFitsTheScreen() {
        let one = LiveStandScale.heroSize(width: 640, height: 360, characters: 1)
        let six = LiveStandScale.heroSize(width: 640, height: 360, characters: 6)
        XCTAssertGreaterThan(one, six)
        XCTAssertLessThanOrEqual(six * 0.58 * 6, 640 * 0.86 + 0.001, "never wider than the screen")
        XCTAssertEqual(LiveStandScale.heroSize(width: 10, height: 10, characters: 50), 56, "never below the floor")
        XCTAssertEqual(LiveStandScale.heroSize(width: 5000, height: 5000, characters: 1), 420, "never above the ceiling")
        XCTAssertGreaterThan(LiveStandScale.heroSize(width: 640, height: 360, characters: 0), 0)
    }

    // MARK: (10) priority chip

    func testPriorityChipComesFromThePriorityEngine() {
        let pick = LivePriorityEngine.pick([
            LiveCandidate(key: "a", kind: "x", priority: .needsYou), LiveCandidate(key: "b", kind: "x", priority: .followOnly),
            LiveCandidate(key: "c", kind: "x", priority: .followOnly)])
        let s = LiveQueue(count: 2).summary(now: t0, english: false).withChip(from: pick, english: false)
        XCTAssertEqual(s.chip, "و2 غيرها")
        XCTAssertEqual(LiveQueue(count: 2).summary(now: t0, english: true).withChip(from: pick, english: true).chip, "+2 more")
        XCTAssertNil(LiveQueue(count: 2).summary(now: t0, english: true).withChip(from: LivePriorityEngine.pick([]), english: true).chip)
    }

    // MARK: every summary: one hero, a compact value that is short, no payment, no names

    func testEverySummaryHasOneHeroAndAShortCompactValue() {
        let summaries: [LivePatternSummary] = [
            LiveLongJob(stages: ["a", "b"], stage: 1, stageFraction: 0.5).summary(now: t0, english: true),
            LiveSharedCard(participants: 5, completed: 3).summary(now: t0, english: false),
            LiveQueue(count: 12, oldestSince: at(-3600)).summary(now: t0, english: true),
            LiveApprovalPath(stations: ["a", "b", "c"], current: 1).summary(now: t0, english: false),
            LiveDeadline(target: at(7200)).summary(now: t0, english: true),
            LiveAudio(position: 10, duration: 100, isPlaying: true).summary(now: t0, english: true),
        ]
        for s in summaries {
            XCTAssertFalse(s.hero.isEmpty, "\(s.pattern)")
            XCTAssertLessThanOrEqual(s.compactValue.count, 8, "\(s.pattern): the compact island holds a few characters")
            XCTAssertFalse(s.compactValue.contains(" "), "\(s.pattern): a value, not words")
            XCTAssertTrue((s.hero + s.compactValue).unicodeScalars.allSatisfy { !(0x660...0x669 ~= $0.value) && !(0x6F0...0x6F9 ~= $0.value) }, "Latin digits")
        }
    }

    func testEveryProgressStyleHasADrawingForEveryPatternWithoutCrashing() {
        // The shapes read LiveProgressData only; make sure the odd inputs of every model are valid for them.
        for s in [LiveLongJob(stages: []).summary(now: t0, english: true), LiveApprovalPath(stations: []).summary(now: t0, english: true),
                  LiveSharedCard(participants: 0).summary(now: t0, english: true), LiveDeadline(target: nil).summary(now: t0, english: true)] {
            _ = s.progress.resolvedFraction
            XCTAssertTrue((s.progress.resolvedFraction ?? 0) >= 0 && (s.progress.resolvedFraction ?? 0) <= 1)
        }
        XCTAssertEqual(LiveProgressStyle.allCases.count, 9)
    }
}
