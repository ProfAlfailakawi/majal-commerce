/*
 * Notification privacy: what a PUSH (APNs / FCM / web push) may say.
 *
 * The in-app inbox (notification_inbox) keeps the full title/body behind login. A push is shown on a
 * lock screen, so it only names the KIND of event, chosen from the inbox category. It never carries
 * names, product/recipe/job/launch titles, amounts, dates, or any text typed by a person (admin notes,
 * rejection reasons). Unknown categories fall back to a neutral line. Opaque ids and the deep-link url
 * are unchanged and travel outside the visible text.
 *
 * Email is a separate channel and is not changed here.
 */
export interface PushText { title: string; body: string }

const OPEN = 'افتح التطبيق للتفاصيل.';

const BY_CATEGORY: Record<string, PushText> = {
  ORDER: { title: 'تحديث على طلب', body: OPEN },
  SETTLEMENT: { title: 'تحديث على مستحقاتك', body: OPEN },
  RECIPE_ACCESS: { title: 'تحديث على إذن الوصفة', body: OPEN },
  OFFER: { title: 'تحديث على عرض تجاري', body: OPEN },
  CONTRACT: { title: 'تحديث على عقد', body: OPEN },
  LAUNCH: { title: 'تحديث على إطلاقك', body: OPEN },
  LAUNCH_SOON: { title: 'إطلاق ينفتح قريبًا', body: OPEN },
  DROP_WAITLIST: { title: 'فُتح إطلاق كنت تنتظره', body: OPEN },
  CREATOR_FOLLOW: { title: 'إطلاق جديد ممن تتابعهم', body: OPEN },
  JOB_APPLICATION: { title: 'طلب توظيف جديد', body: OPEN },
  JOB_REVIEW: { title: 'تحديث على إعلان وظيفة', body: OPEN },
  VERIFICATION: { title: 'تحديث على توثيق حسابك', body: OPEN },
  PRODUCT_REVIEW: { title: 'تحديث على أحد منتجاتك', body: OPEN },
  REVIEW: { title: 'تقييم جديد من عميل', body: OPEN },
  TEAM: { title: 'تحديث في فريقك', body: OPEN },
  ADMIN_REVIEW: { title: 'بانتظار قرارك', body: 'افتح تبويب الاعتمادات.' }
};

const FALLBACK: PushText = { title: 'لديك إشعار جديد', body: OPEN };

export function pushTextFor(category: string | null | undefined): PushText {
  return (category && Object.prototype.hasOwnProperty.call(BY_CATEGORY, category) ? BY_CATEGORY[category] : FALLBACK);
}
