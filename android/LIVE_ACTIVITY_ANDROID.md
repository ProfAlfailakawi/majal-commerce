# Android live notification — Majal

Majal uses one ongoing notification and one fixed notification ID. The foreground page and periodic `JobService` remain the fallback; authenticated Android devices can also receive server start/update/end events while the WebView is closed. The Android build raises `versionCode` 6 → 7 (1.0.3 → 1.0.4).

## FCM and privacy

- Server delivery is data-only and stays disabled unless `MAJAL_ANDROID_LIVE_FCM=1` and the existing `FCM_PROJECT_ID`/service identity can send FCM v1 messages. No new service or secret is introduced. No real FCM sends are made by tests.
- Registration is bound to the signed-in session and CSRF token. The app stores its token and device binding in private Android preferences; the server stores only a SHA-256 device-key hash. A per-install registration generation is tombstoned on sign-out so a late registration cannot restore it.
- FCM data is assembled through `majalLiveFcmData`: fixed enum kind/phase/action, opaque SHA-256 event key, bounded counts, real source timestamps, expiry and device-key hash. It never carries a title, person, order detail, address, phone, payment amount, URL or free text. FCM handling makes no network request.
- The public lock-screen version says “تحديث التطبيق”. The unlocked notification uses fixed labels (“إطلاق ستتابعه”, “إطلاق ستتابعه يفتح قريبًا”, queue count and capacity count); it does not show a product title or customer/order details on the FCM path. The existing in-app page refresh can show a public launch title after unlock.
- Hidden FCM keys are fingerprinted so a server-hashed key and the foreground page's original event key honour the same Hide action.

## Surfaces, fallback and rollback

On Android 13+, FCM registration is attempted only after notification permission is granted. Below Android 16 and on Android 16, the card is a standard ongoing notification; it does not request Live Update promotion. The existing `JobService` refresh remains the fallback, and Doze can delay it. A delayed or expired FCM message is rejected; notification timeout remains bounded.

Rollback by leaving/unsetting `MAJAL_ANDROID_LIVE_FCM` (default off), then ship the previous app build if needed. The existing APNs path, local notification path and payment code are untouched. The backend change must be deployed before a compatible Android build is distributed; this PR does not deploy the backend or upload to Google Play.

## Verification limits

The server tests use a fake sender and cover data-only allowlisting, start/update/end, device binding, revision ordering and revocation. Pure Majal Java logic was run with Java 17 and JUnit 4.13.2. GitHub Gradle CI builds the app with a temporary signing key, but has no real `google-services.json`; that file remains local and ignored. No Android device or emulator, closed-app FCM delivery, Doze, offline, lock-screen/AOD, Android 16 promotion, two-device/account-switch or notification screenshot was verified here.

Android 16 eligibility checked 2026-12-12: https://developer.android.com/develop/ui/views/notifications/live-update
