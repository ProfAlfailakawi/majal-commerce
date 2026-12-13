import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AddressInfo } from 'node:net';
import express from 'express';
import { createAuthRouter, createUser } from './auth';
import type { ApnsResult, LiveActivityPush } from './apns-push';
import { createLiveActivityRouter, dispatchLiveActivities, type LiveSender } from './live-activity';
import { hashedLiveKey } from './live-activity-fcm';
import {
  decidePush, FINAL_LINGER_S, launchReading, liveAps, readFulfil, readLaunch, relevance, stateHash, toSwiftDate, type LiveContentState
} from './live-activity-state';
import { createWakeBooker, liveWakeAuth, spacedRunner, triggerClaimsAllowed, wakeTask } from './live-activity-wake';
import { openTestDatabase } from './test-db';

const config = {
  production: false, sessionSecret: 'test-session-secret-that-is-long-enough-123456',
  encryptionKey: 'test-encryption-key-that-is-long-enough-12345', sessionHours: 8, cookieName: 'majal_session', csrfCookieName: 'majal_csrf'
};
const password = `${randomBytes(12).toString('base64url')}-Aa1!`;
const HEX = (n: number, c = 'a') => c.repeat(n);
const TOKEN = HEX(100), TOKEN2 = HEX(100, 'b'), START = HEX(120, 'c');
const NOW = Date.parse('2026-12-11T12:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

/** A sender that records and never reaches Apple. */
function fakeSender(result: (token: string, push: LiveActivityPush) => ApnsResult = () => ({ ok: true, gone: false, status: 200 })) {
  const sent: Array<{ token: string; push: LiveActivityPush }> = [];
  const sender: LiveSender = { configured: () => true, sendLiveActivity: async (token, push) => { sent.push({ token, push }); return result(token, push); } };
  return { sender, sent };
}

type TestDb = Awaited<ReturnType<typeof openTestDatabase>>;
async function seed(db: TestDb, opts: { cap?: number | null; startsAt?: string | null; status?: string } = {}) {
  const now = iso(NOW);
  const creator = await createUser(db, { name: 'مبدعة', email: 'creator@live.test', phone: '+96550000020', password, role: 'CREATOR' });
  await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,created_at,updated_at) VALUES('cr_l',?,'أم عبدالله','b',?,?)").run(creator.id, now, now);
  await db.prepare("INSERT INTO organizations(id,commercial_name,organization_type,verification_status,created_at,updated_at) VALUES('org_l','مطبخ','HOST','VERIFIED',?,?)").run(now, now);
  await db.prepare("INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,created_at,updated_at) VALUES('prod_l','cr_l','مجبوس الدياي','MEAL','d','LIVE_DROP',500,10000,?,?)").run(now, now);
  await db.prepare("INSERT INTO collaborations(id,product_id,creator_id,organization_id,stage,created_at,updated_at) VALUES('col_l','prod_l','cr_l','org_l','LIVE_TRIAL',?,?)").run(now, now);
  await db.prepare("INSERT INTO launches(id,collaboration_id,product_id,organization_id,status,quantity_cap,starts_at,created_at,updated_at) VALUES('lch_l','col_l','prod_l','org_l',?,?,?,?,?)")
    .run(opts.status ?? 'LIVE', opts.cap === undefined ? 10 : opts.cap, opts.startsAt === undefined ? iso(NOW + 3_600_000) : opts.startsAt, now, now);
  const mk = async (email: string, role: 'CONSUMER' | 'HOST_OWNER' | 'ADMIN', host?: string) =>
    (await createUser(db, { name: 'شخص ' + email[0], email, phone: undefined, password, role, hostBusinessId: host })).id;
  const staff = await mk('staff@live.test', 'HOST_OWNER', 'org_l');
  await db.prepare("INSERT INTO organization_memberships(organization_id,user_id,role,status,created_at) VALUES('org_l',?,'HOST_OWNER','ACTIVE',?)").run(staff, now);
  return {
    follower: await mk('follower@live.test', 'CONSUMER'), waiter: await mk('waiter@live.test', 'CONSUMER'), stranger: await mk('stranger@live.test', 'CONSUMER'),
    staff, admin: await mk('admin@live.test', 'ADMIN')
  };
}
const order = (db: TestDb, id: string, buyer: string, units: number, status: string, at = NOW) =>
  db.prepare('INSERT INTO orders(id,launch_id,consumer_user_id,units,unit_price_fils,total_fils,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, 'lch_l', buyer, units, 10000, units * 10000, status, iso(at), iso(at));
const follow = (db: TestDb, user: string) => db.prepare("INSERT INTO creator_follows(user_id,creator_id,alerts_opt_in,created_at) VALUES(?,'cr_l',1,?)").run(user, iso(NOW));
const addToken = (db: TestDb, activityId: string, token: string, user: string, key: string, org: string | null = null, at = NOW) =>
  db.prepare('INSERT INTO live_activity_tokens(activity_id,token,user_id,card_key,org_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(activityId, token, user, key, org, iso(at), iso(at));
const rowOf = (db: TestDb, activityId: string) => db.prepare('SELECT * FROM live_activity_tokens WHERE activity_id = ?').get<{ token: string; last_hash: string | null; last_phase: string | null; last_push_at: string | null }>(activityId);

// ------------------------------------------------------------------------------------------------ the content

test('a launch reads as soon, then live with its stock, then sold out; never a name, amount or contact', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db);
    const soon = await readLaunch(db, 'lch_l', NOW);
    assert.ok(!soon.over && soon.state.phase === 'soon' && soon.state.opensAt === toSwiftDate(NOW + 3_600_000) && soon.state.cap === 10 && soon.state.sold === 0);
    assert.equal(!soon.over && soon.final, undefined, 'a countdown is not an ending');

    await db.prepare("UPDATE launches SET starts_at = ? WHERE id = 'lch_l'").run(iso(NOW - 60_000));
    await order(db, 'o1', u.stranger, 3, 'PAID'); await order(db, 'o2', u.stranger, 2, 'PENDING_PAYMENT'); await order(db, 'o3', u.stranger, 1, 'CANCELLED');
    const live = await readLaunch(db, 'lch_l', NOW);
    assert.ok(!live.over && live.state.phase === 'live' && live.state.sold === 3, 'only paid units count, like the market screen');

    await order(db, 'o4', u.stranger, 7, 'FULFILLED');
    const out = await readLaunch(db, 'lch_l', NOW);
    assert.ok(!out.over && out.state.phase === 'soldout' && out.state.sold === 10 && out.final?.phase === 'soldout');

    const text = JSON.stringify([soon, live, out]);
    for (const secret of ['follower', 'creator@', '+9655', 'fils', 'total', 'phone', 'email', 'عبدالله']) assert.ok(!text.includes(secret), `leaks ${secret}`);
    assert.deepEqual(Object.keys(!live.over ? live.state : {}).sort(), ['alerts', 'cap', 'count', 'kind', 'phase', 'sold', 'title']);
  } finally { await db.close(); }
});

test('an uncapped launch is an event for six hours; a paused or missing launch is over', async () => {
  const db = await openTestDatabase();
  try {
    await seed(db, { cap: null, startsAt: iso(NOW - 3_600_000) });
    const fresh = await readLaunch(db, 'lch_l', NOW);
    assert.ok(!fresh.over && fresh.state.phase === 'live' && fresh.state.cap === 0 && fresh.state.sold === 0);
    assert.equal((await readLaunch(db, 'lch_l', NOW + 7 * 3_600_000)).over, true);
    await db.prepare("UPDATE launches SET status = 'PAUSED' WHERE id = 'lch_l'").run();
    assert.equal((await readLaunch(db, 'lch_l', NOW)).over, true);
    assert.equal((await readLaunch(db, 'nope', NOW)).over, true);
  } finally { await db.close(); }
});

test('the staff card counts paid orders, the age of the oldest, and capacity alerts; empty is a final card', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW - 60_000) });
    const empty = await readFulfil(db, 'org_l', NOW);
    assert.ok(!empty.over && empty.state.phase === 'clear' && empty.final?.phase === 'clear');
    await order(db, 'p1', u.stranger, 1, 'PAID', NOW - 90 * 60_000); await order(db, 'p2', u.stranger, 1, 'PAID', NOW - 10 * 60_000);
    await order(db, 'p3', u.stranger, 1, 'PENDING_PAYMENT', NOW - 200 * 60_000); await order(db, 'p4', u.stranger, 1, 'FULFILLED', NOW - 300 * 60_000);
    await db.prepare("INSERT INTO launch_branch_stock(launch_id,branch_id,capacity_units,reserved_units,alert_threshold_pct,manual_cutoff,updated_at) VALUES('lch_l','b1',10,9,80,0,?)").run(iso(NOW));
    await db.prepare("INSERT INTO launch_branch_stock(launch_id,branch_id,capacity_units,reserved_units,alert_threshold_pct,manual_cutoff,updated_at) VALUES('lch_l','b2',10,1,80,0,?)").run(iso(NOW));
    const q = await readFulfil(db, 'org_l', NOW);
    assert.ok(!q.over && q.state.phase === 'queue' && q.state.count === 2 && q.state.alerts === 1 && q.state.since === toSwiftDate(NOW - 90 * 60_000) && !q.final);
    assert.ok(!('title' in q.state) || q.state.title === '', 'no launch name or customer on the staff card');
    const other = await readFulfil(db, 'org_other', NOW);
    assert.ok(!other.over && other.state.count === 0, 'another organisation never sees these orders');
  } finally { await db.close(); }
});

test('what to push: changes at once, repeats while alive, a countdown is not repeated, an ending ends', () => {
  const live = launchReading({ id: 'l', status: 'LIVE', quantity_cap: 10, starts_at: iso(NOW - 1000), public_name: 'x', sold: 3 }, NOW);
  const soon = launchReading({ id: 'l', status: 'LIVE', quantity_cap: 10, starts_at: iso(NOW + 3_600_000), public_name: 'x', sold: 0 }, NOW);
  const gone = launchReading(undefined, NOW);
  assert.ok(!live.over && !soon.over);
  const h = (r: typeof live) => (r.over ? null : stateHash(r.state));
  // first push after registering: the phase is new, so priority 10, no alert
  assert.deepEqual(decidePush({}, live, h(live), NOW), { event: 'update', priority: 10, heartbeat: false, alert: false });
  // soon -> live: the opening, the one moment with an alert
  assert.deepEqual(decidePush({ lastHash: h(soon), lastPhase: 'soon', lastPushAt: iso(NOW - 60_000) }, live, h(live), NOW), { event: 'update', priority: 10, heartbeat: false, alert: true });
  // a count moving inside the same phase: priority 5
  const fewer = launchReading({ id: 'l', status: 'LIVE', quantity_cap: 10, starts_at: iso(NOW - 1000), public_name: 'x', sold: 4 }, NOW);
  assert.equal(decidePush({ lastHash: h(live), lastPhase: 'live', lastPushAt: iso(NOW - 5_000) }, fewer, h(fewer), NOW)?.priority, 5);
  // unchanged and recent: nothing; unchanged and 13 minutes old: a priority-5 repeat that keeps the stale date moving
  assert.equal(decidePush({ lastHash: h(live), lastPhase: 'live', lastPushAt: iso(NOW - 5 * 60_000), createdAt: iso(NOW - 3_600_000) }, live, h(live), NOW), null);
  assert.deepEqual(decidePush({ lastHash: h(live), lastPhase: 'live', lastPushAt: iso(NOW - 13 * 60_000), createdAt: iso(NOW - 3_600_000) }, live, h(live), NOW), { event: 'update', priority: 5, heartbeat: true, alert: false });
  // past eight hours the system has ended the card: no more repeats
  assert.equal(decidePush({ lastHash: h(live), lastPhase: 'live', lastPushAt: iso(NOW - 13 * 60_000), createdAt: iso(NOW - 9 * 3_600_000) }, live, h(live), NOW), null);
  // a countdown is never repeated
  assert.equal(decidePush({ lastHash: h(soon), lastPhase: 'soon', lastPushAt: iso(NOW - 60 * 60_000) }, soon, h(soon), NOW), null);
  // over: end it
  assert.equal(decidePush({ lastHash: 'x', lastPhase: 'live' }, gone, null, NOW)?.event, 'end');
});

test('the push body: stale date, relevance, end linger, start attributes; no content leaks', () => {
  const state: LiveContentState = { kind: 'launch', phase: 'live', title: 'مجبوس', sold: 3, cap: 10, count: 0, alerts: 0 };
  const update = liveAps('update', state, { now: NOW });
  assert.equal(update.event, 'update'); assert.equal(update.timestamp, Math.floor(NOW / 1000));
  assert.equal(update['stale-date'], Math.floor(NOW / 1000) + 30 * 60);
  assert.equal(update['relevance-score'], 90);
  assert.ok(!('alert' in update));
  const soon: LiveContentState = { ...state, phase: 'soon', sold: 0, opensAt: toSwiftDate(NOW + 600_000) };
  assert.equal(liveAps('update', soon, { now: NOW })['stale-date'], Math.floor((NOW + 600_000) / 1000), 'a countdown goes stale at the opening, in Unix seconds');
  const end = liveAps('end', { ...state, phase: 'soldout', sold: 10 }, { now: NOW, lingerSeconds: FINAL_LINGER_S });
  assert.equal(end['dismissal-date'], Math.floor(NOW / 1000) + 480); assert.ok(!('stale-date' in end));
  const start = liveAps('start', soon, { now: NOW, alert: { title: 't', body: 'b' }, identity: { key: 'launch:lch_l', kind: 'launch', ticket: 'T'.repeat(30) } });
  assert.equal(start['attributes-type'], 'MajalLiveAttributes');
  assert.deepEqual(start.attributes, { identity: { key: 'launch:lch_l', kind: 'launch', ticket: 'T'.repeat(30) } });
  assert.equal(start['input-push-token'], 1);
  assert.deepEqual(start.alert, { title: 't', body: 'b' });
});

test('the contract with the Swift app: the same JSON decodes there and its relevance table is the same', () => {
  const contract = JSON.parse(readFileSync(new URL('../apple/NativeTests/Tests/NativeCoreTests/majal-live-contract.json', import.meta.url), 'utf8')) as {
    cases: Array<{ name: string; state: LiveContentState; relevance: number }>;
    start: { attributes: unknown; opensAtUnix: number };
    delivered: { state: LiveContentState; relevance: number };
  };
  const built: LiveContentState[] = [
    { kind: 'launch', phase: 'soon', title: 'مجبوس الدياي', opensAt: toSwiftDate(Date.UTC(2026, 11, 11, 15, 0, 0)), sold: 0, cap: 40, count: 0, alerts: 0 },
    { kind: 'launch', phase: 'live', title: 'مجبوس الدياي', sold: 12, cap: 40, count: 0, alerts: 0 },
    { kind: 'launch', phase: 'soldout', title: 'مجبوس الدياي', sold: 40, cap: 40, count: 0, alerts: 0 },
    { kind: 'fulfil', phase: 'queue', title: '', sold: 0, cap: 0, count: 4, alerts: 1, since: toSwiftDate(Date.UTC(2026, 11, 11, 14, 30, 0)) },
    { kind: 'fulfil', phase: 'clear', title: '', sold: 0, cap: 0, count: 0, alerts: 0 }
  ];
  assert.equal(contract.cases.length, built.length);
  built.forEach((state, i) => {
    assert.deepEqual(contract.cases[i].state, JSON.parse(JSON.stringify(state)), contract.cases[i].name);
    assert.equal(contract.cases[i].relevance, relevance(state), contract.cases[i].name);
  });
  // Phase 10: the delivered ending carries the optional finalAt (a real time); the five cases above stay exactly as they were.
  const delivered: LiveContentState = { kind: 'order', phase: 'delivered', title: '', sold: 0, cap: 0, count: 0, alerts: 0, finalAt: toSwiftDate(Date.UTC(2026, 11, 11, 14, 30, 0)) };
  assert.deepEqual(contract.delivered.state, JSON.parse(JSON.stringify(delivered)));
  assert.equal(contract.delivered.relevance, relevance(delivered));
  assert.equal(contract.start.opensAtUnix, Date.UTC(2026, 11, 11, 15, 0, 0) / 1000);
  assert.deepEqual(liveAps('start', built[0], { now: NOW, identity: { key: 'launch:lch_l', kind: 'launch', ticket: 'TICKET-TICKET-TICKET-TICKET-1' } }).attributes, contract.start.attributes);
});

// ------------------------------------------------------------------------------------------------ the dispatch

test('dispatch: updates a follower\'s card once per change, then only repeats; alert is silent when the app\'s own alert already sounds', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW + 600_000) });
    await addToken(db, 'act-follow-0001', TOKEN, u.follower, 'launch:lch_l');
    const { sender, sent } = fakeSender();
    const run = (at: number) => dispatchLiveActivities({ db, sender, now: () => at });

    let r = await run(NOW);
    assert.equal(r.updated, 1); assert.equal(sent.length, 1);
    assert.equal(sent[0].token, TOKEN); assert.equal(sent[0].push.priority, 10);
    assert.equal(r.nextWakeAt, NOW + 600_000, 'woken again at the opening');
    assert.equal((await run(NOW + 1000)).updated, 0, 'unchanged: nothing sent, a countdown is never repeated');

    // the sale opens: one update with the alert; no sound when the person has the app's own alerts (they get one already)
    await db.prepare("INSERT INTO apns_device_tokens(token,user_id,created_at,updated_at) VALUES(?,?,?,?)").run(HEX(64, 'd'), u.follower, iso(NOW), iso(NOW));
    r = await run(NOW + 610_000);
    assert.equal(r.updated, 1);
    const open = sent.at(-1)!.push;
    assert.equal(open.priority, 10);
    assert.deepEqual(open.aps.alert, { title: 'فُتح البيع', body: 'إطلاق تتابعه صار متاحًا الآن.' });
    assert.equal(r.nextWakeAt, NOW + 610_000 + 3 * 60_000, 'a live counted card is looked at every few minutes');

    // someone buys: a priority-5 update; then 13 minutes of nothing new: a priority-5 repeat
    await order(db, 'o1', u.stranger, 2, 'PAID', NOW + 620_000);
    r = await run(NOW + 630_000);
    assert.equal(sent.at(-1)!.push.priority, 5); assert.equal((sent.at(-1)!.push.aps['content-state'] as LiveContentState).sold, 2);
    assert.equal((await run(NOW + 640_000)).updated, 0);
    assert.equal((await run(NOW + 630_000 + 13 * 60_000)).updated, 1, 'the repeat keeps the stale date moving');
    assert.equal(sent.at(-1)!.push.priority, 5);
  } finally { await db.close(); }
});

test('Android FCM dispatch: starts, updates and ends one data-only card with opaque keys and monotonic revision', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW + 600_000) });
    await follow(db, u.follower);
    const token = `fcm_${HEX(100, 'e')}`, deviceId = 'device-android-01', registrationId = HEX(32, 'f'), keyHash = HEX(64, 'a');
    await db.prepare(`INSERT INTO majal_live_android_tokens(token,user_id,device_id,registration_id,device_key_hash,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?)`).run(token, u.follower, deviceId, registrationId, keyHash, iso(NOW), iso(NOW));
    const sends: Array<{ token: string; data: Record<string, string>; priority: boolean }> = [];
    const androidSender = { configured: () => true, send: async (fcmToken: string, data: Record<string, string>, highPriority = true) => { sends.push({ token: fcmToken, data, priority: highPriority }); return { ok: true }; } };
    const sender = { configured: () => false, sendLiveActivity: async () => ({ ok: false, gone: false, status: 0 }) } as LiveSender;
    const run = (at: number) => dispatchLiveActivities({ db, sender, androidSender, now: () => at });
    const first = await run(NOW);
    assert.equal(first.started, 1);
    assert.equal(sends[0].data.liveAction, 'start');
    assert.equal(sends[0].data.liveKind, 'launch');
    assert.equal(sends[0].data.liveKey, hashedLiveKey('launch:lch_l'));
    assert.equal(sends[0].data.liveDeviceKeyHash, keyHash);
    assert.equal(JSON.stringify(sends[0].data).includes('مجبوس'), false);
    assert.equal(sends[0].data.liveExpiresAt, String(NOW + 600_000));
    assert.equal(sends[0].priority, true);

    await db.prepare("UPDATE launches SET starts_at = ? WHERE id = 'lch_l'").run(iso(NOW - 60_000));
    const opened = await run(NOW + 610_000);
    assert.equal(opened.updated, 1);
    assert.equal(sends.at(-1)?.data.liveAction, 'update');
    assert.equal(sends.at(-1)?.data.liveRevision, '2');
    await db.prepare("UPDATE launches SET status = 'PAUSED' WHERE id = 'lch_l'").run();
    const ended = await run(NOW + 620_000);
    assert.equal(ended.ended, 1);
    assert.equal(sends.at(-1)?.data.liveAction, 'end');
    assert.equal(sends.at(-1)?.data.liveRevision, '3');
    assert.equal((await db.prepare('SELECT 1 AS x FROM majal_live_android_tokens WHERE token = ?').get(token)), undefined);
  } finally { await db.close(); }
});

test('dispatch: a sale that sells out ends the card with a linger, once, and drops the token', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW - 60_000), cap: 5 });
    await addToken(db, 'act-follow-0001', TOKEN, u.follower, 'launch:lch_l');
    const { sender, sent } = fakeSender();
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    await order(db, 'o1', u.stranger, 5, 'PAID', NOW);
    const r = await dispatchLiveActivities({ db, sender, now: () => NOW + 60_000 });
    assert.equal(r.ended, 1);
    const end = sent.at(-1)!.push;
    assert.equal(end.aps.event, 'end'); assert.equal(end.aps['dismissal-date'], Math.floor((NOW + 60_000) / 1000) + FINAL_LINGER_S);
    assert.equal((end.aps['content-state'] as LiveContentState).phase, 'soldout');
    assert.equal(await rowOf(db, 'act-follow-0001'), undefined);
    const count = sent.length;
    await dispatchLiveActivities({ db, sender, now: () => NOW + 120_000 });
    assert.equal(sent.length, count, 'an ended card is never ended again');
  } finally { await db.close(); }
});

test('dispatch: tokens of anyone who may no longer hold the card are ended, and nobody\'s card leaks to another', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW - 60_000) });
    await order(db, 'p1', u.stranger, 1, 'PAID', NOW - 60_000);
    await addToken(db, 'act-suspended-1', TOKEN, u.follower, 'launch:lch_l');
    await addToken(db, 'act-admin-00001', TOKEN2, u.admin, 'launch:lch_l');
    await addToken(db, 'act-staff-00001', HEX(100, 'e'), u.staff, 'fulfil', 'org_l');
    await addToken(db, 'act-wrongorg-01', HEX(100, 'f'), u.staff, 'fulfil', 'org_other');
    await addToken(db, 'act-consumer-fu1', HEX(100, '1'), u.stranger, 'fulfil', 'org_l');
    await db.prepare("UPDATE users SET status = 'SUSPENDED' WHERE id = ?").run(u.follower);
    const { sender, sent } = fakeSender();
    const r = await dispatchLiveActivities({ db, sender, now: () => NOW });
    const by = (token: string) => sent.find(s => s.token === token)!;
    assert.equal(by(TOKEN).push.aps.event, 'end', 'suspended: ended');
    assert.equal(by(TOKEN2).push.aps.event, 'end', 'administrators have no card');
    assert.equal(by(HEX(100, 'f')).push.aps.event, 'end', 'a staff member of another organisation');
    assert.equal(by(HEX(100, '1')).push.aps.event, 'end', 'a consumer cannot hold the staff card');
    const staff = by(HEX(100, 'e')).push.aps;
    assert.equal(staff.event, 'update'); assert.equal((staff['content-state'] as LiveContentState).count, 1);
    assert.equal(r.ended, 4);
    assert.equal(await rowOf(db, 'act-suspended-1'), undefined);
  } finally { await db.close(); }
});

test('dispatch: a staff member whose membership ended no longer holds the staff card', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW - 60_000) });
    await order(db, 'p1', u.stranger, 1, 'PAID', NOW - 60_000);
    await addToken(db, 'act-staff-00001', TOKEN, u.staff, 'fulfil', 'org_l');
    const { sender, sent } = fakeSender();
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(sent.at(-1)!.push.aps.event, 'update');
    await db.prepare("UPDATE organization_memberships SET status = 'SUSPENDED' WHERE user_id = ?").run(u.staff);
    await dispatchLiveActivities({ db, sender, now: () => NOW + 60_000 });
    assert.equal(sent.at(-1)!.push.aps.event, 'end', 'the queue of a place they left is no longer theirs');
    assert.equal(await rowOf(db, 'act-staff-00001'), undefined);
  } finally { await db.close(); }
});

test('dispatch: a send that fails for now gives the claim back; a dead token is dropped', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW - 60_000) });
    await addToken(db, 'act-follow-0001', TOKEN, u.follower, 'launch:lch_l');
    await addToken(db, 'act-follow-0002', TOKEN2, u.waiter, 'launch:lch_l');
    let calls = 0;
    const { sender } = fakeSender(token => {
      calls++;
      return token === TOKEN ? { ok: false, gone: false, status: 503 } : { ok: false, gone: true, status: 410, error: 'Unregistered' };
    });
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(calls, 2);
    assert.equal((await rowOf(db, 'act-follow-0001'))?.last_hash, null, 'the next run tries again');
    assert.equal(await rowOf(db, 'act-follow-0002'), undefined, 'a dead token is gone');
    const ok = fakeSender();
    await dispatchLiveActivities({ db, sender: ok.sender, now: () => NOW + 1000 });
    assert.equal(ok.sent.length, 1);
  } finally { await db.close(); }
});

test('dispatch: two runs at once send each change once (the claim)', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW - 60_000) });
    await addToken(db, 'act-follow-0001', TOKEN, u.follower, 'launch:lch_l');
    const { sender, sent } = fakeSender();
    await Promise.all([dispatchLiveActivities({ db, sender, now: () => NOW }), dispatchLiveActivities({ db, sender, now: () => NOW })]);
    assert.equal(sent.length, 1);
  } finally { await db.close(); }
});

test('dispatch: not configured, nothing is sent and nothing changes', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW - 60_000) });
    await addToken(db, 'act-follow-0001', TOKEN, u.follower, 'launch:lch_l');
    const sent: unknown[] = [];
    const r = await dispatchLiveActivities({ db, sender: { configured: () => false, sendLiveActivity: async (t, p) => { sent.push([t, p]); return { ok: true, gone: false, status: 200 }; } }, now: () => NOW });
    assert.deepEqual([sent.length, r.updated], [0, 0]);
    assert.equal((await rowOf(db, 'act-follow-0001'))?.last_hash, null);
  } finally { await db.close(); }
});

test('remote start: an hour ahead, to followers and the waitlist with the push-to-start token, once per device, never to staff or admins', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW + 50 * 60_000) });
    await follow(db, u.follower);
    await db.prepare("INSERT INTO drop_waitlist(id,launch_id,user_id,phone,whatsapp_opt_in,status,created_at,updated_at) VALUES('wl1','lch_l',?,'+96550000021',1,'WAITING',?,?)").run(u.waiter, iso(NOW), iso(NOW));
    const reg = (token: string, user: string, device: string) =>
      db.prepare('INSERT INTO live_activity_start_tokens(token,user_id,device_id,created_at,updated_at) VALUES(?,?,?,?,?)').run(token, user, device, iso(NOW), iso(NOW));
    await reg(START, u.follower, 'device-follower'); await reg(HEX(120, '2'), u.waiter, 'device-waiter');
    await reg(HEX(120, '3'), u.stranger, 'device-stranger'); await reg(HEX(120, '4'), u.staff, 'device-staff'); await reg(HEX(120, '5'), u.admin, 'device-admin');
    const { sender, sent } = fakeSender();
    let n = 0;
    const deps = { db, sender, now: () => NOW, mintTicket: () => `ticket-${String(++n).padStart(2, '0')}-`.padEnd(32, 'x') };
    const r = await dispatchLiveActivities(deps);
    assert.equal(r.started, 2);
    assert.deepEqual(sent.map(s => s.token).sort(), [START, HEX(120, '2')].sort());
    const start = sent.find(s => s.token === START)!.push.aps;
    assert.equal(start.event, 'start'); assert.equal(start['attributes-type'], 'MajalLiveAttributes');
    assert.deepEqual((start.attributes as { identity: { key: string; kind: string } }).identity.key, 'launch:lch_l');
    assert.match((start.attributes as { identity: { ticket: string } }).identity.ticket, /^ticket-0[12]-x+$/);
    assert.ok((start.alert as { title: string }).title.length > 0 && !('sound' in (start.alert as object)), 'a start needs an alert but not a sound');
    assert.equal(JSON.stringify(start).includes('+96550000021'), false);
    assert.equal((await dispatchLiveActivities(deps)).started, 0, 'once per device and launch');
    assert.equal(sent.length, 2);
  } finally { await db.close(); }
});

test('remote start: a failed start frees its claim; a person who already has the card is not sent another', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW + 50 * 60_000) });
    await follow(db, u.follower); await follow(db, u.waiter);
    for (const [t, user, d] of [[START, u.follower, 'device-follower'], [HEX(120, '2'), u.waiter, 'device-waiter']] as const)
      await db.prepare('INSERT INTO live_activity_start_tokens(token,user_id,device_id,created_at,updated_at) VALUES(?,?,?,?,?)').run(t, user, d, iso(NOW), iso(NOW));
    await addToken(db, 'act-already-0001', TOKEN, u.waiter, 'launch:lch_l');
    const failing = fakeSender(() => ({ ok: false, gone: false, status: 503 }));
    assert.equal((await dispatchLiveActivities({ db, sender: failing.sender, now: () => NOW })).started, 0);
    assert.equal(failing.sent.filter(s => s.push.aps.event === 'start').length, 1, 'the person who already has it is skipped');
    const ok = fakeSender();
    assert.equal((await dispatchLiveActivities({ db, sender: ok.sender, now: () => NOW + 1000 })).started, 1, 'the claim was given back');
  } finally { await db.close(); }
});

// ------------------------------------------------------------------------------------------------ routes

async function harness(wake: () => Promise<void> = async () => undefined, scheduleWake?: (at: number) => Promise<boolean>) {
  const db = await openTestDatabase();
  const wakeCalls = { n: 0 };
  const app = express();
  app.use(express.json());
  const pass = (_q: express.Request, _s: express.Response, next: express.NextFunction) => next();
  app.use('/api/v1/auth', createAuthRouter(db, config));
  app.use('/api/v1/live-activity', createLiveActivityRouter(db, config, {
    limits: { register: pass, unregister: pass, state: pass },
    wakeAuth: liveWakeAuth({ serviceAccount: () => 'trigger@p.iam.gserviceaccount.com', audienceHosts: () => 'majal.example', verify: async t => t === 'good' ? { iss: 'https://accounts.google.com', email: 'trigger@p.iam.gserviceaccount.com', email_verified: true, aud: 'https://majal.example/api/v1/live-activity/wake', exp: Math.floor(Date.now() / 1000) + 600 } : (() => { throw new Error('bad'); })() }),
    wake: async () => { wakeCalls.n++; await wake(); },
    scheduleWake,
    now: () => NOW
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const login = async (email: string) => {
    const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const b = await r.json() as { csrfToken: string };
    return { cookie: r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '), csrf: b.csrfToken };
  };
  const post = (path: string, body: unknown, s?: { cookie: string; csrf: string }, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(s ? { cookie: s.cookie, 'x-csrf-token': s.csrf } : {}), ...headers }, body: JSON.stringify(body) });
  return { db, base, login, post, wakeCalls, close: async () => { await new Promise<void>(r => server.close(() => r())); await db.close(); } };
}

test('register: the signed-in person registers their own card; wrong kinds, wrong people and junk are refused', async () => {
  const h = await harness();
  try {
    const u = await seed(h.db, { startsAt: iso(NOW - 60_000) });
    const follower = await h.login('follower@live.test'), staff = await h.login('staff@live.test'), admin = await h.login('admin@live.test'), other = await h.login('stranger@live.test');
    const body = { activityId: 'act-0000-0001', token: TOKEN, key: 'launch:lch_l' };
    assert.equal((await h.post('/live-activity/register', body)).status, 401, 'no session');
    assert.equal((await h.post('/live-activity/register', body, { cookie: follower.cookie, csrf: 'wrong' })).status, 403, 'no CSRF');
    assert.equal((await h.post('/live-activity/register', body, follower)).status, 200);
    assert.equal((await rowOf(h.db, 'act-0000-0001'))?.token, TOKEN);
    assert.equal(h.wakeCalls.n, 1, 'a card appearing asks for a run, after answering');

    assert.equal((await h.post('/live-activity/register', { ...body, token: TOKEN2 }, follower)).status, 200);
    assert.equal((await rowOf(h.db, 'act-0000-0001'))?.token, TOKEN2, 'a new token for the same card replaces the old one');
    assert.equal((await h.post('/live-activity/register', body, other)).status, 403, 'another person cannot take over this card id');
    assert.equal((await h.post('/live-activity/register', { ...body, activityId: 'act-0000-0002', key: 'fulfil' }, follower)).status, 403, 'a consumer has no staff card');
    assert.equal((await h.post('/live-activity/register', { activityId: 'act-0000-0003', token: TOKEN, key: 'fulfil' }, staff)).status, 200);
    assert.equal((await rowOf(h.db, 'act-0000-0003')) !== undefined, true);
    assert.equal((await h.db.prepare("SELECT org_id FROM live_activity_tokens WHERE activity_id = 'act-0000-0003'").get<{ org_id: string }>())?.org_id, 'org_l');
    assert.equal((await h.post('/live-activity/register', { ...body, activityId: 'act-0000-0004' }, staff)).status, 403, 'staff have no launch card');
    assert.equal((await h.post('/live-activity/register', { ...body, activityId: 'act-0000-0005' }, admin)).status, 403, 'administrators have none');
    assert.equal((await h.post('/live-activity/register', { ...body, activityId: 'act-0000-0006', key: 'launch:missing' }, follower)).status, 404);
    for (const bad of [{ ...body, token: 'nothex' }, { ...body, activityId: 'x' }, { ...body, key: 'order:1' }, { ...body, key: 42 }])
      assert.equal((await h.post('/live-activity/register', bad, follower)).status, 400);
    void u;
  } finally { await h.close(); }
});

test('register: the cap per person holds', async () => {
  const h = await harness();
  try {
    await seed(h.db, { startsAt: iso(NOW - 60_000) });
    const follower = await h.login('follower@live.test');
    for (let i = 0; i < 6; i++) assert.equal((await h.post('/live-activity/register', { activityId: `act-cap-000${i}`, token: HEX(100, 'a'), key: 'launch:lch_l' }, follower)).status, 200);
    assert.equal((await h.post('/live-activity/register', { activityId: 'act-cap-0009', token: HEX(100, 'a'), key: 'launch:lch_l' }, follower)).status, 409);
  } finally { await h.close(); }
});

test('Android FCM registration is session+CSRF bound and a revoked generation cannot return', async () => {
  const h = await harness();
  try {
    const u = await seed(h.db);
    const follower = await h.login('follower@live.test');
    const body = { fcmToken: `fcm_${HEX(100, '9')}`, deviceId: 'device-android-01', registrationId: HEX(32, 'e'), deviceKey: '' };
    assert.equal((await h.post('/live-activity/android-token', body)).status, 401);
    assert.equal((await h.post('/live-activity/android-token', body, { cookie: follower.cookie, csrf: 'wrong' })).status, 403);
    const response = await h.post('/live-activity/android-token', body, follower);
    assert.equal(response.status, 200);
    const registered = await response.json() as { ok: boolean; deviceKey: string };
    assert.equal(registered.ok, true);
    assert.match(registered.deviceKey, /^[a-f0-9]{48}$/);
    assert.equal((await h.db.prepare('SELECT user_id FROM majal_live_android_tokens WHERE token = ?').get<{ user_id: string }>(body.fcmToken))?.user_id, u.follower);
    assert.equal((await h.post('/live-activity/android-token/remove', body)).status, 200);
    assert.equal((await h.db.prepare('SELECT 1 AS x FROM majal_live_android_tokens WHERE token = ?').get(body.fcmToken)), undefined);
    assert.equal((await h.post('/live-activity/android-token', { ...body, deviceKey: registered.deviceKey }, follower)).status, 409, 'a delayed request from a signed-out generation is blocked');
    const fresh = await h.post('/live-activity/android-token', { ...body, deviceId: 'device-android-02', registrationId: HEX(32, 'f'), deviceKey: '' }, follower);
    assert.equal(fresh.status, 200, 'a new generation remains registerable');
  } finally { await h.close(); }
});

test('register with a ticket: only for the card the server started on that device, and never the staff card', async () => {
  const h = await harness();
  try {
    const u = await seed(h.db, { startsAt: iso(NOW + 600_000) });
    const ticket = 'T'.repeat(32);
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256').update(ticket).digest('hex');
    await h.db.prepare('INSERT INTO live_activity_starts(device_id,card_key,user_id,ticket_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)').run('device-follower', 'launch:lch_l', u.follower, hash, iso(NOW), iso(NOW + 9 * 3_600_000));
    const body = { activityId: 'act-tkt-0001', token: TOKEN, key: 'launch:lch_l', ticket };
    assert.equal((await h.post('/live-activity/register', { ...body, ticket: 'U'.repeat(32) })).status, 403, 'a wrong ticket');
    assert.equal((await h.post('/live-activity/register', { ...body, key: 'launch:other' })).status, 403, 'the ticket is for one card only');
    assert.equal((await h.post('/live-activity/register', { ...body, key: 'fulfil' })).status, 403);
    assert.equal((await h.post('/live-activity/register', { ...body, ticket: 'short' })).status, 403);
    assert.equal((await h.post('/live-activity/register', body)).status, 200, 'no session needed');
    assert.equal((await h.db.prepare('SELECT user_id FROM live_activity_tokens WHERE activity_id = ?').get<{ user_id: string }>('act-tkt-0001'))?.user_id, u.follower);
    await h.db.prepare('UPDATE live_activity_starts SET expires_at = ?').run(iso(NOW - 1000));
    assert.equal((await h.post('/live-activity/register', { ...body, activityId: 'act-tkt-0002' })).status, 403, 'an expired ticket');
  } finally { await h.close(); }
});

test('unregister takes the token out and answers the same for an unknown one; start tokens follow the person', async () => {
  const h = await harness();
  try {
    const u = await seed(h.db, { startsAt: iso(NOW - 60_000) });
    await addToken(h.db, 'act-un-00001', TOKEN, u.follower, 'launch:lch_l');
    assert.equal((await h.post('/live-activity/unregister', { activityId: 'act-un-00001', token: HEX(100, 'b') })).status, 200);
    assert.ok(await rowOf(h.db, 'act-un-00001'), 'the wrong token removes nothing');
    assert.equal((await h.post('/live-activity/unregister', { activityId: 'act-un-00001', token: TOKEN })).status, 200);
    assert.equal(await rowOf(h.db, 'act-un-00001'), undefined);

    const follower = await h.login('follower@live.test'), staff = await h.login('staff@live.test'), other = await h.login('stranger@live.test');
    assert.equal((await h.post('/live-activity/start-token', { token: START, deviceId: 'device-aaaa-1' })).status, 401);
    assert.equal((await h.post('/live-activity/start-token', { token: START, deviceId: 'device-aaaa-1' }, staff)).status, 403, 'staff are never sent a launch card');
    assert.equal((await h.post('/live-activity/start-token', { token: START, deviceId: 'device-aaaa-1' }, follower)).status, 200);
    assert.equal((await h.post('/live-activity/start-token', { token: START, deviceId: 'device-aaaa-1' }, other)).status, 200, 'the same phone, another person');
    assert.equal((await h.db.prepare('SELECT user_id FROM live_activity_start_tokens WHERE token = ?').get<{ user_id: string }>(START))?.user_id, u.stranger);
    assert.equal((await h.post('/live-activity/start-token', { token: 'zz', deviceId: 'device-aaaa-1' }, other)).status, 400);
    assert.equal((await h.post('/live-activity/start-token/remove', { token: START })).status, 200);
    assert.equal(await h.db.prepare('SELECT 1 AS x FROM live_activity_start_tokens WHERE token = ?').get(START), undefined);
  } finally { await h.close(); }
});

test('wake: only the trigger account\'s signed call is let in, and a failed run asks Cloud Tasks to retry', async () => {
  let fail = false;
  const h = await harness(async () => { if (fail) throw new Error('boom'); });
  try {
    assert.equal((await h.post('/live-activity/wake', {})).status, 401);
    assert.equal((await h.post('/live-activity/wake', {}, undefined, { authorization: 'Bearer forged' })).status, 401);
    assert.equal(h.wakeCalls.n, 0);
    assert.equal((await h.post('/live-activity/wake', {}, undefined, { authorization: 'Bearer good' })).status, 204);
    assert.equal(h.wakeCalls.n, 1);
    fail = true;
    assert.equal((await h.post('/live-activity/wake', {}, undefined, { authorization: 'Bearer good' })).status, 503);
  } finally { await h.close(); }
});

test('state (Android): the card a person would see, words and counts only', async () => {
  const h = await harness();
  try {
    const u = await seed(h.db, { startsAt: iso(NOW - 60_000) });
    await follow(h.db, u.follower);
    await order(h.db, 'o1', u.stranger, 4, 'PAID', NOW - 120_000);
    const get = (s?: { cookie: string }) => fetch(`${h.base}/live-activity/state`, { headers: s ? { cookie: s.cookie } : {} });
    assert.equal((await get()).status, 401);
    const follower = await h.login('follower@live.test'), staff = await h.login('staff@live.test'), other = await h.login('stranger@live.test'), admin = await h.login('admin@live.test');
    const f = await (await get(follower)).json() as { card: Record<string, unknown> };
    assert.deepEqual([f.card.key, f.card.kind, f.card.phase, f.card.remaining, f.card.sold], ['launch:lch_l', 'launch', 'live', 6, 4]);
    const s = await (await get(staff)).json() as { card: Record<string, unknown> };
    assert.deepEqual([s.card.key, s.card.count], ['fulfil', 1]);
    assert.equal(s.card.sinceMs, NOW - 120_000, 'the age of the oldest waiting order');
    assert.deepEqual(await (await get(other)).json(), { card: null }, 'someone who follows nothing has no card');
    assert.deepEqual(await (await get(admin)).json(), { card: null });
    assert.equal(JSON.stringify([f, s]).match(/phone|email|fils|total|name"/) , null);
  } finally { await h.close(); }
});

// ------------------------------------------------------------------------------------------------ the wake machinery

test('the trigger token: the account, issuer, expiry, verified address and an audience on one of our hosts', () => {
  const ok = { iss: 'https://accounts.google.com', email: 't@p.iam.gserviceaccount.com', email_verified: true, aud: 'https://majal.example/api/v1/live-activity/wake', exp: Math.floor(NOW / 1000) + 300 };
  const allow = (c: object | undefined, hosts = 'majal.example|a.run.app') => triggerClaimsAllowed(c, 't@p.iam.gserviceaccount.com', hosts, NOW);
  assert.equal(allow(ok), true);
  assert.equal(allow({ ...ok, aud: 'https://a.run.app/x' }), true);
  assert.equal(allow({ ...ok, email: 'x@p.iam.gserviceaccount.com' }), false);
  assert.equal(allow({ ...ok, email_verified: false }), false);
  assert.equal(allow({ ...ok, iss: 'https://evil.example' }), false);
  assert.equal(allow({ ...ok, exp: Math.floor(NOW / 1000) - 600 }), false);
  assert.equal(allow({ ...ok, aud: 'https://evil.example/api' }), false);
  assert.equal(allow({ ...ok, aud: 'http://majal.example/api' }), false, 'https only');
  assert.equal(allow({ ...ok, aud: undefined }), false);
  assert.equal(allow(undefined), false);
  assert.equal(allow(ok, ''), false, 'no configured host: nobody');
  assert.equal(triggerClaimsAllowed(ok, '', 'majal.example', NOW), false, 'no configured account: nobody');
});

test('the runner spaces runs apart and folds calls that arrive meanwhile into one later run', async () => {
  let clock = 1_000_000;
  const starts: number[] = [];
  const waits: number[] = [];
  const run = spacedRunner(async () => { starts.push(clock); }, 5_000, () => clock, async ms => { waits.push(ms); clock += ms; });
  await run();
  await Promise.all([run(), run(), run()]);
  assert.equal(starts.length, 2, 'three calls during one wait share one run');
  assert.ok(starts[1] - starts[0] >= 5_000);
  assert.deepEqual(waits, [5_000]);
  const failing = spacedRunner(async () => { throw new Error('x'); }, 0);
  await assert.rejects(failing());
  await assert.rejects(failing(), 'a later call runs again');
});

test('booking: one task per minute, signed as the trigger account, a repeat is a no-op, failure never throws', async () => {
  const booking = { queue: 'projects/p/locations/l/queues/q', url: 'https://majal.example/api/v1/live-activity/wake', serviceAccount: 't@p.iam.gserviceaccount.com' };
  const task = wakeTask(booking, NOW + 90_000).task;
  assert.equal('name' in task, false, 'no task name: a reused name would answer 409 for a wake-up that never runs');
  assert.equal(task.scheduleTime, iso(Math.floor((NOW + 90_000) / 60_000) * 60_000));
  assert.deepEqual(task.httpRequest.oidcToken, { serviceAccountEmail: booking.serviceAccount, audience: booking.url });

  const calls: Array<{ url: string; body: string; auth: string }> = [];
  let status = 200;
  const book = createWakeBooker(() => booking, { token: async () => 'tok', fetch: async (url, init) => { calls.push({ url, body: init.body, auth: init.headers.authorization }); return { ok: status < 300, status }; } }, () => NOW);
  assert.equal(await book(NOW + 120_000), true);
  assert.equal(calls[0].url, 'https://cloudtasks.googleapis.com/v2/projects/p/locations/l/queues/q/tasks'); assert.equal(calls[0].auth, 'Bearer tok');
  assert.equal(await book(NOW + 120_000), true); assert.equal(calls.length, 1, 'the same minute is booked once');
  status = 409; assert.equal(await book(NOW + 300_000), true, 'already booked is fine');
  status = 500; assert.equal(await book(NOW + 600_000), false);
  assert.equal(await createWakeBooker(() => null, {}, () => NOW)(NOW + 1000), false, 'not set up: quietly nothing');
  assert.equal(await createWakeBooker(() => booking, { token: async () => { throw new Error('no metadata'); }, fetch: async () => ({ ok: true, status: 200 }) }, () => NOW)(NOW + 1000), false);
  const far = JSON.parse(calls[0].body).task.scheduleTime;
  assert.ok(Date.parse(far) <= NOW + 29 * 86_400_000 + 60_000);
});

// ------------------------------------------------------------------------------------------------ review fixes

test('a run has a budget: it stops, serves cards before new starts, and asks to be continued in seconds', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW + 50 * 60_000) });
    await follow(db, u.follower);
    await db.prepare('INSERT INTO live_activity_start_tokens(token,user_id,device_id,created_at,updated_at) VALUES(?,?,?,?,?)').run(START, u.follower, 'device-follower', iso(NOW), iso(NOW));
    for (let i = 0; i < 3; i++) await addToken(db, `act-budget-000${i}`, HEX(100, String(i + 1)), u.waiter, 'launch:lch_l');
    // the clock moves 10 s per look: the budget (15 s) is gone after two cards
    let t = NOW; const tick = () => (t += 10_000);
    const { sender, sent } = fakeSender();
    const r = await dispatchLiveActivities({ db, sender, now: () => { const v = t; tick(); return v; }, budgetMs: 15_000 });
    assert.ok(sent.length < 3 && sent.length >= 1, 'cut short');
    assert.equal(sent.filter(s => s.push.aps.event === 'start').length, 0, 'no new card is opened before the running ones are served');
    assert.ok(r.nextWakeAt !== null && r.nextWakeAt - t <= 5_000 + 10_000, 'continue in seconds');
    // a later run finishes the rest, and the ones already served are not sent again
    const more = await dispatchLiveActivities({ db, sender, now: () => NOW + 1000 });
    assert.equal(sent.filter(s => s.push.aps.event === 'update').length, 3);
    assert.equal(more.started, 1);
  } finally { await db.close(); }
});

test('remote starts are capped per run and continue; a throwing sender never breaks the run', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW + 50 * 60_000) });
    await follow(db, u.follower);
    const { createHash } = await import('node:crypto');
    for (let i = 0; i < 305; i++) {
      const id = `u_bulk_${i}`;
      await db.prepare("INSERT INTO users(id,name,email,phone,role,status,password_hash,password_salt,created_at,updated_at) VALUES(?,?,?,'','CONSUMER','ACTIVE','x','x',?,?)").run(id, 'مشتري ' + i, `f${i}@live.test`, iso(NOW), iso(NOW));
      await follow(db, id);
      await db.prepare('INSERT INTO live_activity_start_tokens(token,user_id,device_id,created_at,updated_at) VALUES(?,?,?,?,?)').run(createHash('sha256').update('t' + i).digest('hex').repeat(2), id, `device-${i}-xxxx`, iso(NOW), iso(NOW));
    }
    const { sender, sent } = fakeSender();
    const r1 = await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(r1.started, 300);
    assert.ok(r1.nextWakeAt !== null && r1.nextWakeAt <= NOW + 5_000 + 1, 'the rest is continued at once');
    const r2 = await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(r2.started, 5, 'each device is sent once across runs');
    assert.equal(new Set(sent.map(s => s.token)).size, 305);
    const throwing: LiveSender = { configured: () => true, sendLiveActivity: async () => { throw new Error('boom'); } };
    await addToken(db, 'act-throw-00001', TOKEN, u.follower, 'launch:lch_l');
    await assert.doesNotReject(dispatchLiveActivities({ db, sender: throwing, now: () => NOW + 1000 }));
    assert.equal((await rowOf(db, 'act-throw-00001'))?.last_hash, null, 'the claim of a send that threw is given back');
    void u;
  } finally { await db.close(); }
});

test('register books the cheap wake-up itself; only without a queue does it run the dispatch after answering', async () => {
  const booked: number[] = [];
  const h = await harness(async () => undefined, async at => { booked.push(at); return true; });
  try {
    await seed(h.db, { startsAt: iso(NOW - 60_000) });
    const follower = await h.login('follower@live.test');
    assert.equal((await h.post('/live-activity/register', { activityId: 'act-0000-0001', token: TOKEN, key: 'launch:lch_l' }, follower)).status, 200);
    assert.deepEqual(booked, [NOW + 5_000]);
    assert.equal(h.wakeCalls.n, 0);
    assert.equal((await h.post('/live-activity/start-token', { token: START, deviceId: 'device-aaaa-1' }, follower)).status, 200);
    assert.equal(booked.length, 2);
  } finally { await h.close(); }
});

test('the key refetch for an unknown key id is limited to once a minute', async () => {
  const { createGoogleIdTokenVerifier } = await import('./live-activity-wake');
  let fetches = 0, clock = 1_000_000;
  const verify = createGoogleIdTokenVerifier({ fetchKeys: async () => { fetches++; return { ok: true, json: async () => ({ keys: [] }) }; }, now: () => clock });
  const forged = `${Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'nope' })).toString('base64url')}.${Buffer.from('{}').toString('base64url')}.sig`;
  for (let i = 0; i < 5; i++) await assert.rejects(verify(forged));
  assert.equal(fetches, 1, 'five forged tokens, one fetch');
  clock += 61_000;
  await assert.rejects(verify(forged));
  assert.equal(fetches, 2);
});

test('the wake route is a quiet path: it does not keep the database awake', async () => {
  const { activityTracker, isActive, noteActivity } = await import('./idle-aware');
  noteActivity(0);
  activityTracker({ method: 'POST', path: '/api/v1/live-activity/wake' } as never, {} as never, () => undefined);
  assert.equal(isActive(Date.now(), 1000), false);
  activityTracker({ method: 'POST', path: '/api/v1/live-activity/register' } as never, {} as never, () => undefined);
  assert.equal(isActive(Date.now(), 1000), true);
});

// ------------------------------------------------------------------------------------------------ Phase 1 fixes (Dec 12)

test('remote start: a second device of the same person is still sent the start; the device that holds the card is not', async () => {
  const db = await openTestDatabase();
  try {
    const u = await seed(db, { startsAt: iso(NOW + 50 * 60_000) });
    await follow(db, u.follower);
    const reg = (token: string, device: string) =>
      db.prepare('INSERT INTO live_activity_start_tokens(token,user_id,device_id,created_at,updated_at) VALUES(?,?,?,?,?)').run(token, u.follower, device, iso(NOW), iso(NOW));
    await reg(START, 'device-phone-1'); await reg(HEX(120, '2'), 'device-phone-2');
    // Phone 1 already runs the card (its device is recorded with the token).
    await db.prepare('INSERT INTO live_activity_tokens(activity_id,token,user_id,card_key,org_id,device_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
      .run('act-phone-0001', TOKEN, u.follower, 'launch:lch_l', null, 'device-phone-1', iso(NOW), iso(NOW));
    const { sender, sent } = fakeSender();
    const r = await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(r.started, 1);
    assert.deepEqual(sent.filter(s => s.push.aps.event === 'start').map(s => s.token), [HEX(120, '2')], 'only the other phone is started');
  } finally { await db.close(); }
});

test('register stores which device holds the card (from the page, or from the ticket the server sent), and keeps it when a later call omits it', async () => {
  const h = await harness();
  try {
    const u = await seed(h.db, { startsAt: iso(NOW + 600_000) });
    const follower = await h.login('follower@live.test');
    const body = { activityId: 'act-dev-0001', token: TOKEN, key: 'launch:lch_l' };
    const dev = (id: string) => h.db.prepare('SELECT device_id FROM live_activity_tokens WHERE activity_id = ?').get<{ device_id: string | null }>(id).then(r => r?.device_id);
    assert.equal((await h.post('/live-activity/register', { ...body, deviceId: 'device-phone-1' }, follower)).status, 200);
    assert.equal(await dev('act-dev-0001'), 'device-phone-1');
    assert.equal((await h.post('/live-activity/register', { ...body, token: TOKEN2 }, follower)).status, 200);
    assert.equal(await dev('act-dev-0001'), 'device-phone-1', 'an older app that omits it does not erase it');
    assert.equal((await h.post('/live-activity/register', { ...body, activityId: 'act-dev-0002', deviceId: 'bad id!' }, follower)).status, 200);
    assert.equal(await dev('act-dev-0002'), null, 'a malformed device id is ignored');
    const ticket = 'T'.repeat(32);
    const { createHash } = await import('node:crypto');
    await h.db.prepare('INSERT INTO live_activity_starts(device_id,card_key,user_id,ticket_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)')
      .run('device-phone-2', 'launch:lch_l', u.follower, createHash('sha256').update(ticket).digest('hex'), iso(NOW), iso(NOW + 9 * 3_600_000));
    assert.equal((await h.post('/live-activity/register', { activityId: 'act-dev-0003', token: TOKEN, key: 'launch:lch_l', ticket, deviceId: 'device-forged-9' })).status, 200);
    assert.equal(await dev('act-dev-0003'), 'device-phone-2', 'with a ticket the device is the one the server sent the start to');
  } finally { await h.close(); }
});

test('card layout guard: the widget keeps its type cap, RTL, line limits and privacy marks, and never reads a name, phone or amount', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const widget = read('../apple/ios/App/MajalWidgets/MajalLiveActivity.swift');
  const attrs = read('../apple/ios/App/Shared/MajalLive.swift');
  assert.ok((widget.match(/\.liveTypeCap\(\)/g) ?? []).length >= 2, 'text stops growing at the first accessibility size on every surface');
  assert.ok(widget.includes('.liveDirection(english: false)'), 'right to left');
  assert.ok(widget.includes('.privacySensitive()'), 'staff numbers are hidden when the screen is locked and shared');
  assert.ok(widget.includes('isLuminanceReduced'), 'quieter colours on the always-on display');
  const lines = widget.split('\n');
  const texts = lines.map((l, i) => /\bText\(MajalLiveText\./.test(l) ? lines.slice(i, i + 3).join(' ') : '').filter(Boolean);
  assert.ok(texts.length > 0 && texts.every(t => t.includes('.lineLimit(')), 'every sentence has a line limit');
  const state = attrs.match(/struct MajalLiveState[\s\S]*?\n\}/)?.[0] ?? '';
  assert.ok(state.length > 0, 'the state struct is found');
  assert.equal(/\b(name|phone|address|amount|price|total|fils|recipe|contract|offer)\b/i.test(state.replace(/\/\/.*$/gm, '')), false, 'nothing private can be carried by the state');
});

test('app side: a cached reading never moves the card, and a card registration names its device', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const market = read('../apple/ios/App/App/Screens/MajalMarketScreen.swift');
  const room = read('../apple/ios/App/App/Screens/MajalWarRoomScreen.swift');
  const controller = read('../apple/ios/App/App/Screens/MajalLiveController.swift');
  assert.match(market, /resource\.staleReason == nil, case \.loaded\(_, false, _\) = resource\.state, let items = resource\.value\?\.items \{\s*\n\s*\/\/ The Lock Screen's Live Activity/);
  assert.match(room, /if room\.staleReason == nil, case \.loaded\(_, false, _\) = room\.state \{ MajalLive\.shared\.sync\(/);
  assert.match(controller, /body\["deviceId"\] = Self\.deviceID\(\)/);
});

test('phase 7 routes: a newer card is registered only by its own signed-in person, never by a start ticket; /cards names the one card to hold', async () => {
  const h = await harness();
  try {
    const u = await seed(h.db, { startsAt: iso(NOW - 60_000) });
    await order(h.db, 'ord-live-1', u.follower, 1, 'PAID', NOW - 60_000);
    await order(h.db, 'ord-live-2', u.stranger, 1, 'PAID', NOW - 60_000);
    const follower = await h.login('follower@live.test'), other = await h.login('stranger@live.test'), admin = await h.login('admin@live.test');
    const body = { activityId: 'act-7000-0001', token: TOKEN, key: 'order:ord-live-1' };
    assert.equal((await h.post('/live-activity/register', body)).status, 401);
    assert.equal((await h.post('/live-activity/register', body, other)).status, 404, 'someone else\'s order is not a card for them');
    assert.equal((await h.post('/live-activity/register', body, admin)).status, 404);
    assert.equal((await h.post('/live-activity/register', body, follower)).status, 200);
    assert.equal((await h.post('/live-activity/register', { ...body, activityId: 'act-7000-0002', key: 'decide' }, follower)).status, 404, 'a consumer decides nothing');
    assert.equal((await h.post('/live-activity/register', { ...body, activityId: 'act-7000-0003', key: 'order:ord-live-1', ticket: 'T'.repeat(30) })).status, 403, 'a ticket is for a server-started launch only');

    const get = (path: string, s: { cookie: string }) => fetch(`${h.base}${path}`, { headers: { cookie: s.cookie } });
    const cards = await (await get('/live-activity/cards', follower)).json() as { card: { key: string; kind: string; state: Record<string, unknown> } | null };
    assert.ok(cards.card && cards.card.key === 'order:ord-live-1' && cards.card.kind === 'order');
    assert.deepEqual(Object.keys(cards.card!.state).sort(), ['alerts', 'cap', 'count', 'kind', 'phase', 'since', 'sold', 'title']);
    assert.equal((await (await get('/live-activity/cards', admin)).json() as { card: unknown }).card, null);
    assert.equal((await get('/live-activity/cards', { cookie: '' })).status, 401);
    // The Android reading keeps its old shape.
    const state = await (await get('/live-activity/state', follower)).json() as { card: unknown };
    assert.ok('card' in state);
  } finally { await h.close(); }
});

test('Android FCM receiver binds to the persisted account and compares hashed and page keys consistently', () => {
  const source = readFileSync(new URL('../google/android/app/src/main/java/kw/edu/majal/app/MajalLiveNotice.java', import.meta.url), 'utf8');
  const activity = readFileSync(new URL('../google/android/app/src/main/java/kw/edu/majal/app/MainActivity.java', import.meta.url), 'utf8');
  assert.match(source, /targetUser\.equals\(p\.getString\("registeredUserId", ""\)\)/);
  assert.match(source, /canonicalKey\(card\.key\)\.equals\(canonicalKey\(p\.getString\("shown", ""\)\)\)/);
  assert.match(source, /private static String canonicalKey\(String key\)/);
  assert.match(source, /checkSelfPermission\(context, Manifest\.permission\.POST_NOTIFICATIONS\) != PackageManager\.PERMISSION_GRANTED\) return true/);
  assert.match(activity, /بطاقة مجال الحية/);
  assert.match(activity, /NOTIFICATIONS_REQUEST/);
});
