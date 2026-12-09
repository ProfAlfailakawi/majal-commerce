import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { AddressInfo } from 'node:net';
import { createAuthRouter, createPublicRegistration, createUser } from './auth';
import { createDomainRouter } from './domain';
import { openTestDatabase } from './test-db';

/**
 * Offer routes follow MANAGE_OFFERS (src/lib/permissions.ts): on the host side only HOST_OWNER
 * may create/counter or accept an offer — the web shows OfferBuilder only with that permission.
 * Other host roles get 403 even though they are collaboration parties. The creator side is unchanged.
 */
const config = {
  production: false, sessionSecret: 'test-session-secret-that-is-long-enough-123456',
  encryptionKey: 'test-encryption-key-that-is-long-enough-12345', sessionHours: 8, cookieName: 'majal_session', csrfCookieName: 'majal_csrf'
};
const password = `${randomBytes(12).toString('base64url')}-Aa1!`;
interface Session { cookie: string; csrf: string }
const TEAM_ROLES = ['HOST_OPERATIONS', 'HOST_CHEF', 'HOST_FINANCE', 'HOST_MARKETING', 'HOST_SUPPORT'] as const;

test('offer create/counter/accept: host side needs MANAGE_OFFERS (HOST_OWNER); creator unchanged', async () => {
  const db = await openTestDatabase();
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', createAuthRouter(db, config));
  app.use('/api/v1/domain', createDomainRouter(db, config));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const login = async (email: string): Promise<Session> => {
    const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    assert.equal(r.status, 200, email);
    return { cookie: r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '), csrf: ((await r.json()) as { csrfToken: string }).csrfToken };
  };
  let keyNo = 0;
  const call = (s: Session, path: string, body: unknown = {}) => fetch(`${base}/domain${path}`, {
    method: 'POST', headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, 'content-type': 'application/json', 'idempotency-key': `idem-key-${++keyNo}-${randomBytes(4).toString('hex')}` }, body: JSON.stringify(body)
  });
  const terms = { sellingPriceFils: 2500, creatorRoyaltyBasisPoints: 1500, platformFeeBasisPoints: 500 };
  try {
    const host = await createPublicRegistration(db, { name: 'مالك', email: 'owner@offers.test', phone: '+96550000101', password, role: 'HOST_OWNER' }, { commercialName: 'مطبخ', businessType: 'CENTRAL_KITCHEN' });
    const creator = await createPublicRegistration(db, { name: 'مبدع', email: 'creator@offers.test', phone: '+96550000102', password, role: 'CREATOR' });
    const orgId = (await db.prepare('SELECT host_business_id FROM users WHERE id=?').get<{ host_business_id: string }>(host.id))!.host_business_id;
    assert.ok(orgId, 'the owner registration provisions a facility');
    for (const [i, role] of TEAM_ROLES.entries()) {
      const member = await createUser(db, { name: `عضو ${i}`, email: `${role.toLowerCase()}@offers.test`, phone: `+9655000020${i}`, password, role, hostBusinessId: orgId });
      await db.prepare("INSERT INTO organization_memberships(organization_id,user_id,role,status,created_at) VALUES(?,?,?,'ACTIVE',?)").run(orgId, member.id, role, new Date().toISOString());
    }
    const now = new Date().toISOString();
    await db.prepare(`INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,is_secret_recipe,created_at,updated_at) VALUES('prd_o',?,?,?,?,'READY_FOR_PITCH',1000,2500,1,?,?)`)
      .run(creator.creator_id, 'منتج', 'FOOD', 'وصف المنتج للاختبار', now, now);
    const owner = await login('owner@offers.test');
    const c = await login('creator@offers.test');
    const team = Object.fromEntries(await Promise.all(TEAM_ROLES.map(async role => [role, await login(`${role.toLowerCase()}@offers.test`)] as const)));

    const req = await call(owner, '/recipe-access', { productId: 'prd_o', disclosureLevel: 2, purpose: 'تقييم الجدوى' });
    assert.equal(req.status, 201, await req.clone().text());
    const collabId = ((await req.json()) as { collaborationId: string }).collaborationId;
    const offerCount = async () => Number((await db.prepare('SELECT COUNT(*) AS n FROM offer_versions WHERE collaboration_id=?').get<{ n: number | string }>(collabId))!.n);

    // Create: every non-owner host role is refused with the standard error shape, and nothing is written.
    for (const role of TEAM_ROLES) {
      const r = await call(team[role], `/collaborations/${collabId}/offers`, terms);
      assert.equal(r.status, 403, `${role} must not create an offer`);
      assert.equal(((await r.json()) as { code?: string }).code, 'FORBIDDEN');
    }
    assert.equal(await offerCount(), 0);

    const ownerOffer = await call(owner, `/collaborations/${collabId}/offers`, terms);
    assert.equal(ownerOffer.status, 201, await ownerOffer.clone().text());

    // Creator counter-offer (creator side unchanged).
    const counter = await call(c, `/collaborations/${collabId}/offers`, { ...terms, creatorRoyaltyBasisPoints: 2000 });
    assert.equal(counter.status, 201, await counter.clone().text());
    const counterId = ((await counter.json()) as { id: string }).id;

    // Accept: non-owner host roles are refused; the offer stays pending and no contract is created.
    for (const role of TEAM_ROLES) {
      const r = await call(team[role], `/collaborations/${collabId}/offers/${counterId}/accept`);
      assert.equal(r.status, 403, `${role} must not accept an offer`);
      assert.equal(((await r.json()) as { code?: string }).code, 'FORBIDDEN');
    }
    assert.equal((await db.prepare('SELECT status FROM offer_versions WHERE id=?').get<{ status: string }>(counterId))!.status, 'PENDING');
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM contract_versions WHERE collaboration_id=?').get<{ n: number | string }>(collabId))!.n), 0);

    const accepted = await call(owner, `/collaborations/${collabId}/offers/${counterId}/accept`);
    assert.equal(accepted.status, 200, await accepted.clone().text());
  } finally {
    server.close();
    await db.close();
  }
});
