# GlanceKit

What every app's Home Screen widgets share: the reading they show, how old it is, and how it is renewed while the app is closed.
Colours, words and layout belong to each app.

The source is `Order-New-2026/apple/GlanceKit`. Other apps carry an exact copy. Change it there first, run
`node verify.mjs --write`, copy the folder, and check a copy with `node verify.mjs`. The server half is
`src/lib/widgetGlance.ts` in the same repository.

1. The app proves who is asking (its own proof, per app) and sends a random key to `<path>/enroll`. The server keeps its hash.
2. A widget's timeline calls `GlanceSource.refresh()`: `<path>/snapshot`, with the key and the hash of what it already has.
3. A change on the server sends a push with no data in it: a WidgetKit push on iOS 26 and later, a silent one on iOS 17 to 25.
   The system decides when it arrives, so the timeline also asks by itself (`GlanceSchedule.reload`).
4. Signing out erases the key and the reading at once, then tells the server until it answers.

Rules: no App Group, no session or sign-in token in the widget, no name, phone, amount or address in a reading. A failed request
keeps the last reading with its age. `GlanceLimits` decides when it looks old and when its numbers go.
