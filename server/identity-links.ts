/**
 * ── «حسابٌ واحد»: ربط حساب Apple أو Google بحساب مجال القائم، والدخول به ─────────────────────
 *
 * حساب مجال يُنشأ كما هو اليوم (التسجيل بالبريد وكلمة المرور، أو bootstrap للإدارة) ولا يتغيّر.
 * حساب Apple أو Google **يُربط** بحسابٍ موجود بيد صاحبه وهو مسجّل الدخول، ثم يصير طريقاً آخر إلى
 * الحساب نفسه: الدور والصلاحيات تُقرأ من حساب مجال، والإيقاف والقفل والمصادقة الثنائية تسري كما تسري
 * على كلمة المرور. هويةٌ غير مربوطة تُرفض بـ«غير مربوط» ولا تُنشئ حساباً أبداً.
 *
 *   ما يُعرض في نافذة الدخول:   GET    /api/v1/auth/identity/providers
 *   بدء الدخول (بلا جلسة):      POST   /api/v1/auth/identity/signin/start   {provider, native?}
 *   بدء الربط (بجلسة + CSRF):    POST   /api/v1/auth/identity/link/start     {provider, password, native?}
 *   ورقة تطبيق iPhone:           GET    /api/v1/auth/identity/app/start?challenge=…
 *   سكربتا الصفحتين:            GET    /api/v1/auth/identity/start.js | return.js
 *   العودة من المزوّد:           GET    /api/v1/auth/identity/:provider/return   (تقرأ «#» ثم ترسله)
 *                                POST   /api/v1/auth/identity/:provider/complete {state, id_token, bind}
 *   إكمال الدخول:               POST   /api/v1/auth/identity/redeem             {ticket, verifier?, mfaCode?}
 *   إكمال الربط (بجلسة + CSRF):  POST   /api/v1/auth/identity/link/confirm       {ticket, verifier?}
 *   الحسابات المربوطة:          GET    /api/v1/auth/identity/links
 *   إلغاء الربط (بجلسة + CSRF):  DELETE /api/v1/auth/identity/links/:provider
 *   نهاية ورقة التطبيق:          GET    /app-handoff/done   (صفحة صامتة؛ الورقة تلتقط العنوان قبل تحميله)
 *
 * القرارات:
 *  - OpenID Connect بلا سرّ عميل: رمز الهوية يعود في «#» العنوان (Google ‏response_type=id_token، وApple
 *    ‏«code id_token» بلا نطاقات مع response_mode=fragment). لا سرّ ولا مفتاح خاص يُحفظ، والـcode لا يُبدَّل.
 *  - رمز الهوية يُفحص بـnode:crypto وحده: التوقيع RS256 بمفاتيح المزوّد المعلنة (JWKS)، والمُصدِر،
 *    والمستلم، وazp، والصلاحية (15 دقيقة على الأكثر)، والـnonce بمقارنة ثابتة الزمن. ثم يُرمى.
 *  - المطابقة بـsha256(provider|sub) **فقط، لا بالبريد أبداً**. بريد المزوّد لا يُكتب في users ولا يُقارن
 *    بأي بريد: بريدٌ يساوي بريد مشرف أو عنواناً في SUPER_ADMIN_EMAILS لا يفتح شيئاً. يُحفظ منه للعرض
 *    اسمٌ مختصر (ab•••@gmail.com) لصاحب الحساب وحده.
 *  - حسابات ADMIN وSUPER_ADMIN لا تُربط، وأي ربطٍ لحسابٍ صار إدارياً لا يُدخل.
 *  - Firebase Hosting يحذف كل الكعكات إلا `__session`: الحالة والـnonce عشوائيان لمرة واحدة وعشر دقائق،
 *    ومربوطان بسرّ (bind) يحفظه التبويب الذي بدأ في sessionStorage. رابط عودةٍ في متصفحٍ آخر لا يُكمل شيئاً.
 *  - الحالة العابرة في قاعدة البيانات (identity_transients) لا في الذاكرة: Cloud Run قد يشغّل أكثر من نسخة.
 *    كل قيمة تُؤخذ مرة واحدة: حذفٌ يغيّر صفاً واحداً بالضبط.
 *  - الربط يطلب كلمة المرور دائماً (وعدّاد الخطأ هو عدّاد /login نفسه). الدخول المربوط يطلب رمز المصادقة
 *    الثنائية إن كانت مفعّلة، فلا يتجاوزها.
 *  - إعادة تعيين كلمة المرور وطلب حذف الحساب يُسقطان كل ربط (server/identity-store.ts).
 *  - لا رمز ولا sub ولا تذكرة ولا بريد في السجلات.
 *  - الميزة مطفأة حتى يُضبط IDENTITY_GOOGLE_CLIENT_ID أو IDENTITY_APPLE_SERVICES_ID.
 */
import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify as verifySignature, type KeyObject } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { MajalDatabase } from './database';
import {
  completeLinkedSignIn,
  confirmAccountPassword,
  loadIdentityAccount,
  requireAuth,
  requireCsrf,
  type AuthConfig,
  type AuthenticatedRequest
} from './auth';
import { identityRevokedAtMs, identityRolesAllowed, identityRolesOf } from './identity-store';
import { rawDemoHeader } from './demo-sandbox';
import {
  IDENTITY_API_BASE,
  IDENTITY_APP_DONE_PATH,
  IDENTITY_BIND_STORAGE_KEY,
  IDENTITY_PROVIDERS,
  IDENTITY_TICKET_STORAGE_KEY,
  IDENTITY_TOKEN_PATTERN,
  IDENTITY_VERIFIER_PATTERN,
  PROVIDER_NAME,
  identityMessage,
  isIdentityProvider,
  type IdentityOutcome,
  type IdentityProvider
} from '../src/lib/linkedSignIn';

export const IDENTITY_FLOW_TTL_MS = 10 * 60_000;
export const IDENTITY_TICKET_TTL_MS = 5 * 60_000;
const MAX_TRANSIENT_ROWS = 20_000;
const TOKEN = IDENTITY_TOKEN_PATTERN;
const VERIFIER = IDENTITY_VERIFIER_PATTERN;
const ID_TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const SUBJECT = /^[\x21-\x7e]{1,255}$/;

/* ── المزوّدان ─────────────────────────────────────────────────────────────────────────── */
export type KeyResolver = (kid: string) => Promise<KeyObject | undefined>;
export interface ProviderConfig {
  id: IdentityProvider;
  clientId: string;
  authorizeUrl: string;
  jwksUrl: string;
  issuers: string[];
  responseType: string;
  scope: string;
  extraParams: Record<string, string>;
  /** للاختبار وحده: مفاتيح محلية بدل مفاتيح المزوّد المعلنة. */
  keys?: KeyResolver;
}
export type ProviderSet = Partial<Record<IdentityProvider, ProviderConfig>>;

const GOOGLE_CLIENT_ID = /^[0-9]{6,}-[a-z0-9]+\.apps\.googleusercontent\.com$/;
const APPLE_SERVICES_ID = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const warned = new Set<string>();
const warnOnce = (key: string, text: string) => {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(JSON.stringify({ severity: 'WARNING', event: 'identity_config', detail: text }));
};

/** المزوّدان من متغيّرات الخادم. ناقصٌ أو مشوّهٌ لا يُشغَّل (ويُنبَّه مرة، بلا قيمة). */
export function providersFromEnv(env: Record<string, string | undefined> = process.env): ProviderSet {
  const set: ProviderSet = {};
  const googleId = String(env.IDENTITY_GOOGLE_CLIENT_ID || '').trim();
  if (googleId) {
    if (GOOGLE_CLIENT_ID.test(googleId)) {
      set.google = {
        id: 'google',
        clientId: googleId,
        authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
        issuers: ['https://accounts.google.com', 'accounts.google.com'],
        responseType: 'id_token',
        scope: 'openid email',
        extraParams: { response_mode: 'fragment', prompt: 'select_account' }
      };
    } else warnOnce('google', 'IDENTITY_GOOGLE_CLIENT_ID is not a web client ID: Google sign-in stays off.');
  }
  const servicesId = String(env.IDENTITY_APPLE_SERVICES_ID || '').trim();
  if (servicesId) {
    if (APPLE_SERVICES_ID.test(servicesId)) {
      set.apple = {
        id: 'apple',
        clientId: servicesId,
        authorizeUrl: 'https://appleid.apple.com/auth/authorize',
        jwksUrl: 'https://appleid.apple.com/auth/keys',
        issuers: ['https://appleid.apple.com'],
        // Without scopes Apple allows the fragment; the accompanying code is never exchanged.
        responseType: 'code id_token',
        scope: '',
        extraParams: { response_mode: 'fragment' }
      };
    } else warnOnce('apple', 'IDENTITY_APPLE_SERVICES_ID is not a Services ID: Apple sign-in stays off.');
  }
  return set;
}

/* ── الأصل الذي يُقبل عليه الرجوع ─────────────────────────────────────────────────────── */
export const IDENTITY_OFFICIAL_ORIGINS = ['https://majal.web.app'];

/** المضيف كما رآه المتصفح: Firebase Hosting يمرّره في X-Forwarded-Host، والتشغيل المحلي في Host. */
export function requestHost(req: Request): string {
  const forwarded = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  return (forwarded || String(req.get('host') || '')).trim().toLowerCase();
}

/** أصل العنوان المسجَّل عند Apple وGoogle لهذا الطلب، أو null. رابط العودة يُبنى منه حرفياً. */
export function identityOriginFor(hostHeader: string, options: { production: boolean; env?: Record<string, string | undefined> }): string | null {
  const host = String(hostHeader || '').trim().toLowerCase();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return null;
  const hostname = host.replace(/:\d{1,5}$/, '');
  const env = options.env || process.env;
  const candidate = `https://${host}`;
  if (IDENTITY_OFFICIAL_ORIGINS.includes(candidate)) return candidate;
  const extra = String(env.IDENTITY_EXTRA_ORIGINS || '')
    .split(',')
    .map(item => item.trim().toLowerCase().replace(/\/$/, ''))
    .filter(item => /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/.test(item));
  if (extra.includes(candidate)) return candidate;
  // Local development only: a production server never accepts localhost.
  if (!options.production && (hostname === 'localhost' || hostname === '127.0.0.1')) return `http://${host}`;
  return null;
}
export const identityReturnUrl = (origin: string, provider: IdentityProvider) => `${origin}${IDENTITY_API_BASE}/${provider}/return`;

/* ── أدوات ─────────────────────────────────────────────────────────────────────────────── */
const sha256hex = (text: string) => createHash('sha256').update(text).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');
export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
const sameText = (a: string, b: string) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
export const subjectHash = (provider: IdentityProvider, sub: string) => sha256hex(`${provider}|${sub}`);
export const linkId = (provider: IdentityProvider, subHash: string) => `${provider}.${subHash}`;
const noStore = (res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
};

/* ── التحقق من رمز الهوية (node:crypto، بلا مكتبة) ─────────────────────────────────────── */
export class IdentityTokenError extends Error {}

type Jwk = { kid?: string; kty?: string; alg?: string; use?: string; n?: string; e?: string };
const jwksCache = new Map<string, { keys: Map<string, KeyObject>; fetchedAt: number }>();
const JWKS_MAX_AGE_MS = 10 * 60_000;
const JWKS_COOLDOWN_MS = 30_000;

async function fetchJwks(url: string): Promise<Map<string, KeyObject>> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' } });
  if (!response.ok) throw new IdentityTokenError('jwks');
  const body = await response.json() as { keys?: Jwk[] };
  const keys = new Map<string, KeyObject>();
  for (const jwk of Array.isArray(body.keys) ? body.keys : []) {
    if (!jwk || jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || (jwk.use && jwk.use !== 'sig')) continue;
    try { keys.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' })); } catch { /* skip a malformed key */ }
  }
  return keys;
}

function remoteKeys(url: string): KeyResolver {
  return async (kid: string) => {
    const cached = jwksCache.get(url);
    const age = cached ? Date.now() - cached.fetchedAt : Infinity;
    if (cached && age < JWKS_MAX_AGE_MS && cached.keys.has(kid)) return cached.keys.get(kid);
    // An unknown kid refreshes the set (key rotation), but at most once per cooldown.
    if (cached && age < JWKS_COOLDOWN_MS) return cached.keys.get(kid);
    const keys = await fetchJwks(url);
    jwksCache.set(url, { keys, fetchedAt: Date.now() });
    return keys.get(kid);
  };
}

const decodeSegment = (segment: string) => JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as Record<string, unknown>;

/** يفحص رمز الهوية ويرجع sub، والبريد إن وُثّق (للعرض المختصر وحده، لا للمطابقة). */
export async function verifyIdentityToken(provider: ProviderConfig, idToken: string, nonce: string, nowMs = Date.now()): Promise<{ sub: string; email?: string }> {
  if (idToken.length > 8192 || !ID_TOKEN.test(idToken)) throw new IdentityTokenError('shape');
  const [headerPart, payloadPart, signaturePart] = idToken.split('.');
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = decodeSegment(headerPart);
    payload = decodeSegment(payloadPart);
  } catch {
    throw new IdentityTokenError('decode');
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length > 200) throw new IdentityTokenError('alg');
  const key = await (provider.keys ?? remoteKeys(provider.jwksUrl))(header.kid);
  if (!key) throw new IdentityTokenError('kid');
  const signed = verifySignature('RSA-SHA256', Buffer.from(`${headerPart}.${payloadPart}`), key, Buffer.from(signaturePart, 'base64url'));
  if (!signed) throw new IdentityTokenError('signature');

  const now = Math.floor(nowMs / 1000);
  const skew = 60;
  if (typeof payload.iss !== 'string' || !provider.issuers.includes(payload.iss)) throw new IdentityTokenError('iss');
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(provider.clientId)) throw new IdentityTokenError('aud');
  // A token for several audiences must name our client as the authorised party; azp, if any, is us.
  if (audiences.length > 1 && payload.azp !== provider.clientId) throw new IdentityTokenError('azp');
  if (payload.azp !== undefined && payload.azp !== provider.clientId) throw new IdentityTokenError('azp');
  if (typeof payload.exp !== 'number' || payload.exp + skew < now) throw new IdentityTokenError('exp');
  if (typeof payload.iat !== 'number' || payload.iat - skew > now || now - payload.iat > 15 * 60 + skew) throw new IdentityTokenError('iat');
  if (typeof payload.nbf === 'number' && payload.nbf - skew > now) throw new IdentityTokenError('nbf');
  if (typeof payload.nonce !== 'string' || !sameText(payload.nonce, nonce)) throw new IdentityTokenError('nonce');
  if (typeof payload.sub !== 'string' || !SUBJECT.test(payload.sub)) throw new IdentityTokenError('sub');
  const verified = payload.email_verified === true || payload.email_verified === 'true';
  return { sub: payload.sub, ...(typeof payload.email === 'string' && verified ? { email: payload.email } : {}) };
}

/** اسمٌ يميّز الحساب المربوط لصاحبه: بريد Google مختصراً، أو «حساب Apple». */
export function labelFor(provider: IdentityProvider, email?: string): string {
  if (provider === 'google' && email) {
    const at = email.lastIndexOf('@');
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    if (at > 0 && domain) return `${local.slice(0, 2)}•••@${domain}`.replace(/[\u0000-\u001f\u007f<>"'&]/g, '').slice(0, 80);
  }
  return `حساب ${PROVIDER_NAME[provider]}`;
}

/* ── الحالة العابرة (قاعدة البيانات، لمرة واحدة) ──────────────────────────────────────── */
type Flow = {
  kind: 'signin' | 'link';
  provider: IdentityProvider;
  nonce: string;
  bindHash: string;
  origin: string;
  userId?: string;
  challenge?: string;
  startedAtMs: number;
};
type Intent = { kind: 'signin' | 'link'; provider: IdentityProvider; userId?: string; startedAtMs: number };
type Ticket = {
  kind: 'signin' | 'link';
  provider: IdentityProvider;
  subHash: string;
  label: string;
  userId: string;
  challenge?: string;
  flowStartedAtMs: number;
};
type TransientKind = 'flow' | 'intent' | 'ticket';

function transients(db: MajalDatabase, now: () => number) {
  return {
    async put(kind: TransientKind, key: string, value: unknown, ttlMs: number): Promise<boolean> {
      const at = now();
      await db.prepare('DELETE FROM identity_transients WHERE expires_at <= ?').run(new Date(at).toISOString());
      const count = await db.prepare('SELECT COUNT(*) AS n FROM identity_transients').get<{ n: number | string }>();
      if (Number(count?.n || 0) >= MAX_TRANSIENT_ROWS) return false;
      await db.prepare('INSERT INTO identity_transients(key_hash, kind, payload, expires_at) VALUES(?, ?, ?, ?)')
        .run(`${kind}:${sha256hex(key)}`, kind, JSON.stringify(value), new Date(at + ttlMs).toISOString());
      return true;
    },
    async peek<T>(kind: TransientKind, key: string): Promise<T | null> {
      const row = await db.prepare('SELECT payload, expires_at FROM identity_transients WHERE key_hash = ? LIMIT 1')
        .get<{ payload: string; expires_at: string }>(`${kind}:${sha256hex(key)}`);
      if (!row || new Date(row.expires_at).getTime() <= now()) return null;
      try { return JSON.parse(row.payload) as T; } catch { return null; }
    },
    /** يأخذ القيمة ويمحوها: من يحذف الصف وحده يملكها، ضمن مهلتها. */
    async take<T>(kind: TransientKind, key: string): Promise<T | null> {
      const keyHash = `${kind}:${sha256hex(key)}`;
      const row = await db.prepare('SELECT payload, expires_at FROM identity_transients WHERE key_hash = ? LIMIT 1')
        .get<{ payload: string; expires_at: string }>(keyHash);
      if (!row) return null;
      const removed = await db.prepare('DELETE FROM identity_transients WHERE key_hash = ?').run(keyHash);
      if (removed.changes !== 1 || new Date(row.expires_at).getTime() <= now()) return null;
      try { return JSON.parse(row.payload) as T; } catch { return null; }
    }
  };
}

/* ── صفحات صغيرة (سكربتٌ من الموقع نفسه، بلا سكربتٍ مضمَّن) ─────────────────────────────── */
const PAGE_HEAD = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="referrer" content="no-referrer"><title>مجال</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px system-ui,sans-serif;text-align:center;padding:24px}</style></head>';
const RETURN_PAGE = `${PAGE_HEAD}<body><p>جارٍ إكمال الدخول…</p><script src="${IDENTITY_API_BASE}/return.js"></script></body></html>`;
const DONE_PAGE = `${PAGE_HEAD}<body><p>انتهت هذه الخطوة. عُد إلى تطبيق مجال على جهازك، وأعد المحاولة منه عند الحاجة.</p></body></html>`;
const escapeAttr = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const startPage = (bind: string, url: string) =>
  `${PAGE_HEAD}<body><p id="idp" data-bind="${escapeAttr(bind)}" data-url="${escapeAttr(url)}">جارٍ فتح صفحة الدخول…</p><script src="${IDENTITY_API_BASE}/start.js"></script></body></html>`;
export const IDENTITY_PAGE_CSP = "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const DONE_PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const START_SCRIPT = `(function(){var e=document.getElementById("idp");var b=e&&e.getAttribute("data-bind")||"";var u=e&&e.getAttribute("data-url")||"";if(!/^[A-Za-z0-9_-]{43}$/.test(b)||!/^https:\\/\\/(accounts\\.google\\.com|appleid\\.apple\\.com)\\//.test(u)){location.replace("/?idp=failed");return}try{sessionStorage.setItem(${JSON.stringify(IDENTITY_BIND_STORAGE_KEY)},b)}catch(x){}location.replace(u)})();`;

export const RETURN_SCRIPT = `(function(){var h=location.hash.slice(1);history.replaceState(null,"",location.pathname);var p=new URLSearchParams(h);var m=/^\\/api\\/v1\\/auth\\/identity\\/(google|apple)\\/return$/.exec(location.pathname);if(!m){location.replace("/?idp=failed");return}var b="";try{b=sessionStorage.getItem(${JSON.stringify(IDENTITY_BIND_STORAGE_KEY)})||"";sessionStorage.removeItem(${JSON.stringify(IDENTITY_BIND_STORAGE_KEY)})}catch(x){}var body={state:p.get("state")||"",id_token:p.get("id_token")||"",error:p.get("error")||"",bind:b};fetch("${IDENTITY_API_BASE}/"+m[1]+"/complete",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).then(function(r){return r.json()}).then(function(j){if(j&&j.ticket){try{sessionStorage.setItem(${JSON.stringify(IDENTITY_TICKET_STORAGE_KEY)},JSON.stringify({ticket:j.ticket,kind:j.kind,provider:m[1]}))}catch(x){}}var r=j&&j.redirect;var ok=typeof r==="string"&&((r.charAt(0)==="/"&&r.charAt(1)!=="/"&&r.charAt(1)!=="\\\\")||r.indexOf(location.origin+"/app-handoff/done#")===0);location.replace(ok?r:"/?idp=failed&provider="+m[1])}).catch(function(){location.replace("/?idp=failed&provider="+m[1])})})();`;

/* ── المسارات ──────────────────────────────────────────────────────────────────────────── */
/** القائمة الحرفية للمسارات (طريقةً ومساراً نسبةً إلى IDENTITY_API_BASE). الاختبار يقارنها بما سُجّل فعلاً. */
export const IDENTITY_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['GET', '/providers'],
  ['POST', '/signin/start'],
  ['POST', '/link/start'],
  ['GET', '/app/start'],
  ['GET', '/start.js'],
  ['GET', '/return.js'],
  ['GET', '/:provider/return'],
  ['POST', '/:provider/complete'],
  ['POST', '/redeem'],
  ['POST', '/link/confirm'],
  ['GET', '/links'],
  ['DELETE', '/links/:provider']
];

export interface IdentityRouterDeps {
  production: boolean;
  /** يُمرَّر من server.ts (حدّ المعدل بمخزن Redis المشترك). الافتراضي: بلا حدّ. */
  limiter?: (scope: string, limit: number, options?: { failuresOnly?: boolean }) => RequestHandler;
  providers?: ProviderSet;
  env?: Record<string, string | undefined>;
  now?: () => number;
}

export function createIdentityRouter(db: MajalDatabase, config: AuthConfig, deps: IdentityRouterDeps) {
  const router = Router();
  const providers = deps.providers ?? providersFromEnv(deps.env);
  const now = deps.now ?? (() => Date.now());
  const store = transients(db, now);
  const authenticated = requireAuth(db, config);
  const csrfProtected = requireCsrf(config);
  const limit = (scope: string, max: number, options?: { failuresOnly?: boolean }): RequestHandler =>
    deps.limiter ? deps.limiter(`identity-${scope}`, max, options) : (_req, _res, next) => next();

  const originOf = (req: Request) => identityOriginFor(requestHost(req), { production: deps.production, env: deps.env });
  const isDemo = (req: Request) => Boolean(rawDemoHeader(req));
  const refuse = (res: Response, status: number, outcome: IdentityOutcome, provider?: IdentityProvider | null) =>
    void res.status(status).json({ error: identityMessage(outcome, provider), code: outcome });
  const event = async (req: Request, userId: string | null, provider: IdentityProvider, action: string) => {
    try {
      await db.prepare('INSERT INTO identity_link_events(user_id, provider, action, request_id, created_at) VALUES(?, ?, ?, ?, ?)')
        .run(userId, provider, action, String((req as Request & { requestId?: string }).requestId || randomUUID()), new Date(now()).toISOString());
    } catch {
      console.error(JSON.stringify({ severity: 'ERROR', event: 'identity_event_write_failed' }));
    }
  };

  /**
   * POST/DELETE من الصفحة نفسها فقط. يُقبل same-origin أو أصلٌ في قائمة الأصول المسموحة. ما سواه
   * (موقعٌ آخر يدفع المتصفح إلى الطلب) يُرفض قبل أي عمل. عميلٌ ليس متصفحاً لا يرسلهما فلا يُرفض بسببهما.
   */
  const sameOriginOnly: RequestHandler = (req, res, next) => {
    const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    const origin = String(req.headers.origin || '').trim().toLowerCase().replace(/\/$/, '');
    const allowed = (value: string) => {
      const match = /^(https?):\/\/([a-z0-9.-]+(?::\d{1,5})?)$/.exec(value);
      return Boolean(match) && identityOriginFor(match![2], { production: deps.production, env: deps.env }) === value;
    };
    const originOk = origin && origin !== 'null' ? allowed(origin) : false;
    if (origin && !originOk) return refuse(res, 403, 'failed');
    if (site && site !== 'same-origin' && site !== 'none' && !originOk) return refuse(res, 403, 'failed');
    next();
  };

  const enabled = (req: Request): Record<IdentityProvider, boolean> => {
    const on = !isDemo(req) && Boolean(originOf(req));
    return { apple: on && Boolean(providers.apple), google: on && Boolean(providers.google) };
  };

  const context = (req: Request, res: Response): { origin: string; provider: ProviderConfig } | null => {
    const requested = req.body?.provider;
    const provider = isIdentityProvider(requested) ? providers[requested] : undefined;
    const origin = originOf(req);
    if (isDemo(req) || !provider || !origin) {
      refuse(res, 400, 'unavailable', isIdentityProvider(requested) ? requested : null);
      return null;
    }
    return { origin, provider };
  };

  /** تحدّي التطبيق (sha256 لـverifier عنده)، أو '' للمتصفح، أو null لتحدٍّ مشوّه. */
  const nativeChallenge = (body: any): string | null => {
    if (body?.native === undefined) return '';
    const challenge = String(body?.native?.challenge || '');
    return TOKEN.test(challenge) ? challenge : null;
  };

  /** ربطٌ قائم: الحساب موجود، فعّال للربط، والربط أحدث من آخر إسقاط. */
  const liveLink = async (id: string) => {
    const link = await db.prepare('SELECT id, provider, user_id, label, linked_at, last_used_at FROM identity_links WHERE id = ? LIMIT 1')
      .get<{ id: string; provider: IdentityProvider; user_id: string; label: string; linked_at: string; last_used_at: string | null }>(id);
    if (!link) return null;
    const account = await loadIdentityAccount(db, link.user_id);
    if (!account || !account.linkable) return null;
    if (new Date(link.linked_at).getTime() <= await identityRevokedAtMs(db, link.user_id)) return null;
    return { link, account };
  };

  const startFlow = async (provider: ProviderConfig, origin: string, fields: Pick<Flow, 'kind' | 'userId' | 'challenge'>) => {
    const state = newToken();
    const nonce = newToken();
    const bind = newToken();
    const flow: Flow = { ...fields, provider: provider.id, nonce, bindHash: sha256hex(bind), origin, startedAtMs: now() };
    if (!await store.put('flow', state, flow, IDENTITY_FLOW_TTL_MS)) return null;
    const url = new URL(provider.authorizeUrl);
    const params: Record<string, string> = {
      client_id: provider.clientId,
      redirect_uri: identityReturnUrl(origin, provider.id),
      response_type: provider.responseType,
      state,
      nonce,
      ...(provider.scope ? { scope: provider.scope } : {}),
      ...provider.extraParams
    };
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    return { url: url.toString(), bind };
  };

  const webTarget = (outcome: IdentityOutcome, provider: string, kind?: 'signin' | 'link') =>
    `/?${new URLSearchParams({ idp: outcome, ...(isIdentityProvider(provider) ? { provider } : {}), ...(kind === 'link' ? { kind } : {}) }).toString()}`;
  /* النتيجة في «#» لا في الاستعلام: رمز الإكمال لا يصل خادماً ولا سجلّ وصول. */
  const appTarget = (origin: string, result: string) => `${origin}${IDENTITY_APP_DONE_PATH}#${result}`;

  /* ── التسجيل ── */
  router.get('/providers', limit('providers', 600), (req, res) => {
    noStore(res);
    res.json(enabled(req));
  });

  router.post('/signin/start', sameOriginOnly, limit('signin-start', 240), async (req, res) => {
    noStore(res);
    const ctx = context(req, res);
    if (!ctx) return;
    const challenge = nativeChallenge(req.body);
    if (challenge === null) return refuse(res, 400, 'expired');
    if (challenge) {
      const intent: Intent = { kind: 'signin', provider: ctx.provider.id, startedAtMs: now() };
      if (!await store.put('intent', challenge, intent, IDENTITY_TICKET_TTL_MS)) return refuse(res, 429, 'too-many');
      return res.json({ native: true });
    }
    const started = await startFlow(ctx.provider, ctx.origin, { kind: 'signin' });
    if (!started) return refuse(res, 429, 'too-many');
    res.json(started);
  });

  router.post('/link/start', sameOriginOnly, limit('link-start', 60), authenticated, csrfProtected, async (req: AuthenticatedRequest, res) => {
    noStore(res);
    const ctx = context(req, res);
    if (!ctx) return;
    const user = req.auth!.user;
    const starter = await loadIdentityAccount(db, user.id);
    if (!starter || !starter.linkable) return refuse(res, 403, 'role-excluded', ctx.provider.id);
    // A stolen session must not plant a permanent door: the password is asked every time.
    if (!req.body?.password) return refuse(res, 403, 'password-required', ctx.provider.id);
    const checked = await confirmAccountPassword(db, config, req, user.id, req.body.password);
    if (checked === 'locked') return refuse(res, 429, 'locked', ctx.provider.id);
    if (checked !== 'ok') {
      await event(req, user.id, ctx.provider.id, 'LINK_PASSWORD_REJECTED');
      return refuse(res, 403, 'password-wrong', ctx.provider.id);
    }
    const challenge = nativeChallenge(req.body);
    if (challenge === null) return refuse(res, 400, 'expired');
    if (challenge) {
      const intent: Intent = { kind: 'link', provider: ctx.provider.id, userId: user.id, startedAtMs: now() };
      if (!await store.put('intent', challenge, intent, IDENTITY_TICKET_TTL_MS)) return refuse(res, 429, 'too-many');
      return res.json({ native: true });
    }
    const started = await startFlow(ctx.provider, ctx.origin, { kind: 'link', userId: user.id });
    if (!started) return refuse(res, 429, 'too-many');
    res.json(started);
  });

  /* ورقة التطبيق: تبدأ تدفّق المزوّد لنيّةٍ سجّلتها الصفحة للتوّ لهذا التحدّي. */
  router.get('/app/start', limit('app-start', 240), async (req, res) => {
    noStore(res);
    const origin = originOf(req);
    const challenge = String(req.query.challenge || '');
    const bounce = (outcome: IdentityOutcome) => res.redirect(302, appTarget(origin || IDENTITY_OFFICIAL_ORIGINS[0], `error=${outcome}`));
    if (isDemo(req) || !origin) return bounce('unavailable');
    if (!TOKEN.test(challenge)) return bounce('expired');
    const intent = await store.take<Intent>('intent', challenge);
    if (!intent) return bounce('expired');
    const provider = providers[intent.provider];
    if (!provider) return bounce('unavailable');
    const started = await startFlow(provider, origin, { kind: intent.kind, userId: intent.userId, challenge });
    if (!started) return bounce('too-many');
    res.setHeader('Content-Security-Policy', IDENTITY_PAGE_CSP);
    res.type('html').send(startPage(started.bind, started.url));
  });

  router.get('/start.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/javascript').send(START_SCRIPT);
  });
  router.get('/return.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/javascript').send(RETURN_SCRIPT);
  });

  router.get('/:provider/return', limit('return-page', 300), (req, res) => {
    noStore(res);
    if (!isIdentityProvider(String(req.params.provider || ''))) return void res.status(404).end();
    res.setHeader('Content-Security-Policy', IDENTITY_PAGE_CSP);
    res.type('html').send(RETURN_PAGE);
  });

  /** يُكمل تدفّقاً برمز الهوية الذي أرسلته صفحة العودة. لا يكتب ربطاً ولا يُنشئ جلسة: يصدر تذكرة. */
  const complete = async (req: Request): Promise<{ redirect: string; ticket?: string; kind?: 'signin' | 'link' }> => {
    const providerId = String(req.params.provider || '');
    const provider = isIdentityProvider(providerId) ? providers[providerId] : undefined;
    const state = String(req.body?.state || '');
    const bind = String(req.body?.bind || '');
    if (isDemo(req) || !provider || !TOKEN.test(state)) return { redirect: webTarget('expired', providerId) };
    const flow = await store.take<Flow>('flow', state);
    if (!flow || flow.provider !== provider.id) return { redirect: webTarget('expired', providerId) };
    const finish = (outcome: IdentityOutcome) =>
      flow.challenge ? { redirect: appTarget(flow.origin, `error=${outcome}`) } : { redirect: webTarget(outcome, provider.id, flow.kind) };
    // Only the tab that started completes: a return link replayed in another browser links nothing.
    if (!TOKEN.test(bind) || !sameText(sha256hex(bind), flow.bindHash)) return finish('expired');
    if (req.body?.error) return finish('cancelled');
    let verified: { sub: string; email?: string };
    try {
      verified = await verifyIdentityToken(provider, String(req.body?.id_token || ''), flow.nonce, now());
    } catch (error) {
      // The reason word only (never the token, sub or email).
      const reason = error instanceof IdentityTokenError ? error.message : 'verification';
      console.warn(JSON.stringify({ severity: 'WARNING', event: 'identity_token_refused', provider: provider.id, reason }));
      await event(req, flow.userId ?? null, provider.id, flow.kind === 'link' ? 'LINK_TOKEN_REFUSED' : 'SIGNIN_TOKEN_REFUSED');
      return finish('failed');
    }
    const subHash = subjectHash(provider.id, verified.sub);
    const label = labelFor(provider.id, verified.email);
    const ticketCode = newToken();

    if (flow.kind === 'signin') {
      // Matching is by provider + subject ONLY. The email in the token is never compared with anything.
      const live = await liveLink(linkId(provider.id, subHash));
      if (!live) {
        await event(req, null, provider.id, 'SIGNIN_NOT_LINKED');
        return finish('not-linked');
      }
      if (!live.account.active) {
        await event(req, live.account.id, provider.id, 'SIGNIN_INACTIVE');
        return finish('inactive');
      }
      const ticket: Ticket = { kind: 'signin', provider: provider.id, subHash, label, userId: live.account.id, challenge: flow.challenge, flowStartedAtMs: flow.startedAtMs };
      if (!await store.put('ticket', ticketCode, ticket, IDENTITY_TICKET_TTL_MS)) return finish('too-many');
      return flow.challenge
        ? { redirect: appTarget(flow.origin, `code=${ticketCode}`) }
        : { redirect: webTarget('continue', provider.id), ticket: ticketCode, kind: 'signin' };
    }

    if (!flow.userId) return finish('session-ended');
    const ticket: Ticket = { kind: 'link', provider: provider.id, subHash, label, userId: flow.userId, challenge: flow.challenge, flowStartedAtMs: flow.startedAtMs };
    if (!await store.put('ticket', ticketCode, ticket, IDENTITY_TICKET_TTL_MS)) return finish('too-many');
    return flow.challenge
      ? { redirect: appTarget(flow.origin, `code=${ticketCode}`) }
      : { redirect: webTarget('continue', provider.id, 'link'), ticket: ticketCode, kind: 'link' };
  };

  router.post('/:provider/complete', sameOriginOnly, limit('complete', 300), async (req, res, next) => {
    noStore(res);
    if (!isIdentityProvider(String(req.params.provider || ''))) return void res.status(404).end();
    try {
      res.json(await complete(req));
    } catch (error) {
      next(error);
    }
  });

  /** يفحص التذكرة (النوع، والـverifier إن صدرت لورقة التطبيق) دون أن يأخذها. */
  const readTicket = async (body: any, kind: Ticket['kind'], consume: boolean): Promise<Ticket | null> => {
    const code = String(body?.ticket || '');
    const verifier = body?.verifier === undefined ? '' : String(body.verifier);
    if (!TOKEN.test(code) || (verifier && !VERIFIER.test(verifier))) return null;
    const ticket = consume ? await store.take<Ticket>('ticket', code) : await store.peek<Ticket>('ticket', code);
    if (!ticket || ticket.kind !== kind) return null;
    if (ticket.challenge) {
      if (!verifier || !sameText(ticket.challenge, pkceChallenge(verifier))) return null;
    } else if (verifier) return null;
    return ticket;
  };

  router.post('/redeem', sameOriginOnly, limit('redeem', 60, { failuresOnly: true }), async (req, res) => {
    noStore(res);
    if (isDemo(req)) return refuse(res, 403, 'unavailable');
    const peeked = await readTicket(req.body, 'signin', false);
    if (!peeked) return refuse(res, 400, 'expired');
    const live = await liveLink(linkId(peeked.provider, peeked.subHash));
    if (!live || live.account.id !== peeked.userId) return refuse(res, 401, 'not-linked', peeked.provider);
    // MFA is not bypassed: ask for the code first and keep the ticket until it arrives.
    const mfaCode = typeof req.body?.mfaCode === 'string' ? req.body.mfaCode : '';
    if (live.account.mfaEnabled && !mfaCode) return refuse(res, 401, 'mfa-required', peeked.provider);
    const ticket = await readTicket(req.body, 'signin', true);
    if (!ticket) return refuse(res, 400, 'expired');
    const result = await completeLinkedSignIn(db, config, req, res, ticket.userId, mfaCode || undefined);
    if ('outcome' in result) {
      await event(req, ticket.userId, ticket.provider, `SIGNIN_${result.outcome.toUpperCase().replace(/-/g, '_')}`);
      const status = result.outcome === 'locked' ? 429 : result.outcome === 'inactive' ? 403 : 401;
      return refuse(res, status, result.outcome, ticket.provider);
    }
    await db.prepare('UPDATE identity_links SET last_used_at = ? WHERE id = ?').run(new Date(now()).toISOString(), live.link.id);
    await event(req, ticket.userId, ticket.provider, 'SIGNED_IN');
    res.json((result as Extract<typeof result, { ok: true }>).body);
  });

  /**
   * يربط الهوية بالحساب. هويةٌ مربوطةٌ بحسابٍ قائم لا تُربط بآخر، وللحساب هويةٌ واحدة لكل مزوّد
   * (القيدان UNIQUE في القاعدة يحسمان السباق). ربطٌ بدأ قبل إسقاطٍ وقع أثناءه لا يُحيا بعده.
   */
  const commitLink = async (ticket: Ticket): Promise<IdentityOutcome> => {
    const id = linkId(ticket.provider, ticket.subHash);
    const account = await loadIdentityAccount(db, ticket.userId);
    if (!account || !account.active) return 'session-ended';
    if (!account.linkable) return 'role-excluded';
    const revokedAt = await identityRevokedAtMs(db, ticket.userId);
    if (ticket.flowStartedAtMs <= revokedAt) return 'session-ended';
    const existing = await liveLink(id);
    if (existing) return existing.account.id === ticket.userId ? 'already-linked' : 'linked-elsewhere';
    return db.transaction(async tx => {
      // A dead row for this identity (revoked or orphaned) holds nothing.
      await tx.prepare('DELETE FROM identity_links WHERE id = ?').run(id);
      const other = await tx.prepare('SELECT id FROM identity_links WHERE user_id = ? AND provider = ? LIMIT 1').get<{ id: string }>(ticket.userId, ticket.provider);
      if (other) return 'provider-taken' as const;
      const linkedAt = new Date(Math.max(now(), revokedAt + 1)).toISOString();
      try {
        await tx.prepare('INSERT INTO identity_links(id, provider, user_id, label, linked_at) VALUES(?, ?, ?, ?, ?)')
          .run(id, ticket.provider, ticket.userId, ticket.label, linkedAt);
      } catch {
        return 'linked-elsewhere' as const;
      }
      // Re-check inside the transaction: a role granted (and its revocation written) while this link
      // was being confirmed must not leave a link behind for a later demotion to bring back.
      const roles = await identityRolesOf(tx, ticket.userId);
      if (!roles || !identityRolesAllowed(roles) || (await identityRevokedAtMs(tx, ticket.userId)) !== revokedAt) {
        await tx.prepare('DELETE FROM identity_links WHERE id = ?').run(id);
        return 'role-excluded' as const;
      }
      return 'linked' as const;
    });
  };

  router.post('/link/confirm', sameOriginOnly, limit('link-confirm', 120), authenticated, csrfProtected, async (req: AuthenticatedRequest, res) => {
    noStore(res);
    if (isDemo(req)) return refuse(res, 403, 'unavailable');
    const ticket = await readTicket(req.body, 'link', true);
    if (!ticket) return refuse(res, 400, 'expired');
    // The session must be the account that started the link: nobody links an identity to someone else.
    if (req.auth!.user.id !== ticket.userId) return refuse(res, 401, 'session-ended', ticket.provider);
    const outcome = await commitLink(ticket);
    await event(req, ticket.userId, ticket.provider, `LINK_${outcome.toUpperCase().replace(/-/g, '_')}`);
    const ok = outcome === 'linked' || outcome === 'already-linked';
    res.status(ok ? 200 : outcome === 'session-ended' ? 401 : outcome === 'role-excluded' ? 403 : 409).json({
      outcome,
      code: outcome,
      provider: ticket.provider,
      message: identityMessage(outcome, ticket.provider),
      ...(ok ? {} : { error: identityMessage(outcome, ticket.provider) })
    });
  });

  router.get('/links', limit('links', 600), authenticated, async (req: AuthenticatedRequest, res) => {
    noStore(res);
    const switches = enabled(req);
    const user = req.auth!.user;
    const account = await loadIdentityAccount(db, user.id);
    if (!account || !account.linkable) return res.json({ available: false, reason: 'role-excluded', providers: switches, links: [] });
    const revokedAt = await identityRevokedAtMs(db, user.id);
    const rows = await db.prepare('SELECT provider, label, linked_at, last_used_at FROM identity_links WHERE user_id = ?')
      .all<{ provider: IdentityProvider; label: string; linked_at: string; last_used_at: string | null }>(user.id);
    const links = rows
      .filter(row => new Date(row.linked_at).getTime() > revokedAt)
      .sort((a, b) => IDENTITY_PROVIDERS.indexOf(a.provider) - IDENTITY_PROVIDERS.indexOf(b.provider))
      .map(row => ({ provider: row.provider, label: row.label, linkedAt: row.linked_at, lastUsedAt: row.last_used_at }));
    res.json({ available: Boolean(originOf(req)) && !isDemo(req), providers: switches, links });
  });

  router.delete('/links/:provider', sameOriginOnly, limit('unlink', 120), authenticated, csrfProtected, async (req: AuthenticatedRequest, res) => {
    noStore(res);
    const provider = String(req.params.provider || '');
    if (!isIdentityProvider(provider)) return void res.status(404).json({ error: 'مزوّد غير معروف.', code: 'failed' });
    const user = req.auth!.user;
    const removed = await db.prepare('DELETE FROM identity_links WHERE user_id = ? AND provider = ?').run(user.id, provider);
    if (!removed.changes) return void res.status(404).json({ error: `لا يوجد حساب ${PROVIDER_NAME[provider]} مربوط بحسابك.`, code: 'not-linked' });
    await event(req, user.id, provider, 'UNLINKED');
    res.json({ outcome: 'unlinked', provider, message: identityMessage('unlinked', provider) });
  });

  return { router, providers };
}

/** نهاية ورقة التطبيق: الورقة تلتقط العنوان قبل تحميله. في متصفحٍ عادي صفحةٌ صامتة لا تحمّل شيئاً. */
export function identityAppDoneHandler(): RequestHandler {
  return (_req, res) => {
    noStore(res);
    res.setHeader('Content-Security-Policy', DONE_PAGE_CSP);
    res.type('html').send(DONE_PAGE);
  };
}
