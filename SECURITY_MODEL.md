# MAJAL — Security & Authorization Model

## المبدأ

Zero implicit trust. كل عملية حساسة تحتاج Identity + Permission + Context + State.

## أمثلة إنفاذ

- Creator يستطيع منح Recipe Grant فقط لمنتجه.
- HOST_CHEF يستطيع L3 فقط إذا كان عضوًا في المنشأة المستفيدة ويوجد Grant L3 نشط.
- HOST_OWNER لا يرى السر الكامل تلقائيًا لمجرد أنه المالك إذا كانت سياسة الدور لا تسمح.
- ADMIN ينفذ الامتثال والتسويات، لكنه لا يغير سياسة المنصة العليا.
- SUPER_ADMIN يغير السياسة والحسابات، لكنه لا ينتحل هوية المبدع/المنشأة بصمت.
- قبول العرض يجب أن يأتي من الطرف المقابل، لا من مرسل العرض.
- توقيع العقد محصور بصاحب المنتج ومالك المنشأة في السياق الصحيح.
- Launch لا يتحول LIVE إلا بعد Launch Gate مشتقة من السجلات.

## بيانات حساسة

الوصفات، الأسرار، العقود، مستندات الامتثال، أدلة النزاعات، وبيانات التسوية تعامل كـSensitive/Restricted.

## ما هو غير كافٍ

localStorage، hidden buttons، client-side role checks، روابط ثابتة، أو أسماء ملفات مخفية ليست ضوابط أمنية إنتاجية.

## وضع الحزمة الحالية

- الإنتاج fail-closed: لا تبديل أدوار، لا Firebase browser sync، لا دفع/PACI/POS simulator، ولا AI API افتراضيًا.
- المصادقة خادمية: كلمة المرور `scrypt` بملح مستقل، جلسة عشوائية لا يُحفظ منها إلا hash، Cookies `HttpOnly + SameSite=Strict + Secure` في الإنتاج، CSRF مزدوج، lockout، وMFA/TOTP مع تشفير السر بـAES-GCM.
- قاعدة البيانات تطبق Foreign Keys وCHECK constraints وmigrations؛ RecipeVersion غير قابلة للتعديل بعد الإنشاء، والمال minor units لا floating point.
- بوابة الدفع لا تقبل `PAID` إلا من Adapter يتحقق من webhook؛ الحدث يحمل idempotency ويُرفض إذا اختلف المبلغ أو العملة أو مسار الحالة.
- PACI لا يخزن الرقم المدني الخام؛ adapter الرسمي مقفول حتى استلام بروتوكول مزود الخدمة، والممر الداخلي يطلب HMAC على الـraw body.
- Firestore مغلق بالكامل حتى نشر Auth + tenant rules + اختبارات emulator سالبة وموجبة.
- `sessionStorage` يحتفظ بسياق واجهة غير حساس فقط داخل التطوير؛ الوصفات وPII والعقود والدفاتر تبقى في الذاكرة المؤقتة ولا يجوز إدخال بيانات حقيقية.
- الطلب التجريبي يبقى `PENDING_PAYMENT` ولا يرفع المبيعات أو ينشئ مستحقات.
- التوقيع والتسوية مدخلان مقفولان إنتاجيًا حتى ربط الهوية والدفع في طبقة موثوقة.
- هذه الضوابط تغطي Auth/MFA/DB وحدود التكامل، لكنها لا تستبدل نقل جميع Domain mutations إلى API، PostgreSQL متعدد النسخ، Object Storage/KMS، مزودي الدفع/PACI/الإشعارات، Monitoring/Backups والاختبارات القانونية المطلوبة قبل التشغيل التجاري.

## Notification privacy

Owner decision 2026-12-19: a push (APNs and FCM/web push) shows an icon for the category, the inbox title as the headline and one line of the inbox body (`pushTextFor(category, { title, body })` in `server/push-privacy.ts`). It uses only text the caller already wrote for the inbox, cleaned of links and long ids and clipped to 60 / 140 characters; it never receives extra data. iOS shows the category placeholder while the phone is locked (default "when unlocked"), so the detail appears after Face ID. If the title is missing, or the category is unknown, the generic line below is the fallback. The url, thread-id (category), collapse-id (dedupe key) and entity ids are unchanged. A notification coalesced into an earlier one still sends no push. Email is a separate channel and is not changed. The table is the generic fallback per category; the icons are in `ICON`.

| Category | Fallback title | Fallback body |
|---|---|---|
| ORDER | تحديث على طلب | افتح التطبيق للتفاصيل. |
| SETTLEMENT | تحديث على مستحقاتك | افتح التطبيق للتفاصيل. |
| RECIPE_ACCESS | تحديث على إذن الوصفة | افتح التطبيق للتفاصيل. |
| OFFER | تحديث على عرض تجاري | افتح التطبيق للتفاصيل. |
| CONTRACT | تحديث على عقد | افتح التطبيق للتفاصيل. |
| LAUNCH | تحديث على إطلاقك | افتح التطبيق للتفاصيل. |
| LAUNCH_SOON | إطلاق ينفتح قريبًا | افتح التطبيق للتفاصيل. |
| DROP_WAITLIST | فُتح إطلاق كنت تنتظره | افتح التطبيق للتفاصيل. |
| CREATOR_FOLLOW | إطلاق جديد ممن تتابعهم | افتح التطبيق للتفاصيل. |
| JOB_APPLICATION | طلب توظيف جديد | افتح التطبيق للتفاصيل. |
| JOB_REVIEW | تحديث على إعلان وظيفة | افتح التطبيق للتفاصيل. |
| VERIFICATION | تحديث على توثيق حسابك | افتح التطبيق للتفاصيل. |
| PRODUCT_REVIEW | تحديث على أحد منتجاتك | افتح التطبيق للتفاصيل. |
| REVIEW | تقييم جديد من عميل | افتح التطبيق للتفاصيل. |
| TEAM | تحديث في فريقك | افتح التطبيق للتفاصيل. |
| ADMIN_REVIEW | بانتظار قرارك | افتح تبويب الاعتمادات. |
| any other | لديك إشعار جديد | افتح التطبيق للتفاصيل. |

Live Activity pushes are separate and unchanged. A new category must be added to the fallback table and `ICON`; `server/push-privacy.test.ts` fails otherwise.
