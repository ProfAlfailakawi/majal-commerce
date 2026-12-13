import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type RequestHandler, type Response } from 'express';
import { AuthenticatedRequest, AuthConfig, requireAuth, requireCsrf } from './auth';
import type { MajalDatabase } from './database';
import { hashedLiveKey, majalLiveFcmData, validMajalFcmToken, type MajalLiveFcmAction, type MajalLiveFcmSender } from './live-activity-fcm';
import { LIVE_TOKEN_PATTERN, type ApnsResult, type LiveActivityPush } from './apns-push';
import { GATES_FRESH_MS, MINE_KEY, kindOfKey, personCards, readCard, readingForHeld, type PersonCards } from './live-activity-cards';
import {
  ACTIVITY_MAX_MS, FINAL_LINGER_S, FULFIL_KEY, LAUNCH_KEY, GATES_READY_ALERT, OPENED_ALERT, SOON_WINDOW_MS, START_ALERT, WAKE_EVERY_MS,
  cardKindFor, decidePush, isHostRole, launchKey, launchReading, liveAps, readFulfil, readLaunch, stateHash, toSwiftDate,
  type LiveContentState, type LiveKind, type LiveReading
} from './live-activity-state';

/*
 * Majal's Live Activity on the server: the follower's launch card and the host staff's fulfilment card.
 *
 * It only LOOKS at launches, orders and stock (read-only) and talks to Apple. No route here is called from, or calls,
 * payment, cart or checkout code, and no customer path waits on it. The card is a reading of what the market and the war
 * room already show: a launch's public name, counts and times, never a name, phone, address or amount.
 *
 * Who may hold a card is decided here every run, not trusted from the device: a suspended user, an administrator, a staff
 * member who left the organisation, or a launch that is no longer live gets an end push and the token is dropped.
 */

export interface LiveSender {
  configured(): boolean;
  sendLiveActivity(token: string, push: LiveActivityPush): Promise<ApnsResult>;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const safeHexEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const nowIso = (ms: number) => new Date(ms).toISOString();
const iso = (ms: number) => nowIso(ms);

type TokenRow = {
  activity_id: string; token: string; user_id: string; card_key: string; org_id: string | null; device_id: string | null; created_at: string;
  last_hash: string | null; last_phase: string | null; last_push_at: string | null;
};
type UserRow = { id: string; status: string; role: string; host_business_id: string | null };

const MAX_TOKENS_PER_USER = 6;
const MAX_START_TOKENS_PER_USER = 5;
const MAX_ANDROID_TOKENS_PER_USER = 6;
const ANDROID_LIVE_KINDS = new Set<LiveKind>(['launch', 'fulfil', 'order', 'decide', 'gates', 'mine', 'review', 'verify', 'waitlist']);
const START_LEAD_MS = 60 * 60_000;
const START_SLACK_MS = 5_000;
const TICKET_TTL_MS = ACTIVITY_MAX_MS + 3_600_000;

export interface DispatchResult { updated: number; ended: number; started: number; dropped: number; nextWakeAt: number | null }

/** Everything a run needs from outside, so a test can run it with no network and no clock. */
export interface DispatchDeps {
  db: MajalDatabase; sender: LiveSender; now?: () => number; mintTicket?: () => string;
  androidSender?: MajalLiveFcmSender;
  /** Wall-clock budget of one run; past it the run stops and asks to be continued a few seconds later. Default 20 s. */
  budgetMs?: number;
}

export const RUN_BUDGET_MS = 20_000;
export const CONTINUE_AFTER_MS = 5_000;
export const MAX_TOKEN_ROWS = 2000;
/** Remote starts sent in one run; the rest continue in the next. */
export const MAX_STARTS_PER_RUN = 300;
const IN_CHUNK = 400;
export const WAKE_SLOW_MS = 15 * 60_000;
const marks = (n: number) => Array.from({ length: n }, () => '?').join(',');

/** Users of these ids, in a few batched queries. `host_business_id` is the validated organisation (an ACTIVE membership in that role), or null. */
async function loadUsers(db: MajalDatabase, ids: string[]) {
  const users = new Map<string, UserRow | undefined>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += IN_CHUNK) {
    const chunk = unique.slice(i, i + IN_CHUNK);
    const rows = await db.prepare(`SELECT u.id, u.status, u.role, u.host_business_id,
        (SELECT 1 FROM organization_memberships m WHERE m.organization_id = u.host_business_id AND m.user_id = u.id AND m.role = u.role AND m.status = 'ACTIVE' LIMIT 1) AS member
      FROM users u WHERE u.id IN (${marks(chunk.length)})`).all<UserRow & { member: number | null }>(...chunk);
    for (const { member, ...row } of rows) users.set(row.id, { ...row, host_business_id: isHostRole(row.role) && member ? row.host_business_id : null });
  }
  return users;
}

/** Of these users, the ones who have the app's own alerts on (an APNs device token): one batched query per 400. */
async function usersWithAlerts(db: MajalDatabase, ids: string[]) {
  const have = new Set<string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += IN_CHUNK) {
    const chunk = unique.slice(i, i + IN_CHUNK);
    for (const r of await db.prepare(`SELECT DISTINCT user_id FROM apns_device_tokens WHERE user_id IN (${marks(chunk.length)})`).all<{ user_id: string }>(...chunk)) have.add(r.user_id);
  }
  return have;
}

/**
 * What this person's token is allowed to show right now (over: end it). A person holds ONE card: the first of everything they
 * could be shown (live-activity-cards.ts), so a held card that is not the first is ended, and the first one carries
 * «and N others». A phase-1 card (a launch or the fulfilment queue) with nothing better beside it behaves as it always did.
 */
async function readingFor(row: TokenRow, user: UserRow | undefined, ctx: RunContext): Promise<LiveReading> {
  if (!user || user.status !== 'ACTIVE') return { over: true };
  if (row.card_key === FULFIL_KEY && (!user.host_business_id || user.host_business_id !== row.org_id)) return { over: true };
  if (kindOfKey(row.card_key) === null) return { over: true };
  let person = ctx.people.get(user.id);
  if (!person) {
    person = personCards({ db: ctx.db, user, now: ctx.now, held: ctx.held.get(user.id) ?? [], cache: ctx.cache });
    ctx.people.set(user.id, person);
  }
  const p = await person;
  // Per device: a card is ended for a better one only when THIS device holds it, or will be push-started it (an old app on another device proves nothing).
  const shows = new Set<string>((ctx.heldOn.get(user.id) ?? []).filter(h => row.device_id != null && h.device === row.device_id).map(h => h.key));
  const primary = p.primary;
  if (primary && primary.kind === 'launch' && !primary.reading.over && primary.reading.state?.phase === 'soon' && !shows.has(primary.key)) {
    if (await willPushStart(ctx, user.id, row.device_id, primary.key.slice('launch:'.length))) shows.add(primary.key);
  }
  return readingForHeld(p, row.card_key, shows);
}

/** True only when remoteStarts would open this launch on this device: a start token there, and the person follows with alerts on or waits for it. */
function willPushStart(ctx: RunContext, userId: string, device: string | null, launchId: string): Promise<boolean> {
  const id = `${userId}|${device ?? ''}|${launchId}`;
  let r = ctx.starts.get(id);
  if (!r) {
    r = (async () => {
      const tok = device == null
        ? await ctx.db.prepare('SELECT 1 AS x FROM live_activity_start_tokens WHERE user_id = ? LIMIT 1').get(userId)
        : await ctx.db.prepare('SELECT 1 AS x FROM live_activity_start_tokens WHERE user_id = ? AND device_id = ? LIMIT 1').get(userId, device);
      if (!tok) return false;
      // The same predicate remoteStarts uses: only a launch opening within START_LEAD_MS is pushed, and one claim per device and launch.
      const inLead = await ctx.db.prepare('SELECT 1 AS x FROM launches WHERE id = ? AND status = \'LIVE\' AND starts_at > ? AND starts_at <= ?').get(launchId, iso(ctx.now), iso(ctx.now + START_LEAD_MS));
      if (!inLead) return false;
      const claimed = device == null
        ? await ctx.db.prepare('SELECT 1 AS x FROM live_activity_starts WHERE user_id = ? AND card_key = ? LIMIT 1').get(userId, launchKey(launchId))
        : await ctx.db.prepare('SELECT 1 AS x FROM live_activity_starts WHERE device_id = ? AND card_key = ? LIMIT 1').get(device, launchKey(launchId));
      if (claimed) return false;
      const why = await ctx.db.prepare(`SELECT 1 AS x WHERE ? IN (SELECT cf.user_id FROM creator_follows cf JOIN collaborations c ON c.creator_id = cf.creator_id JOIN launches l ON l.collaboration_id = c.id WHERE l.id = ? AND cf.alerts_opt_in = 1)
          OR ? IN (SELECT w.user_id FROM drop_waitlist w WHERE w.launch_id = ? AND w.status = 'WAITING')`).get(userId, launchId, userId, launchId);
      return !!why;
    })();
    ctx.starts.set(id, r);
  }
  return r;
}

type RunContext = { db: MajalDatabase; now: number; cache: Map<string, Promise<LiveReading>>; people: Map<string, Promise<PersonCards>>; held: Map<string, string[]>; heldOn: Map<string, Array<{ key: string; device: string | null }>>; starts: Map<string, Promise<boolean>> };

/**
 * One run: opens cards an hour before a followed launch, updates every registered card whose reading changed (or is due a
 * repeat), ends cards that are over, and says when the next run is needed. Safe to run on several instances at once:
 * every send is claimed first with a conditional update.
 */
export async function dispatchLiveActivities(deps: DispatchDeps): Promise<DispatchResult> {
  const { db, sender } = deps;
  const clock = deps.now ?? Date.now;
  const at = clock();
  const budget = deps.budgetMs ?? RUN_BUDGET_MS;
  // `at` is the moment the run started; the budget is measured on the same clock.
  const expired = () => clock() - at > budget;
  const result: DispatchResult = { updated: 0, ended: 0, started: 0, dropped: 0, nextWakeAt: null };
  const apnsReady = sender.configured();
  const androidReady = Boolean(deps.androidSender?.configured());
  if (!apnsReady && !androidReady) return result;

  // The least recently pushed first, so a run cut short by its budget never starves the same cards.
  const rows = apnsReady ? await db.prepare(`SELECT activity_id, token, user_id, card_key, org_id, device_id, created_at, last_hash, last_phase, last_push_at FROM live_activity_tokens
    ORDER BY COALESCE(last_push_at, '') LIMIT ${MAX_TOKEN_ROWS}`).all<TokenRow>() : [];
  if (rows.length >= MAX_TOKEN_ROWS) console.warn(JSON.stringify({ severity: 'WARNING', event: 'live_tokens_limit_hit', limit: MAX_TOKEN_ROWS }));
  const users = await loadUsers(db, rows.map(r => r.user_id));
  let alertUsers: Set<string> | null = null;
  let cut = false;
  const cache = new Map<string, Promise<LiveReading>>();
  const held = new Map<string, string[]>();
  for (const r of rows) held.set(r.user_id, [...(held.get(r.user_id) ?? []), r.card_key]);
  const heldOn = new Map<string, Array<{ key: string; device: string | null }>>();
  for (const r of rows) heldOn.set(r.user_id, [...(heldOn.get(r.user_id) ?? []), { key: r.card_key, device: r.device_id ?? null }]);
  const ctx: RunContext = { db, now: at, cache, people: new Map(), held, heldOn, starts: new Map() };
  const opensAt: number[] = [];
  let counted = false;
  let countedSlow = false;

  for (const row of rows) {
    if (expired()) { cut = true; break; }
    const born = Date.parse(row.created_at);
    // The system ends a card after eight hours by itself: nothing more to say to it.
    if (Number.isFinite(born) && at - born > ACTIVITY_MAX_MS) { await db.prepare('DELETE FROM live_activity_tokens WHERE activity_id = ?').run(row.activity_id); result.dropped++; continue; }
    const reading = await readingFor(row, users.get(row.user_id), ctx);
    const endState = !reading.over ? reading.final ?? reading.state : undefined;
    if (!reading.over && (reading.state.phase === 'soon' || reading.state.kind === 'waitlist') && reading.state.opensAt !== undefined) opensAt.push((reading.state.opensAt + 978_307_200) * 1000);
    const hash = reading.over ? null : stateHash(reading.state);
    const decision = decidePush({ lastHash: row.last_hash, lastPhase: row.last_phase, lastPushAt: row.last_push_at, createdAt: row.created_at }, reading, hash, at);
    if (!reading.over && reading.state.phase !== 'soon' && !reading.final) { if (reading.state.kind === 'launch' || reading.state.kind === 'fulfil') counted = true; else countedSlow = true; }
    if (!decision) continue;

    if (decision.event === 'end') {
      // An end needs no claim: sending it twice is harmless. A failed send keeps the row for the next run.
      const state = endState ?? emptyState(row.card_key);
      const push: LiveActivityPush = { aps: liveAps('end', state, { now: at, lingerSeconds: reading.over ? 0 : FINAL_LINGER_S }), priority: 10, expirationSeconds: 3600 };
      let sent: ApnsResult;
      try { sent = await sender.sendLiveActivity(row.token, push); } catch { sent = { ok: false, gone: false, status: 0, error: 'throw' }; }
      if (sent.ok || sent.gone) { await db.prepare('DELETE FROM live_activity_tokens WHERE activity_id = ?').run(row.activity_id); result.ended++; }
      continue;
    }

    const state = (reading as LiveReading).state;
    // Claim first: the conditional update lets exactly one instance send this change.
    const claim = await db.prepare(`UPDATE live_activity_tokens SET last_hash = ?, last_phase = ?, last_push_at = ?, updated_at = ?
      WHERE activity_id = ? AND COALESCE(last_hash, '') = ? AND COALESCE(last_push_at, '') = ?`)
      .run(hash, state.phase, iso(at), iso(at), row.activity_id, row.last_hash ?? '', row.last_push_at ?? '');
    if (!claim.changes) continue;
    // One sound only: the system notification of the sale opening already reaches a person who has the app's alerts on.
    let alert = undefined;
    if (decision.alert) {
      if (state.kind === 'gates') {
        // No notification of the app says this, so this alert is the only sound.
        alert = { ...GATES_READY_ALERT, sound: 'default' as const };
      } else {
        alertUsers ??= await usersWithAlerts(db, rows.map(r => r.user_id));
        alert = alertUsers.has(row.user_id) ? { ...OPENED_ALERT } : { ...OPENED_ALERT, sound: 'default' as const };
      }
    }
    let sent: ApnsResult;
    try {
      sent = await sender.sendLiveActivity(row.token, { aps: liveAps('update', state, { now: at, alert }), priority: decision.priority, expirationSeconds: 0 });
    } catch {
      sent = { ok: false, gone: false, status: 0, error: 'throw' };
    }
    if (sent.ok) { result.updated++; continue; }
    if (sent.gone) { await db.prepare('DELETE FROM live_activity_tokens WHERE activity_id = ?').run(row.activity_id); result.dropped++; continue; }
    // A passing failure: give the claim back so the next run tries again.
    await db.prepare('UPDATE live_activity_tokens SET last_hash = ?, last_phase = ?, last_push_at = ? WHERE activity_id = ? AND last_hash = ?')
      .run(row.last_hash, row.last_phase, row.last_push_at, row.activity_id, hash);
  }

  // Cards already up are served first; opening new ones comes after, within what is left of the budget.
  if (!cut && apnsReady) {
    const started = await remoteStarts(deps, at, expired);
    result.started = started.sent;
    if (started.more) cut = true;
  }
  let androidCounted = false;
  if (!cut && androidReady && deps.androidSender) {
    const android = await dispatchAndroidLiveActivities(db, deps.androidSender, at, expired);
    result.updated += android.updated; result.ended += android.ended; result.started += android.started; result.dropped += android.dropped;
    androidCounted = android.counted;
    opensAt.push(...android.opensAt);
    if (android.more) cut = true;
  }
  result.nextWakeAt = await nextWake(db, at, counted || androidCounted, opensAt, countedSlow);
  // Cut short: continue a few seconds later instead of holding the wake-up open.
  if (cut) result.nextWakeAt = Math.min(result.nextWakeAt ?? Infinity, clock() + CONTINUE_AFTER_MS);
  return result;
}

const emptyState = (key: string): LiveContentState => {
  const kind = kindOfKey(key) ?? 'launch';
  return { kind, phase: kind === 'launch' ? 'soldout' : 'clear', title: '', sold: 0, cap: 0, count: 0, alerts: 0 };
};

/** When the next run is needed: soon while a counted card is up, at a sale's opening, and an hour before a scheduled one. */
async function nextWake(db: MajalDatabase, at: number, counted: boolean, opens: number[], countedSlow = false): Promise<number | null> {
  const candidates: number[] = [];
  if (counted) candidates.push(at + WAKE_EVERY_MS);
  // The newer cards change rarely: they are looked at every 15 minutes (the 12-minute repeat keeps them from going stale), not every 3.
  else if (countedSlow) candidates.push(at + WAKE_SLOW_MS);
  candidates.push(...opens.filter(t => t > at));
  const anyStartToken = await db.prepare('SELECT 1 AS x FROM live_activity_start_tokens LIMIT 1').get();
  if (anyStartToken) {
    const next = await db.prepare("SELECT MIN(starts_at) AS s FROM launches WHERE status = 'LIVE' AND starts_at > ?").get<{ s: string | null }>(iso(at + START_LEAD_MS));
    if (next?.s) {
      const start = Date.parse(next.s);
      if (Number.isFinite(start)) candidates.push(start - START_LEAD_MS + START_SLACK_MS);
    }
    // A launch already inside its last hour is handled by this run; the one after it is the query above.
    const inside = await db.prepare("SELECT MIN(starts_at) AS s FROM launches WHERE status = 'LIVE' AND starts_at > ? AND starts_at <= ?").get<{ s: string | null }>(iso(at), iso(at + START_LEAD_MS));
    if (inside?.s && Number.isFinite(Date.parse(inside.s))) candidates.push(Date.parse(inside.s));
  }
  const anyAndroidToken = await db.prepare('SELECT 1 AS x FROM majal_live_android_tokens LIMIT 1').get();
  if (anyAndroidToken) {
    const next = await db.prepare("SELECT MIN(starts_at) AS s FROM launches WHERE status = 'LIVE' AND starts_at > ?")
      .get<{ s: string | null }>(iso(at + SOON_WINDOW_MS));
    if (next?.s && Number.isFinite(Date.parse(next.s))) candidates.push(Date.parse(next.s) - SOON_WINDOW_MS + START_SLACK_MS);
  }
  return candidates.length ? Math.min(...candidates) : null;
}

/**
 * Opens the card on the phones of people who follow (alerts on) or wait for a launch that opens within the hour. At most
 * one remote start per device and launch: the claim is the primary key of live_activity_starts, so a second instance or a
 * second run finds it taken. Alert without a sound: Apple requires one on a start, and the notification of the same event
 * (the app's own APNs alert) is the only sound.
 */
async function remoteStarts(deps: DispatchDeps, at: number, expired: () => boolean): Promise<{ sent: number; more: boolean }> {
  const { db, sender } = deps;
  const launches = await db.prepare("SELECT l.id, l.starts_at FROM launches l WHERE l.status = 'LIVE' AND l.starts_at > ? AND l.starts_at <= ? ORDER BY l.starts_at LIMIT 30")
    .all<{ id: string; starts_at: string }>(iso(at), iso(at + START_LEAD_MS));
  let started = 0;
  let more = false;
  for (const launch of launches) {
    const reading = await readLaunch(db, launch.id, at);
    if (reading.over || reading.state.phase !== 'soon') continue;
    const key = launchKey(launch.id);
    const targets = await db.prepare(`SELECT t.token, t.device_id, t.user_id FROM live_activity_start_tokens t JOIN users u ON u.id = t.user_id
        WHERE u.status = 'ACTIVE' AND u.role NOT LIKE 'HOST!_%' ESCAPE '!' AND u.role NOT IN ('ADMIN','SUPER_ADMIN')
          AND (t.user_id IN (SELECT cf.user_id FROM creator_follows cf JOIN collaborations c ON c.creator_id = cf.creator_id JOIN launches l ON l.collaboration_id = c.id WHERE l.id = ? AND cf.alerts_opt_in = 1)
               OR t.user_id IN (SELECT w.user_id FROM drop_waitlist w WHERE w.launch_id = ? AND w.status = 'WAITING'))
          AND NOT EXISTS (SELECT 1 FROM live_activity_tokens a WHERE a.user_id = t.user_id AND a.card_key = ? AND (a.device_id = t.device_id OR a.device_id IS NULL))
          AND NOT EXISTS (SELECT 1 FROM live_activity_starts s WHERE s.device_id = t.device_id AND s.card_key = ?)
        LIMIT ${MAX_STARTS_PER_RUN + 1}`).all<{ token: string; device_id: string; user_id: string }>(launch.id, launch.id, key, key);
    for (const target of targets) {
      if (started >= MAX_STARTS_PER_RUN || expired()) { more = true; break; }
      const ticket = (deps.mintTicket ?? (() => randomBytes(24).toString('base64url')))();
      const claim = await db.prepare('INSERT INTO live_activity_starts(device_id, card_key, user_id, ticket_hash, created_at, expires_at) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(device_id, card_key) DO NOTHING')
        .run(target.device_id, key, target.user_id, sha256(ticket), iso(at), iso(at + TICKET_TTL_MS));
      if (!claim.changes) continue;
      let sent: ApnsResult;
      try {
        sent = await sender.sendLiveActivity(target.token, {
          aps: liveAps('start', reading.state, { now: at, alert: { ...START_ALERT }, identity: { key, kind: 'launch', ticket } }), priority: 10, expirationSeconds: 3600
        });
      } catch { sent = { ok: false, gone: false, status: 0, error: 'throw' }; }
      if (sent.ok) { started++; continue; }
      // Not delivered: free the claim so a later run tries again (a dead token is dropped instead).
      await db.prepare('DELETE FROM live_activity_starts WHERE device_id = ? AND card_key = ?').run(target.device_id, key);
      if (sent.gone) await db.prepare('DELETE FROM live_activity_start_tokens WHERE token = ?').run(target.token);
    }
  }
  // Used-up claims are not needed past their ticket's life.
  await db.prepare('DELETE FROM live_activity_starts WHERE expires_at < ?').run(iso(at - 86_400_000));
  return { sent: started, more };
}

/** The card the Android app shows as an ongoing notification (it has no Live Activity), or null. Same selection as the iOS app. */
export async function cardForUser(db: MajalDatabase, user: UserRow, now = Date.now(), heldKey?: string | null): Promise<{ key: string; state: LiveContentState; eventKey: string } | null> {
  const person = await personCards({ db, user, now, held: heldKey ? [heldKey] : [] });
  const primary = person.primary;
  if (!primary) return null;
  if (primary.reading.final && primary.key !== heldKey) return null;
  const reading = readingForHeld(person, primary.key, new Set(heldKey ? [heldKey] : []));
  if (reading.over || reading.final) return null;
  return { key: primary.key, state: reading.state, eventKey: primary.eventKey };
}

type AndroidLiveTokenRow = { token: string; user_id: string; device_id: string; registration_id: string; device_key_hash: string; last_key: string | null; last_kind: string | null; last_hash: string | null; last_push_at: string | null; revision: number | string };

async function androidCardExpiry(db: MajalDatabase, key: string, state: LiveContentState, at: number, eventKey?: string) {
  const swift = (v: number) => (v + 978_307_200) * 1000;
  if (state.phase === 'soon' && state.opensAt !== undefined) return swift(state.opensAt);
  if (state.finalAt !== undefined) return swift(state.finalAt) + FINAL_LINGER_S * 1000;
  if (state.since !== undefined) return swift(state.since) + ACTIVITY_MAX_MS;
  if (key.startsWith('launch:') || key.startsWith('mine:')) {
    const id = key.slice(key.indexOf(':') + 1);
    if (!(key.startsWith('launch:') ? LAUNCH_KEY : MINE_KEY).test(key)) return 0;
    const launch = await db.prepare('SELECT starts_at, created_at FROM launches WHERE id = ? AND status = \'LIVE\'').get<{ starts_at: string | null; created_at: string | null }>(id);
    const start = Date.parse(String(launch?.starts_at || launch?.created_at || ''));
    if (Number.isFinite(start)) return start + ACTIVITY_MAX_MS;
  }
  if (state.kind === 'gates' && key === 'gates') {
    const match = /^gates:([A-Za-z0-9_-]{3,100})$/.exec(eventKey ?? '');
    if (!match) return 0;
    const since = await db.prepare(`SELECT MAX(t) AS t FROM (
      SELECT MAX(updated_at) AS t FROM launch_gate_items WHERE collaboration_id = ?
      UNION ALL SELECT MAX(created_at) FROM contract_versions WHERE collaboration_id = ?
      UNION ALL SELECT updated_at FROM collaborations WHERE id = ?
      UNION ALL SELECT o.updated_at FROM organizations o JOIN collaborations c ON c.organization_id = o.id WHERE c.id = ?) x`)
      .get<{ t: string | null }>(match[1], match[1], match[1], match[1]);
    const changed = Date.parse(String(since?.t ?? ''));
    if (Number.isFinite(changed)) return changed + GATES_FRESH_MS;
  }
  return 0;
}

async function dispatchAndroidLiveActivities(db: MajalDatabase, sender: MajalLiveFcmSender, at: number, expired: () => boolean) {
  const stats = { updated: 0, ended: 0, started: 0, dropped: 0, counted: false, more: false, opensAt: [] as number[] };
  const rows = await db.prepare(`SELECT token, user_id, device_id, registration_id, device_key_hash, last_key, last_kind, last_hash, last_push_at, revision
    FROM majal_live_android_tokens ORDER BY COALESCE(last_push_at, '') LIMIT ${MAX_TOKEN_ROWS}`).all<AndroidLiveTokenRow>();
  const users = await loadUsers(db, rows.map(row => row.user_id));
  for (const row of rows) {
    if (expired()) { stats.more = true; break; }
    if (!validMajalFcmToken(row.token) || !/^[a-f0-9]{64}$/.test(row.device_key_hash)) {
      await db.prepare('DELETE FROM majal_live_android_tokens WHERE token = ?').run(row.token); stats.dropped++; continue;
    }
    const user = users.get(row.user_id);
    const card = user?.status === 'ACTIVE' ? await cardForUser(db, user, at, row.last_key) : null;
    const previousKey = row.last_key;
    const nextKey = card ? hashedLiveKey(card.key) : null;
    if (card && card.state.phase === 'soon' && card.state.opensAt !== undefined) stats.opensAt.push((card.state.opensAt + 978_307_200) * 1000);
    if (card && ((card.state.kind === 'launch' && card.state.phase === 'live') || (card.state.kind === 'fulfil' && card.state.phase === 'queue'))) stats.counted = true;

    let action: MajalLiveFcmAction | null = null, state: LiveContentState | null = null, payloadKey = '';
    let highPriority = true;
    if (card) {
      state = card.state;
      payloadKey = nextKey!;
      const hash = stateHash(state);
      if (previousKey !== nextKey) action = 'start';
      else if (row.last_hash !== hash) action = 'update';
      else {
        const last = Date.parse(String(row.last_push_at || ''));
        if (Number.isFinite(last) && at - last < 12 * 60_000) continue;
        action = 'update'; highPriority = false;
      }
      const expiry = await androidCardExpiry(db, card.key, state, at, card.eventKey);
      if (!expiry || expiry <= at || expiry > at + 24 * 60 * 60_000) continue;
    } else if (previousKey && row.last_kind && ANDROID_LIVE_KINDS.has(row.last_kind as LiveKind)) {
      action = 'end'; payloadKey = previousKey;
      state = { kind: row.last_kind as LiveKind, phase: 'clear', title: '', sold: 0, cap: 0, count: 0, alerts: 0 };
    } else if (previousKey) {
      await db.prepare('DELETE FROM majal_live_android_tokens WHERE token = ?').run(row.token); stats.dropped++; continue;
    }
    if (!action || !state) continue;
    const revision = Number(row.revision || 0) + 1;
    const expiry = action === 'end' ? 0 : await androidCardExpiry(db, card!.key, state, at, card!.eventKey);
    const data = majalLiveFcmData(action, state, payloadKey, row.device_key_hash, expiry, revision);
    if (!data) continue;
    const nextHash = action === 'end' ? null : stateHash(state);
    const claim = await db.prepare(`UPDATE majal_live_android_tokens SET last_key = ?, last_kind = ?, last_hash = ?, last_push_at = ?, revision = ?, updated_at = ?
      WHERE token = ? AND COALESCE(revision, 0) = ?`).run(action === 'end' ? null : payloadKey, action === 'end' ? null : state.kind,
        nextHash, iso(at), revision, iso(at), row.token, Number(row.revision || 0));
    if (!claim.changes) continue;
    let sent: { ok: boolean; gone?: boolean; skipped?: boolean; reason?: string };
    try { sent = await sender.send(row.token, data, highPriority); } catch { sent = { ok: false, reason: 'FCM_THROW' }; }
    if (sent.ok) {
      if (action === 'start') stats.started++;
      else if (action === 'end') { await db.prepare('DELETE FROM majal_live_android_tokens WHERE token = ? AND revision = ?').run(row.token, revision); stats.ended++; }
      else stats.updated++;
    } else if (sent.gone) {
      await db.prepare('DELETE FROM majal_live_android_tokens WHERE token = ?').run(row.token); stats.dropped++;
    } else {
      // Preserve monotonic revision while returning the state claim to its previous value for retry.
      await db.prepare(`UPDATE majal_live_android_tokens SET last_key = ?, last_kind = ?, last_hash = ?, last_push_at = ? WHERE token = ? AND revision = ?`)
        .run(row.last_key, row.last_kind, row.last_hash, row.last_push_at, row.token, revision);
      if (!sent.skipped) console.warn(JSON.stringify({ severity: 'WARNING', event: 'majal_android_live_send_failed', reason: sent.reason || 'unknown' }));
    }
  }
  return stats;
}

// ---------------------------------------------------------------------------------------------------------------- routes

const ACTIVITY_ID = /^[A-Za-z0-9-]{8,64}$/;
const DEVICE_ID = /^[A-Za-z0-9-]{8,64}$/;
const TICKET = /^[A-Za-z0-9_-]{24,64}$/;
const textOf = (v: unknown) => typeof v === 'string' ? v.trim() : '';

type Actor = { userId: string; viaTicket: boolean; hostBusinessId?: string; deviceId?: string };
type LiveRequest = AuthenticatedRequest & { liveActor?: Actor };

export interface LiveRouterOptions {
  /** Rate limits are built where `limitOptions` lives (server.ts). */
  limits: { register: RequestHandler; unregister: RequestHandler; state: RequestHandler };
  wakeAuth: RequestHandler;
  wake: () => Promise<void>;
  /** Books a Cloud Tasks wake-up at this time; true when one is on the books. Cheap, so it is awaited before answering. */
  scheduleWake?: (atMs: number) => Promise<boolean>;
  now?: () => number;
}

const fail = (res: Response, status: number, error: string, code?: string) => res.status(status).json({ error, ...(code ? { code } : {}) });

export function createLiveActivityRouter(db: MajalDatabase, authConfig: AuthConfig, options: LiveRouterOptions) {
  const router = Router();
  const authenticated = requireAuth(db, authConfig);
  const csrf = requireCsrf(authConfig);
  const now = options.now ?? Date.now;

  /** A card or a start token has appeared: ask for a run in a few seconds through Cloud Tasks (a queued task runs even when this instance is throttled). Without a queue, run now, after the answer. */
  const askForRun = async () => {
    const booked = options.scheduleWake ? await options.scheduleWake(now() + 5_000).catch(() => false) : false;
    if (!booked) void options.wake().catch(() => undefined);
  };

  const sessionActor = (req: LiveRequest, res: Response, next: NextFunction) => {
    void authenticated(req, res, () => csrf(req, res, () => { req.liveActor = { userId: req.auth!.user.id, viaTicket: false, hostBusinessId: req.auth!.user.hostBusinessId, deviceId: DEVICE_ID.test(textOf(req.body?.deviceId)) ? textOf(req.body?.deviceId) : undefined }; next(); }));
  };
  /**
   * A card's update token is registered by the signed-in page, or by the app on its own with the one-time ticket the
   * server put in the attributes of a card IT started (the app may be launched in the background, with no page). A ticket
   * proves one thing only: this device was sent this card.
   */
  const actor: RequestHandler = async (req: LiveRequest, res, next) => {
    const ticket = textOf(req.body?.ticket);
    if (!ticket) return sessionActor(req, res, next);
    if (!TICKET.test(ticket)) return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
    const key = textOf(req.body?.key);
    const row = await db.prepare('SELECT user_id, device_id FROM live_activity_starts WHERE ticket_hash = ? AND card_key = ? AND expires_at > ?').get<{ user_id: string; device_id: string }>(sha256(ticket), key, iso(now()));
    if (!row) return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
    // The device is the one the server sent the start to, never one the body names.
    req.liveActor = { userId: row.user_id, viaTicket: true, deviceId: row.device_id };
    next();
  };

  router.post('/register', options.limits.register, actor, async (req: LiveRequest, res) => {
    const activityId = textOf(req.body?.activityId), token = textOf(req.body?.token).toLowerCase(), key = textOf(req.body?.key);
    if (!ACTIVITY_ID.test(activityId) || !LIVE_TOKEN_PATTERN.test(token) || kindOfKey(key) === null) return fail(res, 400, 'بيانات غير صالحة.', 'INVALID');
    const user = await db.prepare('SELECT id, status, role, host_business_id FROM users WHERE id = ?').get<UserRow>(req.liveActor!.userId);
    if (!user || user.status !== 'ACTIVE') return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
    const kind: LiveKind | null = cardKindFor(user.role);
    let orgId: string | null = null;
    if (key === FULFIL_KEY) {
      // The organisation is the signed-in session's own (membership already checked there), never one the device names.
      if (kind !== 'fulfil' || req.liveActor!.viaTicket || !req.liveActor!.hostBusinessId) return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
      orgId = req.liveActor!.hostBusinessId;
    } else if (LAUNCH_KEY.test(key)) {
      if (kind !== 'launch') return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
      const reading = await readLaunch(db, key.slice('launch:'.length), now());
      if (reading.over) return fail(res, 404, 'الإطلاق غير متاح.', 'NOT_FOUND');
    } else {
      // The newer cards are started by the signed-in app only (never by a start ticket), and only for a moment that is this person's own.
      if (req.liveActor!.viaTicket) return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
      const validated = (await loadUsers(db, [user.id])).get(user.id) ?? user;
      const { reading } = await readCard({ db, user: validated, now: now(), held: [] }, key);
      if (reading.over) return fail(res, 404, 'البطاقة غير متاحة.', 'NOT_FOUND');
    }
    const existing = await db.prepare('SELECT user_id FROM live_activity_tokens WHERE activity_id = ?').get<{ user_id: string }>(activityId);
    if (existing && existing.user_id !== user.id) return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
    if (!existing) {
      const held = await db.prepare('SELECT COUNT(*) AS c FROM live_activity_tokens WHERE user_id = ?').get<{ c: number | string }>(user.id);
      if (Number(held?.c ?? 0) >= MAX_TOKENS_PER_USER) return fail(res, 409, 'عدد البطاقات بلغ حدّه.', 'LIVE_ACTIVITY_CAP');
    }
    const stamp = iso(now());
    // A new token for the same card replaces the old one (the app may re-request it); last_hash is kept so a change is still detected.
    await db.prepare(`INSERT INTO live_activity_tokens(activity_id, token, user_id, card_key, org_id, device_id, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(activity_id) DO UPDATE SET token = excluded.token, card_key = excluded.card_key, org_id = excluded.org_id,
        device_id = COALESCE(excluded.device_id, live_activity_tokens.device_id), updated_at = excluded.updated_at`)
      .run(activityId, token, user.id, key, orgId, req.liveActor!.deviceId ?? null, stamp, stamp);
    await askForRun();
    res.json({ ok: true });
  });

  // Whoever holds the token can drop it; the token is the secret. The same answer for a known and an unknown token.
  router.post('/unregister', options.limits.unregister, async (req, res) => {
    const activityId = textOf(req.body?.activityId), token = textOf(req.body?.token).toLowerCase();
    if (ACTIVITY_ID.test(activityId) && LIVE_TOKEN_PATTERN.test(token)) await db.prepare('DELETE FROM live_activity_tokens WHERE activity_id = ? AND token = ?').run(activityId, token);
    res.json({ ok: true });
  });

  router.post('/start-token', options.limits.register, sessionActor, async (req: LiveRequest, res) => {
    const token = textOf(req.body?.token).toLowerCase(), deviceId = textOf(req.body?.deviceId);
    if (!LIVE_TOKEN_PATTERN.test(token) || !DEVICE_ID.test(deviceId)) return fail(res, 400, 'بيانات غير صالحة.', 'INVALID');
    const user = req.auth!.user;
    if (cardKindFor(user.role) !== 'launch') return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
    const taken = await db.prepare('SELECT user_id, device_id FROM live_activity_start_tokens WHERE token = ?').get<{ user_id: string; device_id: string }>(token);
    if (!taken) {
      const held = await db.prepare('SELECT COUNT(*) AS c FROM live_activity_start_tokens WHERE user_id = ? AND device_id <> ?').get<{ c: number | string }>(user.id, deviceId);
      if (Number(held?.c ?? 0) >= MAX_START_TOKENS_PER_USER) return fail(res, 409, 'عدد الأجهزة بلغ حدّه.', 'LIVE_ACTIVITY_CAP');
    }
    const stamp = iso(now());
    // A device keeps one start token; a token moves to whoever is signed in on that device now.
    await db.prepare('DELETE FROM live_activity_start_tokens WHERE device_id = ? AND token <> ?').run(deviceId, token);
    await db.prepare(`INSERT INTO live_activity_start_tokens(token, user_id, device_id, created_at, updated_at) VALUES(?, ?, ?, ?, ?)
      ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, device_id = excluded.device_id, updated_at = excluded.updated_at`).run(token, user.id, deviceId, stamp, stamp);
    await askForRun();
    res.json({ ok: true });
  });

  router.post('/start-token/remove', options.limits.unregister, async (req, res) => {
    const token = textOf(req.body?.token).toLowerCase();
    if (LIVE_TOKEN_PATTERN.test(token)) await db.prepare('DELETE FROM live_activity_start_tokens WHERE token = ?').run(token);
    res.json({ ok: true });
  });

  /** Android FCM registration is session+CSRF authenticated; generation tombstones stop late sign-out requests. */
  router.post('/android-token', options.limits.register, sessionActor, async (req: LiveRequest, res) => {
    const token = textOf(req.body?.fcmToken), deviceId = textOf(req.body?.deviceId), registrationId = textOf(req.body?.registrationId);
    const presentedKey = textOf(req.body?.deviceKey);
    if (!validMajalFcmToken(token) || !DEVICE_ID.test(deviceId) || !/^[a-f0-9]{32}$/.test(registrationId)
      || (presentedKey && !/^[a-f0-9]{48,128}$/.test(presentedKey))) return fail(res, 400, 'بيانات غير صالحة.', 'INVALID');
    const user = req.auth!.user;
    if (!cardKindFor(user.role)) return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
    const devices = await db.prepare('SELECT COUNT(*) AS c FROM majal_live_android_tokens WHERE user_id = ? AND device_id <> ?').get<{ c: number | string }>(user.id, deviceId);
    if (Number(devices?.c ?? 0) >= MAX_ANDROID_TOKENS_PER_USER) return fail(res, 409, 'عدد الأجهزة بلغ حدّه.', 'LIVE_DEVICE_CAP');
    const tokenRow = await db.prepare('SELECT user_id, device_id, registration_id, device_key_hash FROM majal_live_android_tokens WHERE token = ?').get<{ user_id: string; device_id: string; registration_id: string; device_key_hash: string }>(token);
    const revocation = await db.prepare('SELECT 1 AS x FROM majal_live_android_revocations WHERE device_id = ? AND registration_id = ?').get(deviceId, registrationId);
    if (revocation) return fail(res, 409, 'انتهت صلاحية تسجيل الجهاز.', 'REVOKED');
    if (tokenRow && tokenRow.user_id !== user.id && (!presentedKey || !safeHexEqual(tokenRow.device_key_hash, sha256(presentedKey)))) return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
    const current = tokenRow && tokenRow.user_id === user.id && tokenRow.device_id === deviceId && tokenRow.registration_id === registrationId
      && presentedKey && safeHexEqual(tokenRow.device_key_hash, sha256(presentedKey));
    const deviceKey = current ? presentedKey : randomBytes(24).toString('hex');
    const stamp = iso(now());
    try {
      await db.transaction(async tx => {
        const blocked = await tx.prepare('SELECT 1 AS x FROM majal_live_android_revocations WHERE device_id = ? AND registration_id = ?').get(deviceId, registrationId);
        if (blocked) throw new Error('LIVE_GENERATION_REVOKED');
        const existing = await tx.prepare('SELECT user_id, device_id, registration_id, device_key_hash FROM majal_live_android_tokens WHERE token = ?').get<{ user_id: string; device_id: string; registration_id: string; device_key_hash: string }>(token);
        if (existing && existing.user_id !== user.id && (!presentedKey || !safeHexEqual(existing.device_key_hash, sha256(presentedKey)))) throw new Error('LIVE_DEVICE_OWNER_MISMATCH');
        await tx.prepare('DELETE FROM majal_live_android_tokens WHERE device_id = ? AND token <> ?').run(deviceId, token);
        await tx.prepare(`INSERT INTO majal_live_android_tokens(token, user_id, device_id, registration_id, device_key_hash, created_at, updated_at)
          VALUES(?, ?, ?, ?, ?, ?, ?) ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, device_id = excluded.device_id,
          registration_id = excluded.registration_id, device_key_hash = excluded.device_key_hash, last_key = NULL, last_kind = NULL,
          last_hash = NULL, last_push_at = NULL, revision = majal_live_android_tokens.revision + 1, updated_at = excluded.updated_at`)
          .run(token, user.id, deviceId, registrationId, sha256(deviceKey), stamp, stamp);
      });
    } catch (error) {
      if (String(error).includes('LIVE_GENERATION_REVOKED')) return fail(res, 409, 'انتهت صلاحية تسجيل الجهاز.', 'REVOKED');
      if (String(error).includes('LIVE_DEVICE_OWNER_MISMATCH')) return fail(res, 403, 'غير مسموح.', 'FORBIDDEN');
      throw error;
    }
    await askForRun();
    res.json({ ok: true, deviceKey });
  });

  router.post('/android-token/remove', options.limits.unregister, async (req, res) => {
    const token = textOf(req.body?.fcmToken), deviceId = textOf(req.body?.deviceId), registrationId = textOf(req.body?.registrationId);
    if (!validMajalFcmToken(token) || !DEVICE_ID.test(deviceId) || !/^[a-f0-9]{32}$/.test(registrationId)) return res.json({ ok: true });
    await db.transaction(async tx => {
      const row = await tx.prepare('SELECT token FROM majal_live_android_tokens WHERE device_id = ? AND registration_id = ?').get<{ token: string }>(deviceId, registrationId);
      if (row && row.token !== token) return;
      await tx.prepare(`INSERT INTO majal_live_android_revocations(device_id, registration_id, token_hash, revoked_at) VALUES(?, ?, ?, ?)
        ON CONFLICT(device_id, registration_id) DO NOTHING`).run(deviceId, registrationId, sha256(token), iso(now()));
      await tx.prepare('DELETE FROM majal_live_android_tokens WHERE device_id = ? AND registration_id = ? AND token = ?').run(deviceId, registrationId, token);
    });
    res.json({ ok: true });
  });

  // Cloud Tasks only (signed with the trigger account's OIDC token). The body is ignored: it asks the server to read what is stored.
  router.post('/wake', options.wakeAuth, async (_req, res) => {
    try {
      await options.wake();
      res.status(204).end();
    } catch (error) {
      console.warn(JSON.stringify({ severity: 'WARNING', event: 'live_wake_failed', error: error instanceof Error ? error.message.slice(0, 80) : 'unknown' }));
      res.status(503).end(); // Cloud Tasks delivers again
    }
  });

  // The Android app has no Live Activity: it shows this reading as an ongoing notification. Words and counts only.
  router.get('/state', options.limits.state, authenticated, async (req: AuthenticatedRequest, res) => {
    const u = req.auth!.user;
    const user: UserRow = { id: u.id, status: 'ACTIVE', role: u.role, host_business_id: u.hostBusinessId ?? null };
    const card = await cardForUser(db, user, now());
    if (!card) return res.json({ card: null });
    const s = card.state;
    res.json({
      card: {
        key: card.key, kind: s.kind, phase: s.phase, title: s.title, sold: s.sold, cap: s.cap, remaining: s.cap > 0 ? Math.max(0, s.cap - s.sold) : null,
        count: s.count, alerts: s.alerts,
        step: s.step ?? null, steps: s.steps ?? null,
        opensAtMs: s.opensAt !== undefined ? (s.opensAt + 978_307_200) * 1000 : null,
        sinceMs: s.since !== undefined ? (s.since + 978_307_200) * 1000 : null
      }
    });
  });

  // The card this person should hold now (the first of everything they wait for), for the app to start. Words, counts and times only.
  router.get('/cards', options.limits.state, authenticated, async (req: AuthenticatedRequest, res) => {
    const u = req.auth!.user;
    const user: UserRow = { id: u.id, status: 'ACTIVE', role: u.role, host_business_id: u.hostBusinessId ?? null };
    const heldRows = await db.prepare('SELECT card_key FROM live_activity_tokens WHERE user_id = ?').all<{ card_key: string }>(user.id);
    const person = await personCards({ db, user, now: now(), held: heldRows.map(r => r.card_key) });
    const first = person.primary && !person.primary.reading.over && !person.primary.reading.final ? person.primary : undefined;
    if (!first || first.reading.over) return res.json({ card: null });
    const reading = readingForHeld(person, first.key);
    if (reading.over) return res.json({ card: null });
    res.json({ card: { key: first.key, kind: first.kind, eventKey: first.eventKey, state: reading.state } });
  });

  return router;
}


