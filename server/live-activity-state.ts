import { createHash } from 'node:crypto';
import type { MajalDatabase } from './database';
import { stockAlert } from './commerce-ops';

/*
 * What Majal's Live Activity says, and when a push for it is worth sending. Pure decisions plus the read-only queries
 * that feed them. Nothing here writes to orders, stock or payments, and nothing here is called from them: the server
 * only LOOKS at what the launch market and the war room already show.
 *
 * Privacy (the Lock Screen is public): a launch's public name, counts and times. Never a customer, phone, address,
 * amount, creator name or an order's contents.
 */

/** The reference date of Swift's default `Date` coding: seconds since 2001-01-01 UTC. */
const SWIFT_EPOCH_S = 978_307_200;
export const toSwiftDate = (ms: number) => Math.floor(ms / 1000) - SWIFT_EPOCH_S;

/** launch, fulfil: the first two cards. order, decide, gates, mine, review, verify, waitlist: phase 7 (live-activity-cards.ts). */
export type LiveKind = 'launch' | 'fulfil' | 'order' | 'decide' | 'gates' | 'mine' | 'review' | 'verify' | 'waitlist';
export type LivePhase =
  | 'soon' | 'live' | 'soldout' | 'queue' | 'clear'
  | 'received' | 'delivered' | 'gates' | 'ready' | 'pending' | 'approved' | 'returned' | 'verified' | 'action' | 'waiting';

/** Exactly the keys of `MajalLiveState` (apple/ios/App/Shared/MajalLive.swift); a null date is left out. */
export interface LiveContentState {
  kind: LiveKind;
  phase: LivePhase;
  title: string;
  opensAt?: number;
  sold: number;
  cap: number;
  count: number;
  alerts: number;
  since?: number;
  /** Phase 7: how many other moments wait behind this one («و2 غيرها»). Left out when 0. */
  others?: number;
  /** Phase 7: a path card's current station (0-based: 1 is under review, 2 the decision) and how many stations it has (review, verify). Left out otherwise. */
  step?: number;
  steps?: number;
  /** Phase 10: when a final «delivered» card's ending really happened (the order's own update time, never the push time). The app celebrates only
   *  from this, and only within seconds of it. Optional: left out of every other card, and an older app ignores it. */
  finalAt?: number;
}

/** What a card is, as read now: its state, or the word that it is over. */
export interface LiveReading { over: boolean; state?: LiveContentState; final?: LiveContentState }

export const LAUNCH_KEY = /^launch:[A-Za-z0-9_-]{3,100}$/;
export const launchKey = (launchId: string) => `launch:${launchId}`;
export const FULFIL_KEY = 'fulfil';

/** An uncapped launch is an event only for this long after it opened (the app's own `freshWindow`). */
export const FRESH_WINDOW_MS = 6 * 3_600_000;
/** A launch opening within this long is worth a countdown (the app's own `soonWindow`). */
export const SOON_WINDOW_MS = 3 * 3_600_000;
/** ActivityKit ends an activity after eight hours; nothing is pushed past that. */
export const ACTIVITY_MAX_MS = 8 * 3_600_000;
/** How long a final card («sold out», «all handed over») stays on the Lock Screen. */
export const FINAL_LINGER_S = 8 * 60;
/** The card is marked «possibly out of date» this long after a push. */
export const STALE_AFTER_S = 30 * 60;
/** An unchanged card is sent again after this long, at priority 5, so its stale date keeps moving. */
export const HEARTBEAT_AFTER_MS = 12 * 60_000;
/** While a counted card is up the server asks to be woken this often. */
export const WAKE_EVERY_MS = 3 * 60_000;

export const isHostRole = (role: unknown) => typeof role === 'string' && role.startsWith('HOST_');
export const isAdminRole = (role: unknown) => role === 'ADMIN' || role === 'SUPER_ADMIN';
/** Who gets which card: staff the queue, administrators none, everyone else launches. */
export const cardKindFor = (role: unknown): LiveKind | null => isHostRole(role) ? 'fulfil' : isAdminRole(role) ? null : 'launch';

const num = (v: unknown) => Number(v ?? 0) || 0;

type LaunchRow = { id: string; status: string; quantity_cap: number | string | null; starts_at: string | null; created_at?: string | null; public_name: string; sold: number | string };

const LAUNCH_SQL = `SELECT l.id, l.status, l.quantity_cap, l.starts_at, l.created_at, p.public_name,
    COALESCE((SELECT SUM(ord.units) FROM orders ord WHERE ord.launch_id = l.id AND ord.status IN ('PAID','FULFILLED')), 0) AS sold
  FROM launches l JOIN products p ON p.id = l.product_id`;

/** The launch card's reading from a launch row (the same «sold» the market screen shows). */
export function launchReading(row: LaunchRow | undefined, now: number): LiveReading {
  if (!row || row.status !== 'LIVE' || !row.public_name) return { over: true };
  // The market's own start: the opening time, else when the launch was created.
  const start = Date.parse(row.starts_at || row.created_at || '');
  const capped = row.quantity_cap !== null && row.quantity_cap !== undefined && num(row.quantity_cap) > 0;
  const cap = capped ? num(row.quantity_cap) : 0;
  const sold = capped ? num(row.sold) : 0;
  const base: LiveContentState = { kind: 'launch', phase: 'live', title: row.public_name, sold, cap, count: 0, alerts: 0 };
  if (Number.isFinite(start) && start > now) return { over: false, state: { ...base, phase: 'soon', sold: 0, cap, opensAt: toSwiftDate(start) } };
  if (capped && sold >= cap) {
    const final: LiveContentState = { ...base, phase: 'soldout', sold: cap };
    return { over: false, state: final, final };
  }
  // An uncapped launch is an event only for a while; a capped one until it sells out.
  if (!capped && (!Number.isFinite(start) || now - start > FRESH_WINDOW_MS)) return { over: true };
  return { over: false, state: base };
}

export async function readLaunch(db: MajalDatabase, launchId: string, now = Date.now()): Promise<LiveReading> {
  const row = await db.prepare(`${LAUNCH_SQL} WHERE l.id = ?`).get<LaunchRow>(launchId);
  return launchReading(row, now);
}

/** The staff card: paid orders waiting to be handed over (the war room's own count), how long the oldest has waited, capacity alerts. */
export async function readFulfil(db: MajalDatabase, organizationId: string, now = Date.now()): Promise<LiveReading> {
  const scope = "launch_id IN (SELECT id FROM launches WHERE organization_id = ? AND status IN ('LIVE','PERMANENT','PAUSED'))";
  const waiting = await db.prepare(`SELECT COUNT(*) AS c, MIN(created_at) AS oldest FROM orders WHERE status = 'PAID' AND ${scope}`)
    .get<{ c: number | string; oldest: string | null }>(organizationId);
  const stock = await db.prepare(`SELECT capacity_units, reserved_units, alert_threshold_pct, manual_cutoff FROM launch_branch_stock WHERE ${scope}`)
    .all<{ capacity_units: number | string; reserved_units: number | string; alert_threshold_pct: number | string; manual_cutoff: number | string }>(organizationId);
  const alerts = stock.filter(row => stockAlert({ branch_id: '', ...row }).level !== 'OK').length;
  const count = num(waiting?.c);
  const base: LiveContentState = { kind: 'fulfil', phase: 'queue', title: '', sold: 0, cap: 0, count, alerts };
  if (count === 0) {
    const final: LiveContentState = { ...base, phase: 'clear' };
    return { over: false, state: final, final };
  }
  const oldest = waiting?.oldest ? Date.parse(waiting.oldest) : NaN;
  return { over: false, state: Number.isFinite(oldest) && oldest <= now ? { ...base, since: toSwiftDate(oldest) } : base };
}

/** A stable fingerprint of what the card says (the stale date is not part of it). */
export const stateHash = (state: LiveContentState) => createHash('sha1').update(JSON.stringify(state)).digest('hex').slice(0, 20);

/** Higher wins the Dynamic Island and the top of the Lock Screen when several cards are up. */
export function relevance(state: LiveContentState): number {
  switch (state.kind) {
    case 'fulfil': return state.phase === 'queue' ? 80 : 40;
    case 'decide': return state.phase === 'queue' ? 75 : 40;
    case 'order': return state.phase === 'received' ? 70 : 40;
    case 'gates': return state.phase === 'ready' ? 68 : state.phase === 'gates' ? 65 : 40;
    case 'waitlist': return state.phase === 'waiting' ? 55 : 40;
    case 'mine': return state.phase === 'live' ? 60 : state.phase === 'soon' ? 50 : 40;
    case 'review': case 'verify': return state.phase === 'pending' ? 45 : 40;
    default: return state.phase === 'live' ? 90 : state.phase === 'soon' ? 50 : 40;
  }
}

export type PushRecord = { lastHash?: string | null; lastPhase?: string | null; lastPushAt?: string | null; createdAt?: string | null };
export type PushDecision = { event: 'update' | 'end'; priority: 5 | 10; heartbeat: boolean; alert: boolean };

/**
 * Whether to send `reading` now, and how.
 * - the card is over: end it at once (a final reading lingers a few minutes);
 * - the reading changed: send it (priority 10 when the phase moved, 5 for a count);
 * - unchanged: repeat it at priority 5 before its stale date, for as long as the card can be alive; a countdown
 *   («soon») is not repeated, it goes stale at the opening by itself and the opening is its own push.
 * `alert` is true only for the one moment worth a sound: the sale opening.
 */
export function decidePush(record: PushRecord, reading: LiveReading, hash: string | null, now = Date.now()): PushDecision | null {
  if (reading.over) return { event: 'end', priority: 10, heartbeat: false, alert: false };
  const phase = reading.state!.phase;
  if (reading.final) return { event: 'end', priority: 10, heartbeat: false, alert: false };
  if (record.lastHash && record.lastHash === hash) {
    if (phase === 'soon') return null;
    const last = Date.parse(String(record.lastPushAt || ''));
    const born = Date.parse(String(record.createdAt || ''));
    if (!Number.isFinite(last) || now - last < HEARTBEAT_AFTER_MS) return null;
    if (Number.isFinite(born) && now - born > ACTIVITY_MAX_MS) return null;
    return { event: 'update', priority: 5, heartbeat: true, alert: false };
  }
  const moved = (record.lastPhase ?? null) !== phase;
  // The decisive moments (one sound each): a sale opening (launch, mine) and a launch gate becoming complete.
  const alert = (record.lastPhase === 'soon' && phase === 'live') || (record.lastPhase === 'gates' && phase === 'ready');
  // Priority 10 is for decisive moments only. The first two cards keep their old rule (any phase move); the newer cards
  // send 10 only where a sound goes with it, and everything else is a silent 5.
  const legacy = reading.state!.kind === 'launch' || reading.state!.kind === 'fulfil';
  return { event: 'update', priority: (legacy ? moved : alert) ? 10 : 5, heartbeat: false, alert };
}

export type Alert = { title: string; body: string; sound?: 'default' };
/** The words of the two alerts. No name, number or amount. */
export const OPENED_ALERT: Alert = { title: 'فُتح البيع', body: 'إطلاق تتابعه صار متاحًا الآن.' };
/** The facility owner's decisive moment: every launch gate is done. No notification of the app says this, so the card carries its own sound. */
export const GATES_READY_ALERT: Alert = { title: 'جاهزية الإطلاق اكتملت', body: 'كل البنود جاهزة. افتح التطبيق لتبدأ الإطلاق.' };
export const START_ALERT: Alert = { title: 'إطلاق ستتابعه يفتح قريبًا', body: 'ظهر على شاشة القفل ليبقى أمامك.' };

/** The `aps` dictionary of one Live Activity push (Apple: «Starting and updating Live Activities with ActivityKit push notifications»). */
export function liveAps(
  event: 'start' | 'update' | 'end',
  state: LiveContentState,
  options: { now?: number; alert?: Alert; identity?: { key: string; kind: LiveKind; ticket?: string }; lingerSeconds?: number } = {}
): Record<string, unknown> {
  const timestamp = Math.floor((options.now ?? Date.now()) / 1000);
  const aps: Record<string, unknown> = { timestamp, event, 'content-state': state };
  if (event === 'end') {
    aps['dismissal-date'] = timestamp + (options.lingerSeconds ?? 0);
  } else {
    // A countdown goes stale when the sale opens; a count, half an hour after the last push.
    const opens = state.opensAt !== undefined ? state.opensAt + SWIFT_EPOCH_S : undefined;
    // A countdown goes stale when the sale opens; a count, half an hour after the last push (a waitlist countdown: at the opening if that is sooner).
    aps['stale-date'] = state.phase === 'soon' && opens !== undefined ? opens
      : state.phase === 'waiting' && opens !== undefined ? Math.min(opens, timestamp + STALE_AFTER_S) : timestamp + STALE_AFTER_S;
    aps['relevance-score'] = relevance(state);
  }
  if (event === 'start') {
    aps['attributes-type'] = 'MajalLiveAttributes';
    aps.attributes = { identity: options.identity };
    // iOS 18+: the system then hands the app an update token for the card it started.
    aps['input-push-token'] = 1;
  }
  if (options.alert) aps.alert = options.alert;
  return aps;
}
