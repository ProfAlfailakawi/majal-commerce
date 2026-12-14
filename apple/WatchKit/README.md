# WatchKit

The parts of an Apple Watch app that every app shares, so a defect is fixed once. The folder is copied byte for byte into each
repository that has a watch app, at `apple/WatchKit/`. The source of truth is the schedule-kw repository (the first watch app,
the reference pattern; see `apple/watch/README.md`). Modeled on `apple/LiveActivityKit`.

The module is called `WatchKitKit` so it can never be confused with Apple's own `WatchKit` framework.

| File | Built into | What it does |
|---|---|---|
| `Sources/Core/WatchKitSnapshot.swift` | iPhone app, watch app, watch widgets | `WatchItem` (title, symbol, place, start, end, state, count), `WatchSnapshot` (status, read/sent times, 60-item cap with `phoneOnly`, badge, change marks), `WatchDay` (the states), `WatchFocus`, timeline dates, relevance, the wire format, the change ledger |
| `Sources/Core/WatchKitWords.swift` | watch app, watch widgets | `WatchKitWords`: the seven standard states with their Arabic and English words, `lastUpdate`, `when`, `duration`, «س من ص», «بعد 3», «ينتظرك: 8» |
| `Sources/Core/WatchKitFreshness.swift` | watch app, watch widgets | age levels, «آخر تحديث 9:10», a counter that never freezes at 0:00 |
| `Sources/Core/WatchKitStore.swift` | watch app, watch widgets | `WatchVault` (the shared keychain item), `WatchKitStore`, `WatchKitMemoryStore` (tests), `WatchKitInbox` (the newest wins) |
| `Sources/Core/WatchKitHaptics.swift` | watch app, watch widgets | three haptic kinds, quiet hours (22:00–07:00), once-per-event ledger, the policy |
| `Sources/Core/WatchKitHapticPlayer.swift` | watch app | `WatchKitHaptic.play`: the one function that taps (the only `WKInterfaceDevice` call) |
| `Sources/Core/WatchKitLink.swift` | iPhone app, watch app | `WatchKitPhoneLink` (iPhone: the sender, three paths, and `onCommand` for a button pressed on the watch) and `WatchReceiver` (watch: the receiver, `send` for a button, `WatchKitConfig`) |
| `Sources/Core/WatchKitPatterns.swift` | watch app, watch widgets | pure rules of the patterns: deadline tone, waiting heat, queue position, steps, approval track, timer cues, group progress, handoff route |
| `Sources/Views/WatchKitTheme.swift` | watch app, watch widgets | `WatchKitTheme` (the app's brand tokens, injected), language and clock direction |
| `Sources/Views/WatchKitStateCard.swift` | watch app | the state card, the «last update» line |
| `Sources/Views/WatchKitPatternViews.swift` | watch app | deadline-counter face (3 colours), count badge, queue arc, steps, approval track, timer with silent haptics, group progress, open on iPhone, quiet hours the person chooses (`WatchKitQuietHoursLink`, or `WatchKitQuietHoursButton` where there is no navigation stack) |
| `Tests/WatchKitTests/*` | tests only | unit tests and the guard that scans shipped folders (`WatchGuard.swift` is shared with each app's `NativeTests`) |
| `WRIST.md` | doc | the wrist charter |

`Core` is pure logic and builds everywhere (`swift test` runs on the Mac). `Views` is SwiftUI for watchOS only (every file is inside
`#if os(watchOS)`), compiled by the watch targets; the Mac build sees it as empty.

## Adopt it in another app
1. `node apple/tools/sync-watch-kit.mjs <repo-root>` from schedule-kw (see Drift), run in a worktree of the other repository.
2. In Xcode add `apple/WatchKit/Sources/Core` and `Views` as a group (path `../../WatchKit/Sources` from `ios/App`), and add the files to the targets as listed above:
   iPhone app: `WatchKitSnapshot`, `WatchKitLink`. Watch app: all of `Core` and `Views`. Watch widgets: `WatchKitSnapshot`, `WatchKitStore`, `WatchKitWords`, `WatchKitFreshness`, `WatchKitHaptics`, `WatchKitPatterns`, `WatchKitTheme`.
3. iPhone: set `WatchKitPhoneLink.shared.source = { now in <your snapshot> }` and call `WatchKitPhoneLink.shared.activate()` at launch; call `schedulePush()` when the stored reading changes. Build the snapshot with `WatchSnapshot.make(...)` from the reading your widgets already store.
4. Watch: set `WatchKitConfig.relevanceKinds`, build your `WatchKitWords(arabic:appName:nothingToday:nothingShort:dayDone:holiday:)`, use `WatchReceiver.shared` and `WatchKitStateCard`.
5. Tests: link `Tests/WatchKitTests/WatchGuard.swift` into your `NativeTests` and write a guard test over your own watch folders (see schedule-kw `WatchGuardTests`).
6. Run `swift test` here, `node verify.mjs`, build the watch scheme for `generic/platform=watchOS Simulator`.

## Drift
`MANIFEST.sha256` lists every file. `node verify.mjs` fails when a file differs from it or a new file is not listed.
Compare two copies with `node verify.mjs --against <other>/apple/WatchKit`.
Change the kit only in schedule-kw, run `node apple/WatchKit/verify.mjs --write`, then copy the folder with
`node apple/tools/sync-watch-kit.mjs <repo-root>...` (run it in a worktree of each repository, on a branch). `--check` changes nothing and exits 1 if a copy differs.
