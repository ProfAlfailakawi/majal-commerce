# GlanceKit (Android)

What every app's Home Screen widgets share: the key and its vault, the snapshot request, how old a reading is, when to ask
again, the FCM nudge, the Capacitor plugin and the states. Colours, words, layouts and the reading's fields belong to each app.

The source is `Order-New-2026/google/android/GlanceKit`. Other apps carry an exact copy. Change it there first, run
`node verify.mjs --write`, copy the folder, and check a copy with `node verify.mjs`. The server half is
`src/lib/widgetGlance.ts` in the same repository.

## Adding it to an app

1. Copy this folder to `google/android/GlanceKit`; `node GlanceKit/verify.mjs`.
2. `settings.gradle`: `include ':GlanceKit'` and `project(':GlanceKit').projectDir = new File('./GlanceKit')`.
3. `app/build.gradle`: `implementation project(':GlanceKit')` and `testImplementation "org.json:json:20240303"`. The app needs
   `firebase-messaging` and, to receive nudges, `google-services.json` (never in Git).
4. Write a `GlanceApp` (public, no-argument constructor), one empty `GlanceWidgetProvider` subclass per widget, the layouts,
   and one `xml/…_info.xml` per widget (add `xml-v36` with `home_screen|not_keyguard`).
5. Manifest: `<meta-data android:name="kw.edu.glancekit.app" …/>` and one exported-false `<receiver>` per provider with
   `APPWIDGET_UPDATE` and `android.appwidget.provider`.
6. In the one `FirebaseMessagingService`: `if (GlanceKit.onMessage(this, message.getData())) return;` first, and
   `GlanceKit.onNewToken(this)` in `onNewToken`.
7. Give the key: natively with `GlanceKit.enroll(context, ticket, …)`, taking `GlanceKit.ticket(context)` **before** the
   request that finds the proof, or `registerPlugin(GlancePlugin.class)` (only if the page really calls it) and call
   `Capacitor.Plugins.Glance.enroll({owner, proof, headers})` from the signed-in page. Sign-out: `GlanceKit.signOut` / `.clear()`.
8. Call `GlanceKit.requestRefresh` when the app comes to the front.

## Check before shipping a copy

- A sign-out while an enrolment is being prepared leaves the widget signed out.
- An old reading shows its time and is dimmed on every size, the narrowest included.
- The signed-out words are true for someone signed in who has nothing running.
- While something runs the widget asks every 30 minutes, then hourly, then every 2 hours while nothing changes; a push or
  opening the app asks at once. After 45 minutes (the app's own limit) the face says it is old.
- Job ids `0x676c01`–`0x676c04` are free in the app.
- Server: `sendFcm` is wired, `snapshot` receives `fcm`, and dead tokens (`invalid-argument` included) are dropped.

## Rules

No session token in the widget, no name, phone, amount or address in a reading, no action on a widget beyond opening the app.
A failed request keeps the last reading with its age.
