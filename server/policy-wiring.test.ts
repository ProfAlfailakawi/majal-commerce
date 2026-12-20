import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { AddressInfo } from 'node:net';
import { AuthConfig, createAuthRouter, createUser } from './auth';
import { MajalDatabase, openMajalDatabase } from './database';
import { createOrdersRouter, createPublicReviewsRouter } from './orders';
import { PaymentGateway, PaymentRegistry } from './payments';
import { POLICY_DEFAULTS, POLICY_LIMITS, readPolicy } from './admin-overview';
import { PAYMENT_HOLD_MINUTES } from './checkout';
import { createDomainRouter } from './domain';
import { createPublicRegistration } from './auth';
import { randomBytes } from 'node:crypto';

/*
 * Checkout v2 + Drop operations: server-side validation (phone/branch/zone/slot), DB-level
 * per-branch stock reservation with auto cutoff, pending-payment holds that release stock
 * on expiry or failed payment, and the commerce-ops endpoints built on the same model.
 */

const fixturePassword = (tag: string) => ['Majal', tag, '2026!'].join('-');
const config: AuthConfig = {
  production: false,
  sessionSecret: 'test-session-secret-that-is-long-enough-123456',
  encryptionKey: 'test-encryption-key-that-is-long-enough-12345',
  sessionHours: 8,
  cookieName: 'majal_session',
  csrfCookieName: 'majal_csrf'
};

let refCounter = 0;
class StubGateway implements PaymentGateway {
  readonly provider = 'STUB';
  readonly configured = true;
  async createIntent() {
    refCounter += 1;
    return { providerReference: `pref_${refCounter}`, status: 'REDIRECT_REQUIRED' as const, checkoutUrl: 'https://pay.example.test/checkout' };
  }
  async verifyWebhook(): Promise<never> { throw new Error('NOT_USED'); }
}
const registry: PaymentRegistry = {
  active: new StubGateway(),
  readiness: { configured: true, provider: 'STUB', missing: [], settlementCurrency: 'KWD', contractVersion: 'test' }
};

async function seed(db: MajalDatabase) {
  const now = new Date().toISOString();
  const creator = await createUser(db, { name: 'Creator', email: 'creator@checkout.test', password: fixturePassword('Creator'), role: 'CREATOR' });
  await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,created_at,updated_at) VALUES('cr_k',?,'نورة','bakery',?,?)").run(creator.id, now, now);
  await db.prepare("UPDATE users SET creator_id='cr_k' WHERE id=?").run(creator.id);
  await db.prepare(`INSERT INTO organizations(id,commercial_name,organization_type,verification_status,branches_json,created_at,updated_at)
    VALUES('org_k','مطبخ الشرق','HOST','VERIFIED',?,?,?)`).run(JSON.stringify([
    { id: 'br_salmiya', name: 'السالمية', area: 'حولي', isActive: true },
    { id: 'br_jahra', name: 'الجهراء', area: 'الجهراء', isActive: true },
    { id: 'br_closed', name: 'مغلق', area: 'x', isActive: false }
  ]), now, now);
  await db.prepare(`INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,allergens_json,dietary_tags_json,created_at,updated_at)
    VALUES('prod_k','cr_k','مجبوس','MAIN','desc','LIVE_DROP',500,3500,'["سمسم"]','["HALAL"]',?,?)`).run(now, now);
  await db.prepare("INSERT INTO collaborations(id,product_id,creator_id,organization_id,stage,created_at,updated_at) VALUES('col_k','prod_k','cr_k','org_k','LIVE',?,?)").run(now, now);
  // 3.500 KWD per unit, 15% creator royalty, 10% platform fee.
  await db.prepare("INSERT INTO offer_versions(id,collaboration_id,version_number,sender_user_id,selling_price_fils,creator_royalty_basis_points,platform_fee_basis_points,status,terms_json,created_at) VALUES('off_k','col_k',1,?,3500,1500,1000,'ACCEPTED','{}',?)").run(creator.id, now);
  await db.prepare("INSERT INTO launches(id,collaboration_id,product_id,organization_id,status,quantity_cap,starts_at,created_at,updated_at) VALUES('lch_k','col_k','prod_k','org_k','LIVE',100,?,?,?)").run(now, now, now);
  return { creatorEmail: 'creator@checkout.test' };
}

interface Harness { baseUrl: string; db: MajalDatabase; close: () => Promise<void> }
async function harness(): Promise<Harness> {
  const db = await openMajalDatabase({ filename: ':memory:' });
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', createAuthRouter(db, config));
  app.use('/api/v1/orders', createOrdersRouter(db, config, registry));
  app.use('/api/v1/public', createPublicReviewsRouter(db));
  app.use('/api/v1/domain', createDomainRouter(db, config));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await seed(db);
  return { baseUrl, db, close: async () => { await new Promise<void>(r => server.close(() => r())); await db.close(); } };
}

interface Session { cookie: string; csrf: string; userId: string }
let emailCounter = 0;
async function register(baseUrl: string): Promise<Session> {
  emailCounter += 1;
  const response = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test Person', email: `user${emailCounter}@checkout.test`, phone: '+96550000000', password: fixturePassword('Buyer'), termsAccepted: true, privacyAccepted: true })
  });
  assert.equal(response.status, 201);
  const body = await response.json() as { csrfToken: string; user: { id: string } };
  return { cookie: response.headers.getSetCookie().map(e => e.split(';')[0]).join('; '), csrf: body.csrfToken, userId: body.user.id };
}
async function login(baseUrl: string, email: string, password: string): Promise<Session> {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(response.status, 200);
  const body = await response.json() as { csrfToken: string; user: { id: string } };
  return { cookie: response.headers.getSetCookie().map(e => e.split(';')[0]).join('; '), csrf: body.csrfToken, userId: body.user.id };
}
async function hostSession(h: Harness, role = 'HOST_OWNER') {
  const s = await register(h.baseUrl);
  await h.db.prepare("INSERT INTO organization_memberships(organization_id,user_id,role,status,created_at) VALUES('org_k',?,?,'ACTIVE',?)").run(s.userId, role, new Date().toISOString());
  await h.db.prepare("UPDATE users SET role=?, host_business_id='org_k' WHERE id=?").run(role, s.userId);
  return s;
}
const call = (h: Harness, method: string, path: string, session?: Session, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${h.baseUrl}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(session ? { cookie: session.cookie, 'x-csrf-token': session.csrf } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
let keyCounter = 0;
const order = (h: Harness, s: Session, body: Record<string, unknown>) =>
  call(h, 'POST', '/api/v1/orders', s, { launchId: 'lch_k', units: 1, contactPhone: '+965 5000 0000', branchId: 'br_salmiya', ...body }, { 'idempotency-key': `checkout-key-${++keyCounter}-000000` });


const setPolicy = (db: MajalDatabase, key: string, value: number | string) =>
  db.prepare('INSERT INTO platform_policy(key, value, updated_at, updated_by_user_id) VALUES(?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value, new Date().toISOString());

test('policy defaults are identical to the constants the code used before', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    const p = await readPolicy(db);
    assert.equal(p.maxOrderUnits, 20);
    assert.equal(p.paymentHoldMinutes, 15);
    assert.equal(p.paymentHoldMinutes, PAYMENT_HOLD_MINUTES);
    assert.equal(p.platformFeeCapPercent, 30);
    assert.equal(POLICY_DEFAULTS.platformFeeCapPercent * 100, 3000, 'the old hard-coded 3000 basis points');
    for (const [key, [lo, hi]] of Object.entries(POLICY_LIMITS)) {
      const d = POLICY_DEFAULTS[key as keyof typeof POLICY_DEFAULTS];
      assert.ok(d >= lo && d <= hi, `${key} default sits inside its own range`);
    }
  } finally { await db.close(); }
});

test('a stored policy value outside its range or not a number is ignored (default stands)', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    await setPolicy(db, 'maxOrderUnits', 5000);
    await setPolicy(db, 'paymentHoldMinutes', 'abc');
    await setPolicy(db, 'platformFeeCapPercent', 45);
    const p = await readPolicy(db);
    assert.equal(p.maxOrderUnits, 20);
    assert.equal(p.paymentHoldMinutes, 15);
    assert.equal(p.platformFeeCapPercent, 30);
    await setPolicy(db, 'maxOrderUnits', 7);
    assert.equal((await readPolicy(db)).maxOrderUnits, 7);
  } finally { await db.close(); }
});

test('orders: default 20-unit limit and 15-minute hold are unchanged; policy edits take effect', async () => {
  const h = await harness();
  try {
    const buyer = await register(h.baseUrl);
    const tooMany = await order(h, buyer, { units: 21 });
    assert.equal(tooMany.status, 400);
    const tooManyBody = await tooMany.json() as { code: string; error: string };
    assert.equal(tooManyBody.code, 'INVALID_UNITS');
    assert.match(tooManyBody.error, /20/);

    const ok = await order(h, buyer, { units: 20 });
    assert.equal(ok.status, 201);
    const okBody = await ok.json() as { holdExpiresAt: string };
    const row = await h.db.prepare('SELECT created_at, hold_expires_at FROM orders ORDER BY created_at DESC LIMIT 1').get<{ created_at: string; hold_expires_at: string }>();
    assert.equal(Date.parse(row!.hold_expires_at) - Date.parse(row!.created_at), 15 * 60_000, 'default hold is exactly 15 minutes');
    assert.equal(okBody.holdExpiresAt, row!.hold_expires_at);

    await setPolicy(h.db, 'maxOrderUnits', 3);
    await setPolicy(h.db, 'paymentHoldMinutes', 30);
    const buyer2 = await register(h.baseUrl);
    assert.equal((await order(h, buyer2, { units: 4 })).status, 400);
    assert.equal((await order(h, buyer2, { units: 3 })).status, 201);
    const row2 = await h.db.prepare('SELECT created_at, hold_expires_at FROM orders WHERE consumer_user_id = ? ORDER BY created_at DESC LIMIT 1').get<{ created_at: string; hold_expires_at: string }>(buyer2.userId);
    assert.equal(Date.parse(row2!.hold_expires_at) - Date.parse(row2!.created_at), 30 * 60_000);
  } finally { await h.close(); }
});

test('offers: the fee cap defaults to 30% (3000 bp) and follows the policy', async () => {
  const h = await harness();
  try {
    const password = `${randomBytes(12).toString('base64url')}-Aa1!`;
    const host = await createPublicRegistration(h.db, { name: 'مالك', email: 'owner@cap.test', phone: '+96550000301', password, role: 'HOST_OWNER' }, { commercialName: 'مطبخ', businessType: 'CENTRAL_KITCHEN' });
    const creator = await createPublicRegistration(h.db, { name: 'مبدع', email: 'creator@cap.test', phone: '+96550000302', password, role: 'CREATOR' });
    void host;
    const now = new Date().toISOString();
    const cr = (await h.db.prepare('SELECT creator_id FROM users WHERE id=?').get<{ creator_id: string }>(creator.id))!.creator_id;
    await h.db.prepare(`INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,is_secret_recipe,created_at,updated_at) VALUES('prd_cap',?,?,?,?,'READY_FOR_PITCH',1000,2500,1,?,?)`)
      .run(cr, 'منتج', 'FOOD', 'وصف المنتج للاختبار', now, now);
    const owner = await login(h.baseUrl, 'owner@cap.test', password);
    const req = await call(h, 'POST', '/api/v1/domain/recipe-access', owner, { productId: 'prd_cap', disclosureLevel: 2, purpose: 'تقييم الجدوى' }, { 'idempotency-key': 'cap-recipe-key-0001' });
    assert.equal(req.status, 201, await req.clone().text());
    const collabId = ((await req.json()) as { collaborationId: string }).collaborationId;
    let n = 0;
    const offer = (platformFeeBasisPoints: number) => call(h, 'POST', `/api/v1/domain/collaborations/${collabId}/offers`, owner,
      { sellingPriceFils: 2500, creatorRoyaltyBasisPoints: 1500, platformFeeBasisPoints }, { 'idempotency-key': `cap-offer-key-${++n}-0001` });
    assert.equal((await offer(3001)).status, 400, 'above 30% is refused by default');
    assert.equal((await offer(3000)).status, 201, '30% is still accepted by default');
    await setPolicy(h.db, 'platformFeeCapPercent', 10);
    assert.equal((await offer(1001)).status, 400, 'a lowered cap refuses 10.01%');
    assert.equal((await offer(1000)).status, 201, 'a lowered cap accepts exactly 10%');
  } finally { await h.close(); }
});
