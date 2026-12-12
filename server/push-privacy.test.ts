import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import { openTestDatabase } from './test-db';
import { createOrCoalesceNotification } from './notifications';
import { createApnsSender, registerNativeToken, setApnsSender, type ApnsClientLike, type ApnsConnect } from './apns-push';
import { pushTextFor } from './push-privacy';

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const env = { APNS_KEY_P8: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), APNS_KEY_ID: 'KEY1234567', APNS_TEAM_ID: 'TEAM123456', APNS_TOPIC: 'com.dralfailakawi.majal' };
const token = 'c'.repeat(64);
type Sent = { headers: Record<string, string>; body: string };

function mockConnect(sent: Sent[]): ApnsConnect {
  return () => {
    const client = new EventEmitter() as EventEmitter & ApnsClientLike;
    client.close = () => undefined;
    client.request = (headers: Record<string, string>) => {
      const req = new EventEmitter() as EventEmitter & { end(body?: string): void; setEncoding(): void };
      req.setEncoding = () => undefined;
      req.end = (body?: string) => {
        sent.push({ headers, body: body || '' });
        setImmediate(() => { req.emit('response', { ':status': 200 }); req.emit('end'); });
      };
      return req;
    };
    return client;
  };
}

const SENSITIVE = ['سلطة الدجاج الخاصة', 'أحمد الفلاحي', '123.456', '55512345', 'a@b.test', 'ملاحظة الإدارة السرية', 'وظيفة الطباخ الرئيسي', 'وصفة الجد'];
const CATEGORIES = ['ORDER', 'SETTLEMENT', 'RECIPE_ACCESS', 'OFFER', 'CONTRACT', 'LAUNCH', 'LAUNCH_SOON', 'DROP_WAITLIST', 'CREATOR_FOLLOW', 'JOB_APPLICATION', 'JOB_REVIEW', 'VERIFICATION', 'PRODUCT_REVIEW', 'REVIEW', 'TEAM', 'ADMIN_REVIEW', 'SOMETHING_NEW'];

test('every push kind sends only generic text; ids, url, thread-id and collapse-id are unchanged; inbox keeps full text', async () => {
  const db = await openTestDatabase();
  const now = new Date().toISOString();
  await db.prepare("INSERT INTO users(id,name,email,phone,role,status,password_hash,password_salt,created_at,updated_at) VALUES('up','User','up@push.test','','CONSUMER','ACTIVE','h','s',?,?)").run(now, now);
  await registerNativeToken(db, 'up', token);
  const sent: Sent[] = [];
  setApnsSender(createApnsSender({ env: () => env, connect: mockConnect(sent) }));
  try {
    for (const category of CATEGORIES) {
      const fullTitle = `${SENSITIVE[0]} ${SENSITIVE[1]}`;
      const fullBody = SENSITIVE.join(' | ');
      const before = sent.length;
      const created = await createOrCoalesceNotification(db, {
        userId: 'up', category, priority: 'NOW', title: fullTitle, body: fullBody, actionSurface: 'CREATOR',
        entityType: 'PRODUCT', entityId: 'prd_1', dedupeKey: `k:${category}`
      });
      for (let i = 0; i < 50 && sent.length === before; i++) await new Promise(r => setTimeout(r, 5));
      assert.equal(sent.length, before + 1, category);
      const request = sent[sent.length - 1];
      const payload = JSON.parse(request.body);
      const visible = `${payload.aps.alert.title} ${payload.aps.alert.body}`;
      for (const secret of SENSITIVE) assert.ok(!request.body.includes(secret), `${category} leaked ${secret}`);
      assert.ok(!/\d/.test(visible), `${category} visible text has digits`);
      assert.equal(payload.aps.alert.title, pushTextFor(category).title);
      assert.equal(payload.aps['thread-id'], category);
      assert.equal(request.headers['apns-collapse-id'], `k:${category}`);
      assert.equal(payload.url, `/?surface=CREATOR&notification=${created.id}`);
      const row = await db.prepare('SELECT title, body, entity_id FROM notification_inbox WHERE id = ?').get<{ title: string; body: string; entity_id: string }>(created.id);
      assert.equal(row?.title, fullTitle);
      assert.equal(row?.body, fullBody);
      assert.equal(row?.entity_id, 'prd_1');
    }
  } finally {
    setApnsSender(null);
    await db.close();
  }
});

test('MAJAL_LAUNCH action category is kept for waitlist and follow pushes', async () => {
  const { pushCategoryFor } = await import('./apns-push');
  assert.equal(pushCategoryFor('DROP_WAITLIST'), 'MAJAL_LAUNCH');
  assert.equal(pushCategoryFor('CREATOR_FOLLOW'), 'MAJAL_LAUNCH');
});

test('unknown or hostile categories fall back to the neutral line', () => {
  for (const c of [undefined, null, '', 'constructor', '__proto__', 'toString']) {
    assert.equal(pushTextFor(c as string).title, 'لديك إشعار جديد');
  }
});

test('every notification category used by the server has a generic push text, and FCM uses it', () => {
  const used = new Set<string>();
  for (const file of readdirSync(new URL('.', import.meta.url))) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    for (const m of readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(/category: ?'([A-Z_]+)'/g)) used.add(m[1]);
  }
  for (const c of used) assert.notEqual(pushTextFor(c).title, 'لديك إشعار جديد', `${c} lacks a push text`);
  const delivery = readFileSync(new URL('./delivery.ts', import.meta.url), 'utf8');
  assert.match(delivery, /sendFcm\(secret\.token, pushText\.title, pushText\.body,/);
  assert.doesNotMatch(delivery, /sendFcm\(secret\.token, row\./);
});
