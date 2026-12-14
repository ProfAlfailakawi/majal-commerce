# نشر مجال — إعدادٌ لمرة واحدة

المستودع يحمل سكربت نشر، لكنه كان يُشغَّل باليد. فكل ما يُدمج في `main` يبقى في
GitHub ولا يصل إلى الخدمة — ومنه البيئة التجريبية.

`.github/workflows/deploy-cloud-run.yml` ينشر عند تشغيله يدويًا (`workflow_dispatch`:
Actions ← Run workflow) بعد اجتياز الفحوص — لا يعمل تلقائيًا عند الدفع إلى `main`. ويحتاج مرة واحدة إلى هوية نشرٍ بلا مفتاح دائم.

**الهدف:** الخدمة `majal-app` في المشروع `tebyan-clean-2026-5f13b` بمنطقة
`europe-west2` — مأخوذ من رابط الخدمة الحيّ
`majal-app-522016905178.europe-west2.run.app`.

> مشروع `majal-b6309` هو مشروع Firebase، لا موضع الخدمة. النشر عليه لا يغيّر
> شيئًا في الموقع الذي يفتحه الناس.

## الخطوات — من Google Cloud Shell

```sh
set -euo pipefail

PROJECT=tebyan-clean-2026-5f13b
POOL=github
NAME=majal
SA=majal-deployer
REPO=ProfAlfailakawi/majal-commerce

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"

# ١. حساب خدمة للنشر — يُسأل عنه ثم يُنشأ
gcloud iam service-accounts describe "$SA@$PROJECT.iam.gserviceaccount.com" \
  --project="$PROJECT" >/dev/null 2>&1 \
  || gcloud iam service-accounts create "$SA" --project="$PROJECT"

for ROLE in roles/run.admin \
            roles/cloudbuild.builds.editor \
            roles/artifactregistry.admin \
            roles/storage.admin \
            roles/iam.serviceAccountUser; do
  gcloud projects add-iam-policy-binding "$PROJECT" \
    --member "serviceAccount:$SA@$PROJECT.iam.gserviceaccount.com" \
    --role "$ROLE" --condition=None >/dev/null
done

# ٢. المجمّع
gcloud iam workload-identity-pools describe "$POOL" --location global \
  --project="$PROJECT" >/dev/null 2>&1 \
  || gcloud iam workload-identity-pools create "$POOL" --location global --project="$PROJECT"

# ٣. المزوّد — مقيَّد بهذا المستودع وحده
gcloud iam workload-identity-pools providers describe "$NAME" --location global \
  --workload-identity-pool "$POOL" --project="$PROJECT" >/dev/null 2>&1 \
  || gcloud iam workload-identity-pools providers create-oidc "$NAME" \
       --location global --workload-identity-pool "$POOL" --project="$PROJECT" \
       --issuer-uri "https://token.actions.githubusercontent.com" \
       --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
       --attribute-condition "assertion.repository=='$REPO'"

# ٤. حقّ المستودع في انتحال حساب النشر
gcloud iam service-accounts add-iam-policy-binding \
  "$SA@$PROJECT.iam.gserviceaccount.com" --project="$PROJECT" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository/$REPO" >/dev/null

# ٥. التحقق قبل الطباعة
STATE="$(gcloud iam workload-identity-pools providers describe "$NAME" --location global \
           --workload-identity-pool "$POOL" --project="$PROJECT" --format='value(state)')"
if [ "$STATE" != "ACTIVE" ]; then
  echo "المزوّد غير فعّال (state=$STATE) — لا تضع المتغيّرات بعد." >&2
  exit 1
fi

echo
echo "تمّ. ضع هذين في إعدادات المستودع:"
echo "GCP_WORKLOAD_IDENTITY_PROVIDER = projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$NAME"
echo "GCP_DEPLOY_SERVICE_ACCOUNT     = $SA@$PROJECT.iam.gserviceaccount.com"
```

> **لماذا مزوّدٌ باسم `majal` لا `github`:** المشروع نفسه يستضيف أكثر من خدمة
> ومستودع، ولكل مستودعٍ شرطُه (`attribute-condition`). مزوّدٌ واحد مشترك كان
> سيجبرنا على توسيع الشرط ليشمل مستودعات أخرى — والتوسيع هنا يعني منح مستودعٍ
> صلاحية النشر على خدمة غيره.

## لماذا `--project` على كل أمر

`gcloud config set project` لا يكفي: أوامر `workload-identity-pools` تعمل على
المشروع النشط، وطرفية Cloud Shell قد تفتح على مشروعٍ آخر (كانت على
`academicos-3991f`). فإن لم يُطبَّق الضبط — أو فُتحت طرفيةٌ جديدة — أُنشئ المزوّد
في المشروع الخطأ، والورك-فلو يبحث عنه في الصحيح فلا يجده:
`invalid_target: the pool or provider ... doesn't exist`.

فالمشروع يُذكر في كل أمر، ولا يُترك لحالةٍ قد تتغيّر تحت السكربت.

## ثم في GitHub

Settings → Secrets and variables → Actions → **Variables** (لا Secrets):

| المتغيّر | القيمة |
|---|---|
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | السطر المطبوع أعلاه |
| `GCP_DEPLOY_SERVICE_ACCOUNT` | `majal-deployer@tebyan-clean-2026-5f13b.iam.gserviceaccount.com` |

## ما يحرسه الورك-فلو

* **لا نشر فوق فحصٍ أحمر**: الأنواع والاختبارات قبل النشر.
* **لا يمحو إعدادًا**: لا يُمرَّر `--set-env-vars` ولا `--set-secrets`، فما هو
  مضبوط على الخدمة اليوم يبقى كما هو. الشيفرة وحدها تُحدَّث.
* **يمرّر الحركة إلى المراجعة الجديدة**: الخدمة قد تحتفظ بتوجيه 100٪ إلى مراجعة
  مسمّاة قديمة؛ لذلك يحدّث الورك-فلو المرور صراحةً إلى آخر مراجعة بعد بناء الصورة.
* **الخدمة تردّ بعد النشر**: يُطلب جذرها ويُتحقَّق من الاستجابة. نشرٌ ينتهي بخدمةٍ
  صامتة ليس نشرًا ناجحًا وإن قال `gcloud` إنه تمّ.
* **الإصدار الحيّ مطابق**: يفشل التحقق إذا لم تكن آخر مراجعة جاهزة تتلقى كامل المرور،
  أو اختلفت بصمة `/api/version` عن `build-id.json`، أو احتوت ملفات الواجهة المحمّلة
  على زرّ المساعد العائم المحذوف.

## للتجربة قبل الاعتماد

الورك-فلو يعمل بـ`workflow_dispatch` وحده: شغّله يدويًا من تبويب Actions بعد ضبط
المتغيّرين، وراقب النتيجة.

## النطاق الرسمي `majal.web.app`

موقع Firebase Hosting باسم `majal` في المشروع نفسه، يمرّر كل الطلبات (rewrite) إلى
خدمة `majal-app` على Cloud Run، فيبقى الرابط `majal.web.app` ظاهراً للمستخدم.

**قيد حاكم:** Firebase Hosting لا يمرّر إلى Cloud Run إلا كعكة واحدة اسمها `__session`.
لذلك جلسة الإنتاج هي `__session` (HttpOnly) وحدها، ورمز CSRF مشتق منها (HMAC) ويصل الصفحة
في استجابتي `/login` و`/me` لا في كعكة ثانية. **لا تُعد `__Host-` للجلسة ولا تضف كعكة ثانية
يعتمد عليها الخادم**، فالدخول عبر الدومين سينكسر بصمت (يحرسه `auth-hosting-cookie.test.ts`).

متغير الخدمة `APP_URL=https://majal.web.app` يحدد رابط العودة من بوابة الدفع.

نشر إعداد الدومين (ثابت، لا يتغيّر مع الشيفرة):

```sh
firebase deploy --only hosting:majal --project tebyan-clean-2026-5f13b
```

**قاعدة البيانات** هي Neon (PostgreSQL خارجي) لا Cloud SQL، فسكربتات `setup-backups.sh`
و`setup-redis.sh` لا تنطبق؛ النسخ الاحتياطي من لوحة Neon. الأسرار الثلاثة في Secret Manager
باسم `majal-<NAME>`.
