# Android live notification — Majal

The existing card follows the app's current live commerce state and periodic `JobService` reads. It uses one fixed notification ID and a quiet channel. The secure lock screen uses the fixed public text “تحديث التطبيق”; it contains no order, payment or person details. Doze can delay periodic reads.

`LiveKit` is linked and verified byte-for-byte against Order's source. Native FCM token registration and remote start/update/end remain unconnected. No payment flow was changed. No real FCM or Android device rendering was tested. Rolling back the app restores the prior notification; no server deployment is part of this PR.
