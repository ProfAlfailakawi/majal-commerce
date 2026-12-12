import type { MajalDatabase } from './database';
import {
  FRESH_WINDOW_MS, FULFIL_KEY, LAUNCH_KEY, SOON_WINDOW_MS, cardKindFor, isAdminRole, isHostRole, launchKey, launchReading, readFulfil, readLaunch, toSwiftDate,
  ACTIVITY_MAX_MS, type LiveContentState, type LiveKind, type LiveReading
} from './live-activity-state';

/*
 * Phase 7 cards of Majal's Live Activity: what a person WAITS for, read from what the app and the site already hold.
 *
 *   order     a paid order, until it is handed over              (consumer; tracking only, no payment of any kind)
 *   decide    decisions waiting for you                          (recipe owner, facility owner, supervisor; counts only)
 *   gates     launch readiness «5 of 7»                          (facility owner)
 *   mine      my launch's units left against its cap             (recipe owner)
 *   review    my product's review                                (recipe owner)
 *   verify    my supplier verification                           (supplier)
 *   waitlist  people waiting for the next opening                (marketing staff)
 *
 * Everything here only READS. Nothing writes to orders, stock, offers, contracts or payments, nothing here is called from them, and the
 * Lock Screen gets a status, a count and a time: never a name, an address, an amount, a product or what is in an order, an offer
 * or a contract. The settlement, the cart, the payment link and loyalty are not cards at all.
 *
 * One card per person: `buildCandidates` lists the moments a person could be shown, `pickCandidate` orders them with the same
 * comparator as the kit's `LivePriorityEngine` (apple/LiveActivityKit/Sources/LiveKitCalm.swift), and the dispatch ends every held
 * card that is not the first. The ranking table is pinned against the Swift app by apple/NativeTests/.../majal-live-contract.json.
 */

export const ORDER_KEY = /^order:[A-Za-z0-9_-]{3,100}$/;
export const MINE_KEY = /^mine:[A-Za-z0-9_-]{3,100}$/;
export const SINGLE_KEYS = ['decide', 'gates', 'review', 'verify', 'waitlist'] as const;
export const orderKey = (orderId: string) => `order:${orderId}`;
export const mineKey = (launchId: string) => `mine:${launchId}`;

/** The kind of a card key, or null for a key that is not ours. */
export function kindOfKey(key: string): LiveKind | null {
  if (key === FULFIL_KEY) return 'fulfil';
  if (LAUNCH_KEY.test(key)) return 'launch';
  if (ORDER_KEY.test(key)) return 'order';
  if (MINE_KEY.test(key)) return 'mine';
  return (SINGLE_KEYS as readonly string[]).includes(key) ? key as LiveKind : null;
}

/**
 * Only a launch is started by the server (a push-to-start an hour ahead). Every other card is started by the signed-in app, which asks
 * /cards when it opens or comes forward: starting needs no payment-side code and no new wake-up, and the server keeps the card fresh and ends it.
 */
export const SERVER_STARTED_KINDS: readonly LiveKind[] = ['launch'];

/** A final «delivered» or decision card stays this long on the Lock Screen after it happened. */
export const OUTCOME_WINDOW_MS = 10 * 60_000;
/** Total steps of a launch gate: the host verified, the contract signed, and the five checks the host ticks. */
export const GATE_KEYS = ['productionRecipeApproved', 'productNamePriceApproved', 'packagingDataCompleted', 'productionLocationSelected', 'settlementConfigApproved'] as const;
/** The «waiting for you» card lives this long after the newest request, the gates card this long after the last change to the gate. */
export const DECIDE_FRESH_MS = 24 * 3_600_000;
export const GATES_FRESH_MS = 24 * 3_600_000;
export const GATE_TOTAL = GATE_KEYS.length + 2;

export type UserRow = { id: string; status: string; role: string; host_business_id: string | null };

export type Candidate = {
  key: string;
  kind: LiveKind;
  /** 0 ends soonest, 1 needs you, 2 you only follow, 3 a final state (shown only when nothing else is). */
  priority: 0 | 1 | 2 | 3;
  /** Milliseconds; the moment the thing ends or opens. */
  endsAt?: number;
  rank: number;
  tiebreak: string;
  /** What «إخفاء» remembers: a new event has a new one. */
  eventKey: string;
  reading: LiveReading;
};

/** The written order inside each class (the owner's plan, section 6). Lower first. The Swift app holds the same table (MajalLiveRank). */
export const RANK = { launchSoon: 10, mineSoon: 12, waitlist: 14, fulfil: 18, decide: 20, gates: 22, review: 30, verify: 32, order: 34, launch: 36, mine: 38, final: 90 } as const;

const num = (v: unknown) => Number(v ?? 0) || 0;
const ms = (v: string | null | undefined) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? t : NaN; };
const swiftOf = (t: number) => Number.isFinite(t) ? toSwiftDate(t) : undefined;
const base = (kind: LiveKind, phase: LiveContentState['phase']): LiveContentState => ({ kind, phase, title: '', sold: 0, cap: 0, count: 0, alerts: 0 });
const over: LiveReading = { over: true };

/** The comparator of `LivePriorityEngine.isBefore`: class, then the earlier end (one with an end first), rank, tiebreak, key. */
export function isBefore(a: Candidate, b: Candidate): boolean {
  if (a.priority !== b.priority) return a.priority < b.priority;
  if (a.endsAt !== undefined && b.endsAt !== undefined && a.endsAt !== b.endsAt) return a.endsAt < b.endsAt;
  if ((a.endsAt !== undefined) !== (b.endsAt !== undefined)) return a.endsAt !== undefined;
  if (a.rank !== b.rank) return a.rank < b.rank;
  if (a.tiebreak !== b.tiebreak) return a.tiebreak < b.tiebreak;
  if (a.key !== b.key) return a.key < b.key;
  return a.eventKey < b.eventKey;
}

export function pickCandidate(candidates: Candidate[]): { primary?: Candidate; others: Candidate[] } {
  const best = new Map<string, Candidate>();
  for (const c of candidates) { const have = best.get(c.key); if (c.key && (!have || isBefore(c, have))) best.set(c.key, c); }
  const ordered = [...best.values()].sort((a, b) => isBefore(a, b) ? -1 : isBefore(b, a) ? 1 : 0);
  return { primary: ordered[0], others: ordered.slice(1) };
}

// ---------------------------------------------------------------------------------------------------------------- order

/**
 * A consumer's own order, from paid until handed over. A pending payment, a cancelled or refunded order is nothing here: the
 * payment itself stays on the page. The card carries the time the order was paid, and the word that it was handed over.
 */
export async function readOrder(db: MajalDatabase, userId: string, orderId: string, now: number): Promise<LiveReading> {
  const row = await db.prepare('SELECT status, created_at, updated_at, fulfilled_at FROM orders WHERE id = ? AND consumer_user_id = ?')
    .get<{ status: string; created_at: string; updated_at: string; fulfilled_at: string | null }>(orderId, userId);
  if (!row) return over;
  const changed = ms(row.updated_at);
  if (row.status === 'PAID') {
    if (!Number.isFinite(changed) || now - changed > ACTIVITY_MAX_MS) return over;
    return { over: false, state: { ...base('order', 'received'), since: swiftOf(Math.min(changed, now)) } };
  }
  if (row.status === 'FULFILLED') {
    // finalAt is the moment of hand-over itself (orders.fulfilled_at, written once when the order is delivered), never updated_at (any
    // later edit moves that) and never `now`. Without a valid fulfilled_at the ending still shows, but with no finalAt: no celebration.
    const handedOver = row.fulfilled_at ? ms(row.fulfilled_at) : NaN;
    const valid = Number.isFinite(handedOver);
    const at = valid ? handedOver : changed;
    if (!Number.isFinite(at) || now - at > OUTCOME_WINDOW_MS) return over;
    const final: LiveContentState = { ...base('order', 'delivered'), ...(valid ? { finalAt: toSwiftDate(handedOver) } : {}) };
    return { over: false, state: final, final };
  }
  return over;
}

async function orderCandidates(db: MajalDatabase, userId: string, now: number): Promise<Candidate[]> {
  const rows = await db.prepare("SELECT id, updated_at FROM orders WHERE consumer_user_id = ? AND status = 'PAID' AND updated_at > ? ORDER BY updated_at DESC, id LIMIT 5")
    .all<{ id: string; updated_at: string }>(userId, new Date(now - ACTIVITY_MAX_MS).toISOString());
  const out: Candidate[] = [];
  for (const r of rows) {
    const reading = await readOrder(db, userId, r.id, now);
    if (!reading.over && !reading.final) out.push({ key: orderKey(r.id), kind: 'order', priority: 2, rank: RANK.order, tiebreak: r.updated_at, eventKey: orderKey(r.id), reading });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- decide

type Waiting = { c: number | string; oldest: string | null; newest: string | null };
const waiting = (r: Waiting | undefined) => ({ count: num(r?.c), oldest: ms(r?.oldest), newest: ms(r?.newest) });

/** The three things a creator or a facility owner decides, counted (never named): access requests, an offer's answer, a contract's signature. */
async function negotiationQueue(db: MajalDatabase, side: 'CREATOR' | 'HOST', ownerId: string) {
  const col = side === 'CREATOR' ? 'c.creator_id' : 'c.organization_id';
  // The offer a collaboration waits on is the pending one; who sent it decides whose turn it is.
  const senderIsHost = side === 'CREATOR' ? "s.role LIKE 'HOST!_%' ESCAPE '!'" : "s.role NOT LIKE 'HOST!_%' ESCAPE '!'";
  const parts: ReturnType<typeof waiting>[] = [];
  if (side === 'CREATOR') {
    parts.push(waiting(await db.prepare("SELECT COUNT(*) AS c, MIN(created_at) AS oldest, MAX(created_at) AS newest FROM recipe_access_grants WHERE creator_id = ? AND status = 'REQUESTED'").get<Waiting>(ownerId)));
  }
  parts.push(waiting(await db.prepare(`SELECT COUNT(*) AS c, MIN(o.created_at) AS oldest, MAX(o.created_at) AS newest
      FROM offer_versions o JOIN collaborations c ON c.id = o.collaboration_id JOIN users s ON s.id = o.sender_user_id
      WHERE ${col} = ? AND c.stage = 'OFFER_SENT' AND o.status = 'PENDING' AND ${senderIsHost}`).get<Waiting>(ownerId)));
  parts.push(waiting(await db.prepare(`SELECT COUNT(*) AS c, MIN(v.created_at) AS oldest, MAX(v.created_at) AS newest
      FROM contract_versions v JOIN collaborations c ON c.id = v.collaboration_id
      WHERE ${col} = ? AND c.stage = 'CONTRACTING' AND v.status = 'PENDING_SIGNATURES'
        AND v.version_number = (SELECT MAX(version_number) FROM contract_versions WHERE collaboration_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM contract_signatures g WHERE g.contract_id = v.id AND g.signer_side = ?)`).get<Waiting>(ownerId, side)));
  return parts;
}

/** A supervisor's queues: the same five the approvals screen counts (products, suppliers, jobs, reports, deletions). Payments are not among them. */
async function approvalsQueue(db: MajalDatabase) {
  const q = (sql: string) => db.prepare(sql).get<Waiting>().then(waiting);
  return Promise.all([
    q("SELECT COUNT(*) AS c, MIN(created_at) AS oldest, MAX(created_at) AS newest FROM products WHERE approval_status = 'PENDING'"),
    q("SELECT COUNT(*) AS c, MIN(updated_at) AS oldest, MAX(updated_at) AS newest FROM supplier_profiles WHERE verification_status = 'PENDING'"),
    q("SELECT COUNT(*) AS c, MIN(submitted_at) AS oldest, MAX(submitted_at) AS newest FROM job_posts WHERE status = 'PENDING_REVIEW'"),
    q("SELECT COUNT(*) AS c, MIN(created_at) AS oldest, MAX(created_at) AS newest FROM review_reports WHERE status = 'OPEN'"),
    q("SELECT COUNT(*) AS c, MIN(requested_at) AS oldest, MAX(requested_at) AS newest FROM account_deletion_requests WHERE status = 'PENDING'")
  ]);
}

export const canDecide = (role: string) => role === 'CREATOR' || role === 'HOST_OWNER' || isAdminRole(role);

/** «Waiting for you»: one count, the age of the oldest, nothing about what it is. Zero is a final «all handled». */
export async function readDecide(db: MajalDatabase, user: UserRow, now = Date.now()): Promise<LiveReading & { newest?: number }> {
  if (!canDecide(user.role)) return over;
  let parts: ReturnType<typeof waiting>[];
  if (user.role === 'CREATOR') {
    const profile = await db.prepare('SELECT id FROM creator_profiles WHERE user_id = ?').get<{ id: string }>(user.id);
    if (!profile) return over;
    parts = await negotiationQueue(db, 'CREATOR', profile.id);
  } else if (user.role === 'HOST_OWNER') {
    if (!user.host_business_id) return over;
    parts = await negotiationQueue(db, 'HOST', user.host_business_id);
  } else {
    parts = await approvalsQueue(db);
  }
  const count = parts.reduce((n, p) => n + p.count, 0);
  const state: LiveContentState = { ...base('decide', 'queue'), count };
  if (count === 0) {
    const final = { ...state, phase: 'clear' as const };
    return { over: false, state: final, final };
  }
  const oldest = Math.min(...parts.filter(p => p.count > 0 && Number.isFinite(p.oldest)).map(p => p.oldest));
  const newest = Math.max(...parts.filter(p => p.count > 0 && Number.isFinite(p.newest)).map(p => p.newest));
  // An old queue is not news: the card lives DECIDE_FRESH_MS after the newest request arrived, and a new request brings it back.
  if (Number.isFinite(newest) && now - newest > DECIDE_FRESH_MS) return over;
  const since = Number.isFinite(oldest) ? swiftOf(oldest) : undefined;
  return { over: false, state: since === undefined ? state : { ...state, since }, ...(Number.isFinite(newest) ? { newest } : {}) };
}

// ---------------------------------------------------------------------------------------------------------------- gates

type GateRow = { id: string; organization_id: string; updated_at: string };

/** How many of the launch gate's seven items are done for a collaboration (the site's own rule: server/domain.ts `launchGate`). */
export async function gateProgress(db: MajalDatabase, collab: GateRow): Promise<number> {
  const org = await db.prepare('SELECT verification_status FROM organizations WHERE id = ?').get<{ verification_status: string }>(collab.organization_id);
  const contract = await db.prepare('SELECT status FROM contract_versions WHERE collaboration_id = ? ORDER BY version_number DESC LIMIT 1').get<{ status: string }>(collab.id);
  const manual = await db.prepare('SELECT gate_key, value FROM launch_gate_items WHERE collaboration_id = ?').all<{ gate_key: string; value: number | string }>(collab.id);
  const done = new Set(manual.filter(i => num(i.value) === 1).map(i => i.gate_key));
  return (org?.verification_status === 'VERIFIED' ? 1 : 0) + (contract?.status === 'FULLY_SIGNED' ? 1 : 0) + GATE_KEYS.filter(k => done.has(k)).length;
}

/** The facility owner's collaboration that is signed but not yet live, the one nearest to ready. */
export async function readGates(db: MajalDatabase, user: UserRow, now = Date.now()): Promise<LiveReading & { eventKey?: string }> {
  if (user.role !== 'HOST_OWNER' || !user.host_business_id) return over;
  const rows = await db.prepare("SELECT id, organization_id, updated_at FROM collaborations WHERE organization_id = ? AND stage = 'SIGNED' ORDER BY updated_at DESC, id LIMIT 12").all<GateRow>(user.host_business_id);
  if (!rows.length) return over;
  const scored = await Promise.all(rows.map(async r => ({ r, done: await gateProgress(db, r) })));
  scored.sort((a, b) => b.done - a.done || (a.r.id < b.r.id ? -1 : 1));
  const best = scored[0];
  // Stuck at 5/7 for days, or ready for days, is not an event: the card lives 24 h after the last change to that gate.
  const last = await db.prepare(`SELECT MAX(t) AS t FROM (
      SELECT MAX(updated_at) AS t FROM launch_gate_items WHERE collaboration_id = ?
      UNION ALL SELECT MAX(created_at) FROM contract_versions WHERE collaboration_id = ?
      UNION ALL SELECT updated_at FROM collaborations WHERE id = ?
      UNION ALL SELECT updated_at FROM organizations WHERE id = ?) x`).get<{ t: string | null }>(best.r.id, best.r.id, best.r.id, best.r.organization_id);
  const changed = ms(last?.t);
  if (!Number.isFinite(changed) || now - changed > GATES_FRESH_MS) return over;
  const state: LiveContentState = { ...base('gates', best.done >= GATE_TOTAL ? 'ready' : 'gates'), count: best.done, cap: GATE_TOTAL };
  return { over: false, state, eventKey: `gates:${best.r.id}` };
}

// ---------------------------------------------------------------------------------------------------------------- mine

const MINE_SQL = `SELECT l.id, l.status, l.quantity_cap, l.starts_at, l.created_at, p.public_name,
    COALESCE((SELECT SUM(ord.units) FROM orders ord WHERE ord.launch_id = l.id AND ord.status IN ('PAID','FULFILLED')), 0) AS sold
  FROM launches l JOIN products p ON p.id = l.product_id JOIN collaborations c ON c.id = l.collaboration_id`;

/** A recipe owner's own launch: units left against the cap, then the end. Units only: no amount, no buyer, no product name. */
export async function readMine(db: MajalDatabase, user: UserRow, launchId: string, now: number): Promise<LiveReading> {
  if (user.role !== 'CREATOR') return over;
  const row = await db.prepare(`${MINE_SQL} WHERE l.id = ? AND c.creator_id = (SELECT id FROM creator_profiles WHERE user_id = ?)`).get<Parameters<typeof launchReading>[0]>(launchId, user.id);
  const r = launchReading(row, now);
  // Before the opening there is nothing to count; the card starts when the sale is on.
  if (r.over || r.state.phase === 'soon') return over;
  const state: LiveContentState = { ...r.state, kind: 'mine', title: '' };
  const final = r.final ? { ...r.final, kind: 'mine' as const, title: '' } : undefined;
  return { over: false, state, ...(final ? { final } : {}) };
}

async function mineCandidates(db: MajalDatabase, user: UserRow, now: number): Promise<Candidate[]> {
  if (user.role !== 'CREATOR') return [];
  const rows = await db.prepare(`${MINE_SQL} WHERE l.status = 'LIVE' AND c.creator_id = (SELECT id FROM creator_profiles WHERE user_id = ?) ORDER BY l.starts_at DESC, l.id LIMIT 12`)
    .all<Parameters<typeof launchReading>[0] & { id: string }>(user.id);
  const out: Candidate[] = [];
  for (const row of rows) {
    const r = launchReading(row, now);
    if (r.over || r.final || r.state.phase !== 'live') continue;
    out.push({ key: mineKey(row.id), kind: 'mine', priority: 2, rank: RANK.mine, tiebreak: row.id, eventKey: mineKey(row.id), reading: { over: false, state: { ...r.state, kind: 'mine', title: '' } } });
  }
  // The launch nearest to selling out leads, like the follower's card.
  out.sort((a, b) => !a.reading.over && !b.reading.over ? (a.reading.state.cap - a.reading.state.sold || 1e9) - (b.reading.state.cap - b.reading.state.sold || 1e9) : 0);
  return out.map((c, i) => ({ ...c, rank: RANK.mine + i }));
}

// ---------------------------------------------------------------------------------------------------------------- review / verify

const REVIEW_STATIONS = 3;

/** A recipe owner's products waiting for the administration's review, then the answer (a short final). */
export async function readReview(db: MajalDatabase, user: UserRow, now: number): Promise<LiveReading> {
  if (user.role !== 'CREATOR') return over;
  const profile = await db.prepare('SELECT id FROM creator_profiles WHERE user_id = ?').get<{ id: string }>(user.id);
  if (!profile) return over;
  const pending = await db.prepare("SELECT COUNT(*) AS c, MIN(updated_at) AS oldest FROM products WHERE creator_id = ? AND approval_status = 'PENDING'").get<{ c: number | string; oldest: string | null }>(profile.id);
  const count = num(pending?.c);
  if (count > 0) {
    const since = swiftOf(ms(pending?.oldest));
    return { over: false, state: { ...base('review', 'pending'), count, step: 1, steps: REVIEW_STATIONS, ...(since === undefined ? {} : { since }) } };
  }
  const decided = await db.prepare("SELECT approval_status, approval_reviewed_at FROM products WHERE creator_id = ? AND approval_status IN ('APPROVED','REJECTED') AND approval_reviewed_at IS NOT NULL ORDER BY approval_reviewed_at DESC LIMIT 1")
    .get<{ approval_status: string; approval_reviewed_at: string }>(profile.id);
  const at = ms(decided?.approval_reviewed_at);
  if (decided && Number.isFinite(at) && now - at <= OUTCOME_WINDOW_MS) {
    const final: LiveContentState = { ...base('review', decided.approval_status === 'APPROVED' ? 'approved' : 'returned'), step: 2, steps: REVIEW_STATIONS };
    return { over: false, state: final, final };
  }
  return over;
}

/** A supplier's verification: under review, then the answer. Only the status; never the registration number or the note. */
export async function readVerify(db: MajalDatabase, user: UserRow, now: number): Promise<LiveReading> {
  if (isHostRole(user.role) || isAdminRole(user.role)) return over;
  const row = await db.prepare('SELECT verification_status, updated_at, reviewed_at FROM supplier_profiles WHERE user_id = ?').get<{ verification_status: string; updated_at: string; reviewed_at: string | null }>(user.id);
  if (!row) return over;
  if (row.verification_status === 'PENDING') {
    const since = swiftOf(ms(row.updated_at));
    return { over: false, state: { ...base('verify', 'pending'), step: 1, steps: REVIEW_STATIONS, ...(since === undefined ? {} : { since }) } };
  }
  const at = ms(row.reviewed_at);
  if ((row.verification_status === 'VERIFIED' || row.verification_status === 'NEEDS_ACTION') && Number.isFinite(at) && now - at <= OUTCOME_WINDOW_MS) {
    const final: LiveContentState = { ...base('verify', row.verification_status === 'VERIFIED' ? 'verified' : 'action'), step: 2, steps: REVIEW_STATIONS };
    return { over: false, state: final, final };
  }
  return over;
}

// ---------------------------------------------------------------------------------------------------------------- waitlist

/** Marketing staff: how many people wait for the next opening of the organisation (inside three hours). A count, no one's name or phone. */
export async function readWaitlist(db: MajalDatabase, user: UserRow, now: number): Promise<LiveReading> {
  if (user.role !== 'HOST_MARKETING' || !user.host_business_id) return over;
  const next = await db.prepare("SELECT MIN(starts_at) AS s FROM launches WHERE organization_id = ? AND status = 'LIVE' AND starts_at > ? AND starts_at <= ?")
    .get<{ s: string | null }>(user.host_business_id, new Date(now).toISOString(), new Date(now + SOON_WINDOW_MS).toISOString());
  const opens = ms(next?.s);
  if (!Number.isFinite(opens)) return over;
  const row = await db.prepare(`SELECT COUNT(*) AS c FROM drop_waitlist w JOIN launches l ON l.id = w.launch_id
    WHERE l.organization_id = ? AND l.status = 'LIVE' AND l.starts_at > ? AND l.starts_at <= ? AND w.status = 'WAITING'`)
    .get<{ c: number | string }>(user.host_business_id, new Date(now).toISOString(), new Date(now + SOON_WINDOW_MS).toISOString());
  // Nobody waiting is not an event: no card (a quiet organisation never gets a countdown to nothing).
  if (num(row?.c) === 0) return over;
  return { over: false, state: { ...base('waitlist', 'waiting'), count: num(row?.c), opensAt: toSwiftDate(opens) } };
}

// ---------------------------------------------------------------------------------------------------------------- one person, every moment

export type CandidateInput = {
  db: MajalDatabase;
  user: UserRow;
  now: number;
  /** The card keys this person's devices hold (so a held card whose moment is a final one can still end well). */
  held: string[];
  /** Readings shared between people in one run (a launch, a staff queue). */
  cache?: Map<string, Promise<LiveReading>>;
};

const shared = (cache: Map<string, Promise<LiveReading>> | undefined, key: string, make: () => Promise<LiveReading>) => {
  if (!cache) return make();
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key)!;
};

/** A reading of one of this person's card keys, as the person may see it: over when the key is not theirs or no longer true. */
export async function readCard(input: CandidateInput, key: string): Promise<{ reading: LiveReading; eventKey: string }> {
  const { db, user, now, cache } = input;
  const none = { reading: over, eventKey: key };
  if (user.status !== 'ACTIVE') return none;
  const kind = kindOfKey(key);
  switch (kind) {
    case 'launch': {
      if (cardKindFor(user.role) !== 'launch') return none;
      return { reading: await shared(cache, key, () => readLaunch(db, key.slice('launch:'.length), now)), eventKey: key };
    }
    case 'fulfil': {
      if (cardKindFor(user.role) !== 'fulfil' || !user.host_business_id) return none;
      const org = user.host_business_id;
      return { reading: await shared(cache, `fulfil:${org}`, () => readFulfil(db, org, now)), eventKey: key };
    }
    case 'order': return { reading: await readOrder(db, user.id, key.slice('order:'.length), now), eventKey: key };
    case 'mine': return { reading: await readMine(db, user, key.slice('mine:'.length), now), eventKey: key };
    case 'decide': {
      const reading = await readDecide(db, user, now);
      return { reading, eventKey: reading.newest !== undefined ? `decide:${reading.newest}` : 'decide' };
    }
    case 'gates': { const r = await readGates(db, user, now); return { reading: r, eventKey: r.eventKey ?? 'gates' }; }
    case 'review': return { reading: await readReview(db, user, now), eventKey: 'review' };
    case 'verify': return { reading: await readVerify(db, user, now), eventKey: 'verify' };
    case 'waitlist': return { reading: await readWaitlist(db, user, now), eventKey: 'waitlist' };
    default: return none;
  }
}

function classify(key: string, reading: LiveReading): Pick<Candidate, 'priority' | 'rank' | 'endsAt'> {
  if (reading.over) return { priority: 3, rank: RANK.final };
  if (reading.final) return { priority: 3, rank: RANK.final };
  const s = reading.state;
  const opens = s.opensAt !== undefined ? (s.opensAt + 978_307_200) * 1000 : undefined;
  switch (s.kind) {
    case 'launch': return s.phase === 'soon' ? { priority: 0, rank: RANK.launchSoon, endsAt: opens } : { priority: 2, rank: RANK.launch };
    case 'mine': return { priority: 2, rank: RANK.mine };
    case 'waitlist': return { priority: 0, rank: RANK.waitlist, endsAt: opens };
    case 'fulfil': return { priority: 1, rank: RANK.fulfil };
    case 'decide': return { priority: 1, rank: RANK.decide };
    case 'gates': return { priority: 1, rank: RANK.gates };
    case 'review': return { priority: 2, rank: RANK.review };
    case 'verify': return { priority: 2, rank: RANK.verify };
    default: return { priority: 2, rank: RANK.order };
  }
}

/**
 * Every moment this person could be shown now, plus the held cards (a held card that is over or final is listed too, as a
 * final, so it can end well and so «one card» can end it when something better exists).
 */
export async function buildCandidates(input: CandidateInput): Promise<Candidate[]> {
  const { db, user, now } = input;
  if (user.status !== 'ACTIVE') return [];
  const keys = new Set<string>(input.held);
  const kind = cardKindFor(user.role);
  // The follower's launch: the nearest to selling out when open, else the next opening inside three hours (the Android notice's own choice).
  if (kind === 'launch') for (const k of await followedLaunchKeys(db, user.id, now)) keys.add(k);
  if (kind === 'fulfil' && user.host_business_id) keys.add(FULFIL_KEY);
  if (canDecide(user.role)) keys.add('decide');
  if (user.role === 'HOST_OWNER') keys.add('gates');
  if (user.role === 'CREATOR') { keys.add('review'); for (const c of await mineCandidates(db, user, now)) keys.add(c.key); }
  if (user.role === 'HOST_MARKETING') keys.add('waitlist');
  if (!isHostRole(user.role) && !isAdminRole(user.role)) {
    keys.add('verify');
    for (const c of await orderCandidates(db, user.id, now)) keys.add(c.key);
  }
  const heldKeys = new Set(input.held);
  const out: Candidate[] = [];
  for (const key of keys) {
    if (kindOfKey(key) === null) continue;
    const { reading, eventKey } = await readCard(input, key);
    if (reading.over) continue;
    // A final reading is only worth listing for a card that is actually held; no one is shown a card at its end.
    if (reading.final && !heldKeys.has(key)) continue;
    // Nothing waits: a «decide» or «fulfil» with a zero count is a held card's end, not a moment to start one.
    const c = classify(key, reading);
    out.push({ key, kind: kindOfKey(key)!, ...c, tiebreak: key, eventKey, reading });
  }
  return out;
}

/** Keys the open sale or the nearest opening of the followed creators (or the waitlist) offers this person: at most two. */
async function followedLaunchKeys(db: MajalDatabase, userId: string, now: number): Promise<string[]> {
  const rows = await db.prepare(`SELECT l.id, l.status, l.quantity_cap, l.starts_at, l.created_at, p.public_name,
      COALESCE((SELECT SUM(ord.units) FROM orders ord WHERE ord.launch_id = l.id AND ord.status IN ('PAID','FULFILLED')), 0) AS sold
    FROM launches l JOIN products p ON p.id = l.product_id JOIN collaborations c ON c.id = l.collaboration_id
    WHERE l.status = 'LIVE' AND (c.creator_id IN (SELECT creator_id FROM creator_follows WHERE user_id = ?)
      OR l.id IN (SELECT launch_id FROM drop_waitlist WHERE user_id = ? AND status = 'WAITING'))
    ORDER BY l.starts_at LIMIT 30`).all<Parameters<typeof launchReading>[0] & { id: string }>(userId, userId);
  const open: Array<{ id: string; left: number }> = [];
  const soon: Array<{ id: string; at: number }> = [];
  for (const row of rows) {
    const r = launchReading(row, now);
    if (r.over || r.final) continue;
    if (r.state.phase === 'live') open.push({ id: row.id, left: r.state.cap > 0 ? r.state.cap - r.state.sold : Number.MAX_SAFE_INTEGER });
    else if (r.state.opensAt !== undefined && (r.state.opensAt + 978_307_200) * 1000 - now <= SOON_WINDOW_MS) soon.push({ id: row.id, at: r.state.opensAt });
  }
  open.sort((a, b) => a.left - b.left); soon.sort((a, b) => a.at - b.at);
  return [open[0], soon[0]].filter((x): x is { id: string; left: number } & { at: number } => Boolean(x)).map(x => launchKey(x.id));
}

export type PersonCards = { candidates: Candidate[]; primary?: Candidate; others: number };

/** One person's candidates, the first one, and how many others wait behind it (the «و2 غيرها»). */
export async function personCards(input: CandidateInput): Promise<PersonCards> {
  const candidates = await buildCandidates(input);
  const live = candidates.filter(c => !c.reading.over && !c.reading.final);
  const { primary, others } = pickCandidate(candidates);
  // Finals never count as «others»: they are endings, not waiting moments.
  return { candidates, primary, others: primary && !primary.reading.over && !primary.reading.final ? Math.max(0, live.length - 1) : 0 };
}

/**
 * The reading a held card should show. A held card is ended for a better one ONLY when the better one is itself held on a device of this
 * person (proof that the app follows /cards) or is one the server starts by itself (a launch about to open). Otherwise an older app, which
 * cannot start the better card, would be left with no card at all: the held card stays and /cards swaps it when the new app comes forward.
 */
export function readingForHeld(person: PersonCards, key: string, held: ReadonlySet<string> = new Set()): LiveReading {
  const mine = person.candidates.find(c => c.key === key);
  if (!mine || mine.reading.over) return over;
  // An ending always gets its last render and its linger (a delivered order is not dropped silently).
  if (mine.reading.final) return mine.reading;
  const primary = person.primary;
  if (primary && primary.key !== key && !primary.reading.over && !primary.reading.final) {
    // `held`: the keys that will certainly be on THIS device (held there, or a launch the server will push-start there).
    if (held.has(primary.key)) return over;
    return mine.reading;
  }
  return person.others > 0 && primary?.key === key ? { over: false, state: { ...mine.reading.state, others: person.others } } : mine.reading;
}
