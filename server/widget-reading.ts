/*
 * Majal's half of the Home Screen widgets (apple/GlanceKit, src/lib/widgetGlance.ts): whose reading a key opens, what it says,
 * and who is told that it changed.
 *
 * Read only: nothing here writes to orders, stock, offers or payments, and nothing there calls it. A reading holds a status,
 * counts, times and the public name of a launch: never a person's name, a phone, an address, an amount or what is in an order.
 * The words «now» are the Live Activity's own readers (live-activity-cards.ts), so the card and the widget never disagree.
 *
 * A key lives inside the sign-in that made it. Signing out, a password reset, a forced sign-out, suspension or a role change
 * refuse it at the next read. When that session simply runs out, nothing more is answered and the phone lets its reading age.
 *
 * WIDGET_GLANCE=off and WIDGET_PUSH=off turn the reading or the pushes off.
 */
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { AuthenticatedRequest, AuthConfig, requireAuth, requireCsrf } from './auth';
import type { MajalDatabase } from './database';
import { type ApnsResult } from './apns-push';
import { personCards, readDecide } from './live-activity-cards';
import { isAdminRole, isHostRole, launchReading, readFulfil, type LiveContentState } from './live-activity-state';
import {
  createGlance, createOwnerDispatch, glanceBearer, glanceHash, glanceSha,
  type GlancePushResult, type GlanceRecord, type GlanceStore,
} from '../src/lib/widgetGlance';

const SWIFT_EPOCH_S = 978_307_200;
/** Key records stay in memory this long; an unknown key is remembered as unknown for a shorter time. */
const RECORD_TTL_MS = 60 * 60_000;
const UNKNOWN_TTL_MS = 10 * 60_000;
const UNKNOWN_MAX = 2000;
const HOLDERS_TTL_MS = 30 * 60_000;
const SLOT_MS = 15 * 60_000;
const DELIVERED_SHOWN_MS = 24 * 60 * 60_000;

export type WidgetLaunch = { id: string; name: string; state: 'soon' | 'live' | 'soldout'; opensAt?: number; left?: number; cap?: number; followed: boolean };
export type WidgetReading = {
  role: 'buyer' | 'creator' | 'host' | 'admin';
  /** The one thing that matters for this role; 'none' when nothing waits. */
  kind: 'none' | 'order' | 'mine' | 'fulfil' | 'decide' | 'gates' | 'review' | 'verify' | 'waitlist' | 'launch';
  phase: string;
  title: string;
  count: number;
  left?: number;
  cap?: number;
  opensAt?: number;
  since?: number;
  /** Followed launches first, then the market's: open, then the next to open, then sold out. */
  launches: WidgetLaunch[];
};

type Scope = { session: string; expires: string; role: string; org: string };
type UserRow = { id: string; status: string; role: string; host_business_id: string | null };

/** The session ran out by itself: say nothing, and do not take the phone's reading away. */
export class SessionOver extends Error { constructor() { super('WIDGET_SESSION_OVER'); } }

const num = (v: unknown) => Number(v ?? 0) || 0;
const unix = (v: number) => v + SWIFT_EPOCH_S;
const seconds = (v: string | null | undefined) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? Math.floor(t / 1000) : undefined; };

type MarketRow = Parameters<typeof launchReading>[0] & { id: string; creator_id: string };
const MARKET_SQL = `SELECT l.id, l.status, l.quantity_cap, l.starts_at, l.created_at, p.public_name, c.creator_id,
    COALESCE((SELECT SUM(ord.units) FROM orders ord WHERE ord.launch_id = l.id AND ord.status IN ('PAID','FULFILLED')), 0) AS sold
  FROM launches l JOIN products p ON p.id = l.product_id JOIN collaborations c ON c.id = l.collaboration_id
  WHERE l.status = 'LIVE' ORDER BY l.starts_at DESC, l.id LIMIT 60`;

/** The market's rows, shared by everyone for a minute. */
type MarketCache = { at: number; rows: Promise<MarketRow[]> };

async function launchList(db: MajalDatabase, userId: string, now: number, market: () => Promise<MarketRow[]>): Promise<WidgetLaunch[]> {
  const rows = await market();
  if (!rows.length) return [];
  const creators = new Set((await db.prepare('SELECT creator_id AS id FROM creator_follows WHERE user_id = ?').all<{ id: string }>(userId)).map(r => r.id));
  const waited = new Set((await db.prepare("SELECT launch_id AS id FROM drop_waitlist WHERE user_id = ? AND status = 'WAITING'").all<{ id: string }>(userId)).map(r => r.id));
  const out: WidgetLaunch[] = [];
  for (const row of rows) {
    const r = launchReading(row, now);
    if (r.over) continue;
    const s = r.state;
    const state = s.phase === 'soon' ? 'soon' : s.phase === 'soldout' ? 'soldout' : 'live';
    // A sold-out launch is news for two days, not for ever.
    if (state === 'soldout' && now - Date.parse(String(row.starts_at || row.created_at || '')) > 2 * 86_400_000) continue;
    out.push({
      id: row.id, name: s.title.slice(0, 60), state, followed: creators.has(row.creator_id) || waited.has(row.id),
      ...(s.opensAt === undefined ? {} : { opensAt: unix(s.opensAt) }),
      ...(s.cap > 0 ? { cap: s.cap, left: Math.max(0, s.cap - s.sold) } : {}),
    });
  }
  const order = { live: 0, soon: 1, soldout: 2 };
  out.sort((a, b) => Number(b.followed) - Number(a.followed) || order[a.state] - order[b.state]
    || (a.opensAt ?? 0) - (b.opensAt ?? 0) || (a.left ?? 1e9) - (b.left ?? 1e9) || (a.id < b.id ? -1 : 1));
  return out.slice(0, 8);
}

const fromCard = (s: LiveContentState) => ({
  kind: s.kind as WidgetReading['kind'], phase: s.phase, title: s.title.slice(0, 60), count: s.count,
  ...(s.cap > 0 ? { cap: s.cap, left: Math.max(0, s.cap - s.sold) } : {}),
  ...(s.opensAt === undefined ? {} : { opensAt: unix(s.opensAt) }),
  ...(s.since === undefined ? {} : { since: unix(s.since) }),
});

/** The reading; 'refused' when this person may no longer see it. Throws SessionOver for a session that ran out. */
export async function widgetReading(db: MajalDatabase, record: Pick<GlanceRecord, 'owner' | 'scope'>, now: number,
  market: () => Promise<MarketRow[]> = () => db.prepare(MARKET_SQL).all<MarketRow>()): Promise<WidgetReading | 'refused'> {
  let scope: Scope;
  try { scope = JSON.parse(String(record.scope)) as Scope; } catch { return 'refused'; }
  const user = await db.prepare(`SELECT u.id, u.status, u.role, u.host_business_id,
      (SELECT s.expires_at FROM sessions s WHERE s.token_hash = ? AND s.user_id = u.id) AS session_expires,
      (SELECT 1 FROM organization_memberships m WHERE m.organization_id = u.host_business_id AND m.user_id = u.id AND m.role = u.role AND m.status = 'ACTIVE' LIMIT 1) AS member
    FROM users u WHERE u.id = ?`).get<UserRow & { session_expires: string | null; member: number | null }>(scope.session, record.owner);
  if (!user || user.status !== 'ACTIVE' || user.role !== scope.role) return 'refused';
  if (isHostRole(user.role) && (!user.member || user.host_business_id !== scope.org)) return 'refused';
  if (now >= Date.parse(scope.expires)) throw new SessionOver();
  // Gone before its time: signed out, password reset, or ended by the administration.
  if (!user.session_expires) return 'refused';
  const person: UserRow = { id: user.id, status: user.status, role: user.role, host_business_id: isHostRole(user.role) ? user.host_business_id : null };

  const role: WidgetReading['role'] = isAdminRole(person.role) ? 'admin' : isHostRole(person.role) ? 'host' : person.role === 'CREATOR' ? 'creator' : 'buyer';
  const launches = await launchList(db, person.id, now, market);
  let head: Omit<WidgetReading, 'role' | 'launches'> = { kind: 'none', phase: 'clear', title: '', count: 0 };

  if (role === 'admin') {
    const r = await readDecide(db, person, now);
    if (!r.over) head = fromCard(r.state);
  } else if (role === 'host') {
    const fulfil = await readFulfil(db, person.host_business_id!, now);
    if (!fulfil.over) head = fromCard(fulfil.state);
    if (head.count === 0) {
      const card = (await personCards({ db, user: person, now, held: [] })).primary;
      if (card && !card.reading.over && card.kind !== 'fulfil') head = fromCard(card.reading.state);
    }
  } else {
    let order: typeof head | null = null;
    if (role === 'buyer') {
      const waiting = await db.prepare("SELECT COUNT(*) AS c, MIN(updated_at) AS oldest FROM orders WHERE consumer_user_id = ? AND status = 'PAID'")
        .get<{ c: number | string; oldest: string | null }>(person.id);
      if (num(waiting?.c) > 0) {
        const since = seconds(waiting?.oldest);
        order = { kind: 'order', phase: 'received', title: '', count: num(waiting?.c), ...(since === undefined ? {} : { since }) };
      } else {
        const done = await db.prepare("SELECT MAX(fulfilled_at) AS at FROM orders WHERE consumer_user_id = ? AND status = 'FULFILLED'").get<{ at: string | null }>(person.id);
        const at = Date.parse(String(done?.at ?? ''));
        if (Number.isFinite(at) && now - at <= DELIVERED_SHOWN_MS) order = { kind: 'order', phase: 'delivered', title: '', count: 0, since: Math.floor(at / 1000) };
      }
    }
    if (order) head = order;
    else {
      const cards = await personCards({ db, user: person, now, held: [] });
      // A recipe owner's own units left come before the rest.
      const card = (role === 'creator' && cards.candidates.find(c => c.kind === 'mine' && !c.reading.over)) || cards.primary;
      // A launch to buy is in `launches` already.
      if (card && !card.reading.over && !card.reading.final && card.kind !== 'launch' && card.kind !== 'order') head = fromCard(card.reading.state);
    }
  }
  return { role, ...head, launches };
}

/** A moment that should not wait the ordinary gap: a followed launch that is sold out or down to its last pieces. */
export const urgentReading = (r: WidgetReading) => r.launches.some(l => l.followed && (l.state === 'soldout' || (l.state === 'live' && l.left !== undefined && l.left <= 3)));

// ---------------------------------------------------------------------------------------------------------------- storage

type Row = Record<string, unknown>;
const recordOf = (row: Row): GlanceRecord => ({
  owner: String(row.owner), language: row.language === 'en' ? 'en' : 'ar', scope: row.scope == null ? undefined : String(row.scope),
  deviceId: String(row.device_id), push: (row.push as string) ?? null, device: (row.device as string) ?? null,
  seen: (row.seen as string) ?? null, told: (row.told as string) ?? null, toldAt: num(row.told_at), updatedAt: num(row.updated_at),
});
const COLUMNS: Record<keyof GlanceRecord, string> = {
  owner: 'owner', language: 'language', scope: 'scope', deviceId: 'device_id', push: 'push', device: 'device',
  seen: 'seen', told: 'told', toldAt: 'told_at', updatedAt: 'updated_at',
};

/** The key table with its memory in front: a record is read once an hour, an unknown key once in ten minutes. */
export function sqlGlanceStore(db: MajalDatabase, now: () => number = Date.now) {
  const known = new Map<string, { at: number; record: GlanceRecord }>();
  const unknown = new Map<string, number>();
  const store: GlanceStore & { has(id: string): Promise<boolean> } = {
    async get(id) {
      const hit = known.get(id);
      if (hit && now() - hit.at < RECORD_TTL_MS) return hit.record;
      if (now() - (unknown.get(id) ?? -Infinity) < UNKNOWN_TTL_MS) return null;
      const row = await db.prepare('SELECT * FROM majal_widget_keys WHERE id = ?').get<Row>(id);
      if (!row) {
        known.delete(id);
        if (unknown.size >= UNKNOWN_MAX) unknown.clear();
        unknown.set(id, now());
        return null;
      }
      const record = recordOf(row);
      known.set(id, { at: now(), record });
      return record;
    },
    async set(id, value) {
      await db.prepare(`INSERT INTO majal_widget_keys(id, owner, language, scope, device_id, push, device, seen, told, told_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET owner = excluded.owner, language = excluded.language, scope = excluded.scope, device_id = excluded.device_id,
          push = excluded.push, device = excluded.device, seen = excluded.seen, told = excluded.told, told_at = excluded.told_at, updated_at = excluded.updated_at`)
        .run(id, value.owner, value.language, value.scope ?? null, value.deviceId, value.push ?? null, value.device ?? null, value.seen ?? null, value.told ?? null, value.toldAt ?? null, value.updatedAt);
      unknown.delete(id);
      known.set(id, { at: now(), record: value });
    },
    async patch(id, value) {
      const keys = Object.keys(value) as (keyof GlanceRecord)[];
      if (!keys.length) return;
      await db.prepare(`UPDATE majal_widget_keys SET ${keys.map(k => `${COLUMNS[k]} = ?`).join(', ')} WHERE id = ?`)
        .run(...keys.map(k => (value[k] ?? null) as string | number | null), id);
      const hit = known.get(id);
      if (hit) hit.record = { ...hit.record, ...value };
    },
    async remove(id) {
      // Only an existing record is deleted: a stranger's made-up key costs a remembered miss, never a write.
      if (!(await store.get(id))) return;
      await db.prepare('DELETE FROM majal_widget_keys WHERE id = ?').run(id);
      known.delete(id);
    },
    async byOwner(owner) {
      return (await db.prepare('SELECT * FROM majal_widget_keys WHERE owner = ? LIMIT 50').all<Row>(owner)).map(row => ({ id: String(row.id), record: recordOf(row) }));
    },
    async has(id) { return (await store.get(id)) !== null; },
  };
  return store;
}

// ---------------------------------------------------------------------------------------------------------------- service

export interface WidgetSender { configured(): boolean; sendWidgetRefresh(token: string, kind: 'widgets' | 'background'): Promise<ApnsResult> }

export function createWidgets(deps: { db: MajalDatabase; sender: WidgetSender; now?: () => number; env?: Record<string, string | undefined> }) {
  const now = deps.now ?? Date.now;
  const env = deps.env ?? process.env;
  const { db, sender } = deps;
  const base = sqlGlanceStore(db, now);
  let shared: MarketCache | null = null;
  const market = () => {
    if (!shared || now() - shared.at > 60_000) {
      shared = { at: now(), rows: db.prepare(MARKET_SQL).all<MarketRow>() };
      shared.rows.catch(() => { shared = null; });
    }
    return shared.rows;
  };

  /** Who holds which key: read once, renewed every half hour and kept in step with this instance's own writes. */
  let index: Map<string, GlanceRecord> | null = null;
  let indexAt = 0;
  async function holders() {
    if (index && now() - indexAt <= HOLDERS_TTL_MS) return index;
    const rows = await db.prepare('SELECT * FROM majal_widget_keys LIMIT 5000').all<Row>();
    index = new Map(rows.map(row => [String(row.id), recordOf(row)]));
    indexAt = now();
    return index;
  }
  const store: typeof base = {
    ...base,
    set: async (id, value) => { await base.set(id, value); index?.set(id, value); },
    patch: async (id, value) => { await base.patch(id, value); const k = index?.get(id); if (k) index!.set(id, { ...k, ...value }); },
    remove: async (id) => { await base.remove(id); index?.delete(id); },
  };
  const send = async (kind: 'widgets' | 'background', token: string): Promise<GlancePushResult> => {
    const r = await sender.sendWidgetRefresh(token, kind);
    return { sent: r.ok, dead: r.gone, reason: r.skipped ? 'APNS_NOT_CONFIGURED' : r.error };
  };
  const switches = { readingOn: () => env.WIDGET_GLANCE !== 'off', pushOn: () => env.WIDGET_PUSH !== 'off' };
  const glance = createGlance({ store, send, now, read: record => widgetReading(db, record, now(), market), ...switches });

  /** One pass over a change: each reading is made once, however many devices share it. */
  const pass = new Map<string, WidgetReading | 'refused'>();
  const same = (r: GlanceRecord) => `${r.owner}|${r.scope}`;
  const notifier = createGlance({
    store: { ...store, byOwner: async owner => [...(index ?? [])].filter(([, r]) => r.owner === owner && pass.has(same(r))).map(([id, record]) => ({ id, record })) },
    send, now, read: async record => pass.get(same(record))!, ...switches,
  });
  const urgent = new Set<string>();
  const dispatch = createOwnerDispatch({
    owners: async () => [...new Set([...(await holders()).values()].map(r => r.owner))],
    changed: owner => notifier.changed(owner, { urgent: urgent.has(owner) }),
    now,
  });

  /** One small query that moves when anything a reading is made of may have moved. */
  const fingerprint = async () => {
    const row = await db.prepare(`SELECT
      (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM orders) AS o,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM launches) AS l,
      (SELECT COUNT(*) FROM launches WHERE status = 'LIVE' AND starts_at <= ?) AS opened,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM collaborations) AS c,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM products) AS p,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM supplier_profiles) AS s`).get<Row>(new Date(now()).toISOString());
    return JSON.stringify([row, Math.floor(now() / SLOT_MS)]);
  };
  let last = '';
  let running: Promise<void> | null = null;

  async function push() {
    if (env.WIDGET_GLANCE === 'off' || env.WIDGET_PUSH === 'off' || !sender.configured()) return;
    const all = await holders();
    if (![...all.values()].some(r => r.push || r.device)) return;
    const mark = await fingerprint();
    if (mark === last) return;
    pass.clear();
    const hashes = new Map<string, string>();
    for (const record of all.values()) {
      if (!(record.push || record.device) || pass.has(same(record))) continue;
      try {
        const reading = await widgetReading(db, record, now(), market);
        pass.set(same(record), reading);
        const hot = reading !== 'refused' && urgentReading(reading);
        if (hot) urgent.add(record.owner); else urgent.delete(record.owner);
        // With the time slot: a change held back by the gap is looked at again in the next slot, not forgotten.
        const slot = hot ? 0 : Math.floor(now() / SLOT_MS);
        hashes.set(record.owner, `${hashes.get(record.owner) ?? ''}${reading === 'refused' ? reading : glanceHash(reading)}:${slot};`);
      } catch (error) {
        if (!(error instanceof SessionOver)) console.warn(JSON.stringify({ severity: 'WARNING', event: 'widget_reading_failed', error: error instanceof Error ? error.message.slice(0, 80) : 'unknown' }));
      }
    }
    if (hashes.size) await dispatch.run(() => hashes);
    last = mark;
  }

  return {
    has: (key: string) => store.has(glanceSha(key)),
    async enroll(session: { userId: string; role: string; org: string; tokenHash: string; expiresAt: string }, body: Record<string, unknown>) {
      const scope: Scope = { session: session.tokenHash, expires: session.expiresAt, role: session.role, org: session.org };
      const answer = await glance.enroll({ key: body?.key, owner: session.userId, language: body?.language, deviceId: body?.deviceId, device: body?.device, scope: JSON.stringify(scope) });
      if (answer.status === 200) dispatch.add(session.userId);
      return answer;
    },
    async snapshot(key: string, input: { known?: unknown; push?: unknown }) {
      try { return await glance.snapshot(key, input); } catch (error) {
        if (!(error instanceof SessionOver)) throw error;
        return { status: 503 };
      }
    },
    revoke: glance.revoke,
    /** After the Live Activity run. One at a time, and never a reason for that run to fail. */
    changed(): Promise<void> {
      running ??= push().catch(error => { console.warn(JSON.stringify({ severity: 'WARNING', event: 'widget_push_failed', error: error instanceof Error ? error.message.slice(0, 80) : 'unknown' })); })
        .finally(() => { running = null; });
      return running;
    },
  };
}
export type Widgets = ReturnType<typeof createWidgets>;

// ---------------------------------------------------------------------------------------------------------------- routes

/** `limit(name, per10Minutes, options)` is built where the shared rate-limit store lives (server.ts). */
export type WidgetLimit = (name: string, limit: number, options?: { key?: (req: Request) => string; skip?: (req: Request) => Promise<boolean> | boolean }) => RequestHandler;

export function createWidgetRouter(db: MajalDatabase, authConfig: AuthConfig, widgets: Widgets, limit: WidgetLimit) {
  const router = Router();
  const keyOf = (req: Request) => glanceBearer(req.headers.authorization);
  const isKnown = async (req: Request) => { const key = keyOf(req); return key ? widgets.has(key) : false; };
  // A known key has its own budget; only strangers share a small one for their address.
  const stranger = limit('widget-unknown', 30, { skip: isKnown });
  const holder = limit('widget-key', 60, { key: req => glanceSha(keyOf(req)), skip: async req => !(await isKnown(req)) });
  const answer = (fn: (req: Request) => Promise<{ status: number; body?: object }>): RequestHandler => async (req, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const out = await fn(req);
      if (out.body) res.status(out.status).json(out.body); else res.status(out.status).end();
    } catch (error) {
      console.warn(JSON.stringify({ severity: 'WARNING', event: 'widget_request_failed', error: error instanceof Error ? error.message.slice(0, 80) : 'unknown' }));
      res.status(503).end();
    }
  };
  router.post('/enroll', requireAuth(db, authConfig), requireCsrf(authConfig),
    limit('widget-enroll', 20, { key: req => (req as AuthenticatedRequest).auth!.user.id }),
    answer(req => {
      const { user, tokenHash, expiresAt } = (req as AuthenticatedRequest).auth!;
      return widgets.enroll({ userId: user.id, role: user.role, org: user.hostBusinessId ?? '', tokenHash, expiresAt }, req.body || {});
    }));
  router.post('/snapshot', stranger, holder, answer(req => widgets.snapshot(keyOf(req), { known: req.body?.known, push: req.body?.push })));
  router.post('/revoke', stranger, holder, answer(req => widgets.revoke(keyOf(req))));
  return router;
}
