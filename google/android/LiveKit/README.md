# Android LiveKit

Identical Java module used by the 12 Capacitor apps. `Order-New-2026` is the source of truth;
run `node scripts/sync-live-android-kit.mjs <repo-root>...` to synchronize copies.
The app owns its event mapping, credentials, notification ID, token registration, and
server contract. The library accepts only an explicit, expiring event; it cannot
invent a timestamp or authenticate a server message. Keep `google-services.json` outside Git.

`LiveNotificationBuilder` requests Android 16 promotion only for an active, user
initiated event. The system may still present a normal ongoing notification.
Existing app `JobService` implementations remain the periodic fallback.
