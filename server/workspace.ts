import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { AuthConfig, AuthenticatedRequest, requireAuth, requireCsrf } from './auth';
import { MajalDatabase } from './database';

/*
 * Server-owned workspace records: lab batches, deal-room entries and published challenges.
 * They used to live only in the browser store (lost on reload, invisible to the other party).
 * One table, three kinds, scoped by collaboration (lab, deal room) or organisation (challenges).
 */

export const WORKSPACE_KINDS = ['LAB_BATCH', 'DEAL_DECISION', 'CHALLENGE'] as const;
type Kind = typeof WORKSPACE_KINDS[number];

const now = () => new Date().toISOString();
const text = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : undefined;
const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
const list = (v: unknown, maxItems: number, maxLen: number) => Array.isArray(v) ? v.map(x => text(x, 1, maxLen)).filter((x): x is string => !!x).slice(0, maxItems) : [];
const isAdmin = (req: AuthenticatedRequest) => req.auth?.user.role === 'ADMIN' || req.auth?.user.role === 'SUPER_ADMIN';
const HOST_LAB = ['HOST_OWNER', 'HOST_OPERATIONS', 'HOST_CHEF'];
const HOST_DEAL = ['HOST_OWNER', 'HOST_OPERATIONS', 'HOST_FINANCE', 'HOST_CHEF'];
const HOST_CHALLENGE = ['HOST_OWNER', 'HOST_OPERATIONS'];
const fail = (res: import('express').Response, status: number, error: string, code: string) => res.status(status).json({ error, code });

type Collab = { id: string; creator_id: string; organization_id: string };
async function collab(db: MajalDatabase, id: unknown) {
  const key = text(id, 3, 120);
  return key ? db.prepare('SELECT id, creator_id, organization_id FROM collaborations WHERE id = ? LIMIT 1').get<Collab>(key) : undefined;
}
const hostSide = (req: AuthenticatedRequest, orgId: string, roles: string[]) => req.auth!.user.hostBusinessId === orgId && roles.includes(req.auth!.user.role);

async function insert(db: MajalDatabase, kind: Kind, req: AuthenticatedRequest, scope: { collaborationId?: string; organizationId?: string }, payload: Record<string, unknown>) {
  const id = `${kind === 'LAB_BATCH' ? 'btch' : kind === 'DEAL_DECISION' ? 'dec' : 'ch'}_${randomUUID()}`;
  const createdAt = now();
  await db.prepare('INSERT INTO workspace_records(id, kind, collaboration_id, organization_id, created_by_user_id, payload_json, created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, kind, scope.collaborationId ?? null, scope.organizationId ?? null, req.auth!.user.id, JSON.stringify(payload), createdAt);
  await db.prepare(`INSERT INTO domain_audit_events(actor_user_id, actor_role, organization_id, action, entity_type, entity_id, request_id, session_hash, created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(req.auth!.user.id, req.auth!.user.role, scope.organizationId ?? req.auth!.user.hostBusinessId ?? null,
      kind === 'LAB_BATCH' ? 'LAB_BATCH_RECORDED' : kind === 'DEAL_DECISION' ? 'DEAL_DECISION_ADDED' : 'CHALLENGE_PUBLISHED', kind, id, String(req.header('x-request-id') || randomUUID()), 'n/a', createdAt).catch(() => undefined);
  return { id, createdAt };
}

export function createWorkspaceRouter(db: MajalDatabase, authConfig: AuthConfig) {
  const router = Router();
  router.use(requireAuth(db, authConfig));
  router.use(requireCsrf(authConfig));

  /** Everything the caller may see: their organisation's, their collaborations', all of it for admins; OPEN challenges are public to signed-in users. */
  router.get('/records', async (req: AuthenticatedRequest, res) => {
    const user = req.auth!.user;
    const rows = await db.prepare(`
      SELECT r.id, r.kind, r.collaboration_id, r.organization_id, r.created_by_user_id, r.payload_json, r.created_at
      FROM workspace_records r
      LEFT JOIN collaborations c ON c.id = r.collaboration_id
      WHERE ? = 1
         OR (r.kind = 'CHALLENGE')
         OR (c.organization_id IS NOT NULL AND c.organization_id = ?)
         OR (c.creator_id IS NOT NULL AND c.creator_id = ?)
      ORDER BY r.created_at DESC LIMIT 1000`).all<{ id: string; kind: Kind; collaboration_id: string | null; organization_id: string | null; created_by_user_id: string; payload_json: string; created_at: string }>(
      isAdmin(req) ? 1 : 0, user.hostBusinessId ?? '', user.creatorId ?? '');
    const out = { labBatches: [] as unknown[], dealDecisions: [] as unknown[], challenges: [] as unknown[] };
    for (const r of rows) {
      let p: Record<string, unknown> = {};
      try { p = JSON.parse(r.payload_json); } catch { continue; }
      if (r.kind === 'LAB_BATCH') out.labBatches.push({ ...p, id: r.id, collaborationId: r.collaboration_id, createdAt: r.created_at });
      else if (r.kind === 'DEAL_DECISION') out.dealDecisions.push({ ...p, id: r.id, collaborationId: r.collaboration_id, authorUserId: r.created_by_user_id, createdAt: r.created_at });
      else out.challenges.push({ ...p, id: r.id, hostBusinessId: r.organization_id, status: 'OPEN', createdAt: r.created_at });
    }
    res.json(out);
  });

  router.post('/lab-batches', async (req: AuthenticatedRequest, res) => {
    const col = await collab(db, req.body?.collaborationId);
    if (!col) return fail(res, 404, 'التعاون غير موجود.', 'NOT_FOUND');
    if (!isAdmin(req) && !hostSide(req, col.organization_id, HOST_LAB)) return fail(res, 403, 'لا تملك صلاحية تسجيل دفعة مختبر لهذا التعاون.', 'FORBIDDEN');
    const b = req.body ?? {};
    const yieldQuantity = num(b.yieldQuantity, 1, 1_000_000), cost = num(b.measuredCostKwd, 0, 1_000_000), prep = num(b.prepTimeMinutes, 1, 100_000), waste = num(b.wastePercentage, 0, 100);
    const recipeVersion = text(b.recipeVersion, 1, 40);
    const decision = ['APPROVE_NEXT', 'REJECT', 'PRODUCTION_CANDIDATE'].includes(b.decision) ? b.decision : undefined;
    if (yieldQuantity === undefined || cost === undefined || prep === undefined || waste === undefined || !recipeVersion || !decision) return fail(res, 400, 'قيم الدفعة التجريبية غير صالحة.', 'INVALID_BATCH');
    const payload = { recipeVersion, batchDate: now(), yieldQuantity, measuredCostKwd: cost, prepTimeMinutes: prep, wastePercentage: waste, tastingResult: text(b.tastingResult, 1, 2000) ?? 'لا توجد ملاحظة تذوق إضافية.', photos: [], proposedChanges: text(b.proposedChanges, 1, 2000) ?? 'لا توجد تغييرات مقترحة.', decision };
    const { id, createdAt } = await insert(db, 'LAB_BATCH', req, { collaborationId: col.id, organizationId: col.organization_id }, payload);
    res.status(201).json({ ...payload, id, collaborationId: col.id, createdAt });
  });

  router.post('/deal-decisions', async (req: AuthenticatedRequest, res) => {
    const col = await collab(db, req.body?.collaborationId);
    if (!col) return fail(res, 404, 'التعاون غير موجود.', 'NOT_FOUND');
    const user = req.auth!.user;
    if (!isAdmin(req) && user.creatorId !== col.creator_id && !hostSide(req, col.organization_id, HOST_DEAL)) return fail(res, 403, 'لا تملك صلاحية الكتابة في غرفة هذه الصفقة.', 'FORBIDDEN');
    const clean = text(req.body?.text, 3, 1000);
    if (!clean) return fail(res, 400, 'نص القرار يجب أن يكون بين 3 و1000 حرف.', 'INVALID_TEXT');
    const category = ['DECISION', 'NOTE', 'RISK', 'MILESTONE'].includes(req.body?.category) ? req.body.category : 'DECISION';
    const payload = { authorName: user.name, authorRole: user.role, text: clean, category };
    const { id, createdAt } = await insert(db, 'DEAL_DECISION', req, { collaborationId: col.id, organizationId: col.organization_id }, payload);
    res.status(201).json({ ...payload, id, collaborationId: col.id, authorUserId: user.id, createdAt });
  });

  router.post('/challenges', async (req: AuthenticatedRequest, res) => {
    const org = req.auth!.user.hostBusinessId;
    if (!org || !HOST_CHALLENGE.includes(req.auth!.user.role)) return fail(res, 403, 'لا تملك صلاحية نشر تحدٍ لهذه المنشأة.', 'FORBIDDEN');
    const b = req.body ?? {};
    const title = text(b.title, 4, 120), brief = text(b.brief, 10, 2000), category = text(b.category, 1, 60);
    const target = num(b.targetPriceKwd, 0.001, 10_000), ceiling = num(b.costCeilingKwd, 0, 10_000), volume = num(b.estimatedVolumeUnits, 0, 100_000_000);
    const deadline = typeof b.deadline === 'string' && Date.parse(b.deadline) > Date.now() ? new Date(Date.parse(b.deadline)).toISOString() : undefined;
    if (!title || !brief || !category || target === undefined || ceiling === undefined || volume === undefined || ceiling >= target || !deadline) return fail(res, 400, 'بيانات التحدي غير صالحة: تحقق من العنوان والموجز والسعر وسقف التكلفة والموعد.', 'INVALID_CHALLENGE');
    const payload = { title, brief, category, targetPriceKwd: target, costCeilingKwd: ceiling, estimatedVolumeUnits: volume, deadline, equipmentAvailable: list(b.equipmentAvailable, 30, 80), dietaryConstraints: list(b.dietaryConstraints, 30, 80), exclusivityPreference: b.exclusivityPreference === true };
    const { id, createdAt } = await insert(db, 'CHALLENGE', req, { organizationId: org }, payload);
    res.status(201).json({ ...payload, id, hostBusinessId: org, status: 'OPEN', createdAt });
  });

  return router;
}
