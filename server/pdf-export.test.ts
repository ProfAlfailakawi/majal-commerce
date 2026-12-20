import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { rateLimit } from 'express-rate-limit';
import { createAuthRouter, createPublicRegistration, createUser } from './auth';
import { createDomainRouter } from './domain';
import { createOrdersRouter } from './orders';
import { openMajalDatabase } from './database';
import { openTestDatabase } from './test-db';
import { PaymentRegistry } from './payments';
import { renderPdf, visualPieces } from './pdf-export';
import { contractPdfModel, orderPdfModel, kwd } from './pdf-documents';
import { DEMO_HEADER, createDemoAwareDb, createDemoRegistry, createDemoRouter, demoContext, demoGuard } from './demo-sandbox';

/*
 * PDF export: the layout engine (Arabic shaping + bidi order + embedded font), the two documents, the routes' access rules
 * and audit trail, and the demo endpoint. Text extraction needs no external tool: the checks read the PDF's own structure.
 */
const config = {
  production: false, sessionSecret: 'test-session-secret-that-is-long-enough-123456',
  encryptionKey: 'test-encryption-key-that-is-long-enough-12345', sessionHours: 8, cookieName: 'majal_session', csrfCookieName: 'majal_csrf'
};
const password = `${randomBytes(12).toString('base64url')}-Aa1!`;
const registry = { active: { provider: 'STUB', configured: false } as never, readiness: { configured: false, provider: 'STUB', missing: [], settlementCurrency: 'KWD', contractVersion: 'test' } } as unknown as PaymentRegistry;
const raw = (buffer: Buffer) => buffer.toString('latin1');

test('the engine embeds Tajawal as a subset and produces a multi-page A4 PDF', async () => {
  const long = Array.from({ length: 80 }, (_, i) => `البند رقم ${i + 1}: يلتزم الطرف الثاني بالنسخة التشغيلية المتفق عليها وبالمتطلبات النظامية.`).join('\n');
  const pdf = await renderPdf({ title: 'اختبار', meta: [['رقم', 'abc']], blocks: [{ type: 'para', text: long }], footer: 'f' });
  const text = raw(pdf);
  assert.ok(text.startsWith('%PDF-'), 'a PDF header');
  assert.match(text, /\/BaseFont\s*\/[A-Z]{6}\+Tajawal/, 'the Tajawal face is embedded as a subset');
  assert.ok((text.match(/\/Type\s*\/Page\b/g) ?? []).length >= 2, 'long text flows onto a second page');
  assert.match(text, /\/MediaBox\s*\[\s*0\s+0\s+595\.28\s+841\.89\s*\]/, 'A4');
  assert.match(text, /\/ToUnicode/, 'text stays selectable and searchable');
});

test('bidi: right-to-left runs are reordered visually, digits stay left-to-right, brackets mirror', () => {
  // Logical «سعر 15% للوحدة»: visually, left to right: للوحدة, %, 15, سعر (digits after Arabic letters are Arabic numbers,
  // so the sign stays on the right-to-left side of them, exactly as a browser draws it).
  const pieces = visualPieces('سعر 15% للوحدة', true).map(p => p.text.trim()).filter(Boolean);
  assert.deepEqual(pieces, ['للوحدة', '%', '15', 'سعر']);
  // A Latin word inside Arabic keeps its letters in reading order.
  assert.ok(visualPieces('ملف Majal الجديد', true).some(p => p.text === 'Majal'));
  // Brackets: the logical opening bracket sits on the right and is drawn mirrored, so left to right the line reads «(المبدع) الطرف».
  assert.deepEqual(visualPieces('الطرف (المبدع)', true).map(p => p.text), ['(', 'المبدع', ') ', 'الطرف']);
  // Pure Latin in an Arabic paragraph is one left-to-right piece.
  assert.equal(visualPieces('ctr_123', true).length, 1);
});

test('documents: contract and order carry the right facts and hide what a role may not see', () => {
  const contract = contractPdfModel({
    id: 'ctr_1', versionNumber: 2, status: 'FULLY_SIGNED', createdAt: '2026-12-20T10:00:00Z', documentSha256: 'a'.repeat(64),
    creatorName: 'نورة', hostName: 'مطبخ الشرق', terms: { sellingPriceFils: 3500, creatorRoyaltyBasisPoints: 1500, platformFeeBasisPoints: 500 },
    signatures: [{ side: 'CREATOR', signedAt: '2026-12-20T10:05:00Z', evidenceSha256: 'e'.repeat(64) }, { side: 'HOST', signedAt: '2026-12-20T10:06:00Z', evidenceSha256: 'f'.repeat(64) }], showEvidence: false
  });
  const flat = JSON.stringify(contract);
  assert.ok(flat.includes('3.500 د.ك') && flat.includes('15%') && flat.includes('5%'));
  assert.ok(!flat.includes('e'.repeat(64)), 'signature evidence is not printed unless the role may see it');
  const withEvidence = JSON.stringify(contractPdfModel({ id: 'c', versionNumber: 1, status: 'DRAFT', createdAt: '2026-12-20T10:00:00Z', creatorName: 'a', hostName: 'b', terms: { sellingPriceFils: 1000, creatorRoyaltyBasisPoints: 100, platformFeeBasisPoints: 100 }, signatures: [{ side: 'HOST', signedAt: '2026-12-20T10:06:00Z', evidenceSha256: 'f'.repeat(64) }], showEvidence: true }));
  assert.ok(withEvidence.includes('f'.repeat(64)));
  const order = JSON.stringify(orderPdfModel({ id: 'ord_1', createdAt: '2026-12-20T10:00:00Z', status: 'PENDING_PAYMENT', productName: 'مجبوس', hostName: 'مطبخ', units: 3, unitPriceFils: 3500, deliveryFeeFils: 750, totalFils: 11250, fulfillmentType: 'DELIVERY' }));
  assert.ok(order.includes('11.250 د.ك') && order.includes('رسوم التوصيل') && order.includes('بانتظار الدفع') && order.includes('ليس إثبات دفع'));
  assert.equal(kwd(1), '0.001 د.ك');
});

test('contract PDF: parties and admins get it, others get 404, deal-terms-blind roles are refused, every export is audited', async () => {
  const db = await openTestDatabase();
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', createAuthRouter(db, config));
  app.use('/api/v1/domain', createDomainRouter(db, config));
  app.use('/api/v1/orders', createOrdersRouter(db, config, registry));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const login = async (email: string) => {
    const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    assert.equal(r.status, 200, email);
    return r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  };
  try {
    const now = new Date().toISOString();
    const owner = await createPublicRegistration(db, { name: 'مالك', email: 'owner@pdf.test', phone: '+96550000401', password, role: 'HOST_OWNER' }, { commercialName: 'مطبخ الشرق', businessType: 'CENTRAL_KITCHEN' });
    const creator = await createPublicRegistration(db, { name: 'نورة', email: 'creator@pdf.test', phone: '+96550000402', password, role: 'CREATOR' });
    const stranger = await createPublicRegistration(db, { name: 'غريب', email: 'stranger@pdf.test', phone: '+96550000403', password, role: 'CREATOR' });
    const orgId = (await db.prepare('SELECT host_business_id FROM users WHERE id=?').get<{ host_business_id: string }>(owner.id))!.host_business_id;
    const crId = (await db.prepare('SELECT creator_id FROM users WHERE id=?').get<{ creator_id: string }>(creator.id))!.creator_id;
    for (const role of ['HOST_MARKETING', 'HOST_FINANCE'] as const) {
      const member = await createUser(db, { name: role, email: `${role.toLowerCase()}@pdf.test`, phone: `+9655000050${role.length % 10}`, password, role, hostBusinessId: orgId });
      await db.prepare("INSERT INTO organization_memberships(organization_id,user_id,role,status,created_at) VALUES(?,?,?,'ACTIVE',?)").run(orgId, member.id, role, now);
    }
    await createUser(db, { name: 'Admin', email: 'admin@pdf.test', password, role: 'ADMIN' });
    await db.prepare(`INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,created_at,updated_at) VALUES('prd_pdf',?,'مجبوس','MAIN','desc','LIVE_DROP',500,3500,?,?)`).run(crId, now, now);
    await db.prepare("INSERT INTO collaborations(id,product_id,creator_id,organization_id,stage,created_at,updated_at) VALUES('col_pdf','prd_pdf',?,?,'SIGNED',?,?)").run(crId, orgId, now, now);
    await db.prepare("INSERT INTO offer_versions(id,collaboration_id,version_number,sender_user_id,selling_price_fils,creator_royalty_basis_points,platform_fee_basis_points,status,terms_json,created_at) VALUES('off_pdf','col_pdf',1,?,3500,1500,500,'ACCEPTED',?,?)").run(owner.id, JSON.stringify({ notes: 'ملاحظة العرض', termMonths: 12 }), now);
    await db.prepare("INSERT INTO contract_versions(id,collaboration_id,version_number,document_sha256,object_storage_key,status,created_at) VALUES('ctr_pdf','col_pdf',1,?, 'k','FULLY_SIGNED',?)").run('d'.repeat(64), now);

    const get = async (email: string, path: string) => fetch(`${base}${path}`, { headers: { cookie: await login(email) } });
    const ownerRes = await get('owner@pdf.test', '/domain/contracts/ctr_pdf/pdf');
    assert.equal(ownerRes.status, 200);
    assert.equal(ownerRes.headers.get('content-type'), 'application/pdf');
    assert.match(ownerRes.headers.get('content-disposition') ?? '', /attachment; filename="majal-contract-ctr_pdf\.pdf"/);
    assert.equal(ownerRes.headers.get('cache-control'), 'no-store');
    assert.ok(raw(Buffer.from(await ownerRes.arrayBuffer())).startsWith('%PDF-'));
    assert.equal((await get('creator@pdf.test', '/domain/contracts/ctr_pdf/pdf')).status, 200);
    assert.equal((await get('admin@pdf.test', '/domain/contracts/ctr_pdf/pdf')).status, 200);
    assert.equal((await get('host_finance@pdf.test', '/domain/contracts/ctr_pdf/pdf')).status, 200);
    assert.equal((await get('stranger@pdf.test', '/domain/contracts/ctr_pdf/pdf')).status, 404, 'another creator learns nothing');
    assert.equal((await get('host_marketing@pdf.test', '/domain/contracts/ctr_pdf/pdf')).status, 404, 'marketing has no deal-terms screen, so no export');
    assert.equal((await get('owner@pdf.test', '/domain/contracts/ctr_missing/pdf')).status, 404);
    const audited = await db.prepare("SELECT COUNT(*) AS n FROM domain_audit_events WHERE action='CONTRACT_PDF_EXPORTED' AND entity_id='ctr_pdf'").get<{ n: number | string }>();
    assert.equal(Number(audited!.n), 4, 'one audit row per successful export');
    void stranger;

    // Orders: buyer, facility roles, admin; strangers and marketing get 404.
    const buyer = await createPublicRegistration(db, { name: 'مشتري', email: 'buyer@pdf.test', phone: '+96550000404', password, role: 'CONSUMER' });
    await createPublicRegistration(db, { name: 'آخر', email: 'other@pdf.test', phone: '+96550000405', password, role: 'CONSUMER' });
    await db.prepare("INSERT INTO launches(id,collaboration_id,product_id,organization_id,status,quantity_cap,starts_at,created_at,updated_at) VALUES('lch_pdf','col_pdf','prd_pdf',?,'LIVE',50,?,?,?)").run(orgId, now, now, now);
    await db.prepare("INSERT INTO orders(id,launch_id,consumer_user_id,units,unit_price_fils,total_fils,status,contact_phone,created_at,updated_at) VALUES('ord_pdf','lch_pdf',?,2,3500,7000,'PAID','+96550000000',?,?)").run(buyer.id, now, now);
    assert.equal((await get('buyer@pdf.test', '/orders/ord_pdf/pdf')).status, 200);
    assert.equal((await get('owner@pdf.test', '/orders/ord_pdf/pdf')).status, 200);
    assert.equal((await get('host_finance@pdf.test', '/orders/ord_pdf/pdf')).status, 200);
    assert.equal((await get('admin@pdf.test', '/orders/ord_pdf/pdf')).status, 200);
    assert.equal((await get('other@pdf.test', '/orders/ord_pdf/pdf')).status, 404);
    assert.equal((await get('host_marketing@pdf.test', '/orders/ord_pdf/pdf')).status, 404);
    assert.equal((await get('buyer@pdf.test', '/orders/ord_nope/pdf')).status, 404);
    const ordAudit = await db.prepare("SELECT COUNT(*) AS n FROM domain_audit_events WHERE action='ORDER_PDF_EXPORTED' AND entity_id='ord_pdf'").get<{ n: number | string }>();
    assert.equal(Number(ordAudit!.n), 4);
    assert.equal((await fetch(`${base}/orders/ord_pdf/pdf`)).status, 401, 'signed-out callers are refused');
  } finally { server.close(); await db.close(); }
});

test('demo endpoint: needs a live sandbox, clamps its input, renders both kinds, and is capped', async () => {
  const SECRET = 'unit-test-server-secret-that-is-at-least-32-chars';
  const real = await openTestDatabase();
  const reg = createDemoRegistry({ secret: SECRET, open: () => openMajalDatabase({ filename: ':memory:' }) });
  createDemoAwareDb(real, reg);
  const app = express();
  app.use(rateLimit({ windowMs: 60_000, limit: 100_000, validate: false }));
  app.use(demoGuard(reg, () => true));
  app.use(express.json());
  app.use(demoContext(reg, () => true));
  app.use('/api/v1/demo', createDemoRouter(reg, (_q, _s, n) => n(), () => true));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/demo`;
  try {
    const none = await fetch(`${base}/pdf/order`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(none.status, 404, 'no sandbox, no file');
    const entered = await (await fetch(`${base}/enter`, { method: 'POST' })).json() as { sessionId: string };
    const headers = { 'content-type': 'application/json', [DEMO_HEADER]: entered.sessionId };
    const order = await fetch(`${base}/pdf/order`, { method: 'POST', headers, body: JSON.stringify({ id: 'ord_demo', status: 'PAID', productName: 'كنافة\u0000 <b>x</b>', hostName: 'مطبخ', units: 5, unitPriceFils: 3500, totalFils: 17500, fulfillmentType: 'PICKUP' }) });
    assert.equal(order.status, 200);
    assert.equal(order.headers.get('content-type'), 'application/pdf');
    assert.ok(raw(Buffer.from(await order.arrayBuffer())).startsWith('%PDF-'));
    const contract = await fetch(`${base}/pdf/contract`, { method: 'POST', headers, body: JSON.stringify({ id: 'ctr_demo', status: 'DRAFT', creatorName: 'نورة', hostName: 'مطبخ', terms: { sellingPriceFils: 9e15, creatorRoyaltyBasisPoints: 1500, platformFeeBasisPoints: 500, termMonths: 12, exclusivityType: 'EXCLUSIVE' } }) });
    assert.equal(contract.status, 200);
    assert.equal((await fetch(`${base}/pdf/unknown`, { method: 'POST', headers, body: '{}' })).status, 404);
    for (let i = 0; i < 38; i++) await (await fetch(`${base}/pdf/order`, { method: 'POST', headers, body: '{}' })).arrayBuffer();
    assert.equal((await fetch(`${base}/pdf/order`, { method: 'POST', headers, body: '{}' })).status, 429, 'a sandbox may ask for a limited number of files');
  } finally { server.close(); await reg.closeAll(); await real.close(); }
});
