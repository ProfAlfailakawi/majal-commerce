/*
 * Majal's half of the Home Screen widgets (apple/GlanceKit, google/android/GlanceKit, src/lib/widgetGlance.ts): whose reading a key opens, what it says,
 * and who is told that it changed.
 *
 * Read only: nothing here writes to orders, stock, offers or payments, and nothing there calls it. A reading holds a status,
 * counts, times and the public name of a launch: never a person's name, a phone, an address, an amount or what is in an order.
 * The words «now» are the Live Activity's own readers (live-activity-cards.ts), so the card and the widget never disagree.
 *
 * A key is made inside a sign-in and outlives it: it works while it is used and expires after 14 idle days. Signing out, another
 * account on the phone, a password change, a forced sign-out, suspension, deletion or a role change end it: the row is deleted
 * with the session (widget-keys.ts), and every read checks the row, the account, the role and the password again.
 * It also stops 90 days after the last signed-in enrolment (the app enrols again when opened signed in). An administrator's key,
 * and a key made before this rule (no `secret` in its scope), still stops answering when its session runs out.
 *
 * WIDGET_GLANCE=off and WIDGET_PUSH=off turn the reading or the pushes off.
 */
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { AuthenticatedRequest, AuthConfig, requireAuth, requireCsrf } from './auth';
import type { MajalDatabase } from './database';
import { type ApnsResult } from './apns-push';
import { spacedRunner } from './live-activity-wake';
import { personCards, readDecide } from './live-activity-cards';
import { isAdminRole, isHostRole, launchReading, readFulfil, type LiveContentState } from './live-activity-state';
import {
  createGlance, glanceBearer, glanceHash, glanceSha, GLANCE_MIN_GAP_MS,
  type GlancePushResult, type GlanceRecord, type GlanceStore,
} from '../src/lib/widgetGlance';

const SWIFT_EPOCH_S = 978_307_200;
/** Key records stay in memory this long; an unknown key is remembered as unknown for a shorter time. */
const RECORD_TTL_MS = 60 * 60_000;
const UNKNOWN_TTL_MS = 10 * 60_000;
const UNKNOWN_MAX = 2000;
/** A built reading is reused this long (less while a sale is open): another instance's write is seen within it. */
const READING_TTL_MS = 5 * 60_000;
const LIVE_TTL_MS = 60_000;
const READINGS_MAX = 2000;
const RUN_GAP_MS = 5_000;
/** A write stamped just before the last run but committed after it is still picked up. */
const OVERLAP_MS = 30_000;
const HAS_HOLDERS_TTL_MS = 10 * 60_000;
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

/** A key nobody has read or renewed for this long is over. */
export const WIDGET_IDLE_MS = 14 * 24 * 60 * 60_000;

/** Counted from the enrolment that last wrote the key, however much it is used. */
export const WIDGET_MAX_AGE_MS = 90 * 24 * 60 * 60_000;

/** `kid` is the row's own id, so no other row with the same sign-in can vouch for this one. */
type Scope = { session: string; expires: string; role: string; org: string; secret?: string; kid?: string; born?: number };
type UserRow = { id: string; status: string; role: string; host_business_id: string | null };

/** An administrator's key, or an older one, whose session ran out by itself: say nothing, and do not take the phone's reading away. */
export class SessionOver extends Error { constructor() { super('WIDGET_SESSION_OVER'); } }

/** Changes when the password does; the scope never holds the stored hash itself. */
const secretOf = (passwordHash: string) => glanceSha(`widget:${passwordHash}`).slice(0, 32);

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

/** Who may be answered, checked on every read with one query. Throws SessionOver for an administrator's or an older key whose session ran out. */
async function authorize(db: MajalDatabase, record: Pick<GlanceRecord, 'owner' | 'scope'>, now: number): Promise<UserRow | 'refused'> {
  let scope: Scope;
  try { scope = JSON.parse(String(record.scope)) as Scope; } catch { return 'refused'; }
  const user = await db.prepare(`SELECT u.id, u.status, u.role, u.host_business_id, u.password_hash,
      (SELECT MAX(k.updated_at) FROM majal_widget_keys k WHERE k.owner = u.id AND k.scope = ? AND (? = '' OR k.id = ?)) AS key_used,
      (SELECT s.expires_at FROM sessions s WHERE s.token_hash = ? AND s.user_id = u.id) AS session_expires,
      (SELECT 1 FROM organization_memberships m WHERE m.organization_id = u.host_business_id AND m.user_id = u.id AND m.role = u.role AND m.status = 'ACTIVE' LIMIT 1) AS member
    FROM users u WHERE u.id = ?`).get<UserRow & { password_hash: string; key_used: number | string | null; session_expires: string | null; member: number | null }>(String(record.scope), scope.kid ?? '', scope.kid ?? '', scope.session, record.owner);
  if (!user || user.status !== 'ACTIVE' || user.role !== scope.role) return 'refused';
  if (isHostRole(user.role) && (!user.member || user.host_business_id !== scope.org)) return 'refused';
  // Deleted with its session (perhaps by another instance), or idle too long.
  if (user.key_used === null || now - num(user.key_used) > WIDGET_IDLE_MS) return 'refused';
  if (scope.secret !== undefined && scope.secret !== secretOf(user.password_hash)) return 'refused';
  const ranOut = now >= Date.parse(scope.expires);
  if (ranOut && (scope.secret === undefined || isAdminRole(user.role))) throw new SessionOver();
  if (scope.born !== undefined && now - scope.born > WIDGET_MAX_AGE_MS) return 'refused';
  // Gone before its time: ended by something that did not delete the key itself.
  if (!ranOut && !user.session_expires) return 'refused';
  const person: UserRow = { id: user.id, status: user.status, role: user.role, host_business_id: isHostRole(user.role) ? user.host_business_id : null };
  return person;
}

/** The reading of a person already allowed to have it. */
async function buildReading(db: MajalDatabase, person: UserRow, now: number, market: () => Promise<MarketRow[]>): Promise<WidgetReading> {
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

/** The reading; 'refused' when this person may no longer see it. */
export async function widgetReading(db: MajalDatabase, record: Pick<GlanceRecord, 'owner' | 'scope'>, now: number,
  market: () => Promise<MarketRow[]> = () => db.prepare(MARKET_SQL).all<MarketRow>(),
  build: (person: UserRow) => Promise<WidgetReading> = person => buildReading(db, person, now, market)): Promise<WidgetReading | 'refused'> {
  const person = await authorize(db, record, now);
  return person === 'refused' ? person : build(person);
}

/** A moment that should not wait the ordinary gap: a followed launch that is sold out or down to its last pieces. */
export const urgentReading = (r: WidgetReading) => r.launches.some(l => l.followed && (l.state === 'soldout' || (l.state === 'live' && l.left !== undefined && l.left <= 3)));

// ---------------------------------------------------------------------------------------------------------------- storage

type Row = Record<string, unknown>;
const recordOf = (row: Row): GlanceRecord => ({
  owner: String(row.owner), language: row.language === 'en' ? 'en' : 'ar', scope: row.scope == null ? undefined : String(row.scope),
  deviceId: String(row.device_id), push: (row.push as string) ?? null, device: (row.device as string) ?? null,
  fcm: (row.fcm as string) ?? null, seen: (row.seen as string) ?? null, told: (row.told as string) ?? null, toldAt: num(row.told_at), updatedAt: num(row.updated_at),
});
const COLUMNS: Record<keyof GlanceRecord, string> = {
  owner: 'owner', language: 'language', scope: 'scope', deviceId: 'device_id', push: 'push', device: 'device',
  fcm: 'fcm', seen: 'seen', told: 'told', toldAt: 'told_at', updatedAt: 'updated_at',
};

/** The key table with its memory in front: a record is read once an hour, an unknown key once in ten minutes. */
export function sqlGlanceStore(db: MajalDatabase, now: () => number = Date.now) {
  const known = new Map<string, { at: number; record: GlanceRecord }>();
  const unknown = new Map<string, number>();
  const ids = new WeakMap<GlanceRecord, string>();
  const remember = (id: string, record: GlanceRecord) => { ids.set(record, id); known.set(id, { at: now(), record }); };
  const store: GlanceStore & { has(id: string): Promise<boolean>; cached(id: string): boolean; drop(id: string): void; reread(record: GlanceRecord): Promise<boolean> } = {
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
      remember(id, record);
      return record;
    },
    async set(id, value) {
      await db.prepare(`INSERT INTO majal_widget_keys(id, owner, language, scope, device_id, push, device, fcm, seen, told, told_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET owner = excluded.owner, language = excluded.language, scope = excluded.scope, device_id = excluded.device_id,
          push = excluded.push, device = excluded.device, fcm = excluded.fcm, seen = excluded.seen, told = excluded.told, told_at = excluded.told_at, updated_at = excluded.updated_at`)
        .run(id, value.owner, value.language, value.scope ?? null, value.deviceId, value.push ?? null, value.device ?? null, value.fcm ?? null, value.seen ?? null, value.told ?? null, value.toldAt ?? null, value.updatedAt);
      unknown.delete(id);
      remember(id, value);
    },
    async patch(id, value) {
      const keys = Object.keys(value) as (keyof GlanceRecord)[];
      if (!keys.length) return;
      await db.prepare(`UPDATE majal_widget_keys SET ${keys.map(k => `${COLUMNS[k]} = ?`).join(', ')} WHERE id = ?`)
        .run(...keys.map(k => (value[k] ?? null) as string | number | null), id);
      const hit = known.get(id);
      if (hit) Object.assign(hit.record, value);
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
    /** The row was written elsewhere (enrolment's transaction): read it again next time. */
    drop(id) { known.delete(id); unknown.delete(id); },
    async has(id) { return (await store.get(id)) !== null; },
    cached(id) { const hit = known.get(id); return !!hit && now() - hit.at < RECORD_TTL_MS; },
    /** Another instance may have enrolled the key again (a new sign-in). True when the row's scope is not the remembered one. */
    async reread(record) {
      const id = ids.get(record);
      if (!id) return false;
      const row = await db.prepare('SELECT * FROM majal_widget_keys WHERE id = ?').get<Row>(id);
      if (!row) return false;
      const fresh = recordOf(row);
      if (fresh.scope === record.scope && fresh.owner === record.owner) return false;
      Object.assign(record, fresh);
      return true;
    },
  };
  return store;
}

// ---------------------------------------------------------------------------------------------------------------- who a write concerns

const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 500) }, (_, i) => list.slice(i * 500, (i + 1) * 500));
const marks = (list: unknown[]) => list.map(() => '?').join(',');

/**
 * The people whose reading a write since `from` may have moved: an order's buyer, its launch's creator, business and followers,
 * the two sides of a collaboration, and the administrators for what waits on them. The cost follows the writes, not the key holders.
 */
export async function affectedOwners(db: MajalDatabase, from: string, to: string): Promise<Set<string>> {
  const out = new Set<string>();
  const launches = new Set<string>();
  const rows = (sql: string, ...args: string[]) => db.prepare(sql).all<Row>(...args);
  const add = (list: Row[]) => { for (const r of list) if (r.u) out.add(String(r.u)); return list.length; };

  for (const r of await rows('SELECT consumer_user_id AS u, launch_id AS l FROM orders WHERE updated_at > ?', from)) { add([r]); launches.add(String(r.l)); }
  for (const r of await rows(`SELECT id AS l FROM launches WHERE updated_at > ?
    UNION SELECT id AS l FROM launches WHERE status = 'LIVE' AND starts_at > ? AND starts_at <= ?`, from, from, to)) launches.add(String(r.l));
  const sides = await rows('SELECT cp.user_id AS u, c.organization_id AS o FROM collaborations c JOIN creator_profiles cp ON cp.id = c.creator_id WHERE c.updated_at > ?', from);
  add(sides);
  const orgs = new Set(sides.map(r => String(r.o)));
  add(await rows('SELECT user_id AS u FROM drop_waitlist WHERE updated_at > ?', from));
  add(await rows('SELECT user_id AS u FROM creator_follows WHERE created_at > ?', from));
  add(await rows('SELECT cp.user_id AS u FROM recipe_access_grants g JOIN creator_profiles cp ON cp.id = g.creator_id WHERE g.updated_at > ?', from));
  let decisions = add(await rows('SELECT cp.user_id AS u FROM products p JOIN creator_profiles cp ON cp.id = p.creator_id WHERE p.updated_at > ?', from));
  decisions += add(await rows('SELECT user_id AS u FROM supplier_profiles WHERE updated_at > ?', from));
  for (const [table, column] of [['job_posts', 'submitted_at'], ['review_reports', 'created_at'], ['account_deletion_requests', 'requested_at']]) {
    decisions += (await rows(`SELECT 1 AS x FROM ${table} WHERE ${column} > ? LIMIT 1`, from)).length;
  }
  if (decisions) add(await rows("SELECT DISTINCT u.id AS u FROM majal_widget_keys k JOIN users u ON u.id = k.owner WHERE u.role IN ('ADMIN','SUPER_ADMIN')"));

  for (const some of chunks([...launches])) {
    const about = await rows(`SELECT l.organization_id AS o, c.creator_id AS cr, cp.user_id AS u FROM launches l
      JOIN collaborations c ON c.id = l.collaboration_id JOIN creator_profiles cp ON cp.id = c.creator_id WHERE l.id IN (${marks(some)})`, ...some);
    add(about);
    for (const r of about) orgs.add(String(r.o));
    const creators = [...new Set(about.map(r => String(r.cr)))];
    if (creators.length) add(await rows(`SELECT user_id AS u FROM creator_follows WHERE creator_id IN (${marks(creators)})`, ...creators));
    add(await rows(`SELECT user_id AS u FROM drop_waitlist WHERE status = 'WAITING' AND launch_id IN (${marks(some)})`, ...some));
  }
  for (const some of chunks([...orgs])) add(await rows(`SELECT user_id AS u FROM organization_memberships WHERE status = 'ACTIVE' AND organization_id IN (${marks(some)})`, ...some));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- service

export interface WidgetSender { configured(): boolean; sendWidgetRefresh(token: string, kind: 'widgets' | 'background'): Promise<ApnsResult> }

/** The Android refresh: data only, normal priority, no content. */
export interface WidgetFcmSender { configured(): boolean; send(token: string): Promise<GlancePushResult> }

export function createWidgets(deps: { db: MajalDatabase; sender: WidgetSender; fcm?: WidgetFcmSender; now?: () => number; env?: Record<string, string | undefined>; gapMs?: number }) {
  const now = deps.now ?? Date.now;
  const env = deps.env ?? process.env;
  const { db, sender } = deps;
  const store = sqlGlanceStore(db, now);
  let shared: MarketCache | null = null;
  const market = () => {
    if (!shared || now() - shared.at > 60_000) {
      shared = { at: now(), rows: db.prepare(MARKET_SQL).all<MarketRow>() };
      shared.rows.catch(() => { shared = null; });
    }
    return shared.rows;
  };

  /** Built readings by owner. A write drops its owners; a countdown that has passed or the age limit drops the rest. */
  const readings = new Map<string, Map<string, { until: number; reading: Promise<WidgetReading> }>>();
  const build = (person: UserRow) => {
    const scope = `${person.role}|${person.host_business_id ?? ''}`;
    const hit = readings.get(person.id)?.get(scope);
    if (hit && now() < hit.until) return hit.reading;
    const at = now();
    const entry = { until: at + LIVE_TTL_MS, reading: buildReading(db, person, at, market) };
    if (readings.size >= READINGS_MAX) readings.clear();
    const mine = readings.get(person.id) ?? new Map<string, typeof entry>();
    readings.set(person.id, mine.set(scope, entry));
    entry.reading.then(r => {
      const ttl = r.launches.some(l => l.state === 'live') ? LIVE_TTL_MS : READING_TTL_MS;
      const opens = r.launches.filter(l => l.state === 'soon' && l.opensAt !== undefined).map(l => (l.opensAt! - SWIFT_EPOCH_S) * 1000);
      entry.until = Math.min(at + ttl, ...opens);
    }, () => { entry.until = 0; });
    return entry.reading;
  };
  /** A refusal or an ended session is believed only after the row itself has been read again. */
  const read = async (record: GlanceRecord): Promise<WidgetReading | 'refused'> => {
    const once = () => widgetReading(db, record, now(), market, build);
    try {
      const out = await once();
      return out === 'refused' && await store.reread(record) ? once() : out;
    } catch (error) {
      if (error instanceof SessionOver && await store.reread(record)) return once();
      throw error;
    }
  };
  const send = async (kind: 'widgets' | 'background', token: string): Promise<GlancePushResult> => {
    const r = await sender.sendWidgetRefresh(token, kind);
    return { sent: r.ok, dead: r.gone, reason: r.skipped ? 'APNS_NOT_CONFIGURED' : r.error };
  };
  const sendFcm = deps.fcm ? (token: string) => deps.fcm!.send(token) : undefined;
  const switches = { readingOn: () => env.WIDGET_GLANCE !== 'off', pushOn: () => env.WIDGET_PUSH !== 'off' };
  const glance = createGlance({ store, send, sendFcm, now, read, ...switches });

  let anyHolder = { at: -Infinity, yes: false };
  async function hasHolders() {
    if (anyHolder.yes || now() - anyHolder.at < HAS_HOLDERS_TTL_MS) return anyHolder.yes;
    anyHolder = { at: now(), yes: !!(await db.prepare('SELECT 1 AS x FROM majal_widget_keys WHERE push IS NOT NULL OR device IS NOT NULL OR fcm IS NOT NULL LIMIT 1').get<Row>()) };
    return anyHolder.yes;
  }

  /** Held back by the gap, or not delivered: looked at again with the first write after its time. */
  const deferred = new Map<string, { at: number; tries: number }>();

  async function tell(records: Array<{ id: string; record: GlanceRecord }>, owner: string) {
    const tries = deferred.get(owner)?.tries ?? 0;
    deferred.delete(owner);
    const notifier = createGlance({ store: { ...store, byOwner: async () => records }, send, sendFcm, now, read, ...switches });
    try {
      let urgent = false;
      let wait: number | undefined;
      for (const { record } of records) {
        const reading = await read(record);
        if (reading === 'refused') continue;
        if (urgentReading(reading)) urgent = true;
        const hash = glanceHash(reading);
        const until = Number(record.toldAt || 0) + GLANCE_MIN_GAP_MS;
        if (hash !== record.seen && hash !== record.told && now() < until) wait = Math.min(wait ?? until, until);
      }
      await notifier.changed(owner, { urgent });
      if (wait !== undefined && !urgent) deferred.set(owner, { at: wait, tries: 0 });
    } catch (error) {
      if (error instanceof SessionOver) return;
      if (tries < 2) deferred.set(owner, { at: now(), tries: tries + 1 });
      console.warn(JSON.stringify({ severity: 'WARNING', event: 'widget_push_failed', error: error instanceof Error ? error.message.slice(0, 80) : 'unknown' }));
    }
  }

  let since = now() - OVERLAP_MS;
  async function push() {
    if (env.WIDGET_GLANCE === 'off') return;
    const at = now();
    const owners = await affectedOwners(db, new Date(since).toISOString(), new Date(at).toISOString());
    since = at - OVERLAP_MS;
    if (owners.size) shared = null;
    for (const owner of owners) readings.delete(owner);
    for (const [owner, due] of deferred) if (due.at <= at) owners.add(owner);
    if (env.WIDGET_PUSH === 'off' || !(sender.configured() || deps.fcm?.configured()) || !owners.size || !(await hasHolders())) return;
    const held = new Map<string, Array<{ id: string; record: GlanceRecord }>>();
    for (const some of chunks([...owners])) {
      const rows = await db.prepare(`SELECT * FROM majal_widget_keys WHERE (push IS NOT NULL OR device IS NOT NULL OR fcm IS NOT NULL) AND owner IN (${marks(some)})`).all<Row>(...some);
      for (const row of rows) held.set(String(row.owner), [...(held.get(String(row.owner)) ?? []), { id: String(row.id), record: recordOf(row) }]);
    }
    for (const [owner, records] of held) await tell(records, owner);
  }

  const spaced = spacedRunner(() => push().catch(error => {
    console.warn(JSON.stringify({ severity: 'WARNING', event: 'widget_push_failed', error: error instanceof Error ? error.message.slice(0, 80) : 'unknown' }));
  }), deps.gapMs ?? RUN_GAP_MS, now);

  return {
    has: (key: string) => store.has(glanceSha(key)),
    /** Memory only: whether this key was recently found. */
    cached: (key: string) => store.cached(glanceSha(key)),
    async enroll(session: { userId: string; role: string; org: string; tokenHash: string; expiresAt: string }, body: Record<string, unknown>) {
      const id = glanceSha(String(body?.key));
      // The session is checked and the key written in one transaction, with the session row locked (PostgreSQL), so a
      // revocation runs wholly before (no key is made) or wholly after (the key is deleted with it).
      const answer = await db.transaction(async tx => {
        const lock = tx.dialect === 'postgres' ? ' FOR UPDATE OF s' : '';
        const person = await tx.prepare(`SELECT s.expires_at, u.password_hash FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND u.id = ?${lock}`)
          .get<{ expires_at: string; password_hash: string }>(session.tokenHash, session.userId);
        if (!person || Date.parse(person.expires_at) <= Date.now()) return { status: 401 };
        const scope: Scope = { session: session.tokenHash, expires: session.expiresAt, role: session.role, org: session.org, secret: secretOf(person.password_hash), kid: id, born: now() };
        const out = await createGlance({ store: sqlGlanceStore(tx, now), send, now, read, ...switches })
          .enroll({ key: body?.key, owner: session.userId, language: body?.language, deviceId: body?.deviceId, device: body?.device, scope: JSON.stringify(scope) });
        // Another account on this phone ends the last one's key, whether or not the phone managed to say so.
        if (out.status === 200) await tx.prepare('DELETE FROM majal_widget_keys WHERE device_id = ? AND owner <> ?').run(String(body?.deviceId).trim(), session.userId);
        return out;
      });
      if (answer.status === 200) { store.drop(id); anyHolder = { at: now(), yes: true }; readings.delete(session.userId); }
      return answer;
    },
    async snapshot(key: string, input: { known?: unknown; push?: unknown; fcm?: unknown }) {
      try { return await glance.snapshot(key, input); } catch (error) {
        if (!(error instanceof SessionOver)) throw error;
        return { status: 503 };
      }
    },
    revoke: glance.revoke,
    /** After something was written. One run at a time, calls in between share the next, and never a reason for the caller to fail. */
    changed: spaced,
  };
}
export type Widgets = ReturnType<typeof createWidgets>;

// ---------------------------------------------------------------------------------------------------------------- routes

/** `limit(name, per10Minutes, options)` is built where the shared rate-limit store lives (server.ts). */
export type WidgetLimit = (name: string, limit: number, options?: { key?: (req: Request) => string; skip?: (req: Request) => Promise<boolean> | boolean; only401?: boolean }) => RequestHandler;

export function createWidgetRouter(db: MajalDatabase, authConfig: AuthConfig, widgets: Widgets, limit: WidgetLimit) {
  const router = Router();
  const keyOf = (req: Request) => glanceBearer(req.headers.authorization);
  const isKnown = async (req: Request) => { const key = keyOf(req); return key ? widgets.has(key) : false; };
  // Refused calls are counted per address and stopped before anything is looked up; a key already in memory is never stopped.
  const stranger = limit('widget-unknown', 30, { skip: req => !!keyOf(req) && widgets.cached(keyOf(req)), only401: true });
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
  router.post('/snapshot', stranger, holder, answer(req => widgets.snapshot(keyOf(req), { known: req.body?.known, push: req.body?.push, fcm: req.body?.fcm })));
  router.post('/revoke', stranger, holder, answer(req => widgets.revoke(keyOf(req))));
  return router;
}
