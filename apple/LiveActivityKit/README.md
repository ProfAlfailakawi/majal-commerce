# LiveActivityKit

The parts of a Live Activity that every app shares, so a defect is fixed once. The folder is copied byte for byte into
each repository at `apple/LiveActivityKit/`. The source of truth is `ProfAlfailakawi/Order-New-2026`.

| File | Target | What it does |
|---|---|---|
| `Sources/LiveKitCore.swift` | app and widgets | reconcile and dedupe rules, hide, token registry, retry policy, spoken sentence |
| `Sources/LiveKitOutbox.swift` | app | native POST (no WebView), «unregister» queue that survives relaunch |
| `Sources/LiveKitCoordinator.swift` | app | start, update, end, orphan cleanup, update and push-to-start tokens, dismissal and switch-off observers |
| `Sources/LiveKitViews.swift` | app and widgets | numeric transition, Dynamic Type cap, direction and digits, VoiceOver sentence, Always-On colours, watch family |

## Rules it enforces
- A card whose state is `ended` or `dismissed` is never ended again; only its token is dropped (the final card keeps its time).
- A `stale` card is live: it is updated, not rebuilt.
- One live card per key.
- «Unregister» is written down before it is sent, and retried at the next launch.
- A failed `Activity.request` is logged.

## Adopt it in another app
1. `cp -R <Order-New-2026>/apple/LiveActivityKit <repo>/apple/` (no `.build` folder).
2. Add the four sources to the app target by relative path; add Core and Views to the widget extension too.
3. Conform your controller to `LiveHost` (key, registration bodies, swipe), create one `LiveCoordinator`, and call
   `start()` from `didFinishLaunching`.
4. Server: take `{activityId, token, ...}` at your register path and `{activityId, token}` at unregister.
5. Views: use `liveNumeric`, `liveTypeCap`, `liveDirection`, `liveSpoken`, `LiveDim`, `LiveFamily`, `liveSmallFamily`.
6. Set `NSSupportsLiveActivities` in the app's Info.plist, run `swift test` here and `node verify.mjs`.

## Drift
`MANIFEST.sha256` lists every file. `node verify.mjs` fails when a file differs from it or a new file is not listed.
Compare two copies with `node verify.mjs --against <other>/apple/LiveActivityKit`.
Change the kit only in the source repository, run `node verify.mjs --write`, then copy the folder to the others.
