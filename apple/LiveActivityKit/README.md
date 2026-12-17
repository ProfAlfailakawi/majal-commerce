# LiveActivityKit

The parts of a Live Activity that every app shares, so a defect is fixed once. The folder is copied byte for byte into
each repository at `apple/LiveActivityKit/`. The source of truth is `ProfAlfailakawi/Order-New-2026`.

| File | Target | What it does |
|---|---|---|
| `Sources/LiveKitCore.swift` | app and widgets | reconcile and dedupe rules, hide, token registry, retry policy, spoken sentence |
| `Sources/LiveKitOutbox.swift` | app | native POST (no WebView), «unregister» queue that survives relaunch |
| `Sources/LiveKitCoordinator.swift` | app | start, update, end, orphan cleanup, update and push-to-start tokens, dismissal and switch-off observers |
| `Sources/LiveKitViews.swift` | app and widgets | numeric transition, Dynamic Type cap, direction and digits, VoiceOver sentence, Always-On colours, watch family |
| `Sources/LiveKitCalm.swift` | app | calm charter rules, pure: priority pick and «و2 غيرها», lifetime and freshness, countdown, quiet hours, alert verdict, fallback decision, permission moment |
| `Sources/LiveKitCalmState.swift` | app | what the charter remembers: hide memory, the person's switches, counters and their export, `LiveCalmStore` |
| `Sources/LiveKitControlCenter.swift` | app | `LiveControlCenterView`: one settings page (cards, alerts, quiet hours), injected model, system colours only |
| `Sources/LiveKitScreenPage.swift` | app | `LiveScreenPage`: the one «شاشة القفل» page (card preview, main switch, kinds, sound, quiet hours, system-off state) |
| `Sources/LiveKitPatterns.swift` | app and widgets | the shared patterns, pure: long job, shared card, queue, approval path, deadline, audio, widget handoff, broadcast gate, stand scale, shape geometry. See `PATTERNS.md` |
| `Sources/LiveKitPatternViews.swift` | app and widgets | `LiveTheme`, `LiveSurface`, `LivePatternView` (one hero, seven surfaces), the nine progress shapes, `LivePriorityChip` |
| `Sources/LiveKitSeasons.swift` | app and widgets | Phase 10 seasons, pure: Umm al-Qura Ramadan table 1445-1465 AH, injected exam and competition windows, season visuals. See `BEAUTY.md` |
| `Sources/LiveKitCelebration.swift` | app and widgets | Phase 10 celebration rules, pure: the four endings, the once-only gate, the freshness rule |
| `Sources/LiveKitCelebrationViews.swift` | app and widgets | Phase 10 drawing: render style (tinted/clear), celebration phase and driver, season on `LiveTheme` |
| `Tests/.../LiveGallery.swift` | tests only | the screenshot gallery catalog and renderer. See `GALLERY.md` |

## Rules it enforces
- A card whose state is `ended` or `dismissed` is never ended again; only its token is dropped (the final card keeps its time).
- A `stale` card is live: it is updated, not rebuilt.
- One live card per key.
- «Unregister» is written down before it is sent, and retried at the next launch.
- Transient token-registration throttles and exhausted network retries resume after their cooldown, without needing a card update. Their cooldown survives an app restart; the in-process timer is best effort while iOS keeps the app running.
- A failed `Activity.request` is logged.

The calm charter files (`CALM.md`), the pattern files (`PATTERNS.md`, `GALLERY.md`) and the Phase 10 files (`BEAUTY.md`) are new and additive: no app lists them in its Xcode project yet, so apps compile as before.

## Adopt it in another app
1. `node scripts/sync-live-activity-kit.mjs <repo-root>` from the source repository (see Drift), or `cp -R` without `.build`.
2. Add the four sources to the app target by relative path; add Core and Views to the widget extension too.
3. Conform your controller to `LiveHost` (key, registration bodies, swipe), create one `LiveCoordinator`, and call
   `start()` from `didFinishLaunching`.
4. Server: take `{activityId, token, ...}` at your register path and `{activityId, token}` at unregister.
5. Views: use `liveNumeric`, `liveTypeCap`, `liveDirection`, `liveSpoken`, `LiveDim`, `LiveFamily`, `liveSmallFamily`.
6. Set `NSSupportsLiveActivities` in the app's Info.plist, run `swift test` here and `node verify.mjs`.

## Drift
`MANIFEST.sha256` lists every file. `node verify.mjs` fails when a file differs from it or a new file is not listed.
Compare two copies with `node verify.mjs --against <other>/apple/LiveActivityKit`.
Change the kit only in the source repository, run `node verify.mjs --write`, then copy the folder to the others with
`node scripts/sync-live-activity-kit.mjs <repo-root>...` (run it in a worktree of each repository, on a branch). It copies the manifest's
files plus `MANIFEST.sha256` and `.gitignore`, removes any other file in the destination's kit folder, and fails unless the copy is
byte-identical. `--check` changes nothing and exits 1 if a copy differs.
