import { MajalDatabase } from './database';

/*
 * Super-admin views (policy centre, pulse, liquidity, trust) computed from the database, not from the
 * browser store. Everything here is a read-only aggregate of rows the platform already records.
 */

const n = (value: unknown) => Number(value ?? 0) || 0;

export const POLICY_DEFAULTS = {
  platformFeePercent: 5, recipeGrantDays: 90, maxOrderUnits: 20, complianceWarningDays: 30, strongMatchThreshold: 85, settlementCycleDays: 30,
  /** Minutes an unpaid order holds its stock (was the constant PAYMENT_HOLD_MINUTES). */
  paymentHoldMinutes: 15,
  /** Highest platform fee an offer may carry, in percent (was the hard-coded 3000 basis points). The DB CHECK stays 30. */
  platformFeeCapPercent: 30
} as const;
export type PolicyKey = keyof typeof POLICY_DEFAULTS;
export const POLICY_LIMITS: Record<PolicyKey, [number, number]> = {
  platformFeePercent: [0, 30], recipeGrantDays: [1, 365], maxOrderUnits: [1, 100], complianceWarningDays: [1, 120], strongMatchThreshold: [50, 100], settlementCycleDays: [1, 90], paymentHoldMinutes: [5, 60], platformFeeCapPercent: [1, 30]
};

export async function readPolicy(db: MajalDatabase) {
  const rows = await db.prepare('SELECT key, value, updated_at, updated_by_user_id FROM platform_policy').all<{ key: string; value: number | string; updated_at: string; updated_by_user_id: string | null }>();
  const policy: Record<string, number> = { ...POLICY_DEFAULTS };
  let updatedAt = '', updatedBy = 'system-default';
  for (const r of rows) {
    // A stored value outside its range (or not a number) is ignored: the default stands, never a broken limit.
    if (r.key in POLICY_DEFAULTS) {
      const v = Number(r.value);
      const [lo, hi] = POLICY_LIMITS[r.key as PolicyKey];
      if (Number.isFinite(v) && v >= lo && v <= hi) policy[r.key] = v;
    }
    if (r.updated_at > updatedAt) { updatedAt = r.updated_at; updatedBy = r.updated_by_user_id ?? 'system-default'; }
  }
  return { ...policy, updatedAt: updatedAt || new Date(0).toISOString(), updatedBy } as Record<PolicyKey, number> & { updatedAt: string; updatedBy: string };
}

const MATCHABLE = ['APPROVED_FOR_MARKETPLACE', 'AVAILABLE_FOR_MATCHING', 'IN_DISCUSSION', 'TESTING', 'COMMERCIAL_NEGOTIATION', 'CONTRACTING', 'LAUNCH_GATE', 'READY_TO_LAUNCH', 'LIVE_DROP', 'LIVE_TRIAL', 'LIVE_PERMANENT'];

export async function adminOverview(db: MajalDatabase) {
  const count = async (sql: string, ...args: unknown[]) => n((await db.prepare(sql).get<{ c: number | string }>(...args))?.c);
  const creatorsAvailable = await count('SELECT COUNT(*) AS c FROM creator_profiles WHERE matching_enabled = 1');
  const verifiedHosts = await count("SELECT COUNT(*) AS c FROM organizations WHERE organization_type = 'HOST' AND verification_status = 'VERIFIED'");
  const labs = await count("SELECT COUNT(*) AS c FROM collaborations WHERE stage IN ('TASTING_COMPLETED','LAB_ACTIVE')");
  const contractPipeline = await count("SELECT COUNT(*) AS c FROM collaborations WHERE stage IN ('COMMERCIAL_AGREED','CONTRACT_DRAFTED','SIGNED','PRE_LAUNCH')");
  const liveProducts = await count("SELECT COUNT(*) AS c FROM launches WHERE status IN ('LIVE','PERMANENT')");
  const disputes = await count("SELECT COUNT(*) AS c FROM collaborations WHERE stage = 'DISPUTED'");
  const hostsNeedingAction = await count("SELECT COUNT(*) AS c FROM organizations WHERE organization_type = 'HOST' AND verification_status IN ('NEEDS_ACTION','EXPIRED_DOCS','SUSPENDED')");
  const gross = n((await db.prepare("SELECT COALESCE(SUM(units * unit_price_fils), 0) AS v FROM orders WHERE status IN ('PAID','FULFILLED')").get<{ v: number | string }>())?.v);
  const accrued = n((await db.prepare("SELECT COALESCE(SUM(amount_fils), 0) AS v FROM accruals WHERE status <> 'REVERSED'").get<{ v: number | string }>())?.v);

  const placeholders = MATCHABLE.map(() => '?').join(',');
  const supplyRows = await db.prepare(`SELECT category, COUNT(*) AS c FROM products WHERE status IN (${placeholders}) GROUP BY category`).all<{ category: string; c: number | string }>(...MATCHABLE);
  const challengeRows = await db.prepare("SELECT payload_json FROM workspace_records WHERE kind = 'CHALLENGE' ORDER BY created_at DESC LIMIT 2000").all<{ payload_json: string }>();
  const demand: Record<string, number> = {};
  const now = Date.now();
  let openChallenges = 0;
  for (const r of challengeRows) {
    try {
      const p = JSON.parse(r.payload_json) as { category?: string; deadline?: string };
      if (p.deadline && Date.parse(p.deadline) < now) continue;
      openChallenges += 1;
      if (p.category) demand[p.category] = (demand[p.category] ?? 0) + 1;
    } catch { /* skip malformed */ }
  }
  const supply = Object.fromEntries(supplyRows.map(r => [r.category, n(r.c)]));
  const matchableProducts = Object.values(supply).reduce((a, b) => a + b, 0);

  const orgs = await db.prepare("SELECT id, commercial_name, verification_status FROM organizations WHERE organization_type = 'HOST' ORDER BY created_at DESC LIMIT 200").all<{ id: string; commercial_name: string; verification_status: string }>();
  const grants = await db.prepare("SELECT organization_id, COUNT(*) AS c FROM recipe_access_grants WHERE status IN ('REQUESTED','APPROVED') GROUP BY organization_id").all<{ organization_id: string; c: number | string }>();
  const collabs = await db.prepare('SELECT organization_id, COUNT(*) AS c FROM collaborations GROUP BY organization_id').all<{ organization_id: string; c: number | string }>();
  const disp = await db.prepare("SELECT organization_id, COUNT(*) AS c FROM collaborations WHERE stage = 'DISPUTED' GROUP BY organization_id").all<{ organization_id: string; c: number | string }>();
  const docs = await db.prepare("SELECT organization_id, COUNT(*) AS c FROM compliance_documents WHERE (expires_at IS NOT NULL AND expires_at < ?) GROUP BY organization_id").all<{ organization_id: string; c: number | string }>(new Date().toISOString());
  const by = (rows: Array<{ organization_id: string; c: number | string }>) => Object.fromEntries(rows.map(r => [r.organization_id, n(r.c)]));
  const g = by(grants), c = by(collabs), d = by(disp), x = by(docs);
  const hostSignals = orgs.map(o => ({
    hostId: o.id, name: o.commercial_name, verificationStatus: o.verification_status,
    grants: g[o.id] ?? 0, collaborations: c[o.id] ?? 0, disputes: d[o.id] ?? 0, docs: x[o.id] ?? 0
  }));

  return {
    generatedAt: new Date().toISOString(),
    pulse: { creatorsAvailable, verifiedHosts, labs, contractPipeline, liveProducts, attention: disputes + hostsNeedingAction, economicValueFils: gross, creatorValueFils: accrued },
    liquidity: { supply, demand, matchableProducts, openChallenges, verifiedHosts },
    trust: { unresolvedDisputes: disputes, criticalDisputes: 0, problematicDocs: Object.values(x).reduce((a, b) => a + b, 0), activeGrants: Object.values(g).reduce((a, b) => a + b, 0), hostSignals }
  };
}
