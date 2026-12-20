import { notifyCreatorFollowers } from './commerce-ops';
import { readPolicy } from './admin-overview';
import { renderContractPdf } from './pdf-documents';
import { SURFACE, HOST_PRODUCT, collaborationSides, creatorUserId, notify, notifyAdmins, orgMemberIds } from './notify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Response, Router } from 'express';
import { AuthConfig, AuthenticatedRequest, requireAuth, requireCsrf, requireRoles } from './auth';
import { MajalDatabase, withTransaction } from './database';
import { deleteEncryptedObject, getEncryptedJson, googleAccessToken, putEncryptedJson } from './secure-storage';
import { appendLedgerEntry } from './ledger';
import { assertKillSwitchClear } from './kill-switch';
import { reportError } from './observability';
import { toLatinDigits } from './latin-digits';
const toLatinDigitsOpt = (value: string | undefined) => (value === undefined ? undefined : toLatinDigits(value));

const now = () => new Date().toISOString();
const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const canonical = (value: unknown): string => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
};
const jsonError = (res: Response, status: number, message: string, code: string) => res.status(status).json({ error: message, code });
const text = (value: unknown, min = 1, max = 500) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim() : undefined;
const integer = (value: unknown, min: number, max: number) => {
  // Reject silent coercions like Number(true)=1 or Number('')=0 on money-adjacent fields.
  if (typeof value !== 'number' && !(typeof value === 'string' && /^-?\d+$/.test(value.trim()))) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};
const bool = (value: unknown) => value === true || value === false ? value : undefined;
const stringArray = (value: unknown, maxItems = 40, maxLength = 160) => Array.isArray(value)
  ? value.map(item => text(item, 1, maxLength)).filter((item): item is string => !!item).slice(0, maxItems)
  : [];
const requestId = (req: AuthenticatedRequest) => text(req.header('x-request-id'), 8, 128) || randomUUID();

type CollabRow = { id: string; product_id: string; creator_id: string; organization_id: string; stage: string; version: number };
type OfferRow = { id: string; collaboration_id: string; version_number: number; sender_user_id: string; selling_price_fils: number | string; creator_royalty_basis_points: number | string; platform_fee_basis_points: number | string; status: string; terms_json: string };
type ContractRow = { id: string; collaboration_id: string; version_number: number; document_sha256: string; object_storage_key: string; status: string };
type RecipeRow = { id: string; product_id: string; version_number: number; encrypted_payload: string; payload_sha256: string };

async function audit(db: MajalDatabase, req: AuthenticatedRequest, action: string, entityType: string, entityId: string, before?: unknown, after?: unknown, organizationId?: string | null) {
  const auth = req.auth!;
  await db.prepare(`INSERT INTO domain_audit_events(actor_user_id, actor_role, organization_id, action, entity_type, entity_id, before_sha256, after_sha256, request_id, session_hash, created_at)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(auth.user.id, auth.user.role, organizationId ?? auth.user.hostBusinessId ?? null, action, entityType, entityId,
      before === undefined ? null : sha256(canonical(before)), after === undefined ? null : sha256(canonical(after)), requestId(req), sha256(auth.tokenHash), now());
}

function isAdmin(req: AuthenticatedRequest) { return req.auth?.user.role === 'ADMIN' || req.auth?.user.role === 'SUPER_ADMIN'; }
function isCreator(req: AuthenticatedRequest, creatorId: string) { return req.auth?.user.creatorId === creatorId || isAdmin(req); }
// Contract signing is a legal act by a party: only the collaboration's own creator or the
// facility's HOST_OWNER may sign. Unlike isCreator()/isHost(), platform admins get no bypass
// here (those helpers keep admin access for viewing and operations elsewhere).
const SIGNABLE_CONTRACT_STATUSES = new Set(['PENDING_SIGNATURES']);
function signingSide(req: AuthenticatedRequest, col: { creator_id: string; organization_id: string }): 'CREATOR' | 'HOST' | undefined {
  const user = req.auth?.user;
  if (!user) return undefined;
  if (user.creatorId && user.creatorId === col.creator_id) return 'CREATOR';
  if (user.role === 'HOST_OWNER' && user.hostBusinessId && user.hostBusinessId === col.organization_id) return 'HOST';
  return undefined;
}
function isHost(req: AuthenticatedRequest, organizationId: string, ownerOnly = false) {
  if (isAdmin(req)) return true;
  if (req.auth?.user.hostBusinessId !== organizationId) return false;
  return ownerOnly ? req.auth.user.role === 'HOST_OWNER' : ['HOST_OWNER', 'HOST_OPERATIONS', 'HOST_FINANCE'].includes(req.auth!.user.role);
}
// Decrypted L3 recipe disclosure is limited to the collaborating org's HOST_CHEF only — a
// faithful mirror of VIEW_RECIPE_L3 in the role matrix (src/lib/permissions.ts) and
// SECURITY_MODEL.md, which grant full-secret visibility to no one else: not HOST_OWNER/
// OPERATIONS/FINANCE (whom the old generic isHost() wrongly admitted), and deliberately NOT
// platform ADMIN/SUPER_ADMIN either (permissions.test.ts asserts canViewFullRecipe(admin)===false;
// "SUPER_ADMIN does not silently impersonate the creator"). The creator is the discloser, not a
// reader of this endpoint, so is intentionally excluded here.
export function canReadRecipeDisclosure(user: { role: string; hostBusinessId?: string | null }, organizationId: string): boolean {
  return user.role === 'HOST_CHEF' && !!user.hostBusinessId && user.hostBusinessId === organizationId;
}

// Marks a settlement batch PAID exactly once. Every money side effect (accrual PAID, the
// append-only SETTLEMENT_PAID ledger entry, and the audit row via onApplied) is gated on the
// guarded state transition actually changing a row. A retried or raced reconciliation call
// finds the batch already PAID (0 rows changed) and is a pure no-op — never a second,
// unremovable payout entry on the tamper-evident ledger.
export async function applySettlementPaid(
  db: MajalDatabase,
  batchId: string,
  providerReference: string,
  onApplied?: (tx: MajalDatabase, batch: Record<string, unknown>) => Promise<void>
): Promise<{ applied: boolean; status: string }> {
  return withTransaction(db, async tx => {
    const batch = await tx.prepare('SELECT * FROM settlement_batches WHERE id=?').get<Record<string, unknown>>(batchId);
    if (!batch) throw Object.assign(new Error('NOT_FOUND'), { status: 404 });
    const updated = await tx.prepare("UPDATE settlement_batches SET status='PAID',provider_reference=?,updated_at=? WHERE id=? AND status IN ('APPROVED','PROCESSING')").run(providerReference, now(), batchId);
    if (updated.changes !== 1) return { applied: false, status: String(batch.status) };
    // Settle ONLY the accruals that belong to THIS batch. Verify the locked sum equals the
    // batch total before posting the (irreversible) ledger entry, so the payout amount can
    // never diverge from what was actually locked.
    const lockedRows = await tx.prepare("SELECT amount_fils FROM accruals WHERE settlement_batch_id=? AND status='LOCKED'").all<{amount_fils:number|string}>(batchId);
    const lockedSum = lockedRows.reduce((s, r) => s + Number(r.amount_fils), 0);
    if (lockedSum !== Number(batch.total_fils)) throw Object.assign(new Error('SETTLEMENT_AMOUNT_MISMATCH'), { status: 409 });
    await tx.prepare("UPDATE accruals SET status='PAID',updated_at=? WHERE settlement_batch_id=? AND status='LOCKED'").run(now(), batchId);
    await appendLedgerEntry(tx, { scope: 'SETTLEMENT', entryType: 'SETTLEMENT_PAID', entityType: 'SETTLEMENT_BATCH', entityId: batchId, amountFils: -Number(batch.total_fils), currency: 'KWD', meta: { creatorId: String(batch.creator_id), providerReference } });
    if (onApplied) await onApplied(tx, batch);
    return { applied: true, status: 'PAID' };
  });
}

async function collaboration(db: MajalDatabase, id: string) {
  return db.prepare('SELECT * FROM collaborations WHERE id = ? LIMIT 1').get<CollabRow>(id);
}
// Creating, countering and accepting offers mirrors MANAGE_OFFERS in the role matrix
// (src/lib/permissions.ts): on the host side only HOST_OWNER has it, and the web shows
// OfferBuilder only with that permission. isHost() also admits HOST_OPERATIONS/HOST_FINANCE
// for other collaboration work, so the offer routes add this gate for host-side callers.
// The creator side (and platform admins, via isCreator) is unchanged.
function canActOnOffers(req: AuthenticatedRequest, col: CollabRow) {
  return isCreator(req, col.creator_id) || req.auth?.user.role === 'HOST_OWNER';
}
const OFFER_PERMISSION_MESSAGE = 'دورك لا يملك صلاحية إدارة العروض التجارية.';

async function ensureCollabParty(db: MajalDatabase, req: AuthenticatedRequest, id: string) {
  const row = await collaboration(db, id);
  if (!row || (!isCreator(req, row.creator_id) && !isHost(req, row.organization_id))) return undefined;
  return row;
}

async function withIdempotency<T>(db: MajalDatabase, req: AuthenticatedRequest, scope: string, operation: () => Promise<T>): Promise<T> {
  const key = text(req.header('idempotency-key'), 12, 128);
  if (!key) throw Object.assign(new Error('IDEMPOTENCY_KEY_REQUIRED'), { status: 400 });
  const bodyHash = sha256(canonical(req.body ?? null));
  const previous = await db.prepare('SELECT actor_user_id, request_sha256, response_json FROM domain_idempotency_keys WHERE scope = ? AND idempotency_key = ? AND expires_at > ? LIMIT 1')
    .get<{actor_user_id:string;request_sha256:string;response_json:string}>(scope, key, now());
  if (previous) {
    if (previous.actor_user_id !== req.auth!.user.id || previous.request_sha256 !== bodyHash) throw Object.assign(new Error('IDEMPOTENCY_CONFLICT'), { status: 409 });
    return JSON.parse(previous.response_json) as T;
  }
  const result = await operation();
  const createdAt = now();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
  await db.prepare(`INSERT INTO domain_idempotency_keys(scope, idempotency_key, actor_user_id, request_sha256, response_json, created_at, expires_at)
    VALUES(?, ?, ?, ?, ?, ?, ?)`)
    .run(scope, key, req.auth!.user.id, bodyHash, canonical(result), createdAt, expiresAt);
  return result;
}

export function publicProduct(row: Record<string, unknown>) {
  const safeJson = (val: unknown) => {
    if (!val) return undefined;
    if (Array.isArray(val) || (typeof val === 'object' && val !== null)) return val;
    try { return JSON.parse(String(val)); } catch { return undefined; }
  };

  return {
    id: row.id, creatorId: row.creator_id, publicName: row.public_name, category: row.category,
    shortDescription: row.short_description, status: row.status,
    estimatedUnitCostFils: Number(row.estimated_unit_cost_fils), targetPriceFils: Number(row.target_price_fils),
    isSecretRecipe: Boolean(row.is_secret_recipe), createdAt: row.created_at, updatedAt: row.updated_at,
    internalName: (row.internal_name as string) ?? undefined,
    story: (row.story as string) ?? undefined,
    media: safeJson(row.media_json),
    generalIngredients: safeJson(row.general_ingredients_json),
    allergens: safeJson(row.allergens_json),
    dietaryTags: safeJson(row.dietary_tags_json),
    servingSize: (row.serving_size as string) ?? undefined,
    shelfLife: (row.shelf_life as string) ?? undefined,
    estimatedPrepTimeMinutes: row.prep_time_minutes !== undefined && row.prep_time_minutes !== null ? Number(row.prep_time_minutes) : undefined,
    expectedEquipment: safeJson(row.expected_equipment_json),
    acceptsExclusivity: row.accepts_exclusivity !== undefined && row.accepts_exclusivity !== null ? Boolean(row.accepts_exclusivity) : undefined,
    desiredPartnershipType: (row.desired_partnership_type as string) ?? undefined,
    approvalStatus: (row.approval_status as string) ?? 'APPROVED',
    approvalReason: (row.approval_reason as string) ?? undefined,
    approvalReviewedAt: (row.approval_reviewed_at as string) ?? undefined
  };
}

/** Hosts see approved products only; the reviewer's note is between the creator and the admins. */
export function publicHostProduct(row: Record<string, unknown>) {
  const { approvalReason: _approvalReason, approvalReviewedAt: _approvalReviewedAt, ...safe } = publicProduct(row);
  return safe;
}

export function publicMarketplaceProduct(row: Record<string, unknown>) {
  const product = publicProduct(row);
  const {
    estimatedUnitCostFils: _estimatedUnitCostFils,
    internalName: _internalName,
    expectedEquipment: _expectedEquipment,
    acceptsExclusivity: _acceptsExclusivity,
    desiredPartnershipType: _desiredPartnershipType,
    approvalReason: _approvalReason,
    approvalReviewedAt: _approvalReviewedAt,
    ...safe
  } = product;
  return safe;
}

export function publicCreatorProfile(row: Record<string, unknown>) {
  const safeJson = (val: unknown) => {
    if (!val) return undefined;
    if (Array.isArray(val) || (typeof val === 'object' && val !== null)) return val;
    try { return JSON.parse(String(val)); } catch { return undefined; }
  };

  return {
    id: String(row.id),
    userId: String(row.user_id || ''),
    displayName: String(row.display_name),
    legalName: (row.legal_name as string) || undefined,
    creatorType: (row.creator_type as string) || 'CREATOR',
    specialty: String(row.specialty || ''),
    bio: (row.bio as string) || '',
    region: (row.region as string) || 'الكويت',
    completionScore: Number(row.completion_score || 0),
    badges: (safeJson(row.badges_json) as string[]) || [],
    unitsSold: Number(row.units_sold || 0),
    repeatPurchaseRate: Number(row.repeat_purchase_rate || 0),
    story: (row.story as string) || '',
    isAvailableForMatching: Boolean(row.matching_enabled),
    hasSecretRecipe: true,
    avatarUrl: (row.avatar_url as string) || '',
    createdAt: String(row.created_at)
  };
}

export function publicCreatorSummary(row: Record<string, unknown>) {
  const profile = publicCreatorProfile(row);
  const { userId: _userId, legalName: _legalName, ...safe } = profile;
  return safe;
}

const EMPTY_CAPABILITIES = {
  equipment: [] as string[],
  cuisines: [] as string[],
  dietary: [] as string[],
  packaging: [] as string[],
  storage: [] as string[],
  batchCapacityMin: 0,
  batchCapacityMax: 0,
  serviceModels: [] as string[],
  priceBand: '',
  leadTimeDays: 0
};

export function publicOrganization(row: Record<string, unknown>) {
  const safeJson = (val: unknown) => {
    if (!val) return undefined;
    if (Array.isArray(val) || (typeof val === 'object' && val !== null)) return val;
    try { return JSON.parse(String(val)); } catch { return undefined; }
  };

  const rawCapabilities = safeJson(row.capabilities_json);
  const capabilities = rawCapabilities && typeof rawCapabilities === 'object' && !Array.isArray(rawCapabilities)
    ? { ...EMPTY_CAPABILITIES, ...(rawCapabilities as Record<string, unknown>) }
    : { ...EMPTY_CAPABILITIES };

  return {
    id: String(row.id),
    commercialName: String(row.commercial_name),
    businessType: (row.business_type as string) || 'CENTRAL_KITCHEN',
    commercialRegistrationNo: (row.commercial_registration_no as string) || '',
    verificationStatus: (row.verification_status as string) || 'UNVERIFIED',
    branches: (safeJson(row.branches_json) as any[]) || [],
    capabilities,
    brandPositioning: (row.brand_positioning as string) || '',
    targetAudience: (row.target_audience as string) || '',
    contacts: (safeJson(row.contacts_json) as any[]) || [],
    logoUrl: (row.logo_url as string) || '',
    createdAt: String(row.created_at)
  };
}

export function publicOrganizationSummary(row: Record<string, unknown>) {
  const organization = publicOrganization(row);
  return {
    ...organization,
    commercialRegistrationNo: '',
    contacts: []
  };
}

export interface SnapshotUser {
  role?: string;
  creatorId?: string | null;
  hostBusinessId?: string | null;
}

export async function buildDomainSnapshot(db: MajalDatabase, user: SnapshotUser) {
  const role = user.role || 'CONSUMER';
  const isAdminUser = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const isCreatorUser = role === 'CREATOR' && !!user.creatorId;
  const isHostUser = role.startsWith('HOST_') && !!user.hostBusinessId;
  const isConsumerUser = role === 'CONSUMER';
  // Launch money (gross sales) follows VIEW_HOST_FINANCE in the role matrix (src/lib/permissions.ts):
  // among host roles only HOST_OWNER and HOST_FINANCE may read it. Other host roles still get unit
  // counts, which the war room's units tile and sell-through ring show to every host role.
  const canSeeLaunchMoney = !isHostUser || role === 'HOST_OWNER' || role === 'HOST_FINANCE';
  // Deal terms (royalty / platform-fee basis points, free-form terms and notes) are shown to hosts only
  // in LAB → DealRoom / ContractModal (HOST_OWNER, HOST_OPERATIONS, HOST_CHEF) and in the FINANCE tab,
  // which derives royalties and fees from the accepted offer (HOST_OWNER, HOST_FINANCE). HOST_MARKETING
  // and HOST_SUPPORT have no screen for them, so they get only the public selling price and offer status.
  const canSeeDealTerms = !isHostUser || role !== 'HOST_MARKETING' && role !== 'HOST_SUPPORT';
  // Contract signature evidence (signer user ids, PACI request ids, per-signature document and evidence
  // hashes) follows SIGN_CONTRACT: among host roles only HOST_OWNER signs and sees the audit reference in
  // ContractModal. Every other host role still gets each signature's side and time, which the signing path
  // shows to anyone who can open the contract.
  const canSeeSignatureDetails = !isHostUser || role === 'HOST_OWNER';
  let snapshotPhase = 'PRODUCTS';

  try {

  // Products are selected for the signed-in identity, never by a generic "first row"
  // fallback. Host discovery can see only market-matchable products (plus products already
  // collaborating with that same tenant). Consumers see only products that are actually live.
  let productRows: Record<string, unknown>[] = [];
  if (isAdminUser) {
    productRows = await db.prepare("SELECT p.* FROM products p ORDER BY CASE p.approval_status WHEN 'PENDING' THEN 0 ELSE 1 END, p.created_at DESC LIMIT 500").all<Record<string, unknown>>();
  } else if (isCreatorUser) {
    productRows = await db.prepare('SELECT p.* FROM products p WHERE p.creator_id=? ORDER BY p.created_at DESC LIMIT 500').all<Record<string, unknown>>(user.creatorId!);
  } else if (isHostUser) {
    productRows = await db.prepare(`SELECT DISTINCT p.* FROM products p
      WHERE (p.status IN ('APPROVED_FOR_MARKETPLACE','AVAILABLE_FOR_MATCHING','IN_DISCUSSION','TESTING','COMMERCIAL_NEGOTIATION','CONTRACTING','LAUNCH_GATE','READY_TO_LAUNCH','LIVE_DROP','LIVE_TRIAL','LIVE_PERMANENT') AND p.approval_status='APPROVED')
         OR EXISTS (SELECT 1 FROM collaborations c WHERE c.product_id=p.id AND c.organization_id=?)
      ORDER BY p.created_at DESC LIMIT 500`).all<Record<string, unknown>>(user.hostBusinessId!);
  } else if (isConsumerUser) {
    productRows = await db.prepare(`SELECT DISTINCT p.* FROM products p
      WHERE EXISTS (SELECT 1 FROM launches l WHERE l.product_id=p.id AND l.status IN ('LIVE','PERMANENT'))
      ORDER BY p.created_at DESC LIMIT 500`).all<Record<string, unknown>>();
  }

  snapshotPhase = 'COLLABORATIONS';
  const collabs = (isAdminUser
    ? await db.prepare('SELECT * FROM collaborations ORDER BY updated_at DESC LIMIT 500').all()
    : isCreatorUser
    ? await db.prepare('SELECT * FROM collaborations WHERE creator_id = ? ORDER BY updated_at DESC LIMIT 500').all(user.creatorId!)
    : isHostUser
    ? await db.prepare('SELECT * FROM collaborations WHERE organization_id = ? ORDER BY updated_at DESC LIMIT 500').all(user.hostBusinessId!)
    : []) as CollabRow[];

  const collaborations = await Promise.all(collabs.map(async (collab) => {
    const offerRows = await db.prepare(`SELECT ov.*, u.role AS sender_role
      FROM offer_versions ov JOIN users u ON u.id=ov.sender_user_id
      WHERE ov.collaboration_id = ? ORDER BY ov.version_number ASC`).all<Record<string, unknown>>(collab.id);
    const offers = offerRows.map(o => {
      let terms: Record<string, unknown> = {};
      try {
        if (typeof o.terms_json === 'string') terms = JSON.parse(o.terms_json);
        else if (o.terms_json && typeof o.terms_json === 'object') terms = o.terms_json as Record<string, unknown>;
      } catch { /* ignore malformed historical terms rather than leaking/failing snapshot */ }
      return {
        id: o.id,
        collaborationId: o.collaboration_id,
        versionNumber: Number(o.version_number),
        senderUserId: o.sender_user_id,
        senderRole: String(o.sender_role || '').startsWith('HOST_') ? 'HOST' : 'CREATOR',
        sellingPriceFils: Number(o.selling_price_fils),
        ...(canSeeDealTerms ? {
          creatorRoyaltyBasisPoints: Number(o.creator_royalty_basis_points),
          platformFeeBasisPoints: Number(o.platform_fee_basis_points),
          notes: terms.notes,
          terms
        } : {}),
        status: o.status,
        createdAt: o.created_at
      };
    });

    const contractRow = await db.prepare('SELECT * FROM contract_versions WHERE collaboration_id = ? ORDER BY version_number DESC LIMIT 1').get<Record<string, unknown>>(collab.id);
    let contract: Record<string, unknown> | null = null;
    if (contractRow) {
      const signatureRows = await db.prepare('SELECT * FROM contract_signatures WHERE contract_id = ? ORDER BY signed_at ASC').all<Record<string, unknown>>(contractRow.id);
      contract = {
        id: contractRow.id,
        collaborationId: contractRow.collaboration_id,
        versionNumber: Number(contractRow.version_number),
        documentSha256: contractRow.document_sha256,
        objectStorageKey: contractRow.object_storage_key,
        status: contractRow.status,
        createdAt: contractRow.created_at,
        signatures: signatureRows.map(s => canSeeSignatureDetails ? {
          id: s.id,
          contractId: s.contract_id,
          signerUserId: s.signer_user_id,
          signerSide: s.signer_side,
          paciRequestId: s.paci_request_id,
          documentSha256: s.document_sha256,
          signatureEvidenceSha256: s.signature_evidence_sha256,
          signedAt: s.signed_at
        } : {
          contractId: s.contract_id,
          signerSide: s.signer_side,
          signedAt: s.signed_at
        })
      };
    }

    const launchRow = await db.prepare('SELECT * FROM launches WHERE collaboration_id = ? ORDER BY created_at DESC LIMIT 1').get<Record<string, unknown>>(collab.id);
    // Real sales for this launch (paid + fulfilled orders, unit price × units; delivery fees are
    // not revenue). The war room used to read an order ledger that only exists in demo mode.
    const salesRow = launchRow ? await db.prepare(
      "SELECT COALESCE(SUM(units),0) AS units, COALESCE(SUM(units*unit_price_fils),0) AS gross FROM orders WHERE launch_id=? AND status IN ('PAID','FULFILLED')"
    ).get<{ units: number | string; gross: number | string }>(launchRow.id as string) : undefined;
    const branchStockRows = launchRow ? await db.prepare('SELECT branch_id FROM launch_branch_stock WHERE launch_id=? ORDER BY branch_id').all<{ branch_id: string }>(launchRow.id as string) : [];
    const launch = launchRow ? {
      branches: branchStockRows.map(r => r.branch_id),
      unitsSold: Number(salesRow?.units ?? 0),
      ...(canSeeLaunchMoney ? { grossSalesFils: Number(salesRow?.gross ?? 0) } : {}),
      id: launchRow.id,
      collaborationId: launchRow.collaboration_id,
      productId: launchRow.product_id,
      organizationId: launchRow.organization_id,
      status: launchRow.status,
      quantityCap: launchRow.quantity_cap !== null && launchRow.quantity_cap !== undefined ? Number(launchRow.quantity_cap) : null,
      startsAt: launchRow.starts_at,
      endsAt: launchRow.ends_at,
      createdAt: launchRow.created_at,
      updatedAt: launchRow.updated_at,
      gate: await launchGate(db, collab)
    } : null;

    const recipeRows = await db.prepare('SELECT id, product_id, version_number, payload_sha256, created_by_user_id, created_at FROM recipe_versions WHERE product_id = ? ORDER BY version_number ASC').all<Record<string, unknown>>(collab.product_id);
    const recipeVersions = recipeRows.map(r => ({
      id: r.id,
      productId: r.product_id,
      versionNumber: Number(r.version_number),
      payloadSha256: r.payload_sha256,
      createdByUserId: r.created_by_user_id,
      createdAt: r.created_at
    }));

    const grantRows = await db.prepare('SELECT * FROM recipe_access_grants WHERE product_id = ? AND organization_id = ? ORDER BY created_at ASC').all<Record<string, unknown>>(collab.product_id, collab.organization_id);
    const recipeAccessGrants = grantRows.map(g => ({
      id: g.id,
      productId: g.product_id,
      creatorId: g.creator_id,
      organizationId: g.organization_id,
      disclosureLevel: Number(g.disclosure_level),
      status: g.status,
      purpose: g.purpose,
      requestedByUserId: g.requested_by_user_id,
      grantedByUserId: g.granted_by_user_id,
      expiresAt: g.expires_at,
      createdAt: g.created_at,
      updatedAt: g.updated_at
    }));

    return { ...collab, offers, contract, launch, recipeVersions, recipeAccessGrants };
  }));

  // Public live-market projection. It is intentionally separate from private collaboration
  // state and contains no contract/recipe/contact/registration data.
  snapshotPhase = 'LIVE_MARKET_QUERY';
  const branchesProjection = db.dialect === 'postgres'
    ? "to_jsonb(o)->>'branches_json'"
    : 'o.branches_json';
  const liveRows = await db.prepare(`SELECT l.*, c.creator_id, p.public_name, p.target_price_fils,
      ${branchesProjection} AS branches_json,
      COALESCE((SELECT ov.selling_price_fils FROM offer_versions ov WHERE ov.collaboration_id=c.id AND ov.status='ACCEPTED' ORDER BY ov.version_number DESC LIMIT 1), p.target_price_fils) AS selling_price_fils,
      COALESCE((SELECT SUM(ord.units) FROM orders ord WHERE ord.launch_id=l.id AND ord.status IN ('PAID','FULFILLED')), 0) AS units_sold
    FROM launches l
    JOIN collaborations c ON c.id=l.collaboration_id
    JOIN products p ON p.id=l.product_id
    JOIN organizations o ON o.id=l.organization_id
    WHERE l.status IN ('LIVE','PERMANENT')
    ORDER BY COALESCE(l.starts_at,l.created_at) DESC LIMIT 500`).all<Record<string, unknown>>();

  snapshotPhase = 'LIVE_MARKET_PROJECTION';
  const marketLaunches = liveRows.map(row => {
    let branches: any[] = [];
    try {
      const parsed = row.branches_json && typeof row.branches_json === 'object'
        ? row.branches_json
        : row.branches_json ? JSON.parse(String(row.branches_json)) : [];
      // Historical records may contain `{}` or another JSON shape. Public hydration must
      // fail closed to no branches instead of crashing registration/session restoration.
      branches = Array.isArray(parsed) ? parsed : [];
    } catch { branches = []; }
    return {
      id: String(row.id),
      collaborationId: String(row.collaboration_id),
      productId: String(row.product_id),
      creatorId: String(row.creator_id),
      organizationId: String(row.organization_id),
      launchType: row.status === 'PERMANENT' ? 'PERMANENT_MENU' : 'LIMITED_DROP',
      title: String(row.public_name || 'إطلاق مجال'),
      sellingPriceFils: Number(row.selling_price_fils || row.target_price_fils || 0),
      quantityCap: row.quantity_cap !== null && row.quantity_cap !== undefined ? Number(row.quantity_cap) : null,
      unitsSold: Number(row.units_sold || 0),
      branches: branches.filter(b => b && b.isActive !== false).map(b => String(b.id || b.name || '')).filter(Boolean),
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      status: row.status,
      createdAt: row.created_at
    };
  });

  // Identity projections are role-scoped. This closes the old cross-tenant leak where every
  // signed-in account downloaded every creator and every organization.
  snapshotPhase = 'IDENTITIES';
  let creators: Record<string, unknown>[] = [];
  let organizations: Record<string, unknown>[] = [];
  if (isAdminUser) {
    const creatorRows = await db.prepare('SELECT * FROM creator_profiles ORDER BY created_at DESC LIMIT 500').all<Record<string, unknown>>();
    const orgRows = await db.prepare('SELECT * FROM organizations ORDER BY created_at DESC LIMIT 500').all<Record<string, unknown>>();
    creators = creatorRows.map(publicCreatorProfile);
    organizations = orgRows.map(publicOrganization);
  } else if (isCreatorUser) {
    const own = await db.prepare('SELECT * FROM creator_profiles WHERE id=? AND user_id IS NOT NULL LIMIT 1').get<Record<string, unknown>>(user.creatorId!);
    creators = own ? [publicCreatorProfile(own)] : [];
    const orgRows = await db.prepare(`SELECT DISTINCT o.* FROM organizations o
      WHERE o.verification_status='VERIFIED'
         OR EXISTS (SELECT 1 FROM collaborations c WHERE c.organization_id=o.id AND c.creator_id=?)
      ORDER BY o.created_at DESC LIMIT 500`).all<Record<string, unknown>>(user.creatorId!);
    organizations = orgRows.map(publicOrganizationSummary);
  } else if (isHostUser) {
    const ownOrg = await db.prepare('SELECT * FROM organizations WHERE id=? LIMIT 1').get<Record<string, unknown>>(user.hostBusinessId!);
    organizations = ownOrg ? [publicOrganization(ownOrg)] : [];
    const creatorRows = await db.prepare(`SELECT DISTINCT cp.* FROM creator_profiles cp
      JOIN products p ON p.creator_id=cp.id
      WHERE (p.status IN ('APPROVED_FOR_MARKETPLACE','AVAILABLE_FOR_MATCHING','IN_DISCUSSION','TESTING','COMMERCIAL_NEGOTIATION','CONTRACTING','LAUNCH_GATE','READY_TO_LAUNCH','LIVE_DROP','LIVE_TRIAL','LIVE_PERMANENT') AND p.approval_status='APPROVED')
         OR EXISTS (SELECT 1 FROM collaborations c WHERE c.creator_id=cp.id AND c.organization_id=?)
      ORDER BY cp.created_at DESC LIMIT 500`).all<Record<string, unknown>>(user.hostBusinessId!);
    creators = creatorRows.map(publicCreatorSummary);
  } else {
    const creatorRows = await db.prepare(`SELECT DISTINCT cp.* FROM creator_profiles cp
      JOIN products p ON p.creator_id=cp.id JOIN launches l ON l.product_id=p.id
      WHERE l.status IN ('LIVE','PERMANENT') ORDER BY cp.created_at DESC LIMIT 500`).all<Record<string, unknown>>();
    const orgRows = await db.prepare(`SELECT DISTINCT o.* FROM organizations o
      JOIN launches l ON l.organization_id=o.id WHERE l.status IN ('LIVE','PERMANENT')
      ORDER BY o.created_at DESC LIMIT 500`).all<Record<string, unknown>>();
    creators = creatorRows.map(publicCreatorSummary);
    organizations = orgRows.map(publicOrganizationSummary);
  }

  /*
   * Finance projections. The admin settlement cycle and the creator earnings screen read these;
   * without them the UI showed an empty settlement list and 0.000 earnings against a database
   * full of accruals. Admins get one aggregated row per creator with ELIGIBLE accruals (enough
   * to run the cycle, without shipping every order line); creators get only their own batches.
   */
  snapshotPhase = 'FINANCE';
  let settlements: Record<string, unknown>[] = [];
  let eligibleAccruals: Record<string, unknown>[] = [];
  if (isAdminUser || isCreatorUser) {
    const batchRows = await db.prepare(`SELECT b.id, b.creator_id, b.total_fils, b.status, b.created_at, b.updated_at, cp.display_name
      FROM settlement_batches b JOIN creator_profiles cp ON cp.id=b.creator_id
      ${isAdminUser ? '' : 'WHERE b.creator_id=?'}
      ORDER BY b.created_at DESC LIMIT 200`).all<Record<string, unknown>>(...(isAdminUser ? [] : [user.creatorId!]));
    settlements = batchRows.map(b => ({
      id: b.id, creatorId: b.creator_id, creatorName: b.display_name, totalFils: Number(b.total_fils),
      status: b.status, createdAt: b.created_at, updatedAt: b.updated_at
    }));
  }
  if (isAdminUser) {
    const rows = await db.prepare(`SELECT creator_id, SUM(amount_fils) AS total_fils, COUNT(*) AS n, MIN(created_at) AS first_at
      FROM accruals WHERE status='ELIGIBLE' GROUP BY creator_id ORDER BY creator_id LIMIT 500`).all<Record<string, unknown>>();
    eligibleAccruals = rows.map(r => ({ creatorId: r.creator_id, totalFils: Number(r.total_fils), count: Number(r.n), firstAt: r.first_at }));
  }

  return {
    products: productRows.map(isConsumerUser ? publicMarketplaceProduct : isHostUser ? publicHostProduct : publicProduct),
    collaborations,
    creators,
    organizations,
    marketLaunches,
    settlements,
    eligibleAccruals
  };
  } catch (cause) {
    const databaseCode = typeof cause === 'object' && cause !== null && 'code' in cause
      && /^[A-Z0-9]{5}$/.test(String((cause as {code?: unknown}).code))
      ? String((cause as {code?: unknown}).code)
      : '';
    const code = `SNAPSHOT_${snapshotPhase}_FAILED${databaseCode ? `_${databaseCode}` : ''}`;
    throw Object.assign(new Error(code), {
      code,
      status: 500,
      cause
    });
  }
}

/** Optional future opening time for a launch: undefined = open now, 'INVALID' = refuse. */
export function parseOpensAt(value: unknown): string | undefined | 'INVALID' {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') return 'INVALID';
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return 'INVALID';
  const ahead = at - Date.now();
  if (ahead < 2 * 60_000 || ahead > 60 * 86_400_000) return 'INVALID';
  return new Date(at).toISOString();
}

async function launchGate(db: MajalDatabase, collab: CollabRow) {
  const org = await db.prepare('SELECT verification_status FROM organizations WHERE id = ?').get<{verification_status:string}>(collab.organization_id);
  const contract = await db.prepare("SELECT status FROM contract_versions WHERE collaboration_id = ? ORDER BY version_number DESC LIMIT 1").get<{status:string}>(collab.id);
  const manual = await db.prepare('SELECT gate_key, value FROM launch_gate_items WHERE collaboration_id = ?').all<{gate_key:string;value:number}>(collab.id);
  const map = Object.fromEntries(manual.map(i => [i.gate_key, Boolean(i.value)]));
  const manualKeys = ['productionRecipeApproved','productNamePriceApproved','packagingDataCompleted','productionLocationSelected','settlementConfigApproved'];
  const gate = {
    hostVerified: org?.verification_status === 'VERIFIED',
    contractSigned: contract?.status === 'FULLY_SIGNED',
    ...Object.fromEntries(manualKeys.map(k => [k, map[k] === true]))
  };
  return { ...gate, allRequirementsPassed: Object.values(gate).every(Boolean) };
}

function fairnessScenarios(priceFils: number, royaltyBp: number, platformBp: number, assumptions: { unitsPerMonth: number; unitCostFils: number; marketingFilsPerMonth: number }) {
  return [3, 6, 12].map(months => {
    const revenue = priceFils * assumptions.unitsPerMonth * months;
    const creator = Math.round(revenue * royaltyBp / 10_000);
    const platform = Math.round(revenue * platformBp / 10_000);
    const operations = assumptions.unitCostFils * assumptions.unitsPerMonth * months;
    const marketing = assumptions.marketingFilsPerMonth * months;
    const host = revenue - creator - platform - operations - marketing;
    return { months, revenueFils: revenue, creatorFils: creator, platformFils: platform, operationsFils: operations, marketingFils: marketing, hostResidualFils: host, hostMarginBp: revenue ? Math.round(host * 10_000 / revenue) : 0 };
  });
}

function shadowSim(seed: string, input: {orders:number;stock:number;staff:number;couriers:number;minutes:number}) {
  let state = Number.parseInt(sha256(seed).slice(0, 8), 16) >>> 0;
  const rnd = () => ((state = (1664525 * state + 1013904223) >>> 0) / 0x100000000);
  let stock = input.stock, accepted = 0, rejected = 0, maxQueue = 0, queue = 0, delayed = 0;
  const events: Array<{minute:number;orders:number;queue:number;stock:number}> = [];
  for (let minute=1; minute<=input.minutes; minute++) {
    const arrivals = Math.max(0, Math.round(input.orders / input.minutes * (0.65 + rnd() * 0.7)));
    const canStock = Math.min(stock, arrivals);
    const capacity = Math.max(1, input.staff * 4 + input.couriers * 2);
    const processed = Math.min(queue + canStock, capacity);
    queue = Math.max(0, queue + canStock - processed);
    stock -= canStock;
    accepted += canStock;
    rejected += arrivals - canStock;
    if (queue > capacity * 2) delayed += queue - capacity * 2;
    maxQueue = Math.max(maxQueue, queue);
    events.push({ minute, orders: arrivals, queue, stock });
  }
  return { acceptedOrders: accepted, rejectedOrders: rejected, remainingStock: stock, maxQueue, delayedUnits: delayed, bottleneck: stock === 0 ? 'STOCK' : maxQueue > input.staff * 8 ? 'KITCHEN' : input.couriers < Math.ceil(input.staff/2) ? 'DELIVERY' : 'NONE', financialEffectFils: 0, events };
}

async function documentAiExtract(contentBase64: string, mimeType: string) {
  const processor = process.env.DOCUMENT_AI_PROCESSOR_NAME?.trim();
  if (!processor) throw Object.assign(new Error('DOCUMENT_AI_NOT_CONFIGURED'), { status: 503 });
  const token = await googleAccessToken();
  const response = await fetch(`https://documentai.googleapis.com/v1/${processor}:process`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ rawDocument: { content: contentBase64, mimeType } }), signal: AbortSignal.timeout(30_000)
  });
  const payload = await response.json() as { document?: { text?:string; entities?: Array<{type?:string;mentionText?:string;confidence?:number;normalizedValue?:{text?:string}}> }; error?: unknown };
  if (!response.ok || !payload.document) throw Object.assign(new Error(`DOCUMENT_AI_FAILED_${response.status}`), { status: 502 });
  const fields: Record<string,string> = {}, confidence: Record<string,number> = {};
  for (const entity of payload.document.entities ?? []) {
    if (!entity.type) continue;
    fields[entity.type] = entity.normalizedValue?.text || entity.mentionText || '';
    confidence[entity.type] = Math.max(0, Math.min(1, Number(entity.confidence || 0)));
  }
  return { fields, confidence, textSha256: sha256(payload.document.text || '') };
}

export function createDomainRouter(db: MajalDatabase, authConfig: AuthConfig) {
  const router = Router();
  const authenticated = requireAuth(db, authConfig);
  const csrf = requireCsrf(authConfig);
  router.use(authenticated);
  router.use(csrf);

  router.get('/snapshot', async (req: AuthenticatedRequest, res) => {
    try {
      const snap = await buildDomainSnapshot(db, req.auth!.user);
      res.json(snap);
    } catch (error) {
      reportError('domain_snapshot_failed', error, { role: req.auth!.user.role, requestId: requestId(req) });
      handleDomainError(res, error);
    }
  });

  router.get('/profiles', async (req: AuthenticatedRequest, res) => {
    try {
      const snap = await buildDomainSnapshot(db, req.auth!.user);
      res.json(snap.creators);
    } catch (e) {
      handleDomainError(res, e);
    }
  });

  router.get('/profiles/me', async (req: AuthenticatedRequest, res) => {
    try {
      if (req.auth!.user.role !== 'CREATOR') return jsonError(res, 403, 'هذا المسار متاح لحساب المبدع فقط.', 'CREATOR_REQUIRED');
      const crId = req.auth!.user.creatorId;
      const row = crId
        ? await db.prepare('SELECT * FROM creator_profiles WHERE id = ?').get<Record<string, unknown>>(crId)
        : await db.prepare('SELECT * FROM creator_profiles WHERE user_id = ?').get<Record<string, unknown>>(req.auth!.user.id);
      if (!row) return jsonError(res, 404, 'الملف التعريفي للمبدع غير موجود.', 'PROFILE_NOT_FOUND');
      res.json(publicCreatorProfile(row));
    } catch (e) {
      handleDomainError(res, e);
    }
  });

  router.get('/organizations', async (req: AuthenticatedRequest, res) => {
    try {
      const snap = await buildDomainSnapshot(db, req.auth!.user);
      res.json(snap.organizations);
    } catch (e) {
      handleDomainError(res, e);
    }
  });

  router.get('/organizations/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const row = await db.prepare('SELECT * FROM organizations WHERE id = ?').get<Record<string, unknown>>(req.params.id);
      if (!row) return jsonError(res, 404, 'المنشأة غير موجودة.', 'ORGANIZATION_NOT_FOUND');
      if (isAdmin(req) || req.auth!.user.hostBusinessId === req.params.id) return res.json(publicOrganization(row));
      const snap = await buildDomainSnapshot(db, req.auth!.user);
      const visible = snap.organizations.find(org => String((org as any).id) === req.params.id);
      if (!visible) return jsonError(res, 404, 'المنشأة غير متاحة لهذا الحساب.', 'ORGANIZATION_NOT_FOUND');
      res.json(visible);
    } catch (e) {
      handleDomainError(res, e);
    }
  });

  router.post('/products', async (req: AuthenticatedRequest, res) => {
    try {
      if (req.auth!.user.role !== 'CREATOR' || !req.auth!.user.creatorId) {
        return jsonError(res, 403, 'تسجيل المنتجات متاح لحساب المبدع المرتبط بملفه فقط.', 'CREATOR_REQUIRED');
      }
      const ownedProfile = await db.prepare('SELECT id, matching_enabled FROM creator_profiles WHERE id=? AND user_id=? LIMIT 1')
        .get<{id:string;matching_enabled:number|string}>(req.auth!.user.creatorId, req.auth!.user.id);
      if (!ownedProfile) return jsonError(res, 409, 'ارتباط حساب المبدع غير صالح. أعد تسجيل الدخول.', 'CREATOR_IDENTITY_MISMATCH');

      const publicName=toLatinDigitsOpt(text(req.body?.publicName,2,140)), category=text(req.body?.category,2,80), description=toLatinDigitsOpt(text(req.body?.shortDescription,5,1500));
      const internalName=text(req.body?.internalName,1,140) || publicName;
      const story=text(req.body?.story,0,4000) || '';
      const servingSize=text(req.body?.servingSize,0,120) || '';
      const shelfLife=text(req.body?.shelfLife,0,120) || '';
      const prepMinutes=integer(req.body?.estimatedPrepTimeMinutes,0,10080) ?? 0;
      const cost=integer(req.body?.estimatedUnitCostFils,0,50_000_000), price=integer(req.body?.targetPriceFils,1,50_000_000), recipe=req.body?.recipe;
      const desiredPartnershipType=text(req.body?.desiredPartnershipType,2,80) || 'PERCENTAGE_ROYALTY';
      const isSecretRecipe=bool(req.body?.isSecretRecipe) ?? true;
      const acceptsExclusivity=bool(req.body?.acceptsExclusivity) ?? false;
      if (!publicName||!category||!description||cost===undefined||price===undefined||!recipe||typeof recipe!=='object') return jsonError(res,400,'بيانات المنتج أو الوصفة غير صالحة.','INVALID_PRODUCT');

      const mediaUrls=stringArray(req.body?.mediaUrls, 12, 1000);
      const generalIngredients=stringArray(req.body?.generalIngredients, 80, 160);
      const allergens=stringArray(req.body?.allergens, 40, 120);
      const dietaryTags=stringArray(req.body?.dietaryTags, 40, 120);
      const expectedEquipment=stringArray(req.body?.expectedEquipment, 80, 160);

      // A new product is never listed automatically: it waits for an admin decision
      // (approval_status PENDING). Only an approved product reaches hosts (see /moderation/products).
      const initialStatus = 'DRAFT';
      const result = await withIdempotency(db, req, 'PRODUCT_CREATE', async () => {
        const productId=`prd_${randomUUID()}`, recipeId=`rcp_${randomUUID()}`, created=now();
        const receipt=await putEncryptedJson('recipes',recipeId,recipe);
        await withTransaction(db, async tx => {
          await tx.prepare(`INSERT INTO products(
            id, creator_id, public_name, category, short_description, status,
            estimated_unit_cost_fils, target_price_fils, is_secret_recipe,
            internal_name, story, media_json, general_ingredients_json, allergens_json,
            dietary_tags_json, serving_size, shelf_life, prep_time_minutes,
            expected_equipment_json, accepts_exclusivity, desired_partnership_type,
            created_at, updated_at, approval_status
          ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'PENDING')`)
            .run(productId,req.auth!.user.creatorId,publicName,category,description,initialStatus,cost,price,isSecretRecipe?1:0,
              internalName,story,JSON.stringify(mediaUrls),JSON.stringify(generalIngredients),JSON.stringify(allergens),
              JSON.stringify(dietaryTags),servingSize,shelfLife,prepMinutes,JSON.stringify(expectedEquipment),acceptsExclusivity?1:0,
              desiredPartnershipType,created,created);
          await tx.prepare('INSERT INTO recipe_versions(id, product_id, version_number, encrypted_payload, payload_sha256, created_by_user_id, created_at) VALUES(?, ?, 1, ?, ?, ?, ?)')
            .run(recipeId,productId,JSON.stringify({objectKey:receipt.objectKey,storage:receipt.storageProvider,ciphertextSha256:receipt.ciphertextSha256}),receipt.plaintextSha256,req.auth!.user.id,created);
          await audit(tx,req,'PRODUCT_CREATED','PRODUCT',productId,undefined,{publicName,category,recipeSha256:receipt.plaintextSha256});
        });
        return { id:productId, recipeVersionId:recipeId, status:initialStatus, approvalStatus:'PENDING', recipeSha256:receipt.plaintextSha256 };
      });
      await notifyAdmins(db, 'product', 'منتج جديد بانتظار الاعتماد', `${publicName} — راجعه من تبويب الاعتمادات.`);
      res.status(201).json(result);
    } catch(e) { handleDomainError(res,e); }
  });

  /*
   * Edit and resubmit. A creator may change a product that is still waiting for review or was
   * rejected; the edit puts it back to PENDING and clears the previous reason. An approved
   * product is not editable here (it is already in front of hosts).
   */
  router.put('/products/:id', async (req: AuthenticatedRequest, res) => {
    try {
      if (req.auth!.user.role !== 'CREATOR' || !req.auth!.user.creatorId) return jsonError(res, 403, 'تعديل المنتجات متاح لحساب المبدع فقط.', 'CREATOR_REQUIRED');
      const row = await db.prepare('SELECT id, creator_id, approval_status, public_name FROM products WHERE id=?').get<{ id: string; creator_id: string; approval_status: string; public_name: string }>(req.params.id);
      if (!row || row.creator_id !== req.auth!.user.creatorId) return jsonError(res, 404, 'المنتج غير موجود.', 'NOT_FOUND');
      if (row.approval_status === 'APPROVED') return jsonError(res, 409, 'المنتج معتمد ولا يمكن تعديله من هنا.', 'ALREADY_APPROVED');
      const publicName=toLatinDigitsOpt(text(req.body?.publicName,2,140)), category=text(req.body?.category,2,80), description=toLatinDigitsOpt(text(req.body?.shortDescription,5,1500));
      const cost=integer(req.body?.estimatedUnitCostFils,0,50_000_000), price=integer(req.body?.targetPriceFils,1,50_000_000);
      if (!publicName||!category||!description||cost===undefined||price===undefined) return jsonError(res,400,'بيانات المنتج غير صالحة.','INVALID_PRODUCT');
      const recipe=req.body?.recipe;
      if (recipe!==undefined && (recipe===null || typeof recipe!=='object')) return jsonError(res,400,'بيانات الوصفة غير صالحة.','INVALID_PRODUCT');
      const at=now();
      const newRecipeId=recipe!==undefined?`rcp_${randomUUID()}`:undefined;
      const receipt=newRecipeId?await putEncryptedJson('recipes',newRecipeId,recipe):undefined;
      await withTransaction(db, async tx => {
        const updated=await tx.prepare(`UPDATE products SET public_name=?, category=?, short_description=?, estimated_unit_cost_fils=?, target_price_fils=?,
            internal_name=COALESCE(?, internal_name), story=COALESCE(?, story), serving_size=COALESCE(?, serving_size), shelf_life=COALESCE(?, shelf_life),
            approval_status='PENDING', approval_reason=NULL, approval_reviewed_by=NULL, approval_reviewed_at=NULL, status='DRAFT', updated_at=?
          WHERE id=? AND approval_status IN ('PENDING','REJECTED')`)
          .run(publicName,category,description,cost,price,text(req.body?.internalName,1,140)??null,text(req.body?.story,0,4000)??null,text(req.body?.servingSize,0,120)??null,text(req.body?.shelfLife,0,120)??null,at,row.id);
        if(!updated.changes) throw Object.assign(new Error('ALREADY_APPROVED'),{status:409});
        if(newRecipeId&&receipt){
          const max=await tx.prepare('SELECT MAX(version_number) AS m FROM recipe_versions WHERE product_id=?').get<{m:number|string|null}>(row.id);
          await tx.prepare('INSERT INTO recipe_versions(id, product_id, version_number, encrypted_payload, payload_sha256, created_by_user_id, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)')
            .run(newRecipeId,row.id,Number(max?.m||0)+1,JSON.stringify({objectKey:receipt.objectKey,storage:receipt.storageProvider,ciphertextSha256:receipt.ciphertextSha256}),receipt.plaintextSha256,req.auth!.user.id,at);
        }
        await audit(tx,req,'PRODUCT_RESUBMITTED','PRODUCT',row.id,{approvalStatus:row.approval_status},{approvalStatus:'PENDING',publicName});
      });
      await notifyAdmins(db, 'product', 'منتج أُعيد إرساله للمراجعة', `${publicName} — راجعه من تبويب الاعتمادات.`);
      res.json({ id: row.id, status: 'DRAFT', approvalStatus: 'PENDING' });
    } catch (e) { handleDomainError(res, e); }
  });

  router.post('/recipe-access', async (req: AuthenticatedRequest,res) => {
    try {
      const productId=text(req.body?.productId,3,120), level=integer(req.body?.disclosureLevel,1,3), purpose=text(req.body?.purpose,3,500);
      const org=req.auth!.user.hostBusinessId;
      if(!productId||level===undefined||!purpose||!org||!isHost(req,org)) return jsonError(res,403,'بيانات الطلب أو الصلاحية غير صالحة.','FORBIDDEN');
      const product=await db.prepare('SELECT creator_id, approval_status FROM products WHERE id=?').get<{creator_id:string;approval_status:string}>(productId);
      if(!product) return jsonError(res,404,'المنتج غير موجود.','NOT_FOUND');
      if(product.approval_status!=='APPROVED') return jsonError(res,404,'المنتج غير موجود.','NOT_FOUND');
      const result=await withIdempotency(db,req,'RECIPE_ACCESS_REQUEST',async()=>withTransaction(db, async tx => {
        let collab=await tx.prepare('SELECT id,stage FROM collaborations WHERE product_id=? AND organization_id=? LIMIT 1').get<{id:string;stage:string}>(productId,org);
        const created=now();
        if(!collab){
          const collaborationId=`col_${randomUUID()}`;
          await tx.prepare("INSERT INTO collaborations(id,product_id,creator_id,organization_id,stage,version,created_at,updated_at) VALUES(?,?,?,?, 'ACCESS_REQUESTED',1,?,?)")
            .run(collaborationId,productId,product.creator_id,org,created,created);
          collab={id:collaborationId,stage:'ACCESS_REQUESTED'};
        } else if (collab.stage === 'INTEREST') {
          await tx.prepare("UPDATE collaborations SET stage='ACCESS_REQUESTED',version=version+1,updated_at=? WHERE id=?").run(created,collab.id);
          collab.stage='ACCESS_REQUESTED';
        }

        const existing=await tx.prepare("SELECT id,status,disclosure_level FROM recipe_access_grants WHERE product_id=? AND organization_id=? AND status IN ('REQUESTED','APPROVED') ORDER BY created_at DESC LIMIT 1")
          .get<{id:string;status:string;disclosure_level:number|string}>(productId,org);
        if(existing){
          return {id:existing.id,status:existing.status,disclosureLevel:Number(existing.disclosure_level),collaborationId:collab.id};
        }

        const id=`rag_${randomUUID()}`;
        await tx.prepare('INSERT INTO recipe_access_grants(id, product_id, creator_id, organization_id, disclosure_level, status, purpose, requested_by_user_id, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id,productId,product.creator_id,org,level,'REQUESTED',purpose,req.auth!.user.id,created,created);
        await audit(tx,req,'RECIPE_ACCESS_REQUESTED','RECIPE_ACCESS_GRANT',id,undefined,{productId,level,purpose,collaborationId:collab.id},org);
        return {id,status:'REQUESTED',disclosureLevel:level,collaborationId:collab.id};
      }));
      if (result.status === 'REQUESTED') {
        const name = (await db.prepare('SELECT public_name FROM products WHERE id=?').get<{public_name:string}>(productId))?.public_name ?? 'منتجك';
        await notify(db, [await creatorUserId(db, product.creator_id)], { category: 'RECIPE_ACCESS', priority: 'NOW', title: 'طلب وصول جديد لوصفتك', body: `منشأة تطلب مستوى إفصاح ${level} على «${name}».`, actionLabel: 'راجع الطلب', actionSurface: SURFACE.creator, entityType: 'PRODUCT', entityId: productId, dedupeKey: `recipe-access:${productId}:${org}` }, req.auth!.user.id);
      }
      res.status(201).json(result);
    }catch(e){handleDomainError(res,e)}
  });

  router.post('/recipe-access/:id/approve', async (req: AuthenticatedRequest,res)=>{
    try {
      const grant=await db.prepare('SELECT * FROM recipe_access_grants WHERE id=?').get<Record<string,unknown>>(req.params.id);
      if(!grant)return jsonError(res,404,'الطلب غير موجود.','NOT_FOUND');
      if(!isCreator(req,String(grant.creator_id)))return jsonError(res,403,'الاعتماد للمبدع المالك فقط.','FORBIDDEN');
      if(!['REQUESTED','APPROVED'].includes(String(grant.status)))return jsonError(res,409,'هذا الطلب أُلغي أو رُفض؛ لا يمكن اعتماده.','GRANT_NOT_APPROVABLE');
      const level=integer(req.body?.disclosureLevel,1,3) ?? Number(grant.disclosure_level), days=integer(req.body?.days,1,365) ?? 30, updated=now(), expires=new Date(Date.now()+days*86400000).toISOString();
      await withTransaction(db, async tx => {
        await tx.prepare("UPDATE recipe_access_grants SET disclosure_level=?, status='APPROVED', granted_by_user_id=?, expires_at=?, updated_at=? WHERE id=? AND status IN ('REQUESTED','APPROVED')")
          .run(level,req.auth!.user.id,expires,updated,req.params.id);
        await tx.prepare("UPDATE collaborations SET stage='ACCESS_GRANTED',version=version+1,updated_at=? WHERE product_id=? AND organization_id=? AND stage IN ('INTEREST','ACCESS_REQUESTED')")
          .run(updated,String(grant.product_id),String(grant.organization_id));
        await audit(tx,req,'RECIPE_ACCESS_APPROVED','RECIPE_ACCESS_GRANT',req.params.id,grant,{level,expires},String(grant.organization_id));
      });
      await notify(db, await orgMemberIds(db, String(grant.organization_id), HOST_PRODUCT), { category: 'RECIPE_ACCESS', priority: 'NOW', title: 'وافق المبدع على طلب الوصول', body: `صار بإمكانكم الاطلاع على الوصفة بمستوى إفصاح ${level} لمدة ${days} يومًا.`, actionLabel: 'افتح المنشأة', actionSurface: SURFACE.host, entityType: 'PRODUCT', entityId: String(grant.product_id), dedupeKey: `recipe-access-granted:${req.params.id}` }, req.auth!.user.id);
      res.json({id:req.params.id,status:'APPROVED',disclosureLevel:level,expiresAt:expires});
    }catch(e){handleDomainError(res,e)}
  });

  router.post('/recipe-access/:id/revoke', async (req: AuthenticatedRequest,res)=>{
    try { const grant=await db.prepare('SELECT * FROM recipe_access_grants WHERE id=?').get<Record<string,unknown>>(req.params.id); if(!grant)return jsonError(res,404,'الإذن غير موجود.','NOT_FOUND');
      if(!isCreator(req,String(grant.creator_id)))return jsonError(res,403,'الإلغاء للمبدع المالك فقط.','FORBIDDEN');
      await db.prepare("UPDATE recipe_access_grants SET status='REVOKED', updated_at=? WHERE id=? AND status<>'REVOKED'").run(now(),req.params.id); await audit(db,req,'RECIPE_ACCESS_REVOKED','RECIPE_ACCESS_GRANT',req.params.id,grant,{status:'REVOKED'},String(grant.organization_id)); await notify(db, await orgMemberIds(db, String(grant.organization_id), HOST_PRODUCT), { category: 'RECIPE_ACCESS', priority: 'NOW', title: 'سحب المبدع إذن الوصفة', body: 'لم يعد بإمكانكم الاطلاع على الوصفة. راجعوا التعاون إن لزم.', actionLabel: 'افتح المنشأة', actionSurface: SURFACE.host, entityType: 'PRODUCT', entityId: String(grant.product_id), dedupeKey: `recipe-access-revoked:${req.params.id}` }, req.auth!.user.id); res.json({id:req.params.id,status:'REVOKED'});
    }catch(e){handleDomainError(res,e)}
  });

  router.post('/collaborations/:id/offers', async (req: AuthenticatedRequest,res)=>{
    try { const col=await ensureCollabParty(db,req,req.params.id); if(!col)return jsonError(res,403,'التعاون غير متاح.','FORBIDDEN');
      if(!canActOnOffers(req,col))return jsonError(res,403,OFFER_PERMISSION_MESSAGE,'FORBIDDEN');
      const price=integer(req.body?.sellingPriceFils,1,50_000_000), royalty=integer(req.body?.creatorRoyaltyBasisPoints,0,10_000), platform=integer(req.body?.platformFeeBasisPoints,0,(await readPolicy(db)).platformFeeCapPercent*100);
      if(price===undefined||royalty===undefined||platform===undefined||royalty+platform>=10_000)return jsonError(res,400,'شروط العرض غير صالحة.','INVALID_OFFER');
      const result=await withIdempotency(db,req,'OFFER_CREATE',async()=>withTransaction(db,async tx=>{
        const max=await tx.prepare('SELECT MAX(version_number) AS max_version FROM offer_versions WHERE collaboration_id=?').get<{max_version:number|string|null}>(col.id); const version=Number(max?.max_version||0)+1, id=`off_${randomUUID()}`, created=now();
        await tx.prepare("UPDATE offer_versions SET status='SUPERSEDED' WHERE collaboration_id=? AND status='PENDING'").run(col.id);
        const terms={sellingPriceFils:price,creatorRoyaltyBasisPoints:royalty,platformFeeBasisPoints:platform,notes:text(req.body?.notes,0,1500)||''};
        await tx.prepare("INSERT INTO offer_versions(id,collaboration_id,version_number,sender_user_id,selling_price_fils,creator_royalty_basis_points,platform_fee_basis_points,status,terms_json,created_at) VALUES(?,?,?,?,?,?,?,'PENDING',?,?)")
          .run(id,col.id,version,req.auth!.user.id,price,royalty,platform,JSON.stringify(terms),created);
        await tx.prepare("UPDATE collaborations SET stage='OFFER_SENT', version=version+1, updated_at=? WHERE id=?").run(created,col.id); await audit(tx,req,'OFFER_CREATED','OFFER',id,undefined,terms,col.organization_id); return{id,version,status:'PENDING',...terms};
      }));
      {
        const sides = await collaborationSides(db, col.id);
        const fromCreator = isCreator(req, col.creator_id);
        if (sides) await notify(db, fromCreator ? sides.hostUsers : [sides.creatorUser], { category: 'OFFER', priority: 'NOW', title: fromCreator ? 'عرض مقابل من المبدع' : 'عرض تجاري جديد', body: 'وصلك عرض بشروط جديدة ينتظر قرارك.', actionLabel: 'راجع العرض', actionSurface: fromCreator ? SURFACE.host : SURFACE.creator, entityType: 'COLLABORATION', entityId: col.id, dedupeKey: `offer:${col.id}` }, req.auth!.user.id);
      }
      res.status(201).json(result);
    }catch(e){handleDomainError(res,e)}
  });

  router.post('/collaborations/:collaborationId/offers/:offerId/accept', async (req: AuthenticatedRequest,res)=>{
    try { const col=await ensureCollabParty(db,req,req.params.collaborationId); if(!col)return jsonError(res,403,'التعاون غير متاح.','FORBIDDEN'); if(!canActOnOffers(req,col))return jsonError(res,403,OFFER_PERMISSION_MESSAGE,'FORBIDDEN'); const offer=await db.prepare('SELECT * FROM offer_versions WHERE id=? AND collaboration_id=?').get<OfferRow>(req.params.offerId,col.id); if(!offer||offer.status!=='PENDING')return jsonError(res,409,'العرض غير قابل للقبول.','OFFER_NOT_PENDING');
      const sender=await db.prepare('SELECT creator_id, host_business_id FROM users WHERE id=?').get<{creator_id:string|null;host_business_id:string|null}>(offer.sender_user_id); const acceptingCreator=isCreator(req,col.creator_id)&&sender?.creator_id!==col.creator_id; const acceptingHost=isHost(req,col.organization_id)&&sender?.host_business_id!==col.organization_id; if(!acceptingCreator&&!acceptingHost)return jsonError(res,403,'المرسل لا يستطيع قبول عرضه بنفسه.','SELF_ACCEPT_FORBIDDEN');
      // A fully-signed contract can't be renegotiated through a plain offer-accept.
      const signed=await db.prepare("SELECT id FROM contract_versions WHERE collaboration_id=? AND status='FULLY_SIGNED' LIMIT 1").get<{id:string}>(col.id); if(signed)return jsonError(res,409,'يوجد عقد موقّع بالكامل لهذا التعاون؛ التعديل يتطلّب مسار تجديد رسمي.','CONTRACT_ALREADY_SIGNED');
      const result=await withIdempotency(db,req,'OFFER_ACCEPT',async()=>{
        const contractId=`ctr_${randomUUID()}`, created=now(); const receipt=await putEncryptedJson('contracts',contractId,{collaborationId:col.id,offerId:offer.id,terms:JSON.parse(offer.terms_json),acceptedAt:created});
        const nextVersion=await withTransaction(db,async tx=>{
          // Supersede any still-open contract so re-acceptance produces a clean new version
          // instead of colliding on UNIQUE(collaboration_id, version_number).
          await tx.prepare("UPDATE contract_versions SET status='VOID' WHERE collaboration_id=? AND status IN ('DRAFT','PENDING_SIGNATURES')").run(col.id);
          const max=await tx.prepare('SELECT MAX(version_number) AS max_version FROM contract_versions WHERE collaboration_id=?').get<{max_version:number|string|null}>(col.id); const version=Number(max?.max_version||0)+1;
          await tx.prepare("UPDATE offer_versions SET status='ACCEPTED' WHERE id=? AND status='PENDING'").run(offer.id); await tx.prepare("UPDATE collaborations SET stage='CONTRACTING', version=version+1, updated_at=? WHERE id=?").run(created,col.id); await tx.prepare("INSERT INTO contract_versions(id,collaboration_id,version_number,document_sha256,object_storage_key,status,created_at) VALUES(?,?,?,?,?,'PENDING_SIGNATURES',?)").run(contractId,col.id,version,receipt.plaintextSha256,receipt.objectKey,created); await audit(tx,req,'OFFER_ACCEPTED_CONTRACT_CREATED','CONTRACT',contractId,offer,{documentSha256:receipt.plaintextSha256,versionNumber:version},col.organization_id);
          return version;
        });
        return{offerId:offer.id,contractId,versionNumber:nextVersion,status:'PENDING_SIGNATURES',documentSha256:receipt.plaintextSha256};
      });
      await notify(db, [offer.sender_user_id], { category: 'OFFER', priority: 'NOW', title: 'قُبل عرضك', body: 'جُهّز العقد وينتظر التوقيع بالهوية الرقمية.', actionLabel: 'افتح العقد', actionSurface: isCreator(req, col.creator_id) ? SURFACE.creator : SURFACE.host, entityType: 'COLLABORATION', entityId: col.id, dedupeKey: `offer-accepted:${offer.id}` }, req.auth!.user.id);
      res.json(result);
    }catch(e){handleDomainError(res,e)}
  });

  /**
   * Contract PDF (Arabic, shaped and right-to-left). Same audience as the contract on screen: the collaboration's own
   * creator, a member of the facility whose role may see deal terms (everyone but HOST_MARKETING / HOST_SUPPORT), and
   * platform admins. Signature evidence hashes follow SIGN_CONTRACT (HOST_OWNER on the host side). Every export is audited.
   */
  router.get('/contracts/:id/pdf', async (req: AuthenticatedRequest, res) => {
    try {
      const contract = await db.prepare('SELECT * FROM contract_versions WHERE id=?').get<ContractRow & { created_at: string }>(req.params.id);
      const col = contract ? await collaboration(db, contract.collaboration_id) : undefined;
      const user = req.auth!.user;
      const hostSide = user.role.startsWith('HOST_');
      const allowed = !!col && (isAdmin(req) || user.creatorId === col.creator_id
        || (hostSide && user.hostBusinessId === col.organization_id && user.role !== 'HOST_MARKETING' && user.role !== 'HOST_SUPPORT'));
      if (!contract || !col || !allowed) return jsonError(res, 404, 'العقد غير موجود.', 'NOT_FOUND');
      const offer = await db.prepare("SELECT selling_price_fils, creator_royalty_basis_points, platform_fee_basis_points, terms_json FROM offer_versions WHERE collaboration_id=? AND status IN ('ACCEPTED','PENDING') ORDER BY CASE status WHEN 'ACCEPTED' THEN 0 ELSE 1 END, version_number DESC LIMIT 1")
        .get<{ selling_price_fils: number | string; creator_royalty_basis_points: number | string; platform_fee_basis_points: number | string; terms_json: string }>(col.id);
      if (!offer) return jsonError(res, 409, 'لا توجد شروط مسجّلة لهذا العقد.', 'NO_OFFER');
      let extra: Record<string, unknown> = {};
      try { extra = JSON.parse(offer.terms_json) as Record<string, unknown>; } catch { /* historical rows may carry no terms */ }
      const names = await db.prepare('SELECT (SELECT display_name FROM creator_profiles WHERE id = ?) AS creator_name, (SELECT commercial_name FROM organizations WHERE id = ?) AS host_name')
        .get<{ creator_name: string | null; host_name: string | null }>(col.creator_id, col.organization_id);
      const signatures = await db.prepare('SELECT signer_side, signature_evidence_sha256, signed_at FROM contract_signatures WHERE contract_id=? ORDER BY signed_at ASC')
        .all<{ signer_side: string; signature_evidence_sha256: string; signed_at: string }>(contract.id);
      const showEvidence = !hostSide || user.role === 'HOST_OWNER';
      const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
      const pdf = await renderContractPdf({
        id: contract.id, versionNumber: contract.version_number, status: contract.status, createdAt: contract.created_at,
        documentSha256: contract.document_sha256, creatorName: names?.creator_name ?? '—', hostName: names?.host_name ?? '—',
        terms: {
          sellingPriceFils: Number(offer.selling_price_fils), creatorRoyaltyBasisPoints: Number(offer.creator_royalty_basis_points),
          platformFeeBasisPoints: Number(offer.platform_fee_basis_points), termMonths: num(extra.termMonths), minimumCommitmentUnits: num(extra.minimumCommitmentUnits),
          exclusivityType: typeof extra.exclusivityType === 'string' ? extra.exclusivityType : undefined, notes: typeof extra.notes === 'string' && extra.notes ? extra.notes.slice(0, 1500) : undefined
        },
        signatures: signatures.map(s => ({ side: s.signer_side === 'HOST' ? 'HOST' as const : 'CREATOR' as const, signedAt: s.signed_at, evidenceSha256: showEvidence ? s.signature_evidence_sha256 : undefined })),
        showEvidence
      });
      await audit(db, req, 'CONTRACT_PDF_EXPORTED', 'CONTRACT', contract.id, undefined, { versionNumber: contract.version_number, status: contract.status }, col.organization_id);
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="majal-contract-${contract.id.replace(/[^a-zA-Z0-9_-]/g, '')}.pdf"`, 'Cache-Control': 'no-store' });
      res.send(pdf);
    } catch (e) { handleDomainError(res, e); }
  });

  router.post('/contracts/:id/sign', async (req: AuthenticatedRequest,res)=>{
    try { const contract=await db.prepare('SELECT * FROM contract_versions WHERE id=?').get<ContractRow>(req.params.id); if(!contract)return jsonError(res,404,'العقد غير موجود.','NOT_FOUND'); const col=await collaboration(db,contract.collaboration_id); if(!col)return jsonError(res,404,'التعاون غير موجود.','NOT_FOUND'); const side=signingSide(req,col); if(!side)return jsonError(res,403,'الموقّع غير مخول.','FORBIDDEN'); if(!SIGNABLE_CONTRACT_STATUSES.has(contract.status))return jsonError(res,409,'العقد غير قابل للتوقيع في حالته الحالية.','CONTRACT_NOT_SIGNABLE'); const paciId=text(req.body?.paciRequestId,5,160); if(!paciId)return jsonError(res,400,'يلزم طلب PACI موثق لهذا التوقيع.','PACI_REQUIRED');
      const paci=await db.prepare("SELECT id,user_id,status,purpose,expires_at,provider_reference FROM paci_auth_requests WHERE id=? AND user_id=?").get<{id:string;user_id:string;status:string;purpose:string;expires_at:string;provider_reference:string|null}>(paciId,req.auth!.user.id); if(!paci||paci.status!=='VERIFIED'||new Date(paci.expires_at).getTime()<Date.now()||!paci.purpose.toUpperCase().includes('CONTRACT'))return jsonError(res,409,'تحقق PACI غير صالح للتوقيع الحالي.','PACI_NOT_VERIFIED');
      const evidence=sha256(canonical({contractId:contract.id,documentSha256:contract.document_sha256,userId:req.auth!.user.id,side,paciReference:paci.provider_reference,signedAt:now()})), signatureId=`sig_${randomUUID()}`, signedAt=now();
      await withTransaction(db,async tx=>{ await tx.prepare('INSERT INTO contract_signatures(id,contract_id,signer_user_id,signer_side,paci_request_id,document_sha256,signature_evidence_sha256,signed_at) VALUES(?,?,?,?,?,?,?,?)').run(signatureId,contract.id,req.auth!.user.id,side,paci.id,contract.document_sha256,evidence,signedAt); if(side==='CREATOR')await tx.prepare('UPDATE contract_versions SET creator_paci_request_id=? WHERE id=?').run(paci.id,contract.id); else await tx.prepare('UPDATE contract_versions SET host_paci_request_id=? WHERE id=?').run(paci.id,contract.id); const count=await tx.prepare('SELECT COUNT(*) AS c FROM contract_signatures WHERE contract_id=?').get<{c:number|string}>(contract.id); if(Number(count?.c)===2){const done=await tx.prepare("UPDATE contract_versions SET status='FULLY_SIGNED' WHERE id=? AND status='PENDING_SIGNATURES'").run(contract.id);if(done.changes!==1)throw Object.assign(new Error('CONTRACT_NOT_SIGNABLE'),{status:409,code:'CONTRACT_NOT_SIGNABLE'});await tx.prepare("UPDATE collaborations SET stage='SIGNED', version=version+1, updated_at=? WHERE id=?").run(signedAt,col.id);} await audit(tx,req,'CONTRACT_SIGNED','CONTRACT',contract.id,contract,{side,evidence},col.organization_id); });
      const updated=await db.prepare('SELECT status FROM contract_versions WHERE id=?').get<{status:string}>(contract.id); {
        const sides = await collaborationSides(db, col.id);
        if (sides) {
          const full = updated?.status === 'FULLY_SIGNED';
          const toCreator = side === 'HOST' || full, toHost = side === 'CREATOR' || full;
          const input = { category: 'CONTRACT', priority: 'NOW' as const, title: full ? 'العقد موقّع من الطرفين' : 'وقّع الطرف الآخر العقد', body: full ? 'اكتمل التوقيع. يمكن متابعة بوابة الإطلاق.' : 'ينتظر توقيعك بالهوية الرقمية.', actionLabel: 'افتح العقد', entityType: 'CONTRACT', entityId: contract.id, dedupeKey: `contract:${contract.id}:${full ? 'done' : side}` };
          if (toCreator) await notify(db, [sides.creatorUser], { ...input, actionSurface: SURFACE.creator }, req.auth!.user.id);
          if (toHost) await notify(db, sides.hostUsers, { ...input, actionSurface: SURFACE.host }, req.auth!.user.id);
        }
      }
      res.json({contractId:contract.id,signatureId,side,status:updated?.status,evidenceSha256:evidence,signedAt});
    }catch(e){handleDomainError(res,e)}
  });

  router.post('/collaborations/:id/launch', async (req: AuthenticatedRequest,res)=>{
    try{const col=await collaboration(db,req.params.id);if(!col||!isHost(req,col.organization_id))return jsonError(res,403,'لا تملك صلاحية تجهيز الإطلاق.','FORBIDDEN');const contract=await db.prepare("SELECT status FROM contract_versions WHERE collaboration_id=? ORDER BY version_number DESC LIMIT 1").get<{status:string}>(col.id);if(contract?.status!=='FULLY_SIGNED')return jsonError(res,409,'العقد غير مكتمل التوقيع.','CONTRACT_NOT_SIGNED');const existing=await db.prepare('SELECT * FROM launches WHERE collaboration_id=?').get<Record<string,unknown>>(col.id);if(existing)return res.json(existing);const id=`lch_${randomUUID()}`,created=now();await db.prepare("INSERT INTO launches(id,collaboration_id,product_id,organization_id,status,created_at,updated_at) VALUES(?,?,?,?, 'PREPARING',?,?)").run(id,col.id,col.product_id,col.organization_id,created,created);await audit(db,req,'LAUNCH_PREPARED','LAUNCH',id,undefined,{collaborationId:col.id},col.organization_id);res.status(201).json({id,status:'PREPARING',gate:await launchGate(db,col)});}catch(e){handleDomainError(res,e)}
  });

  router.put('/collaborations/:id/launch-gate/:key', async (req: AuthenticatedRequest,res)=>{
    try{const col=await collaboration(db,req.params.id);if(!col||!isHost(req,col.organization_id))return jsonError(res,403,'لا تملك صلاحية بوابة الإطلاق.','FORBIDDEN');const allowed=['productionRecipeApproved','productNamePriceApproved','packagingDataCompleted','productionLocationSelected','settlementConfigApproved'];if(!allowed.includes(req.params.key)||bool(req.body?.value)===undefined)return jsonError(res,400,'عنصر البوابة غير صالح.','INVALID_GATE');const changed=now();await db.prepare(`INSERT INTO launch_gate_items(collaboration_id,gate_key,value,evidence_json,updated_by_user_id,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(collaboration_id,gate_key) DO UPDATE SET value=excluded.value,evidence_json=excluded.evidence_json,updated_by_user_id=excluded.updated_by_user_id,updated_at=excluded.updated_at`).run(col.id,req.params.key,req.body.value?1:0,JSON.stringify(req.body?.evidence||{}),req.auth!.user.id,changed);await audit(db,req,'LAUNCH_GATE_UPDATED','COLLABORATION',col.id,undefined,{key:req.params.key,value:req.body.value},col.organization_id);res.json(await launchGate(db,col));}catch(e){handleDomainError(res,e)}
  });

  router.post('/collaborations/:id/launch/activate', async (req: AuthenticatedRequest,res)=>{
    try{const col=await collaboration(db,req.params.id);if(!col||!isHost(req,col.organization_id))return jsonError(res,403,'لا تملك صلاحية التفعيل.','FORBIDDEN');const gate=await launchGate(db,col);if(!gate.allRequirementsPassed)return res.status(409).json({error:'بوابة الإطلاق غير مكتملة.',code:'LAUNCH_GATE_INCOMPLETE',gate});if(await db.prepare("SELECT 1 AS x FROM products WHERE id=? AND status='PAUSED'").get(col.product_id))return jsonError(res,409,'المنتج موقوف من الإدارة؛ لا يُفعَّل إطلاقه قبل أن تعيد الإدارة تشغيله.','PRODUCT_PAUSED');const opensAt=parseOpensAt(req.body?.opensAt);if(opensAt==='INVALID')return jsonError(res,400,'وقت الفتح يجب أن يكون بعد دقيقتين على الأقل وخلال 60 يومًا.','INVALID_OPEN_TIME');const activatedAt=now();const scheduled=opensAt!==undefined;const start=opensAt??activatedAt;const updated=await db.prepare("UPDATE launches SET status='LIVE',starts_at=?,open_notified_at=?,opens_reminded_at=NULL,updated_at=? WHERE collaboration_id=? AND status<>'LIVE'").run(start,scheduled?null:activatedAt,activatedAt,col.id);if(!updated.changes)return jsonError(res,409,'الإطلاق غير مجهز أو مفعل مسبقًا.','LAUNCH_STATE_CONFLICT');await db.prepare("UPDATE collaborations SET stage='LIVE_TRIAL',version=version+1,updated_at=? WHERE id=?").run(start,col.id);await audit(db,req,'LAUNCH_ACTIVATED','COLLABORATION',col.id,undefined,{startsAt:start},col.organization_id);const activated=await db.prepare('SELECT id FROM launches WHERE collaboration_id=?').get<{id:string}>(col.id);if(activated&&!scheduled)void notifyCreatorFollowers(db,activated.id).catch(()=>undefined);await notify(db,[await creatorUserId(db,col.creator_id)],{category:'LAUNCH',priority:'NOW',title:scheduled?'إطلاقك مجدول':'إطلاقك صار حيًّا',body:scheduled?`يفتح البيع في ${new Date(start).toLocaleString('ar-KW-u-nu-latn',{timeZone:'Asia/Kuwait',dateStyle:'medium',timeStyle:'short'})}. بنذكّر المنتظرين والمتابعين قبل الفتح بساعة.`:'بدأ البيع. تابع الطلبات من لوحتك.',actionLabel:'افتح مساحتك',actionSurface:SURFACE.creator,entityType:'COLLABORATION',entityId:col.id,dedupeKey:`launch-live:${col.id}`},req.auth!.user.id);res.json({collaborationId:col.id,status:'LIVE',startsAt:start,scheduled,gate});}catch(e){handleDomainError(res,e)}
  });

  router.post('/settlements/:creatorId/approve', requireRoles('ADMIN','SUPER_ADMIN'), async (req: AuthenticatedRequest,res)=>{
    try{await assertKillSwitchClear(db,'SETTLEMENTS');const result=await withIdempotency(db,req,'SETTLEMENT_APPROVE',async()=>withTransaction(db,async tx=>{const rows=await tx.prepare("SELECT id,amount_fils FROM accruals WHERE creator_id=? AND status='ELIGIBLE'").all<{id:string;amount_fils:number|string}>(req.params.creatorId);if(!rows.length)throw Object.assign(new Error('NO_ELIGIBLE_ACCRUALS'),{status:409});const total=rows.reduce((s,r)=>s+Number(r.amount_fils),0),id=`stl_${randomUUID()}`,created=now();await tx.prepare("INSERT INTO settlement_batches(id,creator_id,total_fils,status,created_at,updated_at) VALUES(?,?,?,'APPROVED',?,?)").run(id,req.params.creatorId,total,created,created);await tx.prepare("UPDATE accruals SET status='LOCKED',settlement_batch_id=?,updated_at=? WHERE creator_id=? AND status='ELIGIBLE'").run(id,created,req.params.creatorId);await audit(tx,req,'SETTLEMENT_APPROVED','SETTLEMENT_BATCH',id,undefined,{totalFils:total});return{id,totalFils:total,status:'APPROVED'};}));await notify(db,[await creatorUserId(db,req.params.creatorId)],{category:'SETTLEMENT',priority:'NOW',title:'اعتُمدت دفعة مستحقاتك',body:`المبلغ ${(Number(result.totalFils)/1000).toFixed(3)} د.ك بانتظار التحويل.`,actionLabel:'افتح مستحقاتك',actionSurface:SURFACE.creator,entityType:'SETTLEMENT',entityId:result.id,dedupeKey:`settlement-approved:${result.id}`});res.status(201).json(result);}catch(e){handleDomainError(res,e)}
  });

  router.post('/internal/settlements/:id/paid', requireRoles('ADMIN','SUPER_ADMIN'), async (req: AuthenticatedRequest,res)=>{
    try{await assertKillSwitchClear(db,'SETTLEMENTS');const expected=process.env.SETTLEMENT_RECONCILIATION_SECRET?.trim();if(!expected||expected.length<32||req.header('x-reconciliation-secret')!==expected)return jsonError(res,403,'تأكيد الدفع يتطلب قناة تسوية موثقة.','RECONCILIATION_REQUIRED');const ref=text(req.body?.providerReference,4,200);if(!ref)return jsonError(res,400,'مرجع المزود مطلوب.','PROVIDER_REFERENCE_REQUIRED');const result=await applySettlementPaid(db,req.params.id,ref,(tx,batch)=>audit(tx,req,'SETTLEMENT_PAID','SETTLEMENT_BATCH',req.params.id,batch,{providerReference:ref}));if(result.applied){const batch=await db.prepare('SELECT creator_id,total_fils FROM settlement_batches WHERE id=?').get<{creator_id:string;total_fils:number|string}>(req.params.id);if(batch)await notify(db,[await creatorUserId(db,batch.creator_id)],{category:'SETTLEMENT',priority:'NOW',title:'تم تحويل مستحقاتك',body:`حُوّل ${(Number(batch.total_fils)/1000).toFixed(3)} د.ك. مرجع الدفعة محفوظ في سجلك.`,actionLabel:'افتح مستحقاتك',actionSurface:SURFACE.creator,entityType:'SETTLEMENT',entityId:req.params.id,dedupeKey:`settlement-paid:${req.params.id}`});}res.json({id:req.params.id,status:result.status,providerReference:ref,applied:result.applied});}catch(e){handleDomainError(res,e)}
  });

  // 1. Secret recipe seal: public commitment only; salt stays in encrypted storage.
  router.post('/innovations/recipe-seals/:recipeVersionId', async (req: AuthenticatedRequest,res)=>{
    try{const recipe=await db.prepare('SELECT rv.*,p.creator_id FROM recipe_versions rv JOIN products p ON p.id=rv.product_id WHERE rv.id=?').get<RecipeRow & {creator_id:string}>(req.params.recipeVersionId);if(!recipe||!isCreator(req,recipe.creator_id))return jsonError(res,403,'الوصفة غير متاحة.','FORBIDDEN');const existing=await db.prepare('SELECT id,commitment_sha256,created_at FROM recipe_seals WHERE recipe_version_id=?').get<Record<string,unknown>>(recipe.id);if(existing)return res.json(existing);const salt=randomBytes(32).toString('base64url'),commitment=sha256(`MAJAL_RECIPE_SEAL_V1:${recipe.payload_sha256}:${salt}`),id=`seal_${randomUUID()}`;const receipt=await putEncryptedJson('recipe-seals',id,{salt,recipePayloadSha256:recipe.payload_sha256});const created=now();await db.prepare('INSERT INTO recipe_seals(id,recipe_version_id,product_id,commitment_sha256,salt_object_key,created_by_user_id,created_at) VALUES(?,?,?,?,?,?,?)').run(id,recipe.id,recipe.product_id,commitment,receipt.objectKey,req.auth!.user.id,created);await audit(db,req,'RECIPE_SEALED','RECIPE_SEAL',id,undefined,{commitment,createdAt:created});res.status(201).json({id,productId:recipe.product_id,commitmentSha256:commitment,createdAt:created});}catch(e){handleDomainError(res,e)}
  });
  router.get('/innovations/recipe-seals/:id/proof', async (req:AuthenticatedRequest,res)=>{const seal=await db.prepare('SELECT id,product_id,commitment_sha256,created_at FROM recipe_seals WHERE id=?').get<Record<string,unknown>>(req.params.id);if(!seal)return jsonError(res,404,'الختم غير موجود.','NOT_FOUND');res.json(seal)});

  // 2. Taste DNA: normalized non-secret dimensions, suitable for matching without recipe disclosure.
  router.post('/innovations/taste-dna/:productId', async(req:AuthenticatedRequest,res)=>{try{const product=await db.prepare('SELECT creator_id FROM products WHERE id=?').get<{creator_id:string}>(req.params.productId);if(!product||!isCreator(req,product.creator_id))return jsonError(res,403,'المنتج غير متاح.','FORBIDDEN');const dims=req.body?.dimensions;if(!dims||typeof dims!=='object'||Array.isArray(dims))return jsonError(res,400,'الأبعاد غير صالحة.','INVALID_DNA');const normalized:Record<string,number>={};for(const [k,v] of Object.entries(dims)){const key=text(k,1,40),n=integer(v,0,100);if(!key||n===undefined||Object.keys(normalized).length>=24)return jsonError(res,400,'أبعاد Taste DNA غير صالحة.','INVALID_DNA');normalized[key]=n;}const descriptors=Array.isArray(req.body?.descriptors)?req.body.descriptors.map((x:unknown)=>text(x,1,60)).filter(Boolean).slice(0,20):[];const mx=await db.prepare('SELECT MAX(version_number) AS v FROM taste_dna_profiles WHERE product_id=?').get<{v:number|string|null}>(req.params.productId);const version=Number(mx?.v||0)+1,id=`dna_${randomUUID()}`,created=now(),source=sha256(canonical({normalized,descriptors}));await db.prepare('INSERT INTO taste_dna_profiles(id,product_id,version_number,dimensions_json,descriptors_json,source_sha256,visibility,created_by_user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,req.params.productId,version,JSON.stringify(normalized),JSON.stringify(descriptors),source,text(req.body?.visibility,6,8)==='PARTNERS'?'PARTNERS':'PUBLIC',req.auth!.user.id,created);await audit(db,req,'TASTE_DNA_CREATED','TASTE_DNA',id,undefined,{version,source});res.status(201).json({id,productId:req.params.productId,version,dimensions:normalized,descriptors,sourceSha256:source});}catch(e){handleDomainError(res,e)}});
  router.post('/innovations/taste-dna/match/search',async(req:AuthenticatedRequest,res)=>{const target=req.body?.dimensions as Record<string,unknown>;if(!target||typeof target!=='object')return jsonError(res,400,'بصمة الهدف مطلوبة.','INVALID_TARGET');const profiles=await db.prepare("SELECT t.id,t.product_id,t.dimensions_json,p.public_name FROM taste_dna_profiles t JOIN products p ON p.id=t.product_id WHERE t.visibility='PUBLIC' ORDER BY t.created_at DESC LIMIT 1000").all<{id:string;product_id:string;dimensions_json:string;public_name:string}>();const tn=Object.fromEntries(Object.entries(target).map(([k,v])=>[k,Number(v)]).filter(([,v])=>Number.isFinite(v)));const scored=profiles.map(p=>{const d=JSON.parse(p.dimensions_json) as Record<string,number>,keys=[...new Set([...Object.keys(tn),...Object.keys(d)])];let dot=0,a=0,b=0;for(const k of keys){const x=tn[k]||0,y=d[k]||0;dot+=x*y;a+=x*x;b+=y*y;}return{id:p.id,productId:p.product_id,publicName:p.public_name,score:a&&b?Math.round(dot/Math.sqrt(a*b)*100):0};}).sort((a,b)=>b.score-a.score).slice(0,50);res.json({matches:scored})});

  // 3. Shadow Launch: deterministic simulation with an enforced zero financial effect.
  router.post('/innovations/shadow-launch/:collaborationId',async(req:AuthenticatedRequest,res)=>{try{const col=await ensureCollabParty(db,req,req.params.collaborationId);if(!col)return jsonError(res,403,'التعاون غير متاح.','FORBIDDEN');const scenario={orders:integer(req.body?.orders,1,100000)??500,stock:integer(req.body?.stock,0,100000)??450,staff:integer(req.body?.staff,1,500)??8,couriers:integer(req.body?.couriers,0,500)??4,minutes:integer(req.body?.minutes,1,300)??5};const seed=text(req.body?.seed,4,100)||randomUUID(),result=shadowSim(seed,scenario),id=`shd_${randomUUID()}`,created=now();await db.prepare('INSERT INTO shadow_launch_runs(id,collaboration_id,seed,scenario_json,result_json,financial_effect_fils,created_by_user_id,created_at) VALUES(?,?,?,?,?,0,?,?)').run(id,col.id,seed,JSON.stringify(scenario),JSON.stringify(result),req.auth!.user.id,created);await audit(db,req,'SHADOW_LAUNCH_RUN','SHADOW_LAUNCH',id,undefined,{scenario,result:{...result,events:undefined}},col.organization_id);res.status(201).json({id,scenario,result});}catch(e){handleDomainError(res,e)}});

  // 4. Deal Fairness X-Ray.
  router.post('/innovations/deal-fairness/:collaborationId',async(req:AuthenticatedRequest,res)=>{try{const col=await ensureCollabParty(db,req,req.params.collaborationId);if(!col)return jsonError(res,403,'التعاون غير متاح.','FORBIDDEN');const offer=await db.prepare("SELECT * FROM offer_versions WHERE collaboration_id=? AND status IN ('PENDING','ACCEPTED') ORDER BY version_number DESC LIMIT 1").get<OfferRow>(col.id);if(!offer)return jsonError(res,409,'لا يوجد عرض قابل للتحليل.','NO_OFFER');const assumptions={unitsPerMonth:integer(req.body?.unitsPerMonth,1,1000000)??1000,unitCostFils:integer(req.body?.unitCostFils,0,50_000_000)??0,marketingFilsPerMonth:integer(req.body?.marketingFilsPerMonth,0,100_000_000)??0};const scenarios=fairnessScenarios(Number(offer.selling_price_fils),Number(offer.creator_royalty_basis_points),Number(offer.platform_fee_basis_points),assumptions);const risks=[] as string[];if(Number(offer.creator_royalty_basis_points)<500)risks.push('LOW_CREATOR_SHARE');if(scenarios.some(x=>x.hostResidualFils<0))risks.push('HOST_DOWNSIDE');if(Number(offer.platform_fee_basis_points)>2000)risks.push('HIGH_PLATFORM_FEE');const id=`fair_${randomUUID()}`,created=now(),hash=sha256(canonical(assumptions));await db.prepare('INSERT INTO deal_fairness_analyses(id,collaboration_id,offer_id,assumptions_sha256,scenarios_json,risk_flags_json,created_by_user_id,created_at) VALUES(?,?,?,?,?,?,?,?)').run(id,col.id,offer.id,hash,JSON.stringify(scenarios),JSON.stringify(risks),req.auth!.user.id,created);res.status(201).json({id,offerId:offer.id,assumptions,scenarios,riskFlags:risks});}catch(e){handleDomainError(res,e)}});

  // 5. Market for unused kitchen capacity.
  router.get('/innovations/capacity-market',async(_req,res)=>{const slots=await db.prepare("SELECT id,organization_id,starts_at,ends_at,capacity_units,price_fils,status,requirements_json FROM kitchen_capacity_slots WHERE status='OPEN' AND starts_at>? ORDER BY starts_at LIMIT 500").all(now());res.json({slots})});
  router.post('/innovations/capacity-market',async(req:AuthenticatedRequest,res)=>{try{const org=req.auth!.user.hostBusinessId;if(!org||!isHost(req,org))return jsonError(res,403,'إضافة السعة للمنشآت فقط.','FORBIDDEN');const starts=text(req.body?.startsAt,20,40),ends=text(req.body?.endsAt,20,40),cap=integer(req.body?.capacityUnits,1,100000),price=integer(req.body?.priceFils,0,100_000_000);if(!starts||!ends||new Date(ends)<=new Date(starts)||cap===undefined||price===undefined)return jsonError(res,400,'بيانات السعة غير صالحة.','INVALID_SLOT');const id=`slot_${randomUUID()}`,created=now();await db.prepare("INSERT INTO kitchen_capacity_slots(id,organization_id,starts_at,ends_at,capacity_units,price_fils,status,requirements_json,created_by_user_id,created_at,updated_at) VALUES(?,?,?,?,?,?,'OPEN',?,?,?,?)").run(id,org,starts,ends,cap,price,JSON.stringify(req.body?.requirements||{}),req.auth!.user.id,created,created);res.status(201).json({id,status:'OPEN',startsAt:starts,endsAt:ends,capacityUnits:cap,priceFils:price});}catch(e){handleDomainError(res,e)}});
  router.post('/innovations/capacity-market/:slotId/book',async(req:AuthenticatedRequest,res)=>{try{const creator=req.auth!.user.creatorId;if(!creator)return jsonError(res,403,'الحجز للمبدعين فقط.','CREATOR_REQUIRED');const id=`book_${randomUUID()}`,created=now(),hold=new Date(Date.now()+15*60000).toISOString();await withTransaction(db,async tx=>{const slot=await tx.prepare("SELECT * FROM kitchen_capacity_slots WHERE id=? AND status='OPEN'").get<Record<string,unknown>>(req.params.slotId);if(!slot)throw Object.assign(new Error('SLOT_UNAVAILABLE'),{status:409});const changed=await tx.prepare("UPDATE kitchen_capacity_slots SET status='HELD',updated_at=? WHERE id=? AND status='OPEN'").run(created,req.params.slotId);if(!changed.changes)throw Object.assign(new Error('SLOT_RACE_LOST'),{status:409});await tx.prepare("INSERT INTO kitchen_capacity_bookings(id,slot_id,creator_id,product_id,status,hold_expires_at,created_by_user_id,created_at,updated_at) VALUES(?,?,?,?,'HELD',?,?,?,?)").run(id,req.params.slotId,creator,text(req.body?.productId,3,120)||null,hold,req.auth!.user.id,created,created);});res.status(201).json({id,slotId:req.params.slotId,status:'HELD',holdExpiresAt:hold});}catch(e){handleDomainError(res,e)}});

  // 6. Progressive Secret Escrow.
  router.post('/innovations/secret-escrows',async(req:AuthenticatedRequest,res)=>{try{const col=await collaboration(db,text(req.body?.collaborationId,3,120)||'');if(!col||!isCreator(req,col.creator_id))return jsonError(res,403,'إنشاء الإسكرو للمبدع المالك.','FORBIDDEN');const recipe=await db.prepare('SELECT id FROM recipe_versions WHERE id=? AND product_id=?').get<{id:string}>(text(req.body?.recipeVersionId,3,120)||'',col.product_id);if(!recipe)return jsonError(res,400,'نسخة الوصفة غير صالحة.','INVALID_RECIPE');const days=integer(req.body?.expiresInDays,1,365)??30,id=`esc_${randomUUID()}`,created=now(),expires=new Date(Date.now()+days*86400000).toISOString();await db.prepare("INSERT INTO progressive_secret_escrows(id,collaboration_id,recipe_version_id,status,current_stage,expires_at,policy_json,created_by_user_id,created_at,updated_at) VALUES(?,?,?,'ACTIVE',0,?,?,?, ?,?)").run(id,col.id,recipe.id,expires,JSON.stringify(req.body?.policy||{}),req.auth!.user.id,created,created);res.status(201).json({id,status:'ACTIVE',currentStage:0,expiresAt:expires});}catch(e){handleDomainError(res,e)}});
  router.post('/innovations/secret-escrows/:id/advance',async(req:AuthenticatedRequest,res)=>{try{const esc=await db.prepare('SELECT e.*,c.creator_id,c.organization_id FROM progressive_secret_escrows e JOIN collaborations c ON c.id=e.collaboration_id WHERE e.id=?').get<Record<string,unknown>>(req.params.id);if(!esc||!isCreator(req,String(esc.creator_id)))return jsonError(res,403,'الإسكرو غير متاح.','FORBIDDEN');if(esc.status!=='ACTIVE'||new Date(String(esc.expires_at)).getTime()<=Date.now())return jsonError(res,409,'الإسكرو منتهي أو غير نشط.','ESCROW_INACTIVE');const stage=Number(esc.current_stage)+1;if(stage>3)return jsonError(res,409,'اكتمل الكشف التدريجي.','ESCROW_COMPLETE');const fragment=req.body?.disclosure;if(fragment===undefined)return jsonError(res,400,'محتوى مرحلة الكشف مطلوب.','DISCLOSURE_REQUIRED');const disclosureId=`dis_${randomUUID()}`,receipt=await putEncryptedJson('escrow-disclosures',disclosureId,fragment),disclosed=now(),expires=String(esc.expires_at),conditionHash=sha256(canonical(req.body?.conditionEvidence||{}));await withTransaction(db,async tx=>{await tx.prepare('INSERT INTO progressive_secret_disclosures(id,escrow_id,stage_number,disclosure_object_key,condition_sha256,disclosed_to_organization_id,disclosed_by_user_id,disclosed_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)').run(disclosureId,req.params.id,stage,receipt.objectKey,conditionHash,String(esc.organization_id),req.auth!.user.id,disclosed,expires);await tx.prepare("UPDATE progressive_secret_escrows SET current_stage=?,status=?,updated_at=? WHERE id=?").run(stage,stage===3?'COMPLETED':'ACTIVE',disclosed,req.params.id);});res.json({id:req.params.id,currentStage:stage,status:stage===3?'COMPLETED':'ACTIVE',disclosureId,conditionSha256:conditionHash});}catch(e){handleDomainError(res,e)}});
  router.get('/innovations/secret-escrows/:id/disclosures/:stage',async(req:AuthenticatedRequest,res)=>{try{await assertKillSwitchClear(db,'RECIPE_REVEALS');const esc=await db.prepare('SELECT e.*,c.organization_id FROM progressive_secret_escrows e JOIN collaborations c ON c.id=e.collaboration_id WHERE e.id=?').get<Record<string,unknown>>(req.params.id);if(!esc||!canReadRecipeDisclosure(req.auth!.user,String(esc.organization_id))||new Date(String(esc.expires_at)).getTime()<=Date.now()||esc.status==='REVOKED')return jsonError(res,403,'لا يوجد كشف صالح لهذا الطرف.','DISCLOSURE_DENIED');const stage=integer(req.params.stage,1,3)!;if(stage>Number(esc.current_stage))return jsonError(res,403,'هذه المرحلة لم تُكشف بعد.','STAGE_LOCKED');const disclosure=await db.prepare('SELECT * FROM progressive_secret_disclosures WHERE escrow_id=? AND stage_number=?').get<Record<string,unknown>>(req.params.id,stage);if(!disclosure)return jsonError(res,404,'مرحلة الكشف غير موجودة.','NOT_FOUND');const value=await getEncryptedJson(String(disclosure.disclosure_object_key),'escrow-disclosures',String(disclosure.id));res.json({stage,expiresAt:disclosure.expires_at,disclosure:value});}catch(e){handleDomainError(res,e)}});
  router.post('/innovations/secret-escrows/:id/revoke',async(req:AuthenticatedRequest,res)=>{try{const esc=await db.prepare('SELECT e.*,c.creator_id FROM progressive_secret_escrows e JOIN collaborations c ON c.id=e.collaboration_id WHERE e.id=?').get<Record<string,unknown>>(req.params.id);if(!esc||!isCreator(req,String(esc.creator_id)))return jsonError(res,403,'الإلغاء للمبدع المالك.','FORBIDDEN');await db.prepare("UPDATE progressive_secret_escrows SET status='REVOKED',revoked_at=?,updated_at=? WHERE id=?").run(now(),now(),req.params.id);res.json({id:req.params.id,status:'REVOKED'});}catch(e){handleDomainError(res,e)}});

  // 7. Value Attribution Ledger: invariant requires exact sum to paid order total.
  router.post('/innovations/value-attribution/:orderId',async(req:AuthenticatedRequest,res)=>{try{const order=await db.prepare('SELECT o.*,l.organization_id,c.creator_id FROM orders o JOIN launches l ON l.id=o.launch_id JOIN collaborations c ON c.id=l.collaboration_id WHERE o.id=?').get<Record<string,unknown>>(req.params.orderId);if(!order||(!isCreator(req,String(order.creator_id))&&!isHost(req,String(order.organization_id))&&!isAdmin(req)))return jsonError(res,403,'الطلب غير متاح.','FORBIDDEN');const components=req.body?.components as Record<string,unknown>;const categories=['RECIPE','OPERATIONS','MARKETING','ACQUISITION','PLATFORM'];if(!components||categories.some(k=>integer(components[k],-100_000_000,100_000_000)===undefined))return jsonError(res,400,'مكونات الإسناد غير صالحة.','INVALID_ATTRIBUTION');const sum=categories.reduce((s,k)=>s+Number(components[k]),0);if(sum!==Number(order.total_fils))return res.status(409).json({error:'مجموع الإسناد يجب أن يساوي إجمالي الطلب بالضبط.',code:'ATTRIBUTION_IMBALANCE',expectedFils:Number(order.total_fils),actualFils:sum});await withTransaction(db,async tx=>{for(const k of categories){await tx.prepare(`INSERT INTO value_attribution_entries(id,order_id,category,amount_fils,method,evidence_json,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(order_id,category) DO UPDATE SET amount_fils=excluded.amount_fils,method=excluded.method,evidence_json=excluded.evidence_json`).run(`att_${randomUUID()}`,req.params.orderId,k,Number(components[k]),text(req.body?.method,2,80)||'CONTRACTUAL',JSON.stringify(req.body?.evidence?.[k]||{}),now());}});res.json({orderId:req.params.orderId,totalFils:sum,components});}catch(e){handleDomainError(res,e)}});

  // 8. Deal Rescue Room.
  router.post('/innovations/deal-rescue/:collaborationId',async(req:AuthenticatedRequest,res)=>{try{const col=await ensureCollabParty(db,req,req.params.collaborationId);if(!col)return jsonError(res,403,'التعاون غير متاح.','FORBIDDEN');const blockers:Record<string,{owner:'CREATOR'|'HOST'|'BOTH';steps:string[]}>= {TASTING:['CREATOR','HOST'] as never,OFFER:['CREATOR','HOST'] as never} as never;let code='UNKNOWN_BLOCKER',owner:string|undefined,steps=['راجع آخر حدث تدقيق وحدد القرار المفقود.'];if(['TASTING_REQUESTED','TASTING_SCHEDULED'].includes(col.stage)){code='TASTING_PENDING';owner='HOST';steps=['تأكيد الموعد','تسجيل نتيجة التذوق'];}else if(['OFFER_SENT','COUNTERED'].includes(col.stage)){code='COMMERCIAL_DECISION_PENDING';owner='BOTH';steps=['فتح آخر عرض','قبول أو إرسال عرض مقابل'];}else if(col.stage==='CONTRACTING'){code='SIGNATURE_PENDING';owner='BOTH';steps=['إكمال PACI','توقيع نسخة العقد الحالية'];}else if(['SIGNED','PRE_LAUNCH'].includes(col.stage)){code='LAUNCH_GATE_PENDING';owner='HOST';steps=['إكمال بنود Launch Gate','تشغيل Shadow Launch','تفعيل الإطلاق'];}const ownerUser=owner==='HOST'?await db.prepare("SELECT id FROM users WHERE host_business_id=? AND role='HOST_OWNER' AND status='ACTIVE' LIMIT 1").get<{id:string}>(col.organization_id):owner==='CREATOR'?await db.prepare('SELECT user_id AS id FROM creator_profiles WHERE id=?').get<{id:string}>(col.creator_id):undefined;const id=`rescue_${randomUUID()}`,created=now(),deadline=text(req.body?.deadlineAt,20,40)||new Date(Date.now()+48*3600000).toISOString(),diagnosis={stage:col.stage,blockerCode:code,decisionOwner:owner};await db.prepare("INSERT INTO deal_rescue_rooms(id,collaboration_id,blocker_code,diagnosis_json,decision_owner_user_id,deadline_at,shortest_path_json,status,created_by_user_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'OPEN',?,?,?)").run(id,col.id,code,JSON.stringify(diagnosis),ownerUser?.id||null,deadline,JSON.stringify(steps),req.auth!.user.id,created,created);res.status(201).json({id,diagnosis,deadlineAt:deadline,shortestPath:steps});}catch(e){handleDomainError(res,e)}});

  // 9. Zero-Form onboarding backed by Google Document AI when configured.
  router.post('/innovations/zero-form/extract',async(req:AuthenticatedRequest,res)=>{try{const content=text(req.body?.contentBase64,16,2_100_000),mime=text(req.body?.mimeType,3,100);if(!content||!mime||!['application/pdf','image/png','image/jpeg'].includes(mime))return jsonError(res,400,'المستند غير صالح أو أكبر من الحد.','INVALID_DOCUMENT');let bytes:Buffer;try{bytes=Buffer.from(content,'base64')}catch{return jsonError(res,400,'ترميز المستند غير صالح.','INVALID_BASE64')}if(bytes.length<32||bytes.length>1_500_000)return jsonError(res,413,'حجم المستند خارج الحد المسموح.','DOCUMENT_TOO_LARGE');const id=`onb_${randomUUID()}`,sourceReceipt=await putEncryptedJson('onboarding-source',id,{mimeType:mime,contentBase64:content}),extracted=await documentAiExtract(content,mime);const exceptions=Object.entries(extracted.confidence).filter(([,c])=>c<0.85).map(([field,confidence])=>({field,confidence}));const created=now(),status=exceptions.length?'NEEDS_REVIEW':'EXTRACTED';await db.prepare('INSERT INTO onboarding_extractions(id,user_id,source_object_key,source_sha256,fields_json,confidence_json,exceptions_json,extractor_provider,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,req.auth!.user.id,sourceReceipt.objectKey,sourceReceipt.plaintextSha256,JSON.stringify(extracted.fields),JSON.stringify(extracted.confidence),JSON.stringify(exceptions),'GOOGLE_DOCUMENT_AI',status,created,created);await audit(db,req,'ZERO_FORM_EXTRACTED','ONBOARDING_EXTRACTION',id,undefined,{status,exceptionsCount:exceptions.length,sourceSha256:sourceReceipt.plaintextSha256});res.status(201).json({id,status,fields:extracted.fields,confidence:extracted.confidence,exceptions});}catch(e){handleDomainError(res,e)}});

  // 10. Customer Memory Capsule: explicit consent, encryption, expiry, and physical deletion on revoke.
  router.put('/innovations/memory-capsule',async(req:AuthenticatedRequest,res)=>{try{if(req.body?.consent!==true)return jsonError(res,400,'يلزم قبول صريح قبل حفظ الذاكرة.','CONSENT_REQUIRED');const purposes=Array.isArray(req.body?.purposes)?req.body.purposes.map((x:unknown)=>text(x,2,80)).filter(Boolean).slice(0,10):[];if(!purposes.length)return jsonError(res,400,'حدد غرضًا واحدًا على الأقل.','PURPOSE_REQUIRED');const payload=req.body?.preferences;if(!payload||typeof payload!=='object')return jsonError(res,400,'التفضيلات غير صالحة.','INVALID_PREFERENCES');const version=text(req.body?.consentVersion,1,40)||'1.0',existing=await db.prepare('SELECT id,object_storage_key FROM customer_memory_capsules WHERE user_id=?').get<{id:string;object_storage_key:string}>(req.auth!.user.id),id=existing?.id||`mem_${randomUUID()}`,receipt=await putEncryptedJson('customer-memory',id,payload),changed=now(),expires=text(req.body?.expiresAt,20,40)||null;await withTransaction(db,async tx=>{await tx.prepare(`INSERT INTO customer_memory_capsules(id,user_id,object_storage_key,payload_sha256,consent_version,purposes_json,status,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,'ACTIVE',?,?,?) ON CONFLICT(user_id) DO UPDATE SET object_storage_key=excluded.object_storage_key,payload_sha256=excluded.payload_sha256,consent_version=excluded.consent_version,purposes_json=excluded.purposes_json,status='ACTIVE',expires_at=excluded.expires_at,updated_at=excluded.updated_at`).run(id,req.auth!.user.id,receipt.objectKey,receipt.plaintextSha256,version,JSON.stringify(purposes),expires,changed,changed);await tx.prepare("INSERT INTO consent_events(id,user_id,consent_type,version,action,purposes_json,request_id,created_at) VALUES(?,?, 'CUSTOMER_MEMORY',?,'GRANTED',?,?,?)").run(`con_${randomUUID()}`,req.auth!.user.id,version,JSON.stringify(purposes),requestId(req),changed);});if(existing?.object_storage_key&&existing.object_storage_key!==receipt.objectKey)await deleteEncryptedObject(existing.object_storage_key);res.json({id,status:'ACTIVE',purposes,consentVersion:version,expiresAt:expires});}catch(e){handleDomainError(res,e)}});
  router.get('/innovations/memory-capsule',async(req:AuthenticatedRequest,res)=>{try{const row=await db.prepare("SELECT * FROM customer_memory_capsules WHERE user_id=? AND status='ACTIVE'").get<Record<string,unknown>>(req.auth!.user.id);if(!row)return res.json({status:'EMPTY'});if(row.expires_at&&new Date(String(row.expires_at)).getTime()<=Date.now())return res.json({status:'EXPIRED'});const preferences=await getEncryptedJson(String(row.object_storage_key),'customer-memory',String(row.id));res.json({id:row.id,status:row.status,purposes:JSON.parse(String(row.purposes_json)),consentVersion:row.consent_version,expiresAt:row.expires_at,preferences});}catch(e){handleDomainError(res,e)}});
  router.delete('/innovations/memory-capsule',async(req:AuthenticatedRequest,res)=>{try{const row=await db.prepare('SELECT * FROM customer_memory_capsules WHERE user_id=?').get<Record<string,unknown>>(req.auth!.user.id);if(!row)return res.status(204).end();await deleteEncryptedObject(String(row.object_storage_key));const changed=now();await withTransaction(db,async tx=>{await tx.prepare("UPDATE customer_memory_capsules SET status='REVOKED',object_storage_key='',payload_sha256='',updated_at=? WHERE user_id=?").run(changed,req.auth!.user.id);await tx.prepare("INSERT INTO consent_events(id,user_id,consent_type,version,action,purposes_json,request_id,created_at) VALUES(?,?,'CUSTOMER_MEMORY',?,'REVOKED',?,?,?)").run(`con_${randomUUID()}`,req.auth!.user.id,String(row.consent_version),String(row.purposes_json),requestId(req),changed);});res.status(204).end();}catch(e){handleDomainError(res,e)}});

  return router;
}

function handleDomainError(res: Response, error: unknown) {
  const candidate=error as {status?:number;message?:string;code?:string};
  const status=Number(candidate?.status) || (String(candidate?.message).includes('UNIQUE') ? 409 : 400);
  const code=candidate?.code || candidate?.message || 'DOMAIN_OPERATION_FAILED';
  const safe:Record<string,string>={IDEMPOTENCY_KEY_REQUIRED:'Idempotency-Key مطلوب للعملية.',IDEMPOTENCY_CONFLICT:'المفتاح أُعيد استخدامه بطلب مختلف.',NO_ELIGIBLE_ACCRUALS:'لا توجد مستحقات مؤهلة للتسوية.',SETTLEMENT_AMOUNT_MISMATCH:'مجموع المستحقات المقفلة لا يطابق قيمة الدفعة؛ أُلغيت التسوية حمايةً من الدفع الخاطئ.',SLOT_UNAVAILABLE:'السعة لم تعد متاحة.',SLOT_RACE_LOST:'حُجزت السعة بطلب متزامن آخر.',DOCUMENT_AI_NOT_CONFIGURED:'استخراج المستندات الحقيقي غير مهيأ في هذه البيئة.',KILL_SWITCH_ENGAGED_SETTLEMENTS:'التسويات مجمّدة مؤقتًا بأمر احتواء أمني.',KILL_SWITCH_ENGAGED_RECIPE_REVEALS:'كشف الأسرار مجمّد مؤقتًا بأمر احتواء أمني.',CONTRACT_NOT_SIGNABLE:'العقد غير قابل للتوقيع في حالته الحالية.'};
  jsonError(res,status,safe[code]||'تعذّر تنفيذ العملية بأمان.',code);
}
