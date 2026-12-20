import { tr } from '../i18n';
/**
 * The status vocabulary.
 *
 * Two problems this solves at once:
 *
 *  1. Nine surfaces rendered the raw union member straight into the page, so an Arabic
 *     user reading a product card saw «APPROVED_FOR_MARKETPLACE». Enum identifiers are
 *     for the code; they are not copy.
 *  2. Every component invented its own badge colours, so the same state could be amber
 *     on one screen and grey on the next. Tone is now a property of the STATE, decided
 *     once, which is what makes a status readable at a glance across the product.
 *
 * Tones map to the design system's meanings: `progress` = sky (operational), `success` =
 * emerald (ready/quality), `warn` = amber (needs attention), `danger` = rose (risk only),
 * `gold` = a MAJAL decision point, `neutral` = inert or historical.
 */

export type StatusTone = 'neutral' | 'progress' | 'success' | 'warn' | 'danger' | 'gold';

interface StatusMeta {
  label: string;
  tone: StatusTone;
}

const STATUS: Record<string, StatusMeta> = {
  // Product lifecycle
  DRAFT: { label: tr('مسودة'), tone: 'neutral' },
  SUBMITTED: { label: tr('مُقدَّم'), tone: 'progress' },
  SCREENING: { label: tr('قيد الفحص'), tone: 'progress' },
  APPROVED_FOR_MARKETPLACE: { label: tr('معتمد للسوق'), tone: 'success' },
  AVAILABLE_FOR_MATCHING: { label: tr('متاح للمطابقة'), tone: 'gold' },
  IN_DISCUSSION: { label: tr('قيد التفاوض'), tone: 'progress' },
  TESTING: { label: tr('قيد الاختبار'), tone: 'progress' },
  COMMERCIAL_NEGOTIATION: { label: tr('تفاوض تجاري'), tone: 'gold' },
  CONTRACTING: { label: tr('تعاقد'), tone: 'gold' },
  LAUNCH_GATE: { label: tr('بوابة الإطلاق'), tone: 'warn' },
  READY_TO_LAUNCH: { label: tr('جاهز للإطلاق'), tone: 'success' },
  LIVE_DROP: { label: tr('إطلاق محدود'), tone: 'success' },
  LIVE_TRIAL: { label: tr('إطلاق تجريبي'), tone: 'success' },
  LIVE_PERMANENT: { label: tr('إطلاق دائم'), tone: 'success' },
  PAUSED: { label: tr('موقوف مؤقتًا'), tone: 'warn' },
  COMPLETED: { label: tr('منتهٍ'), tone: 'neutral' },

  // Collaboration stages
  INTEREST: { label: tr('اهتمام'), tone: 'neutral' },
  ACCESS_REQUESTED: { label: tr('طلب وصول'), tone: 'warn' },
  ACCESS_GRANTED: { label: tr('وصول ممنوح'), tone: 'success' },
  TASTING_PLANNED: { label: tr('تذوّق مجدول'), tone: 'progress' },
  TASTING_COMPLETED: { label: tr('تذوّق منتهٍ'), tone: 'progress' },
  LAB_ACTIVE: { label: tr('المختبر نشط'), tone: 'progress' },
  OFFER_SENT: { label: tr('عرض مُرسل'), tone: 'gold' },
  COUNTERED: { label: tr('عرض مقابل'), tone: 'gold' },
  COMMERCIAL_AGREED: { label: tr('اتفاق تجاري'), tone: 'success' },
  CONTRACT_DRAFTED: { label: tr('مسودة عقد'), tone: 'progress' },
  SIGNED: { label: tr('موقّع'), tone: 'success' },
  PRE_LAUNCH: { label: tr('ما قبل الإطلاق'), tone: 'warn' },
  LIVE: { label: tr('حيّ'), tone: 'success' },
  REVIEW: { label: tr('مراجعة'), tone: 'progress' },
  RENEWED: { label: tr('مُجدَّد'), tone: 'success' },
  ENDED: { label: tr('منتهٍ'), tone: 'neutral' },
  DISPUTED: { label: tr('متنازع عليه'), tone: 'danger' },

  // Grants, offers, contracts
  REQUESTED: { label: tr('مطلوب'), tone: 'warn' },
  APPROVED: { label: tr('معتمد'), tone: 'success' },
  REVOKED: { label: tr('ملغى'), tone: 'danger' },
  EXPIRED: { label: tr('منتهي الصلاحية'), tone: 'danger' },
  PENDING: { label: tr('بانتظار الرد'), tone: 'warn' },
  ACCEPTED: { label: tr('مقبول'), tone: 'success' },
  REJECTED: { label: tr('مرفوض'), tone: 'danger' },
  WITHDRAWN: { label: tr('مسحوب'), tone: 'neutral' },
  PENDING_CREATOR_SIGNATURE: { label: tr('بانتظار توقيع المبدع'), tone: 'warn' },
  PENDING_HOST_SIGNATURE: { label: tr('بانتظار توقيع المنشأة'), tone: 'warn' },
  // The server's contract status until both signatures exist (server/domain.ts).
  PENDING_SIGNATURES: { label: tr('بانتظار التوقيعات'), tone: 'warn' },
  FULLY_SIGNED: { label: tr('موقّع بالكامل'), tone: 'success' },

  // Launch, compliance, disputes, payments
  SCHEDULED: { label: tr('مجدول'), tone: 'progress' },
  PERMANENT: { label: tr('دائم'), tone: 'success' },
  VALID: { label: tr('ساري'), tone: 'success' },
  EXPIRING_SOON: { label: tr('قارب على الانتهاء'), tone: 'warn' },
  OPEN: { label: tr('مفتوح'), tone: 'warn' },
  UNDER_INVESTIGATION: { label: tr('قيد التحقيق'), tone: 'danger' },
  RESOLVED: { label: tr('محسوم'), tone: 'success' },
  CLOSED: { label: tr('مغلق'), tone: 'neutral' },
  IN_REVIEW: { label: tr('قيد المراجعة'), tone: 'progress' },
  SHORTLISTED: { label: tr('ضمن القائمة القصيرة'), tone: 'gold' },
  PLANNED: { label: tr('مخطط'), tone: 'progress' },
  CANCELLED: { label: tr('ملغى'), tone: 'neutral' },
  CALCULATED: { label: tr('محتسب'), tone: 'progress' },
  PAID: { label: tr('مدفوع'), tone: 'success' },
  PENDING_PAYMENT: { label: tr('بانتظار الدفع'), tone: 'warn' },
  REFUNDED: { label: tr('مسترد'), tone: 'neutral' },
  INITIATED: { label: tr('بدأت'), tone: 'progress' },
  SUCCESS: { label: tr('ناجحة'), tone: 'success' },
  FAILED: { label: tr('فاشلة'), tone: 'danger' },
  CONNECTED: { label: tr('متصل'), tone: 'success' },
  DISCONNECTED: { label: tr('غير متصل'), tone: 'neutral' },
  SYNC_ERROR: { label: tr('خطأ مزامنة'), tone: 'danger' },
  VERIFIED: { label: tr('موثّق'), tone: 'success' },
  UNVERIFIED: { label: tr('غير موثّق'), tone: 'neutral' },
  NEEDS_ACTION: { label: tr('يحتاج إجراء'), tone: 'warn' },
  EXPIRED_DOCS: { label: tr('مستندات منتهية'), tone: 'danger' },
  PENDING_AUTHENTICATION: { label: tr('بانتظار المصادقة'), tone: 'warn' },
  ACTIVE: { label: tr('نشط'), tone: 'success' },
  SUSPENDED: { label: tr('موقوف'), tone: 'danger' },
  INVITED: { label: tr('مدعو'), tone: 'progress' },
  DISCOVERED: { label: tr('مكتشف'), tone: 'neutral' },
  INTEREST_EXPRESSED: { label: tr('أبدى اهتمامًا'), tone: 'progress' },
  DECLINED: { label: tr('مرفوض'), tone: 'neutral' },
  SETTLEMENT_ELIGIBLE: { label: tr('مؤهل للتسوية'), tone: 'gold' }
};

/** Arabic copy for a status. Falls back to the raw key so a new union member is
 *  visible in review rather than silently rendering as an empty badge. */
export const statusLabel = (status: string): string => STATUS[status]?.label ?? status;

export const statusTone = (status: string): StatusTone => STATUS[status]?.tone ?? 'neutral';

/** Tailwind classes per tone. Colour never carries the meaning alone — the label is
 *  always present next to it, per the design system's contrast rule. */
export const toneClasses: Record<StatusTone, string> = {
  neutral: 'bg-white/5 text-slate-300 border-white/10',
  progress: 'bg-sky-500/10 text-sky-300 border-sky-400/25',
  success: 'bg-emerald-500/10 text-emerald-300 border-emerald-400/25',
  warn: 'bg-amber-500/10 text-amber-300 border-amber-400/25',
  danger: 'bg-rose-500/10 text-rose-300 border-rose-400/25',
  gold: 'bg-gold-500/10 text-gold-300 border-gold-300/25'
};
