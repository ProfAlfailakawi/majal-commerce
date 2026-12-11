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
  const name = provider ? `حساب ${PROVIDER_NAME[provider]}` : 'حساب Apple أو Google';
  switch (outcome) {
    case 'continue': return 'جارٍ إكمال الدخول…';
    case 'signed-in': return `تم الدخول عبر ${name}.`;
    case 'linked': return `رُبط ${name} بحسابك في مجال، ويمكنك الدخول به من نافذة الدخول.`;
    case 'unlinked': return `أُلغي ربط ${name}، ولن يُستعمل للدخول إلى حسابك بعد الآن.`;
    case 'already-linked': return `${name} هذا مربوط بحسابك من قبل.`;
    case 'not-linked': return `${name} هذا غير مربوط بأي حساب في مجال. سجّل الدخول بالبريد الإلكتروني وكلمة المرور، ثم اربطه من «أمان الحساب».`;
    case 'linked-elsewhere': return `${name} هذا مربوط بحساب آخر في مجال، ولا يُربط بحسابين. ألغِ ربطه من ذلك الحساب أولاً.`;
    case 'provider-taken': return `في حسابك ${name} آخر مربوط من قبل. ألغِ ربطه أولاً لتربط غيره.`;
    case 'inactive': return 'هذا الحساب موقوف. تواصل مع دعم مجال لمعرفة السبب.';
    case 'locked': return 'الحساب مقفل مؤقتاً بسبب محاولات دخول خاطئة متكررة. حاول مجدداً بعد قليل.';
    case 'mfa-required': return 'أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة لإكمال الدخول.';
    case 'mfa-wrong': return 'رمز التحقق غير صحيح. أعد الدخول من البداية.';
    case 'password-required': return `أكّد كلمة المرور لربط ${name}.`;
    case 'password-wrong': return 'كلمة المرور غير صحيحة.';
    case 'session-ended': return 'انتهت جلستك قبل إتمام الربط. سجّل الدخول من جديد ثم أعد الربط.';
    case 'role-excluded': return 'هذا النوع من الحسابات يدخل بكلمة المرور فقط، ولا يُربط بحساب Apple أو Google.';
    case 'cancelled': return 'أُلغيت العملية قبل إتمامها، ولم يتغيّر شيء.';
    case 'expired': return 'انتهت مهلة الطلب. أعد المحاولة.';
    case 'unavailable': return `الدخول عبر ${name} غير متاح هنا حالياً.`;
    case 'too-many': return 'محاولات كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مجدداً.';
    case 'failed':
    default: return `تعذّر التحقق عبر ${name}. أعد المحاولة، أو سجّل الدخول بكلمة المرور.`;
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
