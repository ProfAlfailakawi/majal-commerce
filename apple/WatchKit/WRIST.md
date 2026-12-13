# The wrist charter

Three questions for every screen and face. What fails any of them is not built.

| | Question |
|---|---|
| **A glance** | Is it understood in two seconds without touching? |
| **Calm** | Does it tap once, at the decisive moment only? |
| **Safe** | Is it free of what the person sitting next to you must not read? |

The watch is not a small copy of the app.

## Four surfaces

| Surface | Job | Rule |
|---|---|---|
| Watch face | one number or counter, always there | no long text; changes only when the meaning changes |
| Smart Stack | a card that rises by itself as its time nears | ranked by time or event; never stays on top without a reason |
| Live Activity | something happening now | exists in every app; buttons only where the system allows |
| App | one or two screens after a touch | no deep lists; two screens at most |

## Never on the wrist
Amounts and currency. Names of people. Addresses. Phone numbers. Grades. Ranking. Question text. Message text. Titles of assignments.
The kit cannot know what a string means: free text is clipped (title 80, place 48, code 24, state 24, symbol 48) and the app's own mapping decides what goes into an item's `title`, `code` and `place`. The guard tests scan the shipped source for these words; they do not inspect runtime data. The guard tests
(`WatchKitGuardTests`, and each app's `WatchGuardTests`) scan every shipped file for these words and fail the build.

## No login, no network
The watch holds no account, no cookie, no token. The iPhone hands it a ready snapshot (`WatchKitPhoneLink`); the watch keeps the newest
in a keychain item its faces read too (`WatchVault`, no App Group). Nothing in the watch targets may use `URLSession`.

## Haptics: three kinds, one per event, never at night
- **call** (move now), **reminder** (getting close), **done** (ended well). No other kinds.
- One tap per event: the event id goes in a ledger (`WatchHapticLedger`); the same fact arriving twice is silent.
- Quiet hours 22:00–07:00 on the day's own clock by default; Focus and Sleep are silent too (`WatchHapticPolicy`).
- Periodic refreshes never tap.
- A tap the person asked for by starting a timer (`WatchKitHaptic.play(_, .userStarted(id))`) keeps the once-per-event ledger but is not silenced by quiet hours or Focus. A resumed timer plays at most the current cue and never one that passed more than 30 seconds ago (`WatchTimerCues.resume`).
- The only call to the device is `WatchKitHaptic.play` (`WatchKitHapticPlayer.swift`); a guard test fails if any other file calls `WKInterfaceDevice`.

## Honest about age
Every reading knows its age. An old one says «آخر تحديث 9:10» (`WatchKitFreshness`). A counter whose moment has passed, or whose
reading is too old to trust, says so in words; it never sits frozen at «0:00».

## Shape
- One hero per screen: a number, a counter or a word.
- Black ground; the app's colour for a touch only (`WatchKitTheme`).
- Latin digits, right to left in Arabic, system type that follows the person's text size.
- Always-On: nothing that moves each second; the number stays (`isLuminanceReduced` swaps the live count for a still word).
- The Digital Crown scrolls and nothing else. No hidden gestures.
- A short «done» moment with one tap at a happy ending, once.

## What may be done from the wrist
Allowed: «استلمت», «التالي», «أخفِ», «ذكّرني بعد 10», sound on and off, «افتح على الآيفون».
Never from the wrist: approving or rejecting anything financial or administrative, entering grades or judging, paying, deleting or cancelling.
Everything in the second list opens on the iPhone with one button (`WatchOpenOnPhone`; a route is a short path: `WatchHandoff.route` only checks the characters (a-z, 0-9, - _ /) and the length, so the app must pass a screen name, never a name or a record).
