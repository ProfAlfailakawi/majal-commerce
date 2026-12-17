import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { AddressInfo } from 'node:net';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createAuthRouter, createUser, purgeExpiredSessions } from './auth';
import { readdirSync, readFileSync } from 'node:fs';
import { dropWidgetKeys } from './widget-keys';
import { engageKillSwitch } from './kill-switch';
import type { ApnsResult } from './apns-push';
import { openTestDatabase } from './test-db';
import { createMajalWidgetFcmSender } from './live-activity-fcm';
import { affectedOwners, createWidgetRouter, createWidgets } from './widget-reading';

const config = {
  production: false, sessionSecret: 'test-session-secret-that-is-long-enough-123456',
  encryptionKey: 'test-encryption-key-that-is-long-enough-12345', sessionHours: 8, cookieName: 'majal_session', csrfCookieName: 'majal_csrf'
};
const password = `${randomBytes(12).toString('base64url')}-Aa1!`;
const iso = (ms: number) => new Date(ms).toISOString();
const DEVICE = 'device-00000001';

async function setup() {
  const db = await openTestDatabase();
  const clock = { now: Date.now() };
  const at = iso(clock.now - 3_600_000);
  const creator = await createUser(db, { name: 'مبدعة', email: 'creator@w.test', phone: '+96550000021', password, role: 'CREATOR' });
  await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,created_at,updated_at) VALUES('cr_w',?,'أم عبدالله','b',?,?)").run(creator.id, at, at);
  await db.prepare("INSERT INTO organizations(id,commercial_name,organization_type,verification_status,created_at,updated_at) VALUES('org_w','مطبخ','HOST','VERIFIED',?,?)").run(at, at);
  await db.prepare("INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,created_at,updated_at) VALUES('prod_w','cr_w','مجبوس الدياي','MEAL','d','LIVE_DROP',500,10000,?,?)").run(at, at);
  await db.prepare("INSERT INTO collaborations(id,product_id,creator_id,organization_id,stage,created_at,updated_at) VALUES('col_w','prod_w','cr_w','org_w','LIVE_TRIAL',?,?)").run(at, at);
  await db.prepare("INSERT INTO launches(id,collaboration_id,product_id,organization_id,status,quantity_cap,starts_at,created_at,updated_at) VALUES('lch_w','col_w','prod_w','org_w','LIVE',10,?,?,?)").run(at, at, at);
  const buyer = (await createUser(db, { name: 'مشترية', email: 'buyer@w.test', password, role: 'CONSUMER' })).id;
  await db.prepare("INSERT INTO orders(id,launch_id,consumer_user_id,units,unit_price_fils,total_fils,status,created_at,updated_at) VALUES('o1','lch_w',?,2,10000,20000,'PAID',?,?)").run(buyer, at, at);
  const sent: string[] = [];
  const sender = { configured: () => true, sendWidgetRefresh: async (token: string, kind: 'widgets' | 'background'): Promise<ApnsResult> => { sent.push(`${kind}:${token}`); return { ok: true, gone: false, status: 200 }; } };
  const widgets = createWidgets({ db, sender, now: () => clock.now, env: {}, gapMs: 0 });
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', createAuthRouter(db, config));
  app.use('/api/v1/widget', createWidgetRouter(db, config, widgets, (_n, limit, o = {}) => rateLimit({ windowMs: 600_000, limit, ...(o.only401 ? { skipSuccessfulRequests: true, requestWasSuccessful: (_q, r) => r.statusCode !== 401 } : {}), ...(o.key ? { keyGenerator: o.key } : {}), ...(o.skip ? { skip: o.skip } : {}), validate: false })));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = async (email: string) => {
    const res = await fetch(`${url}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    assert.equal(res.status, 200);
    const cookie = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    return { cookie, csrf: (await res.json() as { csrfToken: string }).csrfToken };
  };
  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    fetch(`${url}/api/v1/widget/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const enroll = async (email = 'buyer@w.test', extra: object = {}, key = randomBytes(32).toString('hex')) => {
    const session = await login(email);
    const res = await post('enroll', { key, deviceId: DEVICE, language: 'ar', ...extra }, { cookie: session.cookie, 'x-csrf-token': session.csrf });
    assert.equal(res.status, 200);
    return { key, session, auth: { authorization: `Bearer ${key}` } };
  };
  return { db, url, clock, sent, widgets, post, enroll, buyer, close: async () => { server.close(); await db.close(); } };
}

test('enrolment needs a signed-in session; the reading is role scoped and says no name, amount or contact', async () => {
  const t = await setup();
  try {
    assert.equal((await t.post('enroll', { key: 'a'.repeat(64), deviceId: DEVICE })).status, 401);
    assert.equal((await t.post('snapshot', {}, { authorization: `Bearer ${'b'.repeat(64)}` })).status, 401);
    const { auth } = await t.enroll();
    const res = await t.post('snapshot', {}, auth);
    const body = await res.json() as { reading: any; hash: string };
    assert.equal(body.reading.role, 'buyer');
    assert.equal(body.reading.kind, 'order');
    assert.equal(body.reading.phase, 'received');
    assert.deepEqual([body.reading.launches[0].state, body.reading.launches[0].left, body.reading.launches[0].cap], ['live', 8, 10]);
    const text = JSON.stringify(body);
    for (const secret of ['buyer@', 'مشترية', 'عبدالله', '+965', 'fils', '20000', '10000']) assert.ok(!text.includes(secret), `leaks ${secret}`);
    assert.deepEqual(await (await t.post('snapshot', { known: body.hash }, auth)).json(), { same: true });
    const host = await setupStaff(t);
    assert.equal((await (await t.post('snapshot', {}, host)).json() as any).reading.kind, 'fulfil');
  } finally { await t.close(); }
});

async function setupStaff(t: Awaited<ReturnType<typeof setup>>) {
  const staff = (await createUser(t.db, { name: 'موظف', email: 'staff@w.test', password, role: 'HOST_OWNER', hostBusinessId: 'org_w' })).id;
  await t.db.prepare("INSERT INTO organization_memberships(organization_id,user_id,role,status,created_at) VALUES('org_w',?,'HOST_OWNER','ACTIVE',?)").run(staff, iso(t.clock.now));
  return (await t.enroll('staff@w.test')).auth;
}

test('the key dies with a removed session, password change, suspension and role change', async () => {
  const t = await setup();
  try {
    const out = await t.enroll();
    await t.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(t.buyer);
    assert.equal((await t.post('snapshot', {}, out.auth)).status, 401);
    for (const change of ["status = 'SUSPENDED'", "role = 'CREATOR'"]) {
      const k = await t.enroll();
      await t.db.prepare(`UPDATE users SET ${change} WHERE id = ?`).run(t.buyer);
      assert.equal((await t.post('snapshot', {}, k.auth)).status, 401, change);
      await t.db.prepare("UPDATE users SET status = 'ACTIVE', role = 'CONSUMER' WHERE id = ?").run(t.buyer);
    }
    const k = await t.enroll();
    await t.db.prepare("UPDATE users SET password_hash = 'changed' WHERE id = ?").run(t.buyer);
    assert.equal((await t.post('snapshot', {}, k.auth)).status, 401, 'password');
  } finally { await t.close(); }
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test('the key outlives its session, is renewed by use and expires after 14 idle days', async () => {
  const t = await setup();
  try {
    const { auth } = await t.enroll();
    t.clock.now += 9 * HOUR;
    assert.equal((await t.post('snapshot', {}, auth)).status, 200);
    await t.db.prepare('UPDATE sessions SET expires_at = ?').run(iso(0)); // the purge runs on the real clock
    assert.ok(await purgeExpiredSessions(t.db));
    for (let i = 0; i < 3; i++) {
      t.clock.now += 13 * DAY;
      assert.equal((await t.post('snapshot', {}, auth)).status, 200, `use ${i}`);
    }
    t.clock.now += 14 * DAY + HOUR;
    assert.equal((await t.post('snapshot', {}, auth)).status, 401);
    assert.equal(await keys(t), 0);
  } finally { await t.close(); }
});

const keys = async (t: Awaited<ReturnType<typeof setup>>) =>
  Number((await t.db.prepare('SELECT COUNT(*) AS c FROM majal_widget_keys').get<{ c: number | string }>())!.c);

test('after the session ran out, a deleted row, a password change or a lost role still refuse a remembered key', async () => {
  const t = await setup();
  try {
    const endings: Array<[string, () => Promise<unknown>]> = [
      ['row deleted elsewhere', () => dropWidgetKeys(t.db, t.buyer)],
      ['kill switch', () => engageKillSwitch(t.db, 'SESSIONS', t.buyer, 'test', 'req-1')],
      ['password', () => t.db.prepare("UPDATE users SET password_hash = 'changed' WHERE id = ?").run(t.buyer)],
      ['role', () => t.db.prepare("UPDATE users SET role = 'CREATOR' WHERE id = ?").run(t.buyer)],
    ];
    for (const [name, end] of endings) {
      const original = (await t.db.prepare('SELECT password_hash AS h FROM users WHERE id = ?').get<{ h: string }>(t.buyer))!.h;
      const { auth } = await t.enroll();
      t.clock.now += 9 * HOUR;
      assert.equal((await t.post('snapshot', {}, auth)).status, 200, name);
      await end();
      assert.equal((await t.post('snapshot', {}, auth)).status, 401, name);
      await t.db.prepare("UPDATE users SET password_hash = ?, role = 'CONSUMER' WHERE id = ?").run(original, t.buyer);
    }
  } finally { await t.close(); }
});

test('sign-out takes this session\'s key only; another account on the phone ends the last key', async () => {
  const t = await setup();
  try {
    const phone = await t.enroll();
    const other = await t.enroll('buyer@w.test', { deviceId: 'device-00000002' });
    const res = await fetch(`${t.url}/api/v1/auth/logout`, { method: 'POST', headers: { cookie: phone.session.cookie, 'x-csrf-token': phone.session.csrf } });
    assert.equal(res.status, 204);
    assert.equal((await t.post('snapshot', {}, phone.auth)).status, 401);
    assert.equal((await t.post('snapshot', {}, other.auth)).status, 200);
    await createUser(t.db, { name: 'أخرى', email: 'next@w.test', password, role: 'CONSUMER' });
    await t.enroll('next@w.test', { deviceId: 'device-00000002' });
    assert.equal((await t.post('snapshot', {}, other.auth)).status, 401);
  } finally { await t.close(); }
});

test('signing out after the session ran out still ends that session\'s key', async () => {
  const t = await setup();
  try {
    for (const purged of [false, true]) {
      const phone = await t.enroll();
      await t.db.prepare(purged ? 'DELETE FROM sessions' : "UPDATE sessions SET expires_at = '1970-01-01T00:00:00.000Z'").run();
      const logout = (csrf: string) => fetch(`${t.url}/api/v1/auth/logout`, { method: 'POST', headers: { cookie: phone.session.cookie, 'x-csrf-token': csrf } });
      await logout('forged');
      assert.equal(await keys(t), 1, 'no key is dropped without the session\'s token');
      assert.equal((await logout(phone.session.csrf)).status, 401);
      assert.equal(await keys(t), 0, purged ? 'purged' : 'expired');
    }
  } finally { await t.close(); }
});

test('another row of the same sign-in cannot vouch for a removed key', async () => {
  const t = await setup();
  try {
    const { auth } = await t.enroll();
    assert.equal((await t.post('snapshot', {}, auth)).status, 200);
    await t.db.prepare(`INSERT INTO majal_widget_keys(id, owner, language, scope, device_id, told_at, updated_at)
      SELECT 'sibling', owner, language, scope, 'device-00000009', told_at, updated_at FROM majal_widget_keys`).run();
    await t.db.prepare("DELETE FROM majal_widget_keys WHERE id <> 'sibling'").run();
    assert.equal((await t.post('snapshot', {}, auth)).status, 401);
  } finally { await t.close(); }
});

test('a key stops 90 days after its last signed-in enrolment, however much it is used', async () => {
  const t = await setup();
  try {
    const { key, auth } = await t.enroll();
    const use = async (days: number) => {
      for (let d = 0; d < days; d += 10) { t.clock.now += 10 * DAY; assert.equal((await t.post('snapshot', {}, auth)).status, 200, `day ${d}`); }
    };
    await use(80);
    // Opened signed in again: the same key starts over.
    await t.enroll('buyer@w.test', {}, key);
    await use(90);
    t.clock.now += HOUR;
    assert.equal((await t.post('snapshot', {}, auth)).status, 401);
    assert.equal(await keys(t), 0);
  } finally { await t.close(); }
});

test('an administrator\'s key stays tied to the session', async () => {
  const t = await setup();
  try {
    await createUser(t.db, { name: 'إدارة', email: 'admin@w.test', password, role: 'ADMIN' });
    const { auth } = await t.enroll('admin@w.test');
    assert.equal((await t.post('snapshot', {}, auth)).status, 200);
    t.clock.now += 9 * HOUR;
    assert.equal((await t.post('snapshot', {}, auth)).status, 503);
  } finally { await t.close(); }
});

test('no key is written for a session that is gone or run out by the time it is enrolled', async () => {
  const t = await setup();
  try {
    await t.enroll();
    await t.db.prepare('DELETE FROM majal_widget_keys').run();
    for (const [name, end] of [['gone', 'DELETE FROM sessions'], ['run out', "UPDATE sessions SET expires_at = '1970-01-01T00:00:00.000Z'"]]) {
      const row = await t.db.prepare('SELECT token_hash, user_id FROM sessions').get<{ token_hash: string; user_id: string }>();
      await t.db.prepare(end).run();
      const out = await t.widgets.enroll({ userId: row!.user_id, role: 'CONSUMER', org: '', tokenHash: row!.token_hash, expiresAt: iso(t.clock.now + HOUR) },
        { key: 'd'.repeat(64), deviceId: DEVICE });
      assert.equal(out.status, 401, name);
      assert.equal(await keys(t), 0, name);
      await t.enroll();
      await t.db.prepare('DELETE FROM majal_widget_keys').run();
      await t.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row!.token_hash);
    }
  } finally { await t.close(); }
});

test('a key from before this rule still stops with its session', async () => {
  const t = await setup();
  try {
    const { auth } = await t.enroll();
    const row = await t.db.prepare('SELECT scope FROM majal_widget_keys').get<{ scope: string }>();
    const { secret: _new, ...old } = JSON.parse(row!.scope);
    await t.db.prepare('UPDATE majal_widget_keys SET scope = ?').run(JSON.stringify(old));
    t.clock.now += 9 * HOUR;
    assert.equal((await t.post('snapshot', {}, auth)).status, 503);
  } finally { await t.close(); }
});

test('every place that ends a session early also ends its widget keys', () => {
  const found: string[] = [];
  for (const file of readdirSync(new URL('.', import.meta.url))) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const lines = readFileSync(new URL(file, import.meta.url), 'utf8').split('\n');
    lines.forEach((line, i) => {
      // Plain expiry is the one ending a key outlives.
      if (!line.includes('DELETE FROM sessions') || line.includes('expires_at')) return;
      if (!lines.slice(Math.max(0, i - 2), i + 3).some(l => /drop(All|Session)?WidgetKeys\(/.test(l))) found.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

test('a push goes only on a real change, one per gap, and revoke removes the key', async () => {
  const t = await setup();
  try {
    const { auth } = await t.enroll('buyer@w.test', { device: 'c'.repeat(64) });
    await t.post('snapshot', {}, auth);
    await t.widgets.changed();
    assert.equal(t.sent.length, 0, 'the phone already has this reading');
    await t.db.prepare("UPDATE orders SET status = 'FULFILLED', fulfilled_at = ?, updated_at = ? WHERE id = 'o1'").run(iso(t.clock.now), iso(t.clock.now));
    await t.widgets.changed();
    assert.deepEqual(t.sent, [`background:${'c'.repeat(64)}`]);
    await t.widgets.changed();
    assert.equal(t.sent.length, 1);
    assert.equal((await t.post('revoke', {}, auth)).status, 200);
    assert.equal((await t.post('snapshot', {}, auth)).status, 401);
    assert.equal(Number((await t.db.prepare('SELECT COUNT(*) AS c FROM majal_widget_keys').get<{ c: number | string }>())!.c), 0);
  } finally { await t.close(); }
});

test('a key enrolled again elsewhere is not refused from the remembered record', async () => {
  const t = await setup();
  try {
    const { key, auth } = await t.enroll();
    assert.equal((await t.post('snapshot', {}, auth)).status, 200);
    // Another instance: a new session takes over the same row, and the old session ends.
    const row = await t.db.prepare('SELECT scope FROM majal_widget_keys').get<{ scope: string }>();
    const scope = JSON.parse(row!.scope);
    await t.db.prepare('UPDATE sessions SET token_hash = ? WHERE token_hash = ?').run('moved', scope.session);
    await t.db.prepare('UPDATE majal_widget_keys SET scope = ?').run(JSON.stringify({ ...scope, session: 'moved' }));
    assert.equal((await t.post('snapshot', {}, { authorization: `Bearer ${key}` })).status, 200);
  } finally { await t.close(); }
});

test('refused calls are limited per address before any lookup, and a remembered key is not', async () => {
  const t = await setup();
  try {
    const { auth } = await t.enroll();
    assert.equal((await t.post('snapshot', {}, auth)).status, 200);
    for (let i = 0; i < 30; i++) assert.equal((await t.post('snapshot', {}, { authorization: `Bearer ${randomBytes(32).toString('hex')}` })).status, 401);
    assert.equal((await t.post('snapshot', {}, { authorization: `Bearer ${randomBytes(32).toString('hex')}` })).status, 429);
    assert.equal((await t.post('snapshot', {}, auth)).status, 200);
  } finally { await t.close(); }
});

test('a write concerns only its own people', async () => {
  const t = await setup();
  try {
    const stranger = (await createUser(t.db, { name: 'غريبة', email: 'other@w.test', password, role: 'CONSUMER' })).id;
    const now = iso(t.clock.now);
    await t.db.prepare("UPDATE orders SET updated_at = ? WHERE id = 'o1'").run(now);
    const owners = await affectedOwners(t.db, iso(t.clock.now - 1000), now);
    assert.ok(owners.has(t.buyer));
    assert.ok(!owners.has(stranger));
  } finally { await t.close(); }
});

test('an Android widget is told by FCM, without content, and a dead token is dropped', async () => {
  const t = await setup();
  try {
    const sent: string[] = [];
    let dead = false;
    const fcm = { configured: () => true, send: async (token: string) => { sent.push(token); return dead ? { sent: false, dead: true } : { sent: true }; } };
    const widgets = createWidgets({ db: t.db, sender: { configured: () => false, sendWidgetRefresh: async () => ({ ok: false, gone: false, skipped: true, status: 0 }) }, fcm, now: () => t.clock.now, env: {}, gapMs: 0 });
    const { key } = await t.enroll();
    const token = 'f'.repeat(120);
    assert.equal((await widgets.snapshot(key, { fcm: token })).status, 200);
    const row = () => t.db.prepare('SELECT fcm FROM majal_widget_keys').get<{ fcm: string | null }>();
    assert.equal((await row())?.fcm, token);
    const touch = async (units: number) => {
      t.clock.now += 20 * 60_000;
      await t.db.prepare("UPDATE orders SET status = ?, updated_at = ?, fulfilled_at = ? WHERE id = 'o1'").run(units ? 'PAID' : 'FULFILLED', iso(t.clock.now), iso(t.clock.now));
      await widgets.changed();
    };
    await touch(0);
    assert.deepEqual(sent, [token]);
    await widgets.snapshot(key, {});
    dead = true;
    await touch(1);
    assert.equal((await row())?.fcm, null);
  } finally { await t.close(); }
});

test('the FCM refresh carries no content and treats a refused token as dead', async () => {
  let body = '';
  let status = 200;
  const sender = createMajalWidgetFcmSender({ projectId: () => 'p', accessToken: async () => 't', fetcher: (async (_u: unknown, init: RequestInit) => { body = String(init.body); return new Response('{}', { status }); }) as typeof fetch });
  assert.deepEqual(await sender.send('x'), { sent: true });
  assert.deepEqual(JSON.parse(body).message.data, { glance: '1' });
  status = 404;
  assert.equal((await sender.send('x')).dead, true);
});
