import { tr } from '../i18n';
/**
 * «حسابٌ واحد»: الدخول بحساب Apple أو Google المربوط بحساب مجال.
 *
 * ثوابت ورسائل يقرؤها الخادم (server/identity-links.ts) والواجهة معاً، فلا تختلف رسالةٌ عن سببها.
 *
 * القاعدة: حساب مجال يُنشأ كما هو اليوم (التسجيل بالبريد وكلمة المرور). حساب Apple أو Google
 * لا يُنشئ حساباً أبداً: يربطه صاحب الحساب وهو مسجّل الدخول، ثم يصير طريقاً آخر إلى الحساب نفسه.
 */
export type IdentityProvider = 'apple' | 'google';
export const IDENTITY_PROVIDERS: IdentityProvider[] = ['apple', 'google'];
export const PROVIDER_NAME: Record<IdentityProvider, string> = { apple: 'Apple', google: 'Google' };
export const isIdentityProvider = (value: unknown): value is IdentityProvider => value === 'apple' || value === 'google';

export const IDENTITY_OUTCOMES = [
  'continue',
  'signed-in',
  'linked',
  'unlinked',
  'already-linked',
  'not-linked',
  'linked-elsewhere',
  'provider-taken',
  'inactive',
  'locked',
  'mfa-required',
  'mfa-wrong',
  'password-required',
  'password-wrong',
  'session-ended',
  'role-excluded',
  'cancelled',
  'expired',
  'failed',
  'unavailable',
  'too-many'
] as const;
export type IdentityOutcome = typeof IDENTITY_OUTCOMES[number];
export const isIdentityOutcome = (value: unknown): value is IdentityOutcome =>
  (IDENTITY_OUTCOMES as readonly string[]).includes(value as string);

/** الرسالة التي يقرؤها صاحب الحساب. لا تكشف إن كان حسابٌ آخر موجوداً ولا لمن هو. */
export function identityMessage(outcome: IdentityOutcome, provider?: IdentityProvider | null): string {
  const name = provider ? tr('حساب {0}', PROVIDER_NAME[provider]) : tr('حساب Apple أو Google');
  switch (outcome) {
    case 'continue': return tr('جارٍ إكمال الدخول…');
    case 'signed-in': return tr('تم الدخول عبر {0}.', name);
    case 'linked': return tr('رُبط {0} بحسابك في مجال، ويمكنك الدخول به من نافذة الدخول.', name);
    case 'unlinked': return tr('أُلغي ربط {0}، ولن يُستعمل للدخول إلى حسابك بعد الآن.', name);
    case 'already-linked': return tr('{0} هذا مربوط بحسابك من قبل.', name);
    case 'not-linked': return tr('{0} هذا غير مربوط بأي حساب في مجال. سجّل الدخول بالبريد الإلكتروني وكلمة المرور، ثم اربطه من «أمان الحساب».', name);
    case 'linked-elsewhere': return tr('{0} هذا مربوط بحساب آخر في مجال، ولا يُربط بحسابين. ألغِ ربطه من ذلك الحساب أولاً.', name);
    case 'provider-taken': return tr('في حسابك {0} آخر مربوط من قبل. ألغِ ربطه أولاً لتربط غيره.', name);
    case 'inactive': return tr('هذا الحساب موقوف. تواصل مع دعم مجال لمعرفة السبب.');
    case 'locked': return tr('الحساب مقفل مؤقتاً بسبب محاولات دخول خاطئة متكررة. حاول مجدداً بعد قليل.');
    case 'mfa-required': return tr('أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة لإكمال الدخول.');
    case 'mfa-wrong': return tr('رمز التحقق غير صحيح. أعد الدخول من البداية.');
    case 'password-required': return tr('أكّد كلمة المرور لربط {0}.', name);
    case 'password-wrong': return tr('كلمة المرور غير صحيحة.');
    case 'session-ended': return tr('انتهت جلستك قبل إتمام الربط. سجّل الدخول من جديد ثم أعد الربط.');
    case 'role-excluded': return tr('هذا النوع من الحسابات يدخل بكلمة المرور فقط، ولا يُربط بحساب Apple أو Google.');
    case 'cancelled': return tr('أُلغيت العملية قبل إتمامها، ولم يتغيّر شيء.');
    case 'expired': return tr('انتهت مهلة الطلب. أعد المحاولة.');
    case 'unavailable': return tr('الدخول عبر {0} غير متاح هنا حالياً.', name);
    case 'too-many': return tr('محاولات كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مجدداً.');
    case 'failed':
    default: return tr('تعذّر التحقق عبر {0}. أعد المحاولة، أو سجّل الدخول بكلمة المرور.', name);
  }
}

/** الرموز لمرة واحدة (state، bind، التذكرة، تحدّي PKCE): 32 بايتاً base64url = 43 محرفاً. */
export const IDENTITY_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const IDENTITY_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;

/** مفتاحا sessionStorage اللذان ينقلان الربط بين الصفحة وصفحة العودة في التبويب نفسه. */
export const IDENTITY_BIND_STORAGE_KEY = 'majal_idp_bind';
export const IDENTITY_TICKET_STORAGE_KEY = 'majal_idp_ticket';

export const IDENTITY_API_BASE = '/api/v1/auth/identity';
/** نهاية ورقة تطبيق iPhone (ASWebAuthenticationSession بعنوان https، iOS 17.4+). */
export const IDENTITY_APP_DONE_PATH = '/app-handoff/done';
