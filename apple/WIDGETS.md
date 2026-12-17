# ودجت مجال

| الودجت | المعرّف | السؤال |
|---|---|---|
| مجال · الآن | `MajalNow` | ما المهم لدوري الآن؟ |
| مجال · الإطلاق القادم | `MajalQuickAccess` | ما الإطلاق القادم؟ |
| إطلاق محدد | `MajalLaunch` (iOS 17) | إطلاق يختاره المستخدم |

- الروح: واجهة عرض بنفسجية، والإطلاق ستارة تُفتح (`Shared/MajalGlanceArt.swift`). ليست الشعار.
- القراءة: `server/widget-reading.ts` و`apple/GlanceKit` (نسخة مطابقة، `node apple/GlanceKit/verify.mjs`).
- العمر: أثناء إطلاق مفتوح 15 دقيقة ثم ساعة. غير ذلك 6 ساعات ثم 24.
- المفتاح يُنشأ من جلسة دخول ويعيش بعد انتهائها ما دام يُستعمل، ويسقط بعد 14 يومًا دون استعمال. يُبطله: الخروج، تبديل الحساب، تغيير كلمة المرور، إنهاء الجلسات، إيقاف الحساب أو حذفه، وتغيّر الدور (`server/widget-keys.ts`).
- لإيقافها بلا إصدار: `WIDGET_GLANCE=off` أو `WIDGET_PUSH=off`.
- المعرض: `GLANCE_GALLERY_DIR=<مجلد مؤقت> swift test --filter MajalGlanceTests` من `apple/NativeTests`.
