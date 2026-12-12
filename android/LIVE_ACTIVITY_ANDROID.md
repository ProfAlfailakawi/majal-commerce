# Android live notification — Majal

The existing card follows the app's current live commerce state and periodic `JobService` reads. Merchant queue changes remain ordinary notifications even on Android 16. It uses one fixed notification ID and a quiet channel. The secure lock screen uses the fixed public text “تحديث التطبيق”; it contains no order, payment or person details. Doze can delay periodic reads. Each displayed card now expires within 30 minutes; a launch countdown expires at the actual opening time if sooner, so a delayed read cannot leave 0:00 or an old queue indefinitely.

`LiveKit` is linked and verified byte-for-byte against Order's source. Native FCM token registration and remote start/update/end remain unconnected. No payment flow was changed. No real FCM or Android device rendering was tested. Rolling back the app restores the prior notification; no server deployment is part of this PR.

Android 16 eligibility checked 2026-12-12: https://developer.android.com/develop/ui/views/notifications/live-update
