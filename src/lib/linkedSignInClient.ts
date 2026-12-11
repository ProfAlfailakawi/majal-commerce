/**
 * «حسابٌ واحد» في المتصفح والتطبيق: نداءات الخادم وجسر ورقة الدخول في تطبيق iPhone.
 *
 * - المتصفح: الخادم يعيد رابط المزوّد و`bind` (سرٌّ لهذا التبويب). يُحفظ `bind` في sessionStorage ثم
 *   ننتقل؛ صفحة العودة تقرؤه وتمحوه، فعودةٌ مزروعة في متصفحٍ آخر لا تكتمل.
 * - تطبيق iPhone (iOS 17.4+): الصفحة تولّد verifier وتسجّل challenge = SHA-256(verifier) عند الخادم، ثم
 *   تطلب من التطبيق فتح ورقة ASWebAuthenticationSession. الورقة تعيد رمزاً لمرة واحدة لا يُصرف إلا مع
 *   الـverifier الذي بقي في هذه الصفحة.
 * - Android وتطبيق Mac ونسخ iPhone الأقدم: لا أزرار (لا ورقة آمنة لها بعد).
 */
import {
  IDENTITY_API_BASE,
  IDENTITY_BIND_STORAGE_KEY,
  IDENTITY_PROVIDERS as IDENTITY_PROVIDER_ORDER,
  IDENTITY_TICKET_STORAGE_KEY,
  IDENTITY_TOKEN_PATTERN,
  isIdentityOutcome,
  isIdentityProvider,
  type IdentityOutcome,
  type IdentityProvider
} from './linkedSignIn';

export type IdentitySurface = 'web' | 'ios-sheet' | 'none';

export interface IdentityEnv {
  userAgent: string;
  /** Capacitor (iPhone/iPad القديم بلا ورقة، أو Android). */
  capacitorNative: boolean;
  /** جسر الورقة الذي يسجّله تطبيق iPhone على iOS 17.4+. */
  iosSheetBridge: boolean;
  /** جسر قشرة Apple الأصلية (iPhone وتطبيق Mac). */
  nativeShellBridge: boolean;
}

/** أين تظهر الأزرار. دالة نقية تُختبر بلا متصفح. */
export function identitySurface(env: IdentityEnv): IdentitySurface {
  if (env.iosSheetBridge) return 'ios-sheet';
  if (env.capacitorNative || env.nativeShellBridge) return 'none';
  return 'web';
}

type WebkitWindow = Window & {
  webkit?: { messageHandlers?: Record<string, { postMessage: (body: unknown) => void } | undefined> };
  Capacitor?: { isNativePlatform?: () => boolean };
};

export const IDENTITY_SHEET_HANDLER = 'majalIdentity';
export const IDENTITY_SHEET_EVENT = 'majal-identity';

export function currentIdentityEnv(): IdentityEnv {
  if (typeof window === 'undefined') return { userAgent: '', capacitorNative: false, iosSheetBridge: false, nativeShellBridge: false };
  const w = window as WebkitWindow;
  let capacitorNative = false;
  try { capacitorNative = w.Capacitor?.isNativePlatform?.() === true; } catch { capacitorNative = false; }
  return {
    userAgent: navigator.userAgent || '',
    capacitorNative,
    iosSheetBridge: Boolean(w.webkit?.messageHandlers?.[IDENTITY_SHEET_HANDLER]),
    nativeShellBridge: Boolean(w.webkit?.messageHandlers?.nativeShell)
  };
}

/** ما يحمله العنوان بعد العودة من المزوّد: `/?idp=<outcome>&provider=<p>[&kind=link]`. */
export interface IdentityReturn { outcome: IdentityOutcome; provider: IdentityProvider | null; kind: 'signin' | 'link' }

export function parseIdentityReturn(search: string): IdentityReturn | null {
  const params = new URLSearchParams(search);
  const outcome = params.get('idp');
  if (!isIdentityOutcome(outcome)) return null;
  const provider = params.get('provider');
  return { outcome, provider: isIdentityProvider(provider) ? provider : null, kind: params.get('kind') === 'link' ? 'link' : 'signin' };
}

/** يُزيل معاملات العودة من العنوان دون إعادة تحميل. */
export function stripIdentityReturn(location: Location, history: History) {
  const url = new URL(location.href);
  for (const key of ['idp', 'provider', 'kind']) url.searchParams.delete(key);
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}

export interface StoredTicket { ticket: string; kind: 'signin' | 'link'; provider: IdentityProvider }

/** تذكرة صفحة العودة: تُقرأ مرة واحدة وتُمحى فوراً. */
export function takeStoredTicket(storage: Pick<Storage, 'getItem' | 'removeItem'> | null): StoredTicket | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(IDENTITY_TICKET_STORAGE_KEY);
    storage.removeItem(IDENTITY_TICKET_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!IDENTITY_TOKEN_PATTERN.test(String(parsed?.ticket || ''))) return null;
    if (!isIdentityProvider(parsed?.provider)) return null;
    return { ticket: parsed.ticket, kind: parsed.kind === 'link' ? 'link' : 'signin', provider: parsed.provider };
  } catch {
    return null;
  }
}

/* ── علامة الجهاز: أي المزوّدين رُبطوا من هذا الجهاز ─────────────────────────────────────
 * قرار المالك: لا تظهر أزرار Apple/Google في نافذة الدخول إلا إن كان على هذا الجهاز حسابٌ مربوطٌ بذلك
 * المزوّد. العلامة في localStorage مصفوفةُ أسماء مزوّدين فقط ("apple" / "google"): لا معرّف ولا بريد
 * ولا sub ولا رمز. تُحدَّث بعد الربط، وبعد الدخول عبر المزوّد، وكلما حُمِّلت قائمة الربط للمستخدم
 * الداخل؛ ويُحذف المزوّد عند إلغاء ربطه، وتُمحى العلامة حين تعود القائمة فارغة. قواعد الخادم كما هي:
 * العلامة تُخفي الأزرار ولا تمنح شيئاً. */
export const LINKED_PROVIDERS_STORAGE_KEY = 'majal.linkedProviders';
type FlagStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

export function readLinkedProviders(storage: FlagStorage): IdentityProvider[] {
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(LINKED_PROVIDERS_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? IDENTITY_PROVIDER_ORDER.filter(provider => parsed.includes(provider)) : [];
  } catch {
    return [];
  }
}

export function writeLinkedProviders(storage: FlagStorage, providers: readonly unknown[]): IdentityProvider[] {
  const clean = IDENTITY_PROVIDER_ORDER.filter(provider => providers.includes(provider));
  if (!storage) return clean;
  try {
    if (clean.length) storage.setItem(LINKED_PROVIDERS_STORAGE_KEY, JSON.stringify(clean));
    else storage.removeItem(LINKED_PROVIDERS_STORAGE_KEY);
  } catch { /* private mode: the buttons simply stay hidden */ }
  return clean;
}

export const addLinkedProvider = (storage: FlagStorage, provider: IdentityProvider) =>
  writeLinkedProviders(storage, [...readLinkedProviders(storage), provider]);
export const removeLinkedProvider = (storage: FlagStorage, provider: IdentityProvider) =>
  writeLinkedProviders(storage, readLinkedProviders(storage).filter(item => item !== provider));

/** Login-screen buttons: enabled by the server AND linked from this device. */
export const signinButtonProviders = (switches: Record<IdentityProvider, boolean>, linkedHere: readonly IdentityProvider[]) =>
  IDENTITY_PROVIDER_ORDER.filter(provider => switches[provider] && linkedHere.includes(provider));

/** Owner rule: an account the server refuses to link (admin roles) sees no linking UI at all:
 *  no section, no rows, no link sheet, no disabled «ربط» buttons. The server's /links answer decides. */
export const linkingRefused = (data: unknown): boolean =>
  Boolean(data) && typeof data === 'object' && (data as { reason?: unknown }).reason === 'role-excluded';

export function localStore(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

const base64url = (bytes: Uint8Array) => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const verifier = base64url(bytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

export interface IdentityApiResult { ok: boolean; status: number; data: any }

async function call(method: string, path: string, body?: unknown): Promise<IdentityApiResult> {
  // Loaded on demand so the pure helpers above stay importable without Vite (unit tests).
  const csrf = method === 'GET' ? '' : (await import('./authClient')).authCsrfToken();
  try {
    const res = await fetch(`${IDENTITY_API_BASE}${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let data: any = {};
    try { data = await res.json(); } catch { data = {}; }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { code: 'failed' } };
  }
}

export const fetchIdentityProviders = () => call('GET', '/providers');
export const fetchIdentityLinks = () => call('GET', '/links');
export const unlinkIdentity = (provider: IdentityProvider) => call('DELETE', `/links/${provider}`);
export const redeemIdentityTicket = (ticket: string, verifier?: string, mfaCode?: string) =>
  call('POST', '/redeem', { ticket, ...(verifier ? { verifier } : {}), ...(mfaCode ? { mfaCode } : {}) });
export const confirmIdentityLink = (ticket: string, verifier?: string) =>
  call('POST', '/link/confirm', { ticket, ...(verifier ? { verifier } : {}) });

/** رمز النتيجة من ردّ الخادم (للرسالة العربية الموحّدة). */
export function outcomeOf(result: IdentityApiResult): IdentityOutcome {
  const code = result.data?.outcome || result.data?.code;
  if (isIdentityOutcome(code)) return code;
  if (result.status === 429) return 'too-many';
  if (result.status === 401 && result.data?.code === 'AUTH_REQUIRED') return 'session-ended';
  return 'failed';
}

export type IdentityStartResult =
  | { kind: 'navigating' }
  | { kind: 'outcome'; outcome: IdentityOutcome }
  | { kind: 'native-ticket'; ticket: string; verifier: string };

const NATIVE_WAIT_MS = 10 * 60_000;

/** يفتح ورقة الدخول في تطبيق iPhone وينتظر الرمز أو الخطأ منها. */
function openIosSheet(challenge: string): Promise<{ code?: string; error?: string }> {
  return new Promise(resolve => {
    const handler = (window as WebkitWindow).webkit?.messageHandlers?.[IDENTITY_SHEET_HANDLER];
    if (!handler) return resolve({ error: 'unavailable' });
    let settled = false;
    const finish = (value: { code?: string; error?: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener(IDENTITY_SHEET_EVENT, listener as EventListener);
      clearTimeout(timer);
      resolve(value);
    };
    const listener = (event: CustomEvent) => {
      const detail = event.detail || {};
      if (detail.challenge !== challenge) return;
      const code = String(detail.code || '');
      if (IDENTITY_TOKEN_PATTERN.test(code)) finish({ code });
      else finish({ error: isIdentityOutcome(detail.error) ? detail.error : 'failed' });
    };
    const timer = setTimeout(() => finish({ error: 'expired' }), NATIVE_WAIT_MS);
    window.addEventListener(IDENTITY_SHEET_EVENT, listener as EventListener);
    try { handler.postMessage({ challenge }); } catch { finish({ error: 'unavailable' }); }
  });
}

/** المزوّدان المسموح الانتقال إليهما (يُفحص رابط الخادم قبل الانتقال). */
export const PROVIDER_URL = /^https:\/\/(accounts\.google\.com|appleid\.apple\.com)\//;

export async function startIdentityFlow(
  kind: 'signin' | 'link',
  provider: IdentityProvider,
  options: { password?: string; surface: IdentitySurface }
): Promise<IdentityStartResult> {
  if (options.surface === 'none') return { kind: 'outcome', outcome: 'unavailable' };
  const body: Record<string, unknown> = { provider };
  if (options.password) body.password = options.password;
  let pkce: { verifier: string; challenge: string } | null = null;
  if (options.surface === 'ios-sheet') {
    pkce = await createPkcePair();
    body.native = { challenge: pkce.challenge };
  }
  const started = await call('POST', `/${kind}/start`, body);
  if (!started.ok) return { kind: 'outcome', outcome: outcomeOf(started) };
  if (pkce) {
    if (!started.data?.native) return { kind: 'outcome', outcome: 'failed' };
    const back = await openIosSheet(pkce.challenge);
    if (!back.code) return { kind: 'outcome', outcome: isIdentityOutcome(back.error) ? back.error : 'failed' };
    return { kind: 'native-ticket', ticket: back.code, verifier: pkce.verifier };
  }
  const url = String(started.data?.url || '');
  const bind = String(started.data?.bind || '');
  if (!PROVIDER_URL.test(url) || !IDENTITY_TOKEN_PATTERN.test(bind)) return { kind: 'outcome', outcome: 'failed' };
  try {
    sessionStorage.setItem(IDENTITY_BIND_STORAGE_KEY, bind);
  } catch {
    return { kind: 'outcome', outcome: 'failed' };
  }
  window.location.assign(url);
  return { kind: 'navigating' };
}
