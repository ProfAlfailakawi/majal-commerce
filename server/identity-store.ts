import type { MajalDatabase } from './database';

/**
 * «حسابٌ واحد»: إسقاط كل ربط Apple/Google لحساب.
 *
 * يُستدعى داخل معاملة تغيير كلمة المرور (إعادة التعيين) وطلب حذف الحساب، فيسقط الربط مع
 * الجلسات في الخطوة نفسها. علامة الإسقاط تُكتب أولاً: تدفّق ربطٍ بدأ قبلها لا يكتمل بعدها
 * (server/identity-links.ts يقارن وقت بدء التدفق بها). يرجع عدد الروابط المحذوفة.
 */
export async function revokeIdentityLinks(db: MajalDatabase, userId: string, at: Date = new Date()): Promise<number> {
  if (!userId) return 0;
  const revokedAt = at.toISOString();
  await db.prepare(`
    INSERT INTO identity_revocations(user_id, revoked_at) VALUES(?, ?)
    ON CONFLICT(user_id) DO UPDATE SET revoked_at = excluded.revoked_at
  `).run(userId, revokedAt);
  const result = await db.prepare('DELETE FROM identity_links WHERE user_id = ?').run(userId);
  return result.changes;
}

export async function identityRevokedAtMs(db: MajalDatabase, userId: string): Promise<number> {
  const row = await db.prepare('SELECT revoked_at FROM identity_revocations WHERE user_id = ? LIMIT 1').get<{ revoked_at: string }>(userId);
  return row ? new Date(row.revoked_at).getTime() || 0 : 0;
}

/**
 * Who may link (default-deny allowlist, owner decision after review).
 *
 * Allowed: the ordinary customer (`CONSUMER`, which is also the role of supplier accounts: SUPPLIER is
 * an account type, not a role) and the merchant owner (`HOST_OWNER`, which covers restaurants, bakeries,
 * cafés and the other host business types), plus `CREATOR`, the self-registered public role of idea
 * owners (not staff). Every other role is refused: platform staff, host team staff (operations, chef,
 * finance, marketing, support), and any unknown or future role.
 * An account holds `users.role` plus one role per organization membership; every one of them must be
 * on the list.
 */
export const IDENTITY_ALLOWED_ROLES: ReadonlySet<string> = new Set(['CONSUMER', 'HOST_OWNER', 'CREATOR']);

export const identityRolesAllowed = (roles: readonly string[]): boolean =>
  roles.length > 0 && roles.every(role => IDENTITY_ALLOWED_ROLES.has(role));

/** `users.role` plus every membership role the account holds (any membership status). */
export async function identityRolesOf(db: MajalDatabase, userId: string): Promise<string[] | undefined> {
  const user = await db.prepare('SELECT role FROM users WHERE id = ? LIMIT 1').get<{ role: string }>(userId);
  if (!user) return undefined;
  const memberships = await db.prepare('SELECT role FROM organization_memberships WHERE user_id = ?').all<{ role: string }>(userId);
  return [user.role, ...memberships.map(row => row.role)];
}

/**
 * Called inside every transaction that grants a role, changes a membership or reactivates an account.
 * If the account is no longer allowed to link, its links are dropped (and the revocation stamp is
 * written), so a later demotion can never bring an old link back. Returns true when the account may link.
 */
export async function enforceIdentityEligibility(db: MajalDatabase, userId: string): Promise<boolean> {
  if (!userId) return false;
  const roles = await identityRolesOf(db, userId);
  if (roles && identityRolesAllowed(roles)) return true;
  if (roles) await revokeIdentityLinks(db, userId);
  return false;
}
