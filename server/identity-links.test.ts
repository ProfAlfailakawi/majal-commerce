/**
 * «حسابٌ واحد»: linked Apple/Google sign-in (server/identity-links.ts).
 * Real HTTP against the real auth router, an in-memory database, and ID tokens signed with a
 * local RSA key that stands in for the provider's JWKS.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import type { AddressInfo } from 'node:net';

// SUPER_ADMIN_EMAILS is read when server/auth.ts loads, so it is set before the dynamic imports.
const OWNER_EMAIL = 'owner@majal.test';
process.env.SUPER_ADMIN_EMAILS = OWNER_EMAIL;

const auth = await import('./auth');
const identity = await import('./identity-links');
const { openTestDatabase } = await import('./test-db');
const { createSafetyRouter } = await import('./safety');
const { createModerationRouter } = await import('./moderation');
const identityStore = await import('./identity-store');
const { DATABASE_ROLE_VALUES } = await import('./database');

const config = {
  production: false,
  sessionSecret: 'test-session-secret-that-is-long-enough-123456',
  encryptionKey: 'test-encryption-key-that-is-long-enough-12345',
  sessionHours: 8,
  cookieName: 'majal_session',
  csrfCookieName: 'majal_csrf'
};
// Same pattern as the other server tests: random at runtime, never a literal.
const password = `${randomBytes(12).toString('base64url')}-Aa1!`;
const wrongPassword = `${randomBytes(12).toString('base64url')}-Bb2!`;
const nextPassword = `${randomBytes(12).toString('base64url')}-Cc3!`;
const GOOGLE_ID = '123456789-abcdef.apps.googleusercontent.com';
const APPLE_ID = 'app.majal.signin';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = async (kid: string): Promise<KeyObject | undefined> => (kid === 'k1' ? publicKey : undefined);

function providers() {
  const set = identity.providersFromEnv({ IDENTITY_GOOGLE_CLIENT_ID: GOOGLE_ID, IDENTITY_APPLE_SERVICES_ID: APPLE_ID });
  return { google: { ...set.google!, keys }, apple: { ...set.apple!, keys } };
}

function idToken(claims: Record<string, unknown>, key: KeyObject = privateKey, header: Record<string, unknown> = { alg: 'RS256', kid: 'k1', typ: 'JWT' }) {
  const now = Math.floor(Date.now() / 1000);
  const body = { iss: 'https://accounts.google.com', aud: GOOGLE_ID, iat: now, exp: now + 600, ...claims };
  const head = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
  const signature = sign('RSA-SHA256', Buffer.from(`${head}.${payload}`), key).toString('base64url');
  return `${head}.${payload}.${signature}`;
}

type Harness = Awaited<ReturnType<typeof harness>>;

async function harness(options: { providers?: ReturnType<typeof providers> | Record<string, never> } = {}) {
  const db = await openTestDatabase();
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', auth.createAuthRouter(db, config));
  const built = identity.createIdentityRouter(db, config, { production: false, providers: options.providers ?? providers() });
  app.use('/api/v1/auth/identity', built.router);
  app.use('/api/v1/safety', createSafetyRouter(db, config));
  app.use('/api/v1/moderation', createModerationRouter(db, config));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const cookieOf = (res: Response) => res.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ');

  async function register(email: string, tag: string) {
    const res = await post('/api/v1/auth/register', { name: `User ${tag}`, email, phone: '+96550000000', password, termsAccepted: true, privacyAccepted: true });
    assert.equal(res.status, 201);
    const body = await res.json() as { csrfToken: string; user: { id: string; role: string } };
    return { cookie: cookieOf(res), csrf: body.csrfToken, id: body.user.id, password, email };
  }

  async function login(email: string, password: string) {
    const res = await post('/api/v1/auth/login', { email, password });
    assert.equal(res.status, 200);
    const body = await res.json() as { csrfToken: string; user: { id: string } };
    return { cookie: cookieOf(res), csrf: body.csrfToken, id: body.user.id };
  }

  /** Runs the browser part of a flow: start → provider (simulated) → return page POST. */
  async function providerRoundTrip(started: { url: string; bind: string }, provider: 'google' | 'apple', claims: Record<string, unknown>, tweak: { bind?: string; nonce?: string } = {}) {
    const url = new URL(started.url);
    const state = url.searchParams.get('state')!;
    const nonce = tweak.nonce ?? url.searchParams.get('nonce')!;
    const extra = provider === 'apple' ? { iss: 'https://appleid.apple.com', aud: APPLE_ID } : {};
    const res = await post(`/api/v1/auth/identity/${provider}/complete`, { state, bind: tweak.bind ?? started.bind, id_token: idToken({ nonce, ...extra, ...claims }) });
    assert.equal(res.status, 200);
    return { state, body: await res.json() as { redirect: string; ticket?: string; kind?: string } };
  }

  async function startSignin(provider: 'google' | 'apple' = 'google') {
    const res = await post('/api/v1/auth/identity/signin/start', { provider });
    assert.equal(res.status, 200);
    return await res.json() as { url: string; bind: string };
  }

  async function link(user: { cookie: string; csrf: string; password: string }, sub: string, claims: Record<string, unknown> = {}, provider: 'google' | 'apple' = 'google') {
    const res = await post('/api/v1/auth/identity/link/start', { provider, password: user.password }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
    assert.equal(res.status, 200, await res.clone().text());
    const back = await providerRoundTrip(await res.json() as { url: string; bind: string }, provider, { sub, ...claims });
    assert.equal(back.body.kind, 'link');
    const confirm = await post('/api/v1/auth/identity/link/confirm', { ticket: back.body.ticket }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
    return { status: confirm.status, body: await confirm.json() as { outcome: string } };
  }

  async function signin(sub: string, claims: Record<string, unknown> = {}, provider: 'google' | 'apple' = 'google') {
    const back = await providerRoundTrip(await startSignin(provider), provider, { sub, ...claims });
    if (!back.body.ticket) return { redirect: back.body.redirect, status: 0, body: {} as any, cookie: '' };
    const res = await post('/api/v1/auth/identity/redeem', { ticket: back.body.ticket });
    return { redirect: back.body.redirect, status: res.status, body: await res.json() as any, cookie: cookieOf(res), ticket: back.body.ticket };
  }

  const userCount = async () => Number((await db.prepare('SELECT COUNT(*) AS n FROM users').get<{ n: number }>())!.n);
  return { db, base, post, register, login, link, signin, startSignin, providerRoundTrip, userCount, cookieOf, close: async () => { server.close(); await db.close(); } };
}

const withHarness = (fn: (h: Harness) => Promise<void>, options?: Parameters<typeof harness>[0]) => async () => {
  const h = await harness(options);
  try { await fn(h); } finally { await h.close(); }
};

test('the route list is exactly what the router registers', () => {
  const { router } = identity.createIdentityRouter({} as never, config, { production: false, providers: {} });
  const registered = (router as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> }).stack
    .filter(layer => layer.route)
    .flatMap(layer => Object.keys(layer.route!.methods).map(method => [method.toUpperCase(), layer.route!.path] as const));
  assert.deepEqual([...registered].sort(), [...identity.IDENTITY_ROUTES].sort());
});

test('providers stay off until configured, and malformed IDs never switch them on', withHarness(async h => {
  assert.deepEqual(identity.providersFromEnv({}), {});
  assert.deepEqual(identity.providersFromEnv({ IDENTITY_GOOGLE_CLIENT_ID: 'not-a-client-id', IDENTITY_APPLE_SERVICES_ID: 'bad id' }), {});
  const switches = await (await fetch(`${h.base}/api/v1/auth/identity/providers`)).json();
  assert.deepEqual(switches, { apple: false, google: false });
  const start = await h.post('/api/v1/auth/identity/signin/start', { provider: 'google' });
  assert.equal(start.status, 400);
  assert.equal((await start.json()).code, 'unavailable');
}, { providers: {} }));

test('an identity that is not linked is refused and never creates an account', withHarness(async h => {
  const before = await h.userCount();
  const result = await h.signin('google-sub-unknown', { email: 'newcomer@gmail.com', email_verified: true });
  assert.match(result.redirect, /idp=not-linked/);
  assert.equal(result.cookie, '');
  assert.equal(await h.userCount(), before);
}));

test('an IdP email equal to an admin address grants nothing', withHarness(async h => {
  await auth.createUser(h.db, { name: 'Platform Owner', email: OWNER_EMAIL, password, role: 'SUPER_ADMIN' });
  await auth.createUser(h.db, { name: 'Platform Admin', email: 'admin@majal.test', password, role: 'ADMIN' });
  const before = await h.userCount();

  // 1. Unlinked identity carrying the super admin's (and an admin's) verified email: refused, no session.
  for (const email of [OWNER_EMAIL, 'admin@majal.test', 'OWNER@MAJAL.TEST']) {
    const attempt = await h.signin(`attacker-${email}`, { email, email_verified: true });
    assert.match(attempt.redirect, /idp=not-linked/);
    assert.equal(attempt.cookie, '');
  }

  // 2. A consumer links an identity whose email is the owner's: signing in with it yields the consumer, nothing more.
  const consumer = await h.register('consumer@majal.test', 'Consumer');
  assert.equal((await h.link(consumer, 'sub-with-owner-email', { email: OWNER_EMAIL, email_verified: true })).body.outcome, 'linked');
  const signedIn = await h.signin('sub-with-owner-email', { email: OWNER_EMAIL, email_verified: true });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.user.id, consumer.id);
  assert.equal(signedIn.body.user.role, 'CONSUMER');
  assert.equal(signedIn.body.user.email, 'consumer@majal.test');

  // 3. Nothing was created or promoted, and the stored label never holds the full address.
  assert.equal(await h.userCount(), before + 1);
  const owner = await h.db.prepare('SELECT role, email FROM users WHERE email = ?').get<{ role: string; email: string }>(OWNER_EMAIL);
  assert.deepEqual({ ...owner }, { role: 'SUPER_ADMIN', email: OWNER_EMAIL });
  const roles = await h.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role IN ('ADMIN','SUPER_ADMIN')").get<{ n: number }>();
  assert.equal(Number(roles!.n), 2);
  const label = await h.db.prepare('SELECT label FROM identity_links WHERE user_id = ?').get<{ label: string }>(consumer.id);
  assert.ok(!label!.label.includes(OWNER_EMAIL));

  // 4. Admin accounts cannot link at all.
  for (const [email, tag] of [[OWNER_EMAIL, 'Owner'], ['admin@majal.test', 'Admin']] as const) {
    const staff = await h.login(email, password);
    const res = await h.post('/api/v1/auth/identity/link/start', { provider: 'google', password }, { cookie: staff.cookie, 'x-csrf-token': staff.csrf });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'role-excluded');
    // The settings list tells the page to hide the whole linking section for this account.
    const list = await (await fetch(`${h.base}/api/v1/auth/identity/links`, { headers: { cookie: staff.cookie } })).json();
    assert.deepEqual({ available: list.available, reason: list.reason, links: list.links }, { available: false, reason: 'role-excluded', links: [] });
  }
}));

test('a link made before a promotion to admin stops working', withHarness(async h => {
  const user = await h.register('creator@majal.test', 'Creator');
  assert.equal((await h.link(user, 'sub-promoted')).body.outcome, 'linked');
  await h.db.prepare("UPDATE users SET role = 'ADMIN' WHERE id = ?").run(user.id);
  const attempt = await h.signin('sub-promoted');
  assert.match(attempt.redirect, /idp=not-linked/);
}));

test('link then one-tap sign-in; tickets, states and bindings are single-use', withHarness(async h => {
  const user = await h.register('linker@majal.test', 'Linker');
  // Linking needs the password, every time.
  const noPassword = await h.post('/api/v1/auth/identity/link/start', { provider: 'google' }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  assert.equal((await noPassword.json()).code, 'password-required');
  const wrong = await h.post('/api/v1/auth/identity/link/start', { provider: 'google', password: wrongPassword }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  assert.equal((await wrong.json()).code, 'password-wrong');
  const noCsrf = await h.post('/api/v1/auth/identity/link/start', { provider: 'google', password: user.password }, { cookie: user.cookie });
  assert.equal(noCsrf.status, 403);

  assert.equal((await h.link(user, 'sub-linker', { email: 'linker@gmail.com', email_verified: true })).body.outcome, 'linked');
  assert.equal((await h.link(user, 'sub-linker')).body.outcome, 'already-linked');
  assert.equal((await h.link(user, 'sub-linker-second')).body.outcome, 'provider-taken');

  const links = await (await fetch(`${h.base}/api/v1/auth/identity/links`, { headers: { cookie: user.cookie } })).json();
  assert.equal(links.links.length, 1);
  assert.equal(links.links[0].label, 'li•••@gmail.com');

  const signedIn = await h.signin('sub-linker');
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.user.id, user.id);
  assert.ok(signedIn.cookie.includes('majal_session='));
  const again = await h.post('/api/v1/auth/identity/redeem', { ticket: signedIn.ticket });
  assert.equal((await again.json()).code, 'expired');

  // A replayed state, a foreign binding (another browser), a wrong nonce and a wrong audience all fail.
  const started = await h.startSignin();
  const foreign = await h.providerRoundTrip(started, 'google', { sub: 'sub-linker' }, { bind: randomBytes(32).toString('base64url') });
  assert.match(foreign.body.redirect, /idp=expired/);
  const replay = await h.post('/api/v1/auth/identity/google/complete', { state: foreign.state, bind: started.bind, id_token: idToken({ sub: 'sub-linker', nonce: 'x' }) });
  assert.match((await replay.json()).redirect, /idp=expired/);
  assert.match((await h.providerRoundTrip(await h.startSignin(), 'google', { sub: 'sub-linker' }, { nonce: 'not-the-nonce' })).body.redirect, /idp=failed/);
  assert.match((await h.providerRoundTrip(await h.startSignin(), 'google', { sub: 'sub-linker', aud: 'someone-else' })).body.redirect, /idp=failed/);

  // A second account cannot take an identity that is already linked.
  const other = await h.register('other@majal.test', 'Other');
  assert.equal((await h.link(other, 'sub-linker')).body.outcome, 'linked-elsewhere');

  // Unlink: the identity no longer opens the account.
  const unlink = await fetch(`${h.base}/api/v1/auth/identity/links/google`, { method: 'DELETE', headers: { cookie: user.cookie, 'x-csrf-token': user.csrf } });
  assert.equal(unlink.status, 200);
  assert.match((await h.signin('sub-linker')).redirect, /idp=not-linked/);
}));

test('token checks: signature, algorithm, issuer, expiry', async () => {
  const provider = providers().google;
  const nonce = 'n'.repeat(43);
  const ok = await identity.verifyIdentityToken(provider, idToken({ sub: 's1', nonce, email: 'a@b.c', email_verified: true }), nonce);
  assert.deepEqual(ok, { sub: 's1', email: 'a@b.c' });
  assert.deepEqual(await identity.verifyIdentityToken(provider, idToken({ sub: 's1', nonce, email: 'a@b.c' }), nonce), { sub: 's1' });
  const now = Math.floor(Date.now() / 1000);
  const bad: Array<[string, string]> = [
    ['signature', idToken({ sub: 's1', nonce }, otherKeys.privateKey)],
    ['alg', idToken({ sub: 's1', nonce }, privateKey, { alg: 'none', kid: 'k1' })],
    ['kid', idToken({ sub: 's1', nonce }, privateKey, { alg: 'RS256', kid: 'k9' })],
    ['iss', idToken({ sub: 's1', nonce, iss: 'https://evil.example' })],
    ['exp', idToken({ sub: 's1', nonce, iat: now - 7200, exp: now - 3600 })],
    ['iat', idToken({ sub: 's1', nonce, iat: now - 3600, exp: now + 600 })],
    ['azp', idToken({ sub: 's1', nonce, aud: [GOOGLE_ID, 'other'], azp: 'other' })]
  ];
  for (const [reason, token] of bad) {
    await assert.rejects(identity.verifyIdentityToken(provider, token, nonce), (error: Error) => error.message === reason, reason);
  }
});

test('Apple sign-in works the same way', withHarness(async h => {
  const user = await h.register('apple@majal.test', 'Apple');
  assert.equal((await h.link(user, 'apple-sub-1', {}, 'apple')).body.outcome, 'linked');
  const started = await h.startSignin('apple');
  const url = new URL(started.url);
  assert.equal(url.origin, 'https://appleid.apple.com');
  assert.equal(url.searchParams.get('response_type'), 'code id_token');
  assert.equal(url.searchParams.get('response_mode'), 'fragment');
  assert.equal(url.searchParams.has('scope'), false);
  const signedIn = await h.signin('apple-sub-1', {}, 'apple');
  assert.equal(signedIn.body.user.id, user.id);
}));

test('a password reset drops every link, and so does an account deletion request', withHarness(async h => {
  const user = await h.register('reset@majal.test', 'Reset');
  assert.equal((await h.link(user, 'sub-reset')).body.outcome, 'linked');
  const code = randomBytes(32).toString('base64url');
  await h.db.prepare('INSERT INTO password_reset_tokens(email, token_hash, expires_at, created_at) VALUES(?, ?, ?, ?)')
    .run(user.email, createHash('sha256').update(code).digest('hex'), new Date(Date.now() + 600_000).toISOString(), new Date().toISOString());
  const reset = await h.post('/api/v1/auth/reset-password-verify', { email: user.email, code, newPassword: nextPassword });
  assert.equal(reset.status, 200);
  assert.match((await h.signin('sub-reset')).redirect, /idp=not-linked/);
  assert.equal(Number((await h.db.prepare('SELECT COUNT(*) AS n FROM identity_links WHERE user_id = ?').get<{ n: number }>(user.id))!.n), 0);

  const leaving = await h.register('leaving@majal.test', 'Leaving');
  assert.equal((await h.link(leaving, 'sub-leaving')).body.outcome, 'linked');
  const deletion = await h.post('/api/v1/safety/account/deletion-request', { password: leaving.password }, { cookie: leaving.cookie, 'x-csrf-token': leaving.csrf });
  assert.equal(deletion.status, 201);
  assert.match((await h.signin('sub-leaving')).redirect, /idp=not-linked/);
}));

test('a link flow that started before a password reset cannot complete', withHarness(async h => {
  const user = await h.register('race@majal.test', 'Race');
  const res = await h.post('/api/v1/auth/identity/link/start', { provider: 'google', password: user.password }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  const started = await res.json() as { url: string; bind: string };
  const { revokeIdentityLinks } = await import('./identity-store');
  await revokeIdentityLinks(h.db, user.id, new Date(Date.now() + 1000));
  const back = await h.providerRoundTrip(started, 'google', { sub: 'sub-race' });
  const confirm = await h.post('/api/v1/auth/identity/link/confirm', { ticket: back.body.ticket }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  assert.equal((await confirm.json()).outcome, 'session-ended');
}));

test('MFA is not bypassed: the code is asked before the session is issued', withHarness(async h => {
  const user = await h.register('mfa@majal.test', 'Mfa');
  const enroll = await h.post('/api/v1/auth/mfa/enroll', {}, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  const { manualKey } = await enroll.json() as { manualKey: string };
  const confirmMfa = await h.post('/api/v1/auth/mfa/confirm', { code: auth.generateTotp(manualKey, Date.now() - 30_000) }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  assert.equal(confirmMfa.status, 200);
  assert.equal((await h.link(user, 'sub-mfa')).body.outcome, 'linked');

  const back = await h.providerRoundTrip(await h.startSignin(), 'google', { sub: 'sub-mfa' });
  const first = await h.post('/api/v1/auth/identity/redeem', { ticket: back.body.ticket });
  assert.equal(first.status, 401);
  assert.equal((await first.json()).code, 'mfa-required');
  assert.equal(h.cookieOf(first), '');
  const second = await h.post('/api/v1/auth/identity/redeem', { ticket: back.body.ticket, mfaCode: auth.generateTotp(manualKey, Date.now() + 30_000) });
  assert.equal(second.status, 200);
  assert.equal((await second.json()).user.id, user.id);
}));

test('iPhone sheet: the one-time code needs the PKCE verifier the page kept', withHarness(async h => {
  const user = await h.register('native@majal.test', 'Native');
  assert.equal((await h.link(user, 'sub-native')).body.outcome, 'linked');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = identity.pkceChallenge(verifier);
  const start = await h.post('/api/v1/auth/identity/signin/start', { provider: 'google', native: { challenge } });
  assert.deepEqual(await start.json(), { native: true });
  const page = await fetch(`${h.base}/api/v1/auth/identity/app/start?challenge=${challenge}`);
  assert.match(page.headers.get('content-security-policy') || '', /script-src 'self'/);
  const html = await page.text();
  const bind = /data-bind="([^"]+)"/.exec(html)![1];
  const url = /data-url="([^"]+)"/.exec(html)![1].replace(/&amp;/g, '&');
  const back = await h.providerRoundTrip({ url, bind }, 'google', { sub: 'sub-native' });
  const match = /\/app-handoff\/done#code=([A-Za-z0-9_-]{43})$/.exec(back.body.redirect);
  assert.ok(match, back.body.redirect);
  assert.equal(back.body.ticket, undefined);
  const withoutVerifier = await h.post('/api/v1/auth/identity/redeem', { ticket: match![1] });
  assert.equal((await withoutVerifier.json()).code, 'expired');
  // The failed attempt above consumed nothing: peek happens before take, and the verifier is checked on both.
  const redeemed = await h.post('/api/v1/auth/identity/redeem', { ticket: match![1], verifier });
  assert.equal(redeemed.status, 200);
  assert.equal((await redeemed.json()).user.id, user.id);
  // The intent is single-use too.
  const reuse = await fetch(`${h.base}/api/v1/auth/identity/app/start?challenge=${challenge}`, { redirect: 'manual' });
  assert.match(reuse.headers.get('location') || '', /#error=expired$/);
}));

test('cross-site requests and demo sandboxes are refused', withHarness(async h => {
  const crossSite = await h.post('/api/v1/auth/identity/signin/start', { provider: 'google' }, { origin: 'https://evil.example' });
  assert.equal(crossSite.status, 403);
  const fetchSite = await h.post('/api/v1/auth/identity/signin/start', { provider: 'google' }, { 'sec-fetch-site': 'cross-site' });
  assert.equal(fetchSite.status, 403);
  const demo = await h.post('/api/v1/auth/identity/signin/start', { provider: 'google' }, { 'x-majal-demo': `demo_${'a'.repeat(64)}` });
  assert.equal(demo.status, 400);
  assert.equal(identity.identityOriginFor('majal.web.app', { production: true, env: {} }), 'https://majal.web.app');
  assert.equal(identity.identityOriginFor('localhost:3000', { production: true, env: {} }), null);
  assert.equal(identity.identityOriginFor('evil.example', { production: true, env: {} }), null);
}));

test('no token, subject, ticket or email reaches the logs or the audit tables', withHarness(async h => {
  const lines: string[] = [];
  const originals = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const name of Object.keys(originals) as Array<keyof typeof originals>) console[name] = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  const secretSub = 'subject-that-must-not-leak-424242';
  const secretEmail = 'leaky.person@gmail.com';
  let ticket = '';
  try {
    const user = await h.register('quiet@majal.test', 'Quiet');
    await h.link(user, secretSub, { email: secretEmail, email_verified: true });
    const result = await h.signin(secretSub, { email: secretEmail, email_verified: true });
    ticket = result.ticket || '';
    await h.signin('unknown-subject-777', { email: secretEmail, email_verified: true });
    await h.providerRoundTrip(await h.startSignin(), 'google', { sub: secretSub }, { nonce: 'wrong' });
  } finally {
    Object.assign(console, originals);
  }
  const dump = [
    ...lines,
    JSON.stringify(await h.db.prepare('SELECT * FROM identity_link_events').all()),
    JSON.stringify(await h.db.prepare('SELECT * FROM auth_events').all()),
    JSON.stringify(await h.db.prepare('SELECT * FROM identity_links').all())
  ].join('\n');
  for (const secret of [secretSub, 'unknown-subject-777', secretEmail, ticket, 'eyJ']) {
    assert.ok(secret && !dump.includes(secret), `leaked: ${secret.slice(0, 6)}…`);
  }
}));

// ── Who may link: an explicit default-deny allowlist ───────────────────────────────────────────
const EXPECTED_LINKABLE = ['CONSUMER', 'HOST_OWNER', 'CREATOR'];

test('the allowlist is exactly the customer, the merchant owner and the creator; every other role in the enum is refused', () => {
  assert.deepEqual([...identityStore.IDENTITY_ALLOWED_ROLES].sort(), [...EXPECTED_LINKABLE].sort());
  assert.ok(DATABASE_ROLE_VALUES.length >= 10);
  for (const role of DATABASE_ROLE_VALUES) {
    assert.equal(identityStore.identityRolesAllowed([role]), EXPECTED_LINKABLE.includes(role), role);
  }
  // Unknown or future roles, no role at all, and mixed roles with one refused role: all refused.
  for (const roles of [['FUTURE_ROLE'], ['consumer'], [], ['CONSUMER', 'HOST_SUPPORT'], ['HOST_OWNER', 'ADMIN'], ['CONSUMER', 'UNKNOWN']]) {
    assert.equal(identityStore.identityRolesAllowed(roles), false, roles.join('+'));
  }
  assert.equal(identityStore.identityRolesAllowed(['HOST_OWNER', 'HOST_OWNER', 'CONSUMER']), true);
});

test('every role in the enum gets exactly the allowlist answer at link start and in the links list', withHarness(async h => {
  const user = await h.register('roles@majal.test', 'Roles');
  for (const role of DATABASE_ROLE_VALUES) {
    await h.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, user.id);
    const start = await h.post('/api/v1/auth/identity/link/start', { provider: 'google', password: user.password }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
    const list = await (await fetch(`${h.base}/api/v1/auth/identity/links`, { headers: { cookie: user.cookie } })).json();
    if (EXPECTED_LINKABLE.includes(role)) {
      assert.equal(start.status, 200, role);
      assert.equal(list.reason, undefined, role);
    } else {
      assert.equal(start.status, 403, role);
      assert.equal((await start.json()).code, 'role-excluded', role);
      assert.deepEqual({ available: list.available, reason: list.reason }, { available: false, reason: 'role-excluded' }, role);
    }
  }
}));

async function addMembership(h: Harness, userId: string, role: string) {
  const stamp = new Date().toISOString();
  const org = `org_${randomBytes(6).toString('hex')}`;
  await h.db.prepare("INSERT INTO organizations(id,commercial_name,organization_type,verification_status,created_at,updated_at) VALUES(?,?,'HOST','VERIFIED',?,?)").run(org, 'مطبخ', stamp, stamp);
  await h.db.prepare("INSERT INTO organization_memberships(organization_id,user_id,role,status,created_at) VALUES(?,?,?,'ACTIVE',?)").run(org, userId, role, stamp);
}

test('mixed roles: a customer who is also host staff elsewhere cannot link or sign in', withHarness(async h => {
  const user = await h.register('mixed@majal.test', 'Mixed');
  assert.equal((await h.link(user, 'sub-mixed')).body.outcome, 'linked');
  await addMembership(h, user.id, 'HOST_SUPPORT'); // written directly: no enforcement hook ran
  assert.match((await h.signin('sub-mixed')).redirect, /idp=not-linked/); // sign-in re-checks every role
  const start = await h.post('/api/v1/auth/identity/link/start', { provider: 'apple', password: user.password }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  assert.equal((await start.json()).code, 'role-excluded');
}));

test('a staff membership granted between link start and confirm leaves no link behind', withHarness(async h => {
  const user = await h.register('between@majal.test', 'Between');
  const res = await h.post('/api/v1/auth/identity/link/start', { provider: 'google', password: user.password }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  const back = await h.providerRoundTrip(await res.json() as { url: string; bind: string }, 'google', { sub: 'sub-between' });
  await addMembership(h, user.id, 'HOST_CHEF');
  const confirm = await h.post('/api/v1/auth/identity/link/confirm', { ticket: back.body.ticket }, { cookie: user.cookie, 'x-csrf-token': user.csrf });
  assert.equal((await confirm.json()).outcome, 'role-excluded');
  assert.equal(Number((await h.db.prepare('SELECT COUNT(*) AS n FROM identity_links WHERE user_id = ?').get<{ n: number }>(user.id))!.n), 0);
}));

test('promote then demote (moderation): the promotion drops the links and the demotion does not bring them back', withHarness(async h => {
  await auth.createUser(h.db, { name: 'Platform Owner', email: OWNER_EMAIL, password, role: 'SUPER_ADMIN' });
  const owner = await h.login(OWNER_EMAIL, password);
  for (const [i, staffRole] of ['ADMIN', 'HOST_SUPPORT', 'HOST_OPERATIONS'].entries()) {
    const user = await h.register(`promoted${i}@majal.test`, `Promoted${i}`);
    const sub = `sub-promoted-${i}`;
    assert.equal((await h.link(user, sub)).body.outcome, 'linked');
    const setRole = (role: string) => h.post(`/api/v1/moderation/users/${user.id}/role`, { role, reason: 'اختبار الربط' }, { cookie: owner.cookie, 'x-csrf-token': owner.csrf });
    assert.equal((await setRole(staffRole)).status, 200, staffRole);
    assert.equal(Number((await h.db.prepare('SELECT COUNT(*) AS n FROM identity_links WHERE user_id = ?').get<{ n: number }>(user.id))!.n), 0, staffRole);
    assert.equal((await setRole('CONSUMER')).status, 200, staffRole);
    assert.match((await h.signin(sub)).redirect, /idp=not-linked/, staffRole);
    // Back on the allowlist, the user can link again (with the password), as a fresh link.
    const again = await h.login(user.email, password);
    assert.equal((await h.link({ ...again, password }, sub)).body.outcome, 'linked', staffRole);
  }
}));

test('promote then demote (direct role writes): enforcement drops links; HOST_OWNER, CREATOR and CONSUMER keep them', withHarness(async h => {
  const user = await h.register('direct@majal.test', 'Direct');
  assert.equal((await h.link(user, 'sub-direct')).body.outcome, 'linked');
  for (const role of ['HOST_OWNER', 'CREATOR', 'CONSUMER']) {
    await h.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, user.id);
    assert.equal(await identityStore.enforceIdentityEligibility(h.db, user.id), true, role);
    assert.equal((await h.signin('sub-direct')).status, 200, role);
  }
  await h.db.prepare("UPDATE users SET role = 'HOST_FINANCE' WHERE id = ?").run(user.id);
  assert.equal(await identityStore.enforceIdentityEligibility(h.db, user.id), false);
  await h.db.prepare("UPDATE users SET role = 'CONSUMER' WHERE id = ?").run(user.id);
  assert.match((await h.signin('sub-direct')).redirect, /idp=not-linked/);
}));

/* ── The return page's own script must follow the native hand-off (absolute, same origin) ── */
async function runReturnScript(redirect: unknown, origin = 'https://majal.web.app') {
  const { runInNewContext } = await import('node:vm');
  let replaced = '';
  let done!: () => void;
  const finished = new Promise<void>((resolve) => { done = resolve; });
  const location = {
    origin,
    hash: '#state=s&id_token=t',
    pathname: '/api/v1/auth/identity/google/return',
    replace: (to: string) => { replaced = to; done(); },
  };
  const store = new Map<string, string>();
  runInNewContext(identity.RETURN_SCRIPT, {
    location,
    history: { replaceState() {} },
    URLSearchParams,
    JSON,
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    fetch: async () => ({ json: async () => ({ redirect }) }),
  });
  await finished;
  return replaced;
}

test('return script: follows the same-origin native hand-off and relative paths, refuses everything else', async () => {
  const handoff = 'https://majal.web.app/app-handoff/done#code=' + 'a'.repeat(43);
  assert.equal(await runReturnScript(handoff), handoff);
  assert.equal(await runReturnScript('/?idp=linked'), '/?idp=linked');
  for (const bad of [
    'https://evil.example/app-handoff/done#code=x',
    'https://majal.web.app.evil.example/app-handoff/done#code=x',
    'https://majal.web.app/somewhere-else',
    '//evil.example/x',
    '/\\evil.example/x',
    'javascript:alert(1)',
    42,
  ]) {
    assert.match(await runReturnScript(bad), /^\/\?idp=failed&provider=google$/, String(bad));
  }
});
