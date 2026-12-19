/*
 * What a PUSH (APNs / FCM / web push) says on the lock screen.
 *
 * Owner decision 2026-12-19: detail is back, short and visual: an icon for the category, the inbox
 * title as the headline, and one line from the inbox body. The text is exactly what the caller already
 * wrote for the inbox (it never receives extra data), cleaned of links and long ids and clipped to
 * 60 / 140 characters. iOS shows only the category placeholder while the phone is locked (default
 * "when unlocked"), so the detail appears after Face ID. When the title is missing, or the category is
 * unknown, the generic per-category line below is the fallback. The inbox keeps the full text, and the
 * opaque ids, tag, category and deep-link url are unchanged. Email is a separate channel.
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

const ICON: Record<string, string> = {
  ORDER: '🛒', SETTLEMENT: '💰', RECIPE_ACCESS: '🔐', OFFER: '📨', CONTRACT: '✍️', LAUNCH: '🚀', LAUNCH_SOON: '⏰',
  DROP_WAITLIST: '🔥', CREATOR_FOLLOW: '✨', JOB_APPLICATION: '👤', JOB_REVIEW: '📋', VERIFICATION: '✅',
  PRODUCT_REVIEW: '📦', REVIEW: '⭐', TEAM: '👥', ADMIN_REVIEW: '🧾'
};

export const PUSH_TITLE_MAX = 60;
export const PUSH_BODY_MAX = 140;

/** Free text to one clean line: no URLs, no long opaque ids, no line breaks, clipped to max. */
export function cleanPushText(value: unknown, max: number): string {
  const text = String(value ?? '')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/\b(?:[A-Za-z0-9_-]{24,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{20,})\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function fallbackFor(category: string | null | undefined): PushText {
  return category && Object.prototype.hasOwnProperty.call(BY_CATEGORY, category) ? BY_CATEGORY[category] : FALLBACK;
}

export function pushTextFor(category: string | null | undefined, input?: { title?: string | null; body?: string | null }): PushText {
  const fallback = fallbackFor(category);
  const title = cleanPushText(input?.title, PUSH_TITLE_MAX - 3);
  if (!title) return fallback;
  const icon = category && Object.prototype.hasOwnProperty.call(ICON, category) ? ICON[category] : '🔔';
  const body = cleanPushText(input?.body, PUSH_BODY_MAX) || fallback.body;
  return { title: `${icon} ${title}`.slice(0, PUSH_TITLE_MAX), body };
}
