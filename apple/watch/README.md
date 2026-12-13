# Majal on Apple Watch (phase 8)

Level ب from the watch spec §6.10: watch faces, a Smart Stack card and one simple screen. The watch shows a status, a count, a
share or a time, never a name, a price, an amount, a contract term, a recipe or a message. Nothing is decided, paid or approved
from the wrist: its only control is «افتح على الآيفون», which opens the matching screen on the iPhone.

## Layout

| Folder | What it is |
|---|---|
| `../WatchKit/` | The shared watch kit, copied byte for byte (`node apple/WatchKit/verify.mjs`). Not edited here. |
| `Shared/` | Pure logic, compiled by the iPhone app, the watch app, its widgets and `apple/NativeTests` (symlinked into `MajalLogic`). `MajalWrist.swift` (roles, facts, faces, routes, relevance), `MajalWristText.swift` (every wrist string, Arabic and English), `MajalWristCues.swift` (the one wrist tap). |
| `Common/` | Colours, symbols and sample readings shared by the app and widgets. |
| `App/` | The watch app: one screen, the background refresh and the tap engine. |
| `Widgets/` | Face complications (circular, corner, inline, rectangular) and the Smart Stack card. |

The iPhone side is `ios/App/App/MajalWatchLink.swift` (sender) and `ios/App/App/Screens/Logic/MajalWatchBuild.swift` (pure: what
the iPhone already read becomes the wrist's facts). The watch has no sign-in and no network; it only keeps the last snapshot the
iPhone sent.

## What each role sees

| Role (server) | Wrist face | Extra row |
|---|---|---|
| CONSUMER | Countdown to the next opening of a launch they follow (times only); «مفتوح الآن» when one is open; own order «قيد التجهيز» / «تم التسليم» | — |
| CREATOR | Decisions waiting «ينتظر قرارك: N» | Their launch sold «بيع N٪ من السقف» / «نفدت الكمية» |
| HOST_OWNER | Decisions waiting | Orders waiting for handover |
| HOST_OPERATIONS, HOST_CHEF, HOST_SUPPORT | Orders waiting for handover «بانتظار التسليم: N» and how long the oldest has waited | — |
| ADMIN, SUPER_ADMIN | Decisions waiting (the briefing's own count) | — |
| HOST_FINANCE | «لا شيء لك على الساعة بعد» (settlement queue waits on the owner, flag below) | — |
| HOST_MARKETING | «لا شيء لك على الساعة بعد» | — |

Seven states come from the kit: waiting for the first reading, signed out, stale (older than 12 hours never counts), partial,
weekend, empty, finished.

## Where the facts come from (no new server call)

- Openings: the market snapshot the iPhone already loaded (`/api/v1/domain/snapshot`), filtered to followed creators; only the times are sent.
- Decisions, own launch share, own order: the Live Activity card the iPhone already reads (`/api/v1/live-activity/cards`).
- Handover count and oldest wait: the war room the kitchen already opened.
- Supervisor decisions: the morning briefing's counts.

## The one tap

`.call` once, when a launch the consumer follows opens. Nothing else taps the wrist; a missed opening older than 30 seconds is
dropped, not played late. Quiet hours are the kit's default 22:00 to 07:00.

## Not built, and why

- Pickup time on the wrist (consumer) and the next pickup slots (kitchen): the iPhone holds no pickup time yet; needs a server field.
- Payment hold reminder: lives in payment logic, which this phase does not touch.
- Settlement queue for finance and supervisors: behind `MajalWristFlags.settlementQueue = false` until the owner decides.
- The cards endpoint returns one card, so a creator's or owner's count shows only when that card is the server's pick.
