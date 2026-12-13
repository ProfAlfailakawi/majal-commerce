import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createUser } from './auth';
import type { ApnsResult, LiveActivityPush } from './apns-push';
import { WAKE_SLOW_MS, dispatchLiveActivities, type LiveSender } from './live-activity';
import {
  GATE_TOTAL, RANK, isBefore, kindOfKey, mineKey, orderKey, personCards, pickCandidate, readCard, readDecide, readGates, readMine, readOrder,
  readReview, readVerify, readWaitlist, readingForHeld, type Candidate, type UserRow
} from './live-activity-cards';
import { GATES_READY_ALERT, OPENED_ALERT, decidePush, liveAps, relevance, stateHash, toSwiftDate, type LiveContentState, type LiveReading } from './live-activity-state';
import { openTestDatabase } from './test-db';

const password = `${randomBytes(12).toString('base64url')}-Aa1!`;
const NOW = Date.parse('2026-12-12T12:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const HEX = (n: number, c = 'a') => c.repeat(n);
type TestDb = Awaited<ReturnType<typeof openTestDatabase>>;

function fakeSender() {
  const sent: Array<{ token: string; push: LiveActivityPush }> = [];
  const sender: LiveSender = { configured: () => true, sendLiveActivity: async (token, push) => { sent.push({ token, push }); return { ok: true, gone: false, status: 200 } as ApnsResult; } };
  return { sender, sent };
}

/** One small world: a creator with a product, a host organisation with an owner and a marketing member, a consumer, a supplier and an admin. */
async function world(db: TestDb) {
  const t = iso(NOW);
  const mk = async (email: string, role: string, host?: string) =>
    (await createUser(db, { name: 'شخص ' + email[0], email, phone: undefined, password, role: role as 'CONSUMER', hostBusinessId: host })).id;
  const creatorUser = await mk('creator@cards.test', 'CREATOR');
  await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,created_at,updated_at) VALUES('cr_c',?,'أم سالم','b',?,?)").run(creatorUser, t, t);
  await db.prepare("INSERT INTO organizations(id,commercial_name,organization_type,verification_status,created_at,updated_at) VALUES('org_c','مطبخ','HOST','VERIFIED',?,?)").run(t, t);
  await db.prepare("INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,created_at,updated_at) VALUES('prod_c','cr_c','طبق خاص','MEAL','d','LIVE_DROP',500,10000,?,?)").run(t, t);
  await db.prepare("INSERT INTO collaborations(id,product_id,creator_id,organization_id,stage,created_at,updated_at) VALUES('col_c','prod_c','cr_c','org_c','SIGNED',?,?)").run(t, t);
  const owner = await mk('owner@cards.test', 'HOST_OWNER', 'org_c');
  const marketing = await mk('marketing@cards.test', 'HOST_MARKETING', 'org_c');
  for (const [u, r] of [[owner, 'HOST_OWNER'], [marketing, 'HOST_MARKETING']]) {
    await db.prepare("INSERT INTO organization_memberships(organization_id,user_id,role,status,created_at) VALUES('org_c',?,?,'ACTIVE',?)").run(u, r, t);
  }
  return {
    creatorUser, owner, marketing,
    buyer: await mk('buyer@cards.test', 'CONSUMER'), other: await mk('other@cards.test', 'CONSUMER'),
    supplier: await mk('supplier@cards.test', 'CONSUMER'), admin: await mk('admin@cards.test', 'ADMIN')
  };
}
const userRow = async (db: TestDb, id: string): Promise<UserRow> => {
  const u = await db.prepare('SELECT id, status, role, host_business_id FROM users WHERE id = ?').get<UserRow>(id);
  return u!;
};
const launch = (db: TestDb, id: string, opts: { status?: string; cap?: number | null; startsAt?: number } = {}) =>
  db.prepare("INSERT INTO launches(id,collaboration_id,product_id,organization_id,status,quantity_cap,starts_at,created_at,updated_at) VALUES(?,'col_c','prod_c','org_c',?,?,?,?,?)")
    .run(id, opts.status ?? 'LIVE', opts.cap === undefined ? 10 : opts.cap, iso(opts.startsAt ?? NOW - 60_000), iso(NOW), iso(NOW));
const order = (db: TestDb, id: string, buyer: string, status: string, at = NOW, launchId = 'lch_c', units = 1) =>
  db.prepare('INSERT INTO orders(id,launch_id,consumer_user_id,units,unit_price_fils,total_fils,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, launchId, buyer, units, 10000, units * 10000, status, iso(at), iso(at));
const addToken = (db: TestDb, activityId: string, token: string, user: string, key: string, org: string | null = null, at = NOW, device: string | null = null) =>
  db.prepare('INSERT INTO live_activity_tokens(activity_id,token,user_id,card_key,org_id,device_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(activityId, token, user, key, org, device, iso(at), iso(at));
const addStart = (db: TestDb, device: string, user: string) =>
  db.prepare('INSERT INTO live_activity_start_tokens(token,device_id,user_id,created_at,updated_at) VALUES(?,?,?,?,?)').run(HEX(200, device), device, user, iso(NOW), iso(NOW));
const over = (r: LiveReading) => r.over;
const st = (r: LiveReading) => { assert.ok(!r.over && r.state, 'expected a card'); return r.state!; };

// ------------------------------------------------------------------------------------------------ keys and ranking

test('card keys: ours are recognised, anything else is not', () => {
  assert.equal(kindOfKey('fulfil'), 'fulfil');
  assert.equal(kindOfKey('launch:abc'), 'launch');
  assert.equal(kindOfKey(orderKey('ord_1')), 'order');
  assert.equal(kindOfKey(mineKey('lch_1')), 'mine');
  for (const k of ['decide', 'gates', 'review', 'verify', 'waitlist']) assert.equal(kindOfKey(k), k);
  for (const k of ['', 'order:', 'order:a b', 'checkout', 'cart', 'payment', 'loyalty', 'settlement', 'order:../x', 'DECIDE']) assert.equal(kindOfKey(k), null, k);
});

test('the person\'s first card: needs-you before follow, the earlier end first, then the written rank; one key shows once', () => {
  const c = (key: string, priority: Candidate['priority'], rank: number, endsAt?: number): Candidate =>
    ({ key, kind: kindOfKey(key)!, priority, rank, endsAt, tiebreak: key, eventKey: key, reading: { over: false, state: { kind: 'order', phase: 'received', title: '', sold: 0, cap: 0, count: 0, alerts: 0 } } });
  assert.equal(pickCandidate([c('order:a', 2, RANK.order), c('decide', 1, RANK.decide)]).primary?.key, 'decide');
  assert.equal(pickCandidate([c('waitlist', 0, RANK.waitlist, 2_000), c('launch:x', 0, RANK.launchSoon, 1_000)]).primary?.key, 'launch:x', 'the sooner opening');
  assert.equal(pickCandidate([c('gates', 1, RANK.gates), c('decide', 1, RANK.decide)]).primary?.key, 'decide', 'the rank decides inside a class');
  assert.equal(pickCandidate([c('review', 2, RANK.review), c('review', 2, RANK.review)]).others.length, 0, 'one key once');
  assert.ok(isBefore(c('a', 3, RANK.final), c('b', 3, RANK.final)) === true);
  assert.equal(pickCandidate([]).primary, undefined);
  const two = pickCandidate([c('order:a', 2, RANK.order), c('verify', 2, RANK.verify), c('review', 2, RANK.review)]);
  assert.deepEqual([two.primary?.key, ...two.others.map(o => o.key)], ['review', 'verify', 'order:a']);
});

test('relevance of the new cards: a decision above a launch you only follow, a final below everything', () => {
  const s = (kind: LiveContentState['kind'], phase: LiveContentState['phase']): LiveContentState => ({ kind, phase, title: '', sold: 0, cap: 0, count: 0, alerts: 0 });
  assert.ok(relevance(s('decide', 'queue')) > relevance(s('order', 'received')));
  assert.ok(relevance(s('gates', 'ready')) > relevance(s('gates', 'gates')));
  assert.equal(relevance(s('order', 'delivered')), 40);
  assert.equal(relevance(s('review', 'approved')), 40);
});

test('priority 10 and a sound are only for the decisive moments; every other change is a silent 5', () => {
  const read = (kind: LiveContentState['kind'], phase: LiveContentState['phase'], count = 1): LiveReading => ({ over: false, state: { kind, phase, title: '', sold: 0, cap: 0, count, alerts: 0 } });
  const r = read('decide', 'queue', 4);
  assert.deepEqual(decidePush({ lastHash: 'x', lastPhase: 'queue', lastPushAt: iso(NOW - 1000) }, r, stateHash(r.state!), NOW), { event: 'update', priority: 5, heartbeat: false, alert: false });
  const first = decidePush({}, read('order', 'received'), 'h', NOW);
  assert.equal(first?.priority, 5, 'the first push of a newer card is not decisive');
  assert.equal(first?.alert, false);
  const ready = decidePush({ lastHash: 'old', lastPhase: 'gates', lastPushAt: iso(NOW - 1000) }, read('gates', 'ready', 7), 'new', NOW);
  assert.deepEqual(ready && { priority: ready.priority, alert: ready.alert }, { priority: 10, alert: true }, 'the launch gate becoming complete is the one decisive moment');
  const gates = decidePush({ lastHash: 'old', lastPhase: 'gates', lastPushAt: iso(NOW - 1000) }, read('gates', 'gates', 5), 'new', NOW);
  assert.equal(gates?.priority, 5);
  const aps = liveAps('update', read('decide', 'queue', 3).state!, { now: NOW });
  assert.equal(aps['stale-date'], Math.floor(NOW / 1000) + 30 * 60);
});

// ------------------------------------------------------------------------------------------------ the readers

test('order: a paid order is followed until handed over; pending, cancelled and someone else\'s are nothing; no amount or contents leak', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c');
    await order(db, 'o_paid', u.buyer, 'PAID', NOW - 5 * 60_000);
    await order(db, 'o_pend', u.buyer, 'PENDING_PAYMENT'); await order(db, 'o_canc', u.buyer, 'CANCELLED'); await order(db, 'o_ref', u.buyer, 'REFUNDED');
    const s = st(await readOrder(db, u.buyer, 'o_paid', NOW));
    assert.equal(s.kind, 'order'); assert.equal(s.phase, 'received'); assert.equal(s.since, toSwiftDate(NOW - 5 * 60_000));
    assert.equal(s.finalAt, undefined, 'only the delivered ending carries finalAt');
    for (const id of ['o_pend', 'o_canc', 'o_ref']) assert.ok(over(await readOrder(db, u.buyer, id, NOW)), id);
    assert.ok(over(await readOrder(db, u.other, 'o_paid', NOW)), 'not another person\'s order');
    assert.ok(over(await readOrder(db, u.buyer, 'o_paid', NOW + 9 * 3_600_000)), 'the system ends it at eight hours');
    const text = JSON.stringify(await readOrder(db, u.buyer, 'o_paid', NOW));
    for (const bad of ['10000', 'fils', 'total', 'unit', 'lch_c', 'prod_c', 'طبق', 'buyer']) assert.ok(!text.includes(bad), `leaks ${bad}`);
    await db.prepare("UPDATE orders SET status='FULFILLED', fulfilled_at=?, updated_at=? WHERE id='o_paid'").run(iso(NOW), iso(NOW));
    const done = await readOrder(db, u.buyer, 'o_paid', NOW + 60_000);
    assert.ok(!done.over && done.final?.phase === 'delivered');
    assert.equal(done.final?.finalAt, toSwiftDate(NOW), 'the ending carries its own time, not the time of the read');
    assert.equal((await readOrder(db, u.buyer, 'o_paid', NOW + 5 * 60_000)).final?.finalAt, toSwiftDate(NOW), 'a later read still names the moment it happened');
    assert.ok(over(await readOrder(db, u.buyer, 'o_paid', NOW + 30 * 60_000)), 'a delivered order is gone after its short ending');
    // finalAt comes from the dedicated fulfilled_at column only: a fresh updated_at never makes a celebration.
    await order(db, 'o_late', u.buyer, 'FULFILLED', NOW);
    await db.prepare("UPDATE orders SET fulfilled_at=? WHERE id='o_late'").run(iso(NOW - 3 * 3_600_000));
    assert.ok(over(await readOrder(db, u.buyer, 'o_late', NOW)), 'updated_at fresh but handed over long ago: nothing, so no finalAt');
    await order(db, 'o_null', u.buyer, 'FULFILLED', NOW);
    const nul = await readOrder(db, u.buyer, 'o_null', NOW + 60_000);
    assert.ok(!nul.over && nul.final?.phase === 'delivered', 'a delivered order with no fulfilled_at still ends quietly');
    assert.equal(nul.final?.finalAt, undefined, 'null fulfilled_at: no finalAt, and no fallback to updated_at or now');
    assert.ok(!('finalAt' in (nul.state ?? {})), 'the key is omitted, not null');
    await db.prepare("UPDATE orders SET fulfilled_at='not a date' WHERE id='o_null'").run();
    assert.equal((await readOrder(db, u.buyer, 'o_null', NOW + 60_000)).final?.finalAt, undefined, 'an invalid fulfilled_at: no finalAt');
    await db.prepare("UPDATE orders SET fulfilled_at=?, updated_at=? WHERE id='o_null'").run(iso(NOW - 60_000), iso(NOW));
    assert.equal((await readOrder(db, u.buyer, 'o_null', NOW + 30_000)).final?.finalAt, toSwiftDate(NOW - 60_000), 'finalAt is fulfilled_at, not updated_at');
  } finally { await db.close(); }
});

test('decide: a creator\'s requests, an owner\'s offers and signatures, a supervisor\'s queues; counts only; zero is a final', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db);
    const creator = await userRow(db, u.creatorUser), owner = await userRow(db, u.owner), admin = await userRow(db, u.admin), buyer = await userRow(db, u.buyer);
    assert.ok(over(await readDecide(db, buyer, NOW)), 'a consumer decides nothing');
    let r = await readDecide(db, creator, NOW);
    assert.ok(!r.over && r.final?.phase === 'clear' && r.state?.count === 0);

    await db.prepare("INSERT INTO recipe_access_grants(id,product_id,creator_id,organization_id,disclosure_level,status,purpose,requested_by_user_id,created_at,updated_at) VALUES('g1','prod_c','cr_c','org_c',1,'REQUESTED','x',?,?,?)").run(u.owner, iso(NOW - 3_600_000), iso(NOW));
    await db.prepare("INSERT INTO offer_versions(id,collaboration_id,version_number,sender_user_id,selling_price_fils,creator_royalty_basis_points,platform_fee_basis_points,status,terms_json,created_at) VALUES('of1','col_c',1,?,12345,1000,500,'PENDING','{}',?)").run(u.owner, iso(NOW - 600_000));
    await db.prepare("UPDATE collaborations SET stage='OFFER_SENT' WHERE id='col_c'").run();
    r = await readDecide(db, creator, NOW);
    assert.ok(!r.over && !r.final && r.state?.count === 2 && r.state.phase === 'queue' && r.state.since === toSwiftDate(NOW - 3_600_000));
    assert.ok(!JSON.stringify(r).includes('12345'), 'an offer\'s price never rides the card');
    r = await readDecide(db, owner, NOW);
    assert.equal(!r.over && r.state?.count, 0, 'the offer was sent by the host, so the host waits for the creator, not the other way round');

    await db.prepare("UPDATE collaborations SET stage='CONTRACTING' WHERE id='col_c'").run();
    await db.prepare("INSERT INTO contract_versions(id,collaboration_id,version_number,document_sha256,object_storage_key,status,created_at) VALUES('cv1','col_c',1,'h','k','PENDING_SIGNATURES',?)").run(iso(NOW - 120_000));
    r = await readDecide(db, owner, NOW);
    assert.equal(!r.over && r.state?.count, 1, 'a contract waiting for the host\'s signature');
    await db.prepare("INSERT INTO contract_signatures(id,contract_id,signer_user_id,signer_side,paci_request_id,document_sha256,signature_evidence_sha256,signed_at) VALUES('s1','cv1',?,'HOST','p','h','e',?)").run(u.owner, iso(NOW)).catch(() => undefined);

    await db.prepare("UPDATE products SET approval_status='PENDING' WHERE id='prod_c'").run();
    r = await readDecide(db, admin, NOW);
    assert.equal(!r.over && r.state?.count, 1, 'a supervisor counts a product waiting for approval');
  } finally { await db.close(); }
});

test('gates: the facility owner\'s signed collaboration, how many of seven; complete is the ready phase', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db);
    const owner = await userRow(db, u.owner);
    assert.equal(GATE_TOTAL, 7);
    assert.ok(over(await readGates(db, await userRow(db, u.buyer), NOW)));
    let s = st(await readGates(db, owner, NOW));
    assert.deepEqual([s.kind, s.phase, s.count, s.cap], ['gates', 'gates', 1, 7], 'the verified host is the first item');
    await db.prepare("INSERT INTO contract_versions(id,collaboration_id,version_number,document_sha256,object_storage_key,status,created_at) VALUES('cv9','col_c',1,'h','k','FULLY_SIGNED',?)").run(iso(NOW));
    for (const k of ['productionRecipeApproved', 'productNamePriceApproved', 'packagingDataCompleted']) {
      await db.prepare('INSERT INTO launch_gate_items(collaboration_id,gate_key,value,updated_by_user_id,updated_at) VALUES(?,?,1,?,?)').run('col_c', k, u.owner, iso(NOW));
    }
    s = st(await readGates(db, owner, NOW));
    assert.deepEqual([s.phase, s.count], ['gates', 5]);
    for (const k of ['productionLocationSelected', 'settlementConfigApproved']) {
      await db.prepare('INSERT INTO launch_gate_items(collaboration_id,gate_key,value,updated_by_user_id,updated_at) VALUES(?,?,1,?,?)').run('col_c', k, u.owner, iso(NOW));
    }
    s = st(await readGates(db, owner, NOW));
    assert.deepEqual([s.phase, s.count, s.cap], ['ready', 7, 7]);
    await db.prepare("UPDATE collaborations SET stage='LIVE_TRIAL' WHERE id='col_c'").run();
    assert.ok(over(await readGates(db, owner, NOW)), 'once the launch is live the gate is not a card');
  } finally { await db.close(); }
});

test('mine: a creator\'s own live launch with the units left; not before it opens, not another creator\'s', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c', { cap: 10 });
    const creator = await userRow(db, u.creatorUser);
    await order(db, 'm1', u.buyer, 'PAID', NOW, 'lch_c', 4);
    const s = st(await readMine(db, creator, 'lch_c', NOW));
    assert.deepEqual([s.kind, s.phase, s.sold, s.cap, s.title], ['mine', 'live', 4, 10, '']);
    assert.ok(over(await readMine(db, await userRow(db, u.other), 'lch_c', NOW)), 'a consumer is not the recipe owner');
    const stranger = await createUser(db, { name: 'مبدع آخر', email: 'c2@cards.test', phone: undefined, password, role: 'CREATOR' });
    await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,created_at,updated_at) VALUES('cr_2',?,'ثانٍ','b',?,?)").run(stranger.id, iso(NOW), iso(NOW));
    assert.ok(over(await readMine(db, await userRow(db, stranger.id), 'lch_c', NOW)), 'another creator never reads this launch');
    await db.prepare("UPDATE launches SET starts_at=? WHERE id='lch_c'").run(iso(NOW + 3_600_000));
    assert.ok(over(await readMine(db, creator, 'lch_c', NOW)), 'a countdown is the followers\' card, not the owner\'s count');
    await db.prepare("UPDATE launches SET starts_at=? WHERE id='lch_c'").run(iso(NOW - 60_000));
    await order(db, 'm2', u.buyer, 'PAID', NOW, 'lch_c', 6);
    const out = await readMine(db, creator, 'lch_c', NOW);
    assert.ok(!out.over && out.final?.kind === 'mine' && out.final.phase === 'soldout');
  } finally { await db.close(); }
});

test('review and verify: the status of the person\'s own submission only, then a short answer', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db);
    const creator = await userRow(db, u.creatorUser), supplier = await userRow(db, u.supplier);
    assert.ok(over(await readReview(db, creator, NOW)));
    await db.prepare("UPDATE products SET approval_status='PENDING', updated_at=? WHERE id='prod_c'").run(iso(NOW - 7_200_000));
    let s = st(await readReview(db, creator, NOW));
    assert.deepEqual([s.kind, s.phase, s.count, s.step, s.steps], ['review', 'pending', 1, 1, 3]);
    await db.prepare("UPDATE products SET approval_status='REJECTED', approval_reviewed_at=? WHERE id='prod_c'").run(iso(NOW - 60_000));
    const back = await readReview(db, creator, NOW);
    assert.ok(!back.over && back.final?.phase === 'returned', 'a rejected product says only «returned»; the admin\'s note never rides');
    assert.ok(over(await readReview(db, creator, NOW + 30 * 60_000)));
    assert.ok(over(await readReview(db, await userRow(db, u.buyer), NOW)));

    assert.ok(over(await readVerify(db, supplier, NOW)), 'no profile, no card');
    await db.prepare("INSERT INTO supplier_profiles(id,user_id,commercial_name,category,verification_status,commercial_registration_no,admin_note,created_at,updated_at) VALUES('sp1',?,'اسم تجاري','c','PENDING','REG-998877','ملاحظة داخلية',?,?)").run(u.supplier, iso(NOW), iso(NOW - 3_600_000));
    s = st(await readVerify(db, supplier, NOW));
    assert.deepEqual([s.kind, s.phase, s.step, s.steps], ['verify', 'pending', 1, 3]);
    const text = JSON.stringify(await readVerify(db, supplier, NOW));
    for (const bad of ['REG-998877', 'ملاحظة', 'اسم تجاري']) assert.ok(!text.includes(bad), `leaks ${bad}`);
    await db.prepare("UPDATE supplier_profiles SET verification_status='VERIFIED', reviewed_at=? WHERE id='sp1'").run(iso(NOW - 30_000));
    const ok = await readVerify(db, supplier, NOW);
    assert.ok(!ok.over && ok.final?.phase === 'verified');
    await db.prepare("UPDATE supplier_profiles SET verification_status='NEEDS_ACTION' WHERE id='sp1'").run();
    assert.equal((await readVerify(db, supplier, NOW) as { final?: LiveContentState }).final?.phase, 'action');
  } finally { await db.close(); }
});

test('waitlist: marketing staff see how many wait for an opening inside three hours; nothing else', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_w', { startsAt: NOW + 90 * 60_000 });
    const marketing = await userRow(db, u.marketing);
    assert.ok(over(await readWaitlist(db, await userRow(db, u.owner), NOW)), 'the card is the marketing role\'s');
    assert.ok(over(await readWaitlist(db, marketing, NOW)), 'nobody waiting is not an event: no card');
    for (const [i, who] of [u.buyer, u.other].entries()) {
      await db.prepare("INSERT INTO drop_waitlist(id,launch_id,user_id,phone,whatsapp_opt_in,status,created_at,updated_at) VALUES(?,'lch_w',?,'+96550001111',1,'WAITING',?,?)").run(`w${i}`, who, iso(NOW), iso(NOW));
    }
    const s = st(await readWaitlist(db, marketing, NOW));
    assert.deepEqual([s.kind, s.phase, s.count, s.opensAt], ['waitlist', 'waiting', 2, toSwiftDate(NOW + 90 * 60_000)]);
    assert.ok(!JSON.stringify(s).includes('96550001111'));
    assert.ok(over(await readWaitlist(db, marketing, NOW + 2 * 3_600_000)), 'opened: the sale card takes over');
    await db.prepare("UPDATE launches SET starts_at=? WHERE id='lch_w'").run(iso(NOW + 5 * 3_600_000));
    assert.ok(over(await readWaitlist(db, marketing, NOW)), 'further than three hours is not yet');
  } finally { await db.close(); }
});

// ------------------------------------------------------------------------------------------------ one card per person

test('one card per person: the first of everything, and «N others» on it; a held card that is not first is ended', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c');
    await order(db, 'o_a', u.buyer, 'PAID', NOW - 60_000);
    await db.prepare("INSERT INTO supplier_profiles(id,user_id,commercial_name,category,verification_status,created_at,updated_at) VALUES('sp9',?,'x','c','PENDING',?,?)").run(u.buyer, iso(NOW), iso(NOW));
    const buyer = await userRow(db, u.buyer);
    const person = await personCards({ db, user: buyer, now: NOW, held: [orderKey('o_a'), 'verify'] });
    assert.equal(person.primary?.key, 'verify', 'verification outranks an order you only follow');
    assert.equal(person.others, 1);
    const shown = readingForHeld(person, 'verify');
    assert.equal(st(shown).others, 1);
    assert.ok(over(readingForHeld(person, orderKey('o_a'), new Set(['verify']))), 'the order card ends once the better card is held: one card on the screen');
    assert.ok(!over(readingForHeld(person, orderKey('o_a'), new Set([orderKey('o_a')]))), 'an older app never held the better card: the held card stays');
    assert.ok(over(readingForHeld(person, 'review')), 'a key that is not this person\'s is over');
  } finally { await db.close(); }
});

test('nobody is shown a card that is not theirs, whatever key a device names', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c');
    await order(db, 'o_x', u.buyer, 'PAID', NOW - 60_000);
    const other = await userRow(db, u.other), admin = await userRow(db, u.admin), buyer = await userRow(db, u.buyer);
    for (const key of ['decide', 'gates', 'review', 'verify', 'waitlist', orderKey('o_x'), mineKey('lch_c'), 'fulfil']) {
      assert.ok(over((await readCard({ db, user: other, now: NOW, held: [] }, key)).reading), `consumer ${key}`);
      assert.ok(over((await readCard({ db, user: admin, now: NOW, held: [] }, key)).reading) || key === 'decide', `admin ${key}`);
    }
    assert.ok(!(await readCard({ db, user: buyer, now: NOW, held: [] }, orderKey('o_x'))).reading.over, 'the buyer\'s own order');
    await db.prepare("UPDATE users SET status='SUSPENDED' WHERE id=?").run(u.buyer);
    assert.ok(over((await readCard({ db, user: { ...buyer, status: 'SUSPENDED' }, now: NOW, held: [] }, orderKey('o_x'))).reading));
  } finally { await db.close(); }
});

// ------------------------------------------------------------------------------------------------ dispatch

test('dispatch: an order card updates silently, ends with a short linger when handed over, and a Phase 1 launch card still behaves as before', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c');
    await order(db, 'o_a', u.buyer, 'PAID', NOW - 60_000);
    await addToken(db, 'act-order-1', HEX(100), u.buyer, orderKey('o_a'));
    const { sender, sent } = fakeSender();
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(sent.length, 1);
    const aps = sent[0].push.aps as Record<string, any>;
    assert.equal(aps.event, 'update'); assert.equal(sent[0].push.priority, 5); assert.equal(aps.alert, undefined);
    assert.equal(aps['content-state'].kind, 'order'); assert.equal(aps['content-state'].phase, 'received');
    assert.ok(!JSON.stringify(sent[0].push).includes('o_a'), 'the order id never rides the push');

    await db.prepare("UPDATE orders SET status='FULFILLED', updated_at=? WHERE id='o_a'").run(iso(NOW + 60_000));
    await dispatchLiveActivities({ db, sender, now: () => NOW + 120_000 });
    assert.equal(sent.length, 2);
    assert.equal((sent[1].push.aps as Record<string, any>).event, 'end');
    assert.equal((sent[1].push.aps as Record<string, any>)['content-state'].phase, 'delivered');
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS c FROM live_activity_tokens').get<{ c: number | string }>())?.c), 0);

    // A Phase 1 launch card held by a follower, with nothing else to show, is untouched by the new cards.
    await db.prepare("INSERT INTO creator_follows(user_id,creator_id,alerts_opt_in,created_at) VALUES(?,'cr_c',1,?)").run(u.other, iso(NOW));
    await addToken(db, 'act-launch-1', HEX(100, 'b'), u.other, 'launch:lch_c');
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    const last = sent[sent.length - 1].push.aps as Record<string, any>;
    assert.equal(last['content-state'].kind, 'launch'); assert.equal(last['content-state'].phase, 'live'); assert.equal(last['content-state'].others, undefined);
  } finally { await db.close(); }
});

test('dispatch: a second moment ends the card that is not first, and the first one says how many wait', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c');
    await order(db, 'o_a', u.buyer, 'PAID', NOW - 60_000);
    await db.prepare("INSERT INTO supplier_profiles(id,user_id,commercial_name,category,verification_status,created_at,updated_at) VALUES('sp8',?,'x','c','PENDING',?,?)").run(u.buyer, iso(NOW), iso(NOW));
    await addToken(db, 'act-order-2', HEX(100), u.buyer, orderKey('o_a'), null, NOW, 'dA');
    await addToken(db, 'act-verify-2', HEX(100, 'd'), u.buyer, 'verify', null, NOW, 'dA');
    const { sender, sent } = fakeSender();
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    const byToken = new Map(sent.map(s => [s.token, s.push.aps as Record<string, any>]));
    assert.equal(byToken.get(HEX(100))?.event, 'end', 'the order card gives way');
    assert.equal(byToken.get(HEX(100, 'd'))?.event, 'update');
    assert.equal(byToken.get(HEX(100, 'd'))?.['content-state'].others, 1);
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS c FROM live_activity_tokens').get<{ c: number | string }>())?.c), 1);
  } finally { await db.close(); }
});

test('the contract JSON pins the ranking table the Swift app holds', () => {
  const json = JSON.parse(readFileSync(new URL('../apple/NativeTests/Tests/NativeCoreTests/majal-live-contract.json', import.meta.url), 'utf8'));
  assert.deepEqual(json.rank, RANK);
  for (const [kind, phase, rel] of json.relevance as Array<[string, string, number]>) {
    assert.equal(relevance({ kind: kind as LiveContentState['kind'], phase: phase as LiveContentState['phase'], title: '', sold: 0, cap: 0, count: 0, alerts: 0 }), rel, `${kind}/${phase}`);
  }
});

test('gate complete: its own alert words and its own sound, never the sale-opening text', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db);
    await db.prepare("INSERT INTO contract_versions(id,collaboration_id,version_number,document_sha256,object_storage_key,status,created_at) VALUES('cv9','col_c',1,'h','k','FULLY_SIGNED',?)").run(iso(NOW));
    for (const k of ['productionRecipeApproved', 'productNamePriceApproved', 'packagingDataCompleted', 'productionLocationSelected']) {
      await db.prepare('INSERT INTO launch_gate_items(collaboration_id,gate_key,value,updated_by_user_id,updated_at) VALUES(?,?,1,?,?)').run('col_c', k, u.owner, iso(NOW));
    }
    await addToken(db, 'act-gates-1', HEX(100), u.owner, 'gates');
    const { sender, sent } = fakeSender();
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].push.priority, 10 - 5, 'first push at 6/7 is silent');
    await db.prepare('INSERT INTO launch_gate_items(collaboration_id,gate_key,value,updated_by_user_id,updated_at) VALUES(?,?,1,?,?)').run('col_c', 'settlementConfigApproved', u.owner, iso(NOW + 1000));
    // the owner has the app's alerts on: still a sound, because no other notification says this
    await db.prepare("INSERT INTO apns_device_tokens(token,user_id,created_at,updated_at) VALUES('t1',?,?,?)").run(u.owner, iso(NOW), iso(NOW));
    await dispatchLiveActivities({ db, sender, now: () => NOW + 60_000 });
    const aps = sent[1].push.aps as Record<string, any>;
    assert.equal(sent[1].push.priority, 10);
    assert.equal(aps.alert.title, GATES_READY_ALERT.title);
    assert.equal(aps.alert.sound, 'default');
    assert.notEqual(aps.alert.title, OPENED_ALERT.title);
    assert.ok(!JSON.stringify(aps.alert).includes('البيع'), 'never says a sale opened');
  } finally { await db.close(); }
});

test('old app, new server: a held card is not ended for a better one the app has not started; a held better one replaces it', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c');
    await db.prepare("INSERT INTO creator_follows(user_id,creator_id,alerts_opt_in,created_at) VALUES(?,'cr_c',1,?)").run(u.buyer, iso(NOW));
    await order(db, 'o_a', u.buyer, 'PAID', NOW - 60_000);
    await addToken(db, 'act-l-1', HEX(100), u.buyer, 'launch:lch_c', null, NOW, 'dA');
    const { sender, sent } = fakeSender();
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(sent.filter(s => (s.push.aps as any).event === 'end').length, 0, 'the order outranks the launch, but no app holds it yet');
    assert.equal((await db.prepare('SELECT COUNT(*) AS c FROM live_activity_tokens').get<{ c: number | string }>())?.c.toString(), '1');
    // the new app comes forward and starts the order card: now the launch gives way
    await addToken(db, 'act-o-1', HEX(100, 'e'), u.buyer, orderKey('o_a'), null, NOW, 'dA');
    await dispatchLiveActivities({ db, sender, now: () => NOW + 60_000 });
    assert.ok(sent.some(s => s.token === HEX(100) && (s.push.aps as any).event === 'end'));

    // marketing staff: the Phase 1 queue card stays, and a launch opening with nobody waiting is no waitlist card at all
    await db.prepare('UPDATE launches SET starts_at = ? WHERE id = ?').run(iso(NOW + 60 * 60_000), 'lch_c');
    await order(db, 'p1', u.other, 'PAID', NOW - 600_000);
    await addToken(db, 'act-f-1', HEX(100, 'f'), u.marketing, 'fulfil', 'org_c');
    const before = sent.length;
    await dispatchLiveActivities({ db, sender, now: () => NOW + 120_000 });
    const m = sent.slice(before).filter(s => s.token === HEX(100, 'f'));
    assert.ok(m.every(s => (s.push.aps as any).event !== 'end'), 'the queue card is not ended for a waitlist of zero');
  } finally { await db.close(); }
});

test('an ending is rendered with its linger even when something else is first; old queues and old gates are not events; the newer cards wake slowly', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c');
    await order(db, 'o_d', u.buyer, 'FULFILLED', NOW - 60_000);
    await db.prepare("INSERT INTO supplier_profiles(id,user_id,commercial_name,category,verification_status,created_at,updated_at) VALUES('sp7',?,'x','c','PENDING',?,?)").run(u.buyer, iso(NOW), iso(NOW));
    await addToken(db, 'act-o-d', HEX(100), u.buyer, orderKey('o_d'));
    await addToken(db, 'act-v-d', HEX(100, 'd'), u.buyer, 'verify');
    const { sender, sent } = fakeSender();
    const r = await dispatchLiveActivities({ db, sender, now: () => NOW });
    const end = sent.find(s => s.token === HEX(100))!.push.aps as Record<string, any>;
    assert.equal(end.event, 'end'); assert.equal(end['content-state'].phase, 'delivered'); assert.ok(end['dismissal-date'] > Math.floor(NOW / 1000), 'it lingers');
    assert.equal(r.nextWakeAt, NOW + WAKE_SLOW_MS, 'only newer cards are held: back off to the slow interval');

    // decide: the newest request is two days old
    await db.prepare("INSERT INTO recipe_access_grants(id,product_id,creator_id,organization_id,disclosure_level,status,purpose,requested_by_user_id,created_at,updated_at) VALUES('g9','prod_c','cr_c','org_c',1,'REQUESTED','x',?,?,?)").run(u.owner, iso(NOW - 48 * 3_600_000), iso(NOW));
    assert.ok(over(await readDecide(db, await userRow(db, u.creatorUser), NOW)), 'a request older than a day is not news');
    assert.ok(!over(await readDecide(db, await userRow(db, u.creatorUser), NOW - 47 * 3_600_000)));
    // gates: nothing changed for two days
    assert.ok(!over(await readGates(db, await userRow(db, u.owner), NOW)));
    assert.ok(over(await readGates(db, await userRow(db, u.owner), NOW + 3 * 86_400_000)), 'a gate stuck for days is not an event');
  } finally { await db.close(); }
});

test('a soon launch counts as a replacement only when the server will really start it on that device; held is per device', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db);
    await db.prepare("INSERT INTO launches(id,collaboration_id,product_id,organization_id,status,quantity_cap,starts_at,created_at,updated_at) VALUES('lch_s','col_c','prod_c','org_c','LIVE',10,?,?,?)").run(iso(NOW + 30 * 60_000), iso(NOW), iso(NOW));
    await db.prepare("INSERT INTO supplier_profiles(id,user_id,commercial_name,category,verification_status,created_at,updated_at) VALUES('sp8',?,'x','c','PENDING',?,?)").run(u.buyer, iso(NOW), iso(NOW));
    await db.prepare("INSERT INTO creator_follows(user_id,creator_id,alerts_opt_in,created_at) VALUES(?,'cr_c',0,?)").run(u.buyer, iso(NOW));
    await addToken(db, 'act-v', HEX(100), u.buyer, 'verify', null, NOW, 'dA');
    await addStart(db, 'dA', u.buyer);
    const { sender, sent } = fakeSender();
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.ok(!sent.some(s => s.token === HEX(100) && (s.push.aps as any).event === 'end'), 'follows without alerts: nothing will start, the verify card stays');
    // alerts on, but the start token is on another device: still nothing starts on dA
    await db.prepare('UPDATE creator_follows SET alerts_opt_in = 1 WHERE user_id = ?').run(u.buyer);
    await db.prepare('DELETE FROM live_activity_start_tokens').run();
    await addStart(db, 'dB', u.buyer);
    await dispatchLiveActivities({ db, sender, now: () => NOW + 1000 });
    assert.ok(!sent.some(s => s.token === HEX(100) && (s.push.aps as any).event === 'end'), 'no start token on this device: the verify card stays');
    // alerts on and a start token on this device: the launch is pushed there, so verify gives way
    await addStart(db, 'dA', u.buyer);
    // two hours away: remoteStarts only pushes inside the last hour, so nothing starts yet and the verify card stays
    await db.prepare('UPDATE launches SET starts_at = ? WHERE id = ?').run(iso(NOW + 2 * 3_600_000), 'lch_s');
    await dispatchLiveActivities({ db, sender, now: () => NOW + 2000 });
    assert.ok(!sent.some(s => s.token === HEX(100) && (s.push.aps as any).event === 'end'), 'a launch 2 h away is not push-started yet: the verify card stays');
    // a start already claimed for this device and launch will not come again
    await db.prepare('UPDATE launches SET starts_at = ? WHERE id = ?').run(iso(NOW + 30 * 60_000), 'lch_s');
    await db.prepare("INSERT INTO live_activity_starts(device_id,card_key,user_id,ticket_hash,created_at,expires_at) VALUES('dA','launch:lch_s',?,'h',?,?)").run(u.buyer, iso(NOW), iso(NOW + 3_600_000));
    await dispatchLiveActivities({ db, sender, now: () => NOW + 3000 });
    assert.ok(!sent.some(s => s.token === HEX(100) && (s.push.aps as any).event === 'end'), 'already claimed: it will not come again, the verify card stays');
    await db.prepare('DELETE FROM live_activity_starts').run();
    await dispatchLiveActivities({ db, sender, now: () => NOW + 4000 });
    assert.ok(sent.some(s => s.token === HEX(100) && (s.push.aps as any).event === 'end'), '30 min away with a start token and alerts on: it will start here, so verify gives way');
  } finally { await db.close(); }
});

test('mixed devices: the device that holds the better card is not a reason to end the older card on the other', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_c');
    await db.prepare("INSERT INTO creator_follows(user_id,creator_id,alerts_opt_in,created_at) VALUES(?,'cr_c',1,?)").run(u.buyer, iso(NOW));
    await order(db, 'o_a', u.buyer, 'PAID', NOW - 60_000);
    await addToken(db, 'act-o', HEX(100, 'a'), u.buyer, orderKey('o_a'), null, NOW, 'dA');
    await addToken(db, 'act-l-A', HEX(100, 'b'), u.buyer, 'launch:lch_c', null, NOW, 'dA');
    await addToken(db, 'act-l-B', HEX(100, 'c'), u.buyer, 'launch:lch_c', null, NOW, 'dB');
    const { sender, sent } = fakeSender();
    await dispatchLiveActivities({ db, sender, now: () => NOW });
    const ended = (t: string) => sent.some(s => s.token === t && (s.push.aps as any).event === 'end');
    assert.ok(ended(HEX(100, 'b')), 'device A holds the order card: its launch card ends');
    assert.ok(!ended(HEX(100, 'c')), 'device B (an old app) holds only the launch card: it stays');
  } finally { await db.close(); }
});

test('the waitlist opening is a wake-up of its own; a gate verified by the organisation brings the card back', async () => {
  const db = await openTestDatabase();
  try {
    const u = await world(db); await launch(db, 'lch_w', { startsAt: NOW + 87 * 60_000 });
    await db.prepare("INSERT INTO drop_waitlist(id,launch_id,user_id,phone,whatsapp_opt_in,status,created_at,updated_at) VALUES('w1','lch_w',?,'+96550001111',1,'WAITING',?,?)").run(u.buyer, iso(NOW), iso(NOW));
    await addToken(db, 'act-w', HEX(100), u.marketing, 'waitlist', 'org_c', NOW, 'dA');
    const { sender } = fakeSender();
    const r = await dispatchLiveActivities({ db, sender, now: () => NOW });
    assert.equal(r.nextWakeAt, NOW + WAKE_SLOW_MS, 'the slow wake comes first');
    const r2 = await dispatchLiveActivities({ db, sender, now: () => NOW + 80 * 60_000 });
    assert.equal(r2.nextWakeAt, NOW + 87 * 60_000, 'near the opening the opening itself is the next wake, not 15 minutes later');

    const old = iso(NOW - 3 * 86_400_000);
    await db.prepare('UPDATE collaborations SET updated_at = ? WHERE id = ?').run(old, 'col_c');
    await db.prepare('UPDATE organizations SET updated_at = ? WHERE id = ?').run(old, 'org_c');
    const owner = await userRow(db, u.owner);
    assert.ok(over(await readGates(db, owner, NOW)), 'nothing changed for three days');
    await db.prepare('UPDATE organizations SET updated_at = ? WHERE id = ?').run(iso(NOW), 'org_c');
    assert.ok(!over(await readGates(db, owner, NOW)), 'the organisation was verified just now: the card is back');
  } finally { await db.close(); }
});
