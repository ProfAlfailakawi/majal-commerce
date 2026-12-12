# Phase 10: identity, celebration, stand and seasons (charter 4.2, 4.4 to 4.6)

All of it is additive. Nothing here is in any app's Xcode project yet; a per-app PR adds what it uses. Defaults draw exactly what the kit
drew before (`LiveRenderStyle.fullColor`, `LiveCelebrationPhase.rest`, `LiveTheme.season == nil`).

## Celebration (`LiveKitCelebration.swift`, `LiveKitCelebrationViews.swift`)
- **Which endings:** only `LiveCelebrationEnding`: «تم التوصيل», «تم اختبارك», «رجع يعمل», «تم التسليم». Every other `.done` card stays still. Which
  of an app's endings maps to which case is the app's choice; each app has its own switch (`celebrationEnabled`), default off until its
  gallery is reviewed.
- **Once, never on old news:** `LiveCelebrationGate.shouldPlay(request, now:, store:)` checks `LiveCelebration.verdict` and only then remembers the
  `eventKey` in `LiveCalmStore` (name `celebrated`, newest 64 kept). The rules: a non-empty key, the final state's own time (`finalAt`, from the
  push, not the render time) no more than 90 seconds ago (`freshWindow`) and not more than 60 seconds ahead, the card not `isOld`, and the key not
  played. A render later than 90 seconds (a relaunch, a late wake) never celebrates and does not spend the key. A card rendered by a widget
  extension remembers in the extension's own defaults (there are no App Groups), so the gate lives where the card is drawn.
- **Look:** `liveCelebration(request, store:)` around the card sets `liveCelebrationPhase` to `.peak`, holds 0.6 seconds and eases back to `.rest` over 0.6: the
  leading glyph bounces to 1.18 with a soft halo. No confetti, no loop (one attempt per view lifetime plus the stored key), 1.2 seconds in total
  (Apple caps widget and Live Activity animations at two seconds). Off under Reduce Motion and on the dimmed Always-On display
  (`LiveCelebration.animates`); the key is still spent so turning Reduce Motion off later cannot replay an old ending.
- **Where it starts:** `liveCelebration` decides on appear, again when the event key changes (an update that turns "on the way" into the final
  state keeps the view's identity, so `onAppear` alone would miss it), and again when the screen leaves the dimmed state. The pure
  `LiveCelebrationAttempt` holds the one thing a view remembers (`lastTried`, the gate key); the stored gate guarantees "once", so re-driving the
  same key, or the system rebuilding the view, never replays.
- **Dimmed screen:** on a dimmed Always-On display nothing moves and the key is NOT spent, so waking the screen inside the 90 second window
  still plays. Reduce Motion does spend the key (nothing moves, and turning it off later cannot replay an old ending).
- **Two presentations, one set of defaults:** the Lock Screen card and the expanded island are separate views. The gate key is event key plus
  `LiveCelebrationRequest.slot` (default `"lock"`; the expanded island passes `"expanded"`), so each plays once and neither starves the other.
  The compact and minimal islands never celebrate.
- **Which faces:** the leading element of every face celebrates (glyph disc, giant ring, orbit ring, severity badge): the whole leading shape
  bounces and gets the halo; the giant ring only bounces by 5 percent (it fills the banner's height, a halo would be clipped).
- **Visual only.** No audio or speech API is imported (a test scans the sources). The one sound stays the system alert at the decisive moment
  (`LiveAlertPolicy`). No amounts, no controls: a payment-adjacent card celebrates only the read-only word.

## Seasons (`LiveKitSeasons.swift`)
- **Ramadan** comes from an embedded Umm al-Qura table, Ramadan 1445 to 1465 AH (11 Mar 2024 to 4 Sep 2043), computed on the device with no network.
  Outside the table the answer is `.none`: never a guess. 1445-1449 equal the published dates (Wikipedia "Ramadan (calendar month)": 11 Mar 2024,
  1 Mar 2025, 18 Feb 2026, 8 Feb 2027, 28 Jan 2028); every row equals the platform's `Calendar(.islamicUmmAlQura)` and a test re-checks that.
  Umm al-Qura is the civil table; a local sighting can differ by a day, and a Hijri day begins at sunset while the code uses the civil midnight day, which for a colour touch is harmless. Of the 21 rows, 13 were independently reproduced from outside the platform calendar (1445-1449 published, others by cross-check); rows 1453 onward are consistent with the platform's ICU data only. The day is the person's own civil day
  (`timeZone`, default current).
- **Exams and competitions:** the kit knows no dates. The app injects `LiveSeasonWindows(exams:, competitions:)` (`DateInterval`s, start included,
  end excluded; a `DateInterval` with its end before its start traps in Foundation, so the app must never build a reversed one). No intervals means those seasons never happen. Precedence: competition, exams, Ramadan.
- **Look:** `LiveTheme.seasoned(_:)` (or `LiveSeasonedTheme(_:now:windows:timeZone:enabled:)`) adds one small SF Symbol on the Lock Screen,
  expanded, Always-On, small and stand cards and tints the leading glyph's disc. Moon `moon.stars.fill`, exams `pencil`, competition `flag.fill`.
  The app's accent, symbol, progress shape, words and layout are unchanged; the compact and minimal islands (icon and one value) never carry it.
  Colours are fixed per appearance and tested for 3:1 contrast (WCAG 1.4.11) on light and dark surfaces. No logo is touched.
- The app's `seasonsEnabled` switch (default off until reviewed) decides whether it calls `seasoned`.

## Tinted and clear (best effort, unverified)
`LiveRenderStyle` (`.fullColor`, `.accented`, `.vibrant`) is an environment value the cards read. In `.accented` and `.vibrant` every tone colour
becomes the plain text colour, with heat tiles told apart by opacity, so nothing relies on a saturated fill or on colour alone. The compact leading glyph, the minimal island and a badge on the full card switch to a cue glyph
(`LiveTone.cueSymbol`: attention `exclamationmark.circle`, urgent `exclamationmark.triangle.fill`) so an alert differs from a calm card without colour. The compact and
minimal islands, the numbered steps' returned flag and the audio glyphs use the same style colour. `LiveRenderStyleReader` (iOS, WidgetKit) maps `widgetRenderingMode` to it. Apple documents `widgetRenderingMode` for
widgets and describes the tinted and clear Home Screen appearance as `accented`; it does not say a Live Activity receives it, so on a Live Activity
the reader is a harmless no-op until the system sets the mode. See the PR for what was and was not confirmed.

## Stand
Apple: in StandBy a Live Activity shows the minimal presentation; tapping it shows the Lock Screen presentation scaled by 2x, and a custom
background colour extends to the whole screen. There is a documented way to ask for a different layout: pass `ActivityFamily.medium` to
`supplementalActivityFamilies` and read `\.activityFamily`. This phase does NOT add a separate stand layout (bespoke faces keep their faces);
it relies on system scaling and checks legibility: the gallery renders every state's Lock Screen card at 1.8x and 2.4x
(`lockScreen-light-<ar|en>-x1.8.png`, `-x2.4.png`), next to the existing `stand` design surface. Night Mode's red tint was not simulated.
