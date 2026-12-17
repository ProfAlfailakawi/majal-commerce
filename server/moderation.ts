import { createHash, randomUUID } from 'node:crypto';
import { Response, Router } from 'express';
import { AuthConfig, AuthRole, AuthenticatedRequest, requireAuth, requireCsrf, requireRoles } from './auth';
import { MajalDatabase, withTransaction } from './database';
import { enforceIdentityEligibility } from './identity-store';
import { syncRoleClaim } from './firebase-mirror';
import { ASSIGNABLE_ROLES } from '../src/lib/assignableRoles';
import { SURFACE, creatorUserId, notify } from './notify';
import { dropWidgetKeys } from './widget-keys';

/*
 * إجراءات الإشراف الإدارية.
 *
 * كانت هذه الإجراءات تُنفَّذ في حالة المتصفح فقط: الأدمن يرى نجاحًا، والحساب المعلَّق يبقى
 * نشطًا فعلًا على الخادم والمنتج الموقوف يستمر بالبيع. النسخة الخادمية تجعل الأثر حقيقيًا،
 * وتضيف ما لا يستطيعه العميل أصلًا: إبطال جلسات الحساب المعلَّق فورًا.
 */

const now = () => new Date().toISOString();
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const jsonError = (res: Response, status: number, message: string, code: string) =>
  res.status(status).json({ error: message, code });
const text = (value: unknown, min: number, max: number) =>
  typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim() : undefined;

const USER_LIST_MAX = 50;
const AUDIT_PAGE_DEFAULT = 100;
const AUDIT_PAGE_MAX = 200;
const ASSIGNABLE_STATUSES = ['ACTIVE', 'SUSPENDED', 'INVITED'] as const;

type UserRow = { id: string; name: string; email: string; role: string; status: string };
type ProductRow = { id: string; creator_id: string; public_name: string; status: string; approval_status?: string };

async function recordModeration(
  db: MajalDatabase, req: AuthenticatedRequest,
  targetType: 'USER' | 'PRODUCT', targetId: string, action: string,
  previousValue: string, newValue: string, reason: string
) {
  const auth = req.auth!;
  const createdAt = now();
  await db.prepare(
    `INSERT INTO moderation_actions(id, actor_user_id, actor_role, target_type, target_id, action, previous_value, new_value, reason, created_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(`mod_${randomUUID()}`, auth.user.id, auth.user.role, targetType, targetId, action, previousValue, newValue, reason, createdAt);

  await db.prepare(
    `INSERT INTO domain_audit_events(actor_user_id, actor_role, organization_id, action, entity_type, entity_id, before_sha256, after_sha256, request_id, session_hash, created_at)
     VALUES(?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(auth.user.id, auth.user.role, action, targetType, targetId,
    sha256(previousValue), sha256(newValue),
    text(req.header('x-request-id'), 8, 128) || randomUUID(), sha256(auth.tokenHash), createdAt);
}

export function createModerationRouter(db: MajalDatabase, authConfig: AuthConfig) {
  const router = Router();
  router.use(requireAuth(db, authConfig));
  router.use(requireCsrf(authConfig));

  /*
   * تغيير الدور محصور بالسوبر أدمن: الدور هو حدّ الصلاحية نفسه، فمن يملك تعديله يملك
   * ترقية نفسه. ولهذا أيضًا لا يستطيع أحد تعديل دوره هو، ولا لمس حساب سوبر أدمن آخر.
   */
  router.post('/users/:id/role', requireRoles('SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const userId = text(req.params.id, 3, 120);
    const role = text(req.body?.role, 3, 40) as AuthRole | undefined;
    const reason = text(req.body?.reason, 3, 500);
    if (!userId) return jsonError(res, 400, 'معرّف المستخدم غير صالح.', 'INVALID_USER');
    if (!role || !(ASSIGNABLE_ROLES as readonly string[]).includes(role)) return jsonError(res, 400, 'الدور المطلوب غير صالح.', 'INVALID_ROLE');
    if (!reason) return jsonError(res, 400, 'سبب تغيير الدور مطلوب للتدقيق.', 'REASON_REQUIRED');
    if (userId === req.auth!.user.id) return jsonError(res, 409, 'لا يمكن تغيير دورك الخاص.', 'SELF_ROLE_CHANGE');

    const target = await db.prepare('SELECT id, name, email, role, status FROM users WHERE id = ? LIMIT 1').get<UserRow>(userId);
    if (!target) return jsonError(res, 404, 'المستخدم غير موجود.', 'USER_NOT_FOUND');
    // خفض سوبر أدمن آخر يمرّ عبر bootstrap المُدار، لا عبر واجهة تشغيلية.
    if (target.role === 'SUPER_ADMIN') return jsonError(res, 409, 'حسابات السوبر أدمن تُدار عبر bootstrap فقط.', 'SUPER_ADMIN_IMMUTABLE');
    if (target.role === role) return res.json({ user: { id: target.id, role: target.role, status: target.status }, changed: false });

    /*
     * تغيير الدور يبطل جلسات الحساب: الجلسة القائمة تحمل الدور القديم، فبقاؤها يعني أن
     * الخفض لا يسري حتى تنتهي صلاحيتها من تلقاء نفسها.
     */
    await withTransaction(db, async tx => {
      await tx.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(role, now(), userId);
      await enforceIdentityEligibility(tx, userId); // «حسابٌ واحد»: a role off the allowlist drops every link
      await tx.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      await dropWidgetKeys(tx, userId);
    });
    await recordModeration(db, req, 'USER', userId, 'ROLE_CHANGED', target.role, role, reason);
    void syncRoleClaim(userId, role, target.status);
    res.json({ user: { id: target.id, role, status: target.status }, changed: true, sessionsRevoked: true });
  });

  /** تعليق/تفعيل حساب. التعليق يطرد الحساب من جلساته فورًا. */
  router.post('/users/:id/status', requireRoles('ADMIN', 'SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const userId = text(req.params.id, 3, 120);
    const status = text(req.body?.status, 3, 20);
    const reason = text(req.body?.reason, 3, 500);
    if (!userId) return jsonError(res, 400, 'معرّف المستخدم غير صالح.', 'INVALID_USER');
    if (!status || !ASSIGNABLE_STATUSES.includes(status as typeof ASSIGNABLE_STATUSES[number])) {
      return jsonError(res, 400, 'حالة الحساب المطلوبة غير صالحة.', 'INVALID_STATUS');
    }
    if (!reason) return jsonError(res, 400, 'سبب تغيير حالة الحساب مطلوب للتدقيق.', 'REASON_REQUIRED');
    if (userId === req.auth!.user.id) return jsonError(res, 409, 'لا يمكن تغيير حالة حسابك الخاص.', 'SELF_STATUS_CHANGE');

    const target = await db.prepare('SELECT id, name, email, role, status FROM users WHERE id = ? LIMIT 1').get<UserRow>(userId);
    if (!target) return jsonError(res, 404, 'المستخدم غير موجود.', 'USER_NOT_FOUND');
    if (target.role === 'SUPER_ADMIN') return jsonError(res, 409, 'لا يمكن تعليق حساب سوبر أدمن من هذه الواجهة.', 'SUPER_ADMIN_IMMUTABLE');
    if (target.status === status) return res.json({ user: { id: target.id, role: target.role, status: target.status }, changed: false });

    await withTransaction(db, async tx => {
      await tx.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), userId);
      await enforceIdentityEligibility(tx, userId);
      if (status !== 'ACTIVE') {
        await tx.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
        await dropWidgetKeys(tx, userId);
      }
    });
    await recordModeration(db, req, 'USER', userId, 'USER_STATUS_CHANGED', target.status, status, reason);
    void syncRoleClaim(userId, target.role, status);
    res.json({ user: { id: target.id, role: target.role, status }, changed: true, sessionsRevoked: status !== 'ACTIVE' });
  });

  /*
   * إيقاف منتج. الأثر الحقيقي هو إيقاف إطلاقاته الحيّة — بدون ذلك يبقى المنتج معروضًا
   * وقابلًا للطلب مهما بدت حالته في لوحة الأدمن.
   */
  router.post('/products/:id/pause', requireRoles('ADMIN', 'SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const productId = text(req.params.id, 3, 120);
    const reason = text(req.body?.reason, 3, 500);
    if (!productId) return jsonError(res, 400, 'معرّف المنتج غير صالح.', 'INVALID_PRODUCT');
    if (!reason) return jsonError(res, 400, 'سبب إيقاف المنتج مطلوب للتدقيق.', 'REASON_REQUIRED');

    const product = await db.prepare('SELECT id, creator_id, public_name, status FROM products WHERE id = ? LIMIT 1').get<ProductRow>(productId);
    if (!product) return jsonError(res, 404, 'المنتج غير موجود.', 'PRODUCT_NOT_FOUND');

    let pausedLaunches = 0;
    await withTransaction(db, async tx => {
      await tx.prepare('UPDATE products SET status = ?, updated_at = ? WHERE id = ?').run('PAUSED', now(), productId);
      const result = await tx.prepare(
        "UPDATE launches SET status = 'PAUSED', updated_at = ? WHERE product_id = ? AND status IN ('LIVE','PERMANENT')"
      ).run(now(), productId);
      pausedLaunches = Number(result.changes ?? 0);
    });
    await recordModeration(db, req, 'PRODUCT', productId, 'PRODUCT_PAUSED', product.status, 'PAUSED', reason);
    res.json({ product: { id: product.id, status: 'PAUSED' }, pausedLaunches });
  });

  /*
   * اعتماد المنتجات. المنتج الجديد لا يظهر للمنشآت حتى يعتمده أدمن: الحالة PENDING عند التسجيل،
   * والاعتماد يرفعه للمطابقة (إن كان المبدع متاحًا للمطابقة)، والرفض يُبقيه مسودة مع السبب ليعدّل
   * المبدع ويعيد الإرسال. القرار يُسجَّل في سجل الإشراف والتدقيق ويصل المبدع كإشعار.
   */
  router.post('/products/:id/approve', requireRoles('ADMIN', 'SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const productId = text(req.params.id, 3, 120);
    const note = req.body?.reason === undefined || req.body?.reason === null || req.body?.reason === '' ? '' : text(req.body.reason, 3, 500);
    if (!productId) return jsonError(res, 400, 'معرّف المنتج غير صالح.', 'INVALID_PRODUCT');
    if (note === undefined) return jsonError(res, 400, 'الملاحظة يجب أن تكون بين 3 و500 حرف.', 'INVALID_REASON');
    const product = await db.prepare('SELECT id, creator_id, public_name, status, approval_status FROM products WHERE id = ? LIMIT 1').get<ProductRow>(productId);
    if (!product) return jsonError(res, 404, 'المنتج غير موجود.', 'PRODUCT_NOT_FOUND');
    if (product.approval_status === 'APPROVED') return jsonError(res, 409, 'المنتج معتمد مسبقًا.', 'ALREADY_APPROVED');
    const creator = await db.prepare('SELECT matching_enabled FROM creator_profiles WHERE id = ?').get<{ matching_enabled: number | string }>(product.creator_id);
    const nextStatus = Number(creator?.matching_enabled) === 1 ? 'AVAILABLE_FOR_MATCHING' : 'DRAFT';
    const at = now();
    const result = await db.prepare(
      "UPDATE products SET approval_status = 'APPROVED', approval_reason = ?, approval_reviewed_by = ?, approval_reviewed_at = ?, status = ?, updated_at = ? WHERE id = ? AND approval_status IN ('PENDING','REJECTED')"
    ).run(note || null, req.auth!.user.id, at, nextStatus, at, productId);
    if (!result.changes) return jsonError(res, 409, 'المنتج معتمد مسبقًا.', 'ALREADY_APPROVED');
    await recordModeration(db, req, 'PRODUCT', productId, 'PRODUCT_APPROVED', `${product.approval_status}/${product.status}`, `APPROVED/${nextStatus}`, note || 'اعتماد المنتج.');
    await notify(db, [await creatorUserId(db, product.creator_id)], {
      category: 'PRODUCT_REVIEW', priority: 'NOW', title: 'اعتُمد منتجك',
      body: nextStatus === 'AVAILABLE_FOR_MATCHING' ? `«${product.public_name}» صار ظاهرًا للمنشآت المرخّصة.${note ? ` ملاحظة الإدارة: ${note}` : ''}` : `«${product.public_name}» معتمد، وهو غير ظاهر للمنشآت لأن المطابقة متوقفة في ملفك.`,
      actionLabel: 'افتح منتجاتي', actionSurface: SURFACE.creator, entityType: 'PRODUCT', entityId: productId, dedupeKey: `product-approved:${productId}:${at}`
    });
    res.json({ product: { id: productId, status: nextStatus, approvalStatus: 'APPROVED' } });
  });

  router.post('/products/:id/reject', requireRoles('ADMIN', 'SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const productId = text(req.params.id, 3, 120);
    const note = req.body?.reason === undefined || req.body?.reason === null || req.body?.reason === '' ? '' : text(req.body.reason, 3, 500);
    if (!productId) return jsonError(res, 400, 'معرّف المنتج غير صالح.', 'INVALID_PRODUCT');
    if (note === undefined) return jsonError(res, 400, 'السبب يجب أن يكون بين 3 و500 حرف.', 'INVALID_REASON');
    const product = await db.prepare('SELECT id, creator_id, public_name, status, approval_status FROM products WHERE id = ? LIMIT 1').get<ProductRow>(productId);
    if (!product) return jsonError(res, 404, 'المنتج غير موجود.', 'PRODUCT_NOT_FOUND');
    if (product.approval_status !== 'PENDING') return jsonError(res, 409, 'يمكن رفض المنتجات قيد المراجعة فقط. للمنتج المعتمد استخدم الإيقاف الاحترازي.', 'NOT_PENDING');
    const at = now();
    const result = await db.prepare(
      "UPDATE products SET approval_status = 'REJECTED', approval_reason = ?, approval_reviewed_by = ?, approval_reviewed_at = ?, status = 'DRAFT', updated_at = ? WHERE id = ? AND approval_status = 'PENDING'"
    ).run(note || null, req.auth!.user.id, at, at, productId);
    if (!result.changes) return jsonError(res, 409, 'تغيّرت حالة المنتج. حدّث الصفحة.', 'NOT_PENDING');
    await recordModeration(db, req, 'PRODUCT', productId, 'PRODUCT_REJECTED', `${product.approval_status}/${product.status}`, 'REJECTED/DRAFT', note || 'رفض المنتج.');
    await notify(db, [await creatorUserId(db, product.creator_id)], {
      category: 'PRODUCT_REVIEW', priority: 'NOW', title: 'لم يُعتمد منتجك بعد',
      body: `«${product.public_name}»${note ? `: ${note}` : '.'} عدّل المنتج وأعد إرساله للمراجعة.`,
      actionLabel: 'عدّل وأعد الإرسال', actionSurface: SURFACE.creator, entityType: 'PRODUCT', entityId: productId, dedupeKey: `product-rejected:${productId}:${at}`
    });
    res.json({ product: { id: productId, status: 'DRAFT', approvalStatus: 'REJECTED' } });
  });

  /*
   * إعادة التشغيل لا تُعيد الإطلاق إلى LIVE تلقائيًا: بوابة الإطلاق (Launch Gate) قد تكون
   * سقطت أثناء الإيقاف. يعود المنتج للمطابقة، وإعادة الإطلاق تمرّ ببوابته المعتادة.
   */
  router.post('/products/:id/resume', requireRoles('ADMIN', 'SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const productId = text(req.params.id, 3, 120);
    const reason = text(req.body?.reason, 3, 500) || 'إعادة تشغيل بعد مراجعة إدارية.';
    if (!productId) return jsonError(res, 400, 'معرّف المنتج غير صالح.', 'INVALID_PRODUCT');

    const product = await db.prepare('SELECT id, creator_id, public_name, status, approval_status FROM products WHERE id = ? LIMIT 1').get<ProductRow>(productId);
    if (!product) return jsonError(res, 404, 'المنتج غير موجود.', 'PRODUCT_NOT_FOUND');
    if (product.status !== 'PAUSED') return jsonError(res, 409, 'المنتج ليس موقوفًا.', 'PRODUCT_NOT_PAUSED');
    if (product.approval_status && product.approval_status !== 'APPROVED') return jsonError(res, 409, 'المنتج غير معتمد؛ اعتمده أولًا.', 'PRODUCT_NOT_APPROVED');

    await db.prepare('UPDATE products SET status = ?, updated_at = ? WHERE id = ?').run('AVAILABLE_FOR_MATCHING', now(), productId);
    await recordModeration(db, req, 'PRODUCT', productId, 'PRODUCT_RESUMED', product.status, 'AVAILABLE_FOR_MATCHING', reason);
    res.json({
      product: { id: product.id, status: 'AVAILABLE_FOR_MATCHING' },
      note: 'الإطلاقات الموقوفة تحتاج اجتياز بوابة الإطلاق من جديد قبل العودة للبيع.'
    });
  });

  /*
   * قائمة الحسابات القابلة للإدارة لتبويب «الصلاحيات». قراءة فقط، محصورة بالسوبر أدمن (نفس
   * من يملك تغيير الأدوار)، بأقل الحقول (بلا هاتف ولا أسرار ولا بيانات مصادقة)، وبترقيم
   * keyset على id وحد أقصى 50 للصفحة. الصورة غير مخزّنة في جدول users فلا تُرجع.
   */
  router.get('/users', requireRoles('SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const rawLimit = Number(req.query?.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, USER_LIST_MAX) : USER_LIST_MAX;
    const after = typeof req.query?.after === 'string' ? text(req.query.after, 1, 120) : undefined;
    if (req.query?.after !== undefined && !after) return jsonError(res, 400, 'مؤشر الصفحة غير صالح.', 'INVALID_CURSOR');
    // Name / email search, so an account beyond the first pages of a large user base can be
    // found without paging through everyone. LIKE wildcards in the term are escaped.
    const q = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
    if (req.query?.q !== undefined && (q.length < 2 || q.length > 80)) return jsonError(res, 400, 'عبارة البحث يجب أن تكون بين حرفين و80 حرفًا.', 'INVALID_QUERY');
    const pattern = `%${q.toLowerCase().replace(/[\\%_]/g, m => `\\${m}`)}%`;
    const rows = q
      ? await db.prepare("SELECT id, name, email, role, status FROM users WHERE id > ? AND (LOWER(name) LIKE ? ESCAPE '\\' OR LOWER(email) LIKE ? ESCAPE '\\') ORDER BY id ASC LIMIT ?").all<UserRow>(after ?? '', pattern, pattern, limit + 1)
      : after
      ? await db.prepare('SELECT id, name, email, role, status FROM users WHERE id > ? ORDER BY id ASC LIMIT ?').all<UserRow>(after, limit + 1)
      : await db.prepare('SELECT id, name, email, role, status FROM users ORDER BY id ASC LIMIT ?').all<UserRow>(limit + 1);
    const page = rows.slice(0, limit);
    res.set('Cache-Control', 'no-store');
    res.json({
      users: page.map(row => ({ id: row.id, name: row.name, email: row.email, role: row.role, status: row.status })),
      nextAfter: rows.length > limit ? page[page.length - 1].id : null
    });
  });

  /** سجل الإجراءات الإدارية — يقرؤه إنسان عند المراجعة أو النزاع. */
  router.get('/actions', requireRoles('ADMIN', 'SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const targetType = text(req.query?.targetType, 4, 10);
    const rows = targetType === 'USER' || targetType === 'PRODUCT'
      ? await db.prepare('SELECT * FROM moderation_actions WHERE target_type = ? ORDER BY created_at DESC, id DESC LIMIT 200').all<Record<string, unknown>>(targetType)
      : await db.prepare('SELECT * FROM moderation_actions ORDER BY created_at DESC, id DESC LIMIT 200').all<Record<string, unknown>>();
    res.json({
      actions: rows.map(row => ({
        id: row.id, actorUserId: row.actor_user_id, actorRole: row.actor_role,
        targetType: row.target_type, targetId: row.target_id, action: row.action,
        previousValue: row.previous_value, newValue: row.new_value,
        reason: row.reason, createdAt: row.created_at
      }))
    });
  });

  /*
   * سجل التدقيق الخادمي (domain_audit_events) لشاشة التدقيق في لوحة الإدارة. الأحدث أولًا،
   * مرقّم بمؤشر على المعرّف التسلسلي. لا تُعاد البصمات ولا بصمة الجلسة: الشاشة تحتاج الحدث
   * والكيان والفاعل (معرّفه ودوره) فقط، دون أسماء أو بريد.
   */
  router.get('/audit-events', requireRoles('ADMIN', 'SUPER_ADMIN'), async (req: AuthenticatedRequest, res) => {
    const limitRaw = Number(req.query?.limit ?? AUDIT_PAGE_DEFAULT);
    const limit = Number.isInteger(limitRaw) && limitRaw >= 1 ? Math.min(limitRaw, AUDIT_PAGE_MAX) : AUDIT_PAGE_DEFAULT;
    const beforeRaw = req.query?.before;
    const before = beforeRaw === undefined ? undefined : Number(beforeRaw);
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1)) return jsonError(res, 400, 'مؤشر الصفحة غير صالح.', 'INVALID_CURSOR');
    const columns = 'id, actor_user_id, actor_role, organization_id, action, entity_type, entity_id, created_at';
    const rows = before !== undefined
      ? await db.prepare(`SELECT ${columns} FROM domain_audit_events WHERE id < ? ORDER BY id DESC LIMIT ?`).all<Record<string, unknown>>(before, limit + 1)
      : await db.prepare(`SELECT ${columns} FROM domain_audit_events ORDER BY id DESC LIMIT ?`).all<Record<string, unknown>>(limit + 1);
    const page = rows.slice(0, limit);
    res.set('Cache-Control', 'no-store');
    res.json({
      events: page.map(row => ({
        id: Number(row.id), createdAt: row.created_at,
        actorUserId: row.actor_user_id ?? null, actorRole: row.actor_role,
        organizationId: row.organization_id ?? null,
        action: row.action, entityType: row.entity_type, entityId: row.entity_id
      })),
      nextBefore: rows.length > limit ? Number(page[page.length - 1].id) : null
    });
  });

  return router;
}
