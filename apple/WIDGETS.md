# ودجت مجال

| الودجت | المعرّف | السؤال |
|---|---|---|
| مجال · الآن | `MajalNow` | ما المهم لدوري الآن؟ |
| مجال · الإطلاق القادم | `MajalQuickAccess` | ما الإطلاق القادم؟ |
| إطلاق محدد | `MajalLaunch` (iOS 17) | إطلاق يختاره المستخدم |

- الروح: واجهة عرض بنفسجية، والإطلاق ستارة تُفتح (`Shared/MajalGlanceArt.swift`). ليست الشعار.
- القراءة: `server/widget-reading.ts` و`apple/GlanceKit` (نسخة مطابقة، `node apple/GlanceKit/verify.mjs`).
- العمر: أثناء إطلاق مفتوح 15 دقيقة ثم ساعة. غير ذلك 6 ساعات ثم 24.
- المفتاح مربوط بجلسة الدخول. عند انتهائها من تلقاء نفسها لا يجيب الخادم، فتشيخ القراءة على الهاتف.
- لإيقافها بلا إصدار: `WIDGET_GLANCE=off` أو `WIDGET_PUSH=off`.
- المعرض: `GLANCE_GALLERY_DIR=<مجلد مؤقت> swift test --filter MajalGlanceTests` من `apple/NativeTests`.
