# The calm charter in the kit (ميثاق الهدوء)

Phase 2 of the Live Activity plan. The kit holds the rules and the one shared settings page; each app decides which cards
it has, which are «decisive», and where the page sits. Nothing here is mounted in an app yet, and no app file lists these
sources until it adopts them.

| Rule | What the kit gives | Where |
|---|---|---|
| 1, 2 One card per person, a written order | `LivePriorityEngine.pick` picks exactly one `primary` and `othersCount`; `LivePick.chip(english:)` gives «و2 غيرها» / «+2 more». `LiveReconcile.plan(_:picking:)` ends every live card but the primary's. | `LiveKitCalm.swift` |
| 3 One sound, at the decisive moment | `LiveAlertPolicy.verdict` returns `.alert` only for a decisive moment that the person has not muted and that is not in quiet hours. | `LiveKitCalm.swift` |
| 5, 13 End in time, never lie | `LiveLifetime.state` (live, stale, lingering, dismissed), `LiveLifetimePolicy` (linger, capped at 30 minutes), `LiveFreshness.display` (fresh, old, hidden), `LiveCountdown` (`.reached` instead of `0:00`, `mustRewriteBy`). | `LiveKitCalm.swift` |
| 6 «Hide» is remembered | `LiveHideMemory`: a hidden event (per kind) never shows again, a new event key shows, the third hidden event of a kind returns `.askToStop` once. | `LiveKitCalmState.swift` |
| 7 Control centre | `LiveControlCenterView` driven by `LiveControlCenterModel` and `LiveCalmSettings`. | `LiveKitControlCenter.swift` |
| 8 Permission at its moment | `LivePermissionState.decide(worthyEvent:status:)`: one question, at the first worthy event, never otherwise. | `LiveKitCalm.swift` |
| 9 Quiet hours | `LiveQuietHours` (off by default, may wrap midnight); `extraQuiet` windows can be injected (see below). | `LiveKitCalm.swift` |
| 10, 11 No double news, fallback | `LiveFallbackPolicy.delivery`: card visible means no ordinary notification; otherwise at most one, at the decisive moment, silent in quiet hours; `enabled` is the flag. A decision only: no server. | `LiveKitCalm.swift` |
| 12 Measure the nuisance | `LiveMetrics`: shown, hidden, tapped per kind; `export()` has only counts and rates; `needsAttention()`. | `LiveKitCalmState.swift` |

The shared patterns that draw a card (long job, queue, deadline, priority chip and the others) are in `PATTERNS.md`; the screenshot gallery is in `GALLERY.md`.

## How an app uses it (per-app work, later)
1. Build `[LiveCandidate]` from what the app knows, one per moment. Give each a `priority` class, an `endsAt` if it has one,
   the role's written `rank`, and an `eventKey` that changes with the event.
2. `let pick = LivePriorityEngine.pick(candidates, hide: hideMemory, settings: settings)`; reconcile with
   `LiveReconcile.plan(cards, picking: pick)`; show `pick.chip(english:)` on the card when it is not nil.
3. Before ending or showing a number, ask `LiveLifetime` and `LiveFreshness`. Never print `0:00`: use `LiveCountdown`.
4. On «Hide»: `hideMemory.hide(eventKey:kind:now:)`; on `.askToStop` ask once, then `answerStop`.
5. Keep state with `LiveCalmStore(prefix: "<app>.live")`. It uses `UserDefaults.standard`, or a suite the app names (the
   same pattern as `LiveOutbox`). It never uses an App Group unless the app already has one.
6. Mount `LiveControlCenterView` once per app, inside the app's own navigation. It has no search, help or bell of its own,
   so it adds no duplicate control. It uses system colours and semantic fonts only and no logo, so the app's tint themes it.

## Defaults and decisions the kit does not take
- Quiet hours are **off** until the person turns them on. The default window (22:00 to 07:00) is only what the pickers show first.
- The final-state linger defaults to 10 minutes. Each app sets its own; 30 minutes is the ceiling.
- The question text is generic. Whether to ask about notifications or Live Activities, and in which screen, is per app.
- Which moments are «decisive», and each role's `rank`, are the apps' tables (charter section 6).
- Counters stay on the device. Sending them anywhere is the owner's decision; the export shape has `schema`, and per kind:
  `kind`, `shown`, `hidden`, `tapped`, `hideRate`, `tapRate`. A kind is a **static category label chosen by the app**
  («order», «queue.admin»), never an id, a name or free text. As a safety net the kit refuses a kind that does not start with
  a letter, is not `[a-z0-9._-]`, is longer than 40, or holds three digits in a row, and it counts at most 32 different kinds
  (new ones beyond that are dropped). That cannot recognise a plain word that is someone's name, so an app should also pass
  its registered kinds as `allowed:` to `LiveMetrics.record`.
- `LiveHideMemory` marks a kind as «asked» at the third hide, before the app shows the question. If the app dies in between,
  the question is not asked again (at most one per kind, ever). `LiveCalmStore` is not atomic across values: keep one writer
  per name, on the main actor.

## Feasibility note: staying silent at the time of the adhan (rule 9)
Not code. Written from what the kit and Apple's documentation allow; not tried on a device.

- **What the kit does today.** `LiveAlertPolicy.verdict(... extraQuiet: [DateInterval])` already takes any windows an app
  injects; a window turns the one sound into a silent update. So the device side of silencing is solved once an app can
  compute the windows.
- **App-started updates** (the app is running and calls `activity.update`): an alert is optional (`AlertConfiguration`).
  Passing none is silent, so silencing is fully in the app's hands.
- **Server pushes** (most cards): the sound is part of the APNs payload the server sends. The device cannot filter it
  afterwards (a Live Activity has no notification service extension). So silencing during the adhan means the **server** must
  know the window when it chooses alert or silent. Each app's server would store a small spec with the token registration
  (quiet hours and, if wanted, a prayer rule) and apply it per send. That is server work in each app, not part of the kit.
- **Computing prayer times.** Possible fully offline in Swift (solar formulas, no network, no cost). It needs a method (for
  Kuwait the usual one is Fajr 18 degrees, Isha 17.5 degrees: to be confirmed with the owner), a location, and a window around
  each prayer. A fixed city (Kuwait City) needs no location permission; the device's location would need one and is not
  recommended for this. The method, the window length and Friday handling are **owner decisions** and are not assumed here.
- **Detecting that the adhan is playing**: not possible. iOS does not tell an app that another app's audio is playing, and
  `INFocusStatusCenter` reports only whether some Focus is on (it asks the person's permission and gives no name or reason).
  The system's own route is the person's Focus: a Focus with a schedule or a Shortcuts automation at prayer times silences
  Live Activity alerts for apps it does not allow, with no code. The control centre footer can point to it.
- **Verdict.** Feasible without spending: (1) offline prayer-time windows in the kit, (2) windows stored with the registration
  and honoured by each server, (3) a Focus tip in the UI. (1) is small and can come next if the owner picks the method;
  (2) is a per-server change and needs the same decision; (3) is copy only.
