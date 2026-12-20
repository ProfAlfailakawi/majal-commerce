import { SurfaceType, User, UserRole } from '../types/majal';
import { tr } from '../i18n';

export type PermissionAction =
  | 'VIEW_CREATOR_PORTAL'
  | 'VIEW_HOST_PORTAL'
  | 'VIEW_ADMIN_PORTAL'
  | 'VIEW_SUPER_ADMIN_PORTAL'
  | 'VIEW_RECIPE_L1'
  | 'VIEW_RECIPE_L2'
  | 'VIEW_RECIPE_L3'
  | 'MANAGE_RECIPE_GRANTS'
  | 'MANAGE_CHALLENGES'
  | 'MANAGE_LAB'
  | 'MANAGE_OFFERS'
  | 'SIGN_CONTRACT'
  | 'VIEW_HOST_FINANCE'
  | 'RUN_SETTLEMENTS'
  | 'MANAGE_COMPLIANCE'
  | 'MANAGE_DISPUTES'
  | 'MANAGE_USERS'
  | 'MANAGE_ROLES'
  | 'CHANGE_PLATFORM_POLICY'
  | 'PAUSE_PRODUCT'
  | 'VIEW_AUDIT_LOGS'
  | 'VIEW_RISK_ENGINE';

const rolePermissions: Record<UserRole, PermissionAction[]> = {
  SUPER_ADMIN: [
    'VIEW_ADMIN_PORTAL', 'VIEW_SUPER_ADMIN_PORTAL', 'VIEW_RECIPE_L1', 'VIEW_RECIPE_L2',
    'MANAGE_RECIPE_GRANTS', 'MANAGE_CHALLENGES', 'MANAGE_LAB', 'MANAGE_OFFERS', 'SIGN_CONTRACT',
    'VIEW_HOST_FINANCE', 'RUN_SETTLEMENTS', 'MANAGE_COMPLIANCE', 'MANAGE_DISPUTES', 'MANAGE_USERS',
    'MANAGE_ROLES', 'CHANGE_PLATFORM_POLICY', 'PAUSE_PRODUCT', 'VIEW_AUDIT_LOGS', 'VIEW_RISK_ENGINE'
  ],
  ADMIN: [
    'VIEW_ADMIN_PORTAL', 'VIEW_RECIPE_L1', 'VIEW_RECIPE_L2', 'MANAGE_RECIPE_GRANTS', 'MANAGE_LAB',
    'MANAGE_OFFERS', 'RUN_SETTLEMENTS', 'MANAGE_COMPLIANCE', 'MANAGE_DISPUTES', 'PAUSE_PRODUCT',
    'VIEW_AUDIT_LOGS', 'VIEW_RISK_ENGINE'
  ],
  CREATOR: [
    'VIEW_CREATOR_PORTAL', 'VIEW_RECIPE_L1', 'VIEW_RECIPE_L2', 'VIEW_RECIPE_L3', 'MANAGE_RECIPE_GRANTS',
    'MANAGE_OFFERS', 'SIGN_CONTRACT'
  ],
  HOST_OWNER: [
    'VIEW_HOST_PORTAL', 'VIEW_RECIPE_L1', 'VIEW_RECIPE_L2', 'MANAGE_CHALLENGES', 'MANAGE_LAB',
    'MANAGE_OFFERS', 'SIGN_CONTRACT', 'VIEW_HOST_FINANCE'
  ],
  HOST_OPERATIONS: [
    'VIEW_HOST_PORTAL', 'VIEW_RECIPE_L1', 'VIEW_RECIPE_L2', 'MANAGE_CHALLENGES', 'MANAGE_LAB'
  ],
  HOST_CHEF: [
    'VIEW_HOST_PORTAL', 'VIEW_RECIPE_L1', 'VIEW_RECIPE_L2', 'VIEW_RECIPE_L3', 'MANAGE_LAB'
  ],
  HOST_FINANCE: ['VIEW_HOST_PORTAL', 'VIEW_HOST_FINANCE'],
  HOST_MARKETING: ['VIEW_HOST_PORTAL', 'VIEW_RECIPE_L1'],
  HOST_SUPPORT: ['VIEW_HOST_PORTAL', 'VIEW_RECIPE_L1'],
  CONSUMER: []
};

export const roleLabel = (role: UserRole): string => ({
  SUPER_ADMIN: tr('سوبر أدمن'),
  ADMIN: tr('أدمن'),
  CREATOR: tr('مبدع'),
  HOST_OWNER: tr('مالك المنشأة'),
  HOST_OPERATIONS: tr('تشغيل المنشأة'),
  HOST_CHEF: tr('الشيف / تطوير المنتج'),
  HOST_FINANCE: tr('المالية'),
  HOST_MARKETING: tr('التسويق'),
  HOST_SUPPORT: tr('الدعم'),
  CONSUMER: tr('عميل')
}[role]);

/** Arabic display names for permission codes (display only). */
export const permissionLabel = (action: PermissionAction): string => ({
  VIEW_CREATOR_PORTAL: tr('دخول بوابة المبدع'), VIEW_HOST_PORTAL: tr('دخول بوابة المنشأة'), VIEW_ADMIN_PORTAL: tr('دخول لوحة الأدمن'), VIEW_SUPER_ADMIN_PORTAL: tr('دخول لوحة السوبر أدمن'),
  VIEW_RECIPE_L1: tr('اطلاع وصفة — مستوى 1'), VIEW_RECIPE_L2: tr('اطلاع وصفة — مستوى 2'), VIEW_RECIPE_L3: tr('اطلاع وصفة — مستوى 3'), MANAGE_RECIPE_GRANTS: tr('إدارة أذونات الوصفات'),
  MANAGE_CHALLENGES: tr('إدارة التحديات'), MANAGE_LAB: tr('إدارة المختبر'), MANAGE_OFFERS: tr('إدارة العروض'), SIGN_CONTRACT: tr('توقيع العقود'), VIEW_HOST_FINANCE: tr('اطلاع على مالية المنشأة'),
  RUN_SETTLEMENTS: tr('تشغيل التسويات'), MANAGE_COMPLIANCE: tr('إدارة الامتثال'), MANAGE_DISPUTES: tr('إدارة النزاعات'), MANAGE_USERS: tr('إدارة المستخدمين'), MANAGE_ROLES: tr('إدارة الأدوار'),
  CHANGE_PLATFORM_POLICY: tr('تغيير سياسة المنصة'), PAUSE_PRODUCT: tr('إيقاف منتج'), VIEW_AUDIT_LOGS: tr('اطلاع على سجل التدقيق'), VIEW_RISK_ENGINE: tr('اطلاع على محرك المخاطر')
}[action] ?? action);

export function hasPermission(user: User, action: PermissionAction): boolean {
  if (user.status === 'SUSPENDED' || user.status === 'INVITED') return false;
  return rolePermissions[user.role]?.includes(action) ?? false;
}

/**
 * Contract signature evidence (the «Session Audit Ref» hash, signer and PACI ids). On the host side it
 * follows SIGN_CONTRACT, so only HOST_OWNER sees it; the server omits it for other host roles too
 * (server/domain.ts). Creators and platform admins keep it. Everyone who can open the contract still
 * sees who signed and when.
 */
export function canSeeContractSignatureDetails(user: User): boolean {
  if (!user.role.startsWith('HOST_')) return true;
  return hasPermission(user, 'SIGN_CONTRACT');
}

export function canViewFullRecipe(user: User, hostBusinessId?: string, productHostId?: string): boolean {
  if (!hasPermission(user, 'VIEW_RECIPE_L3')) return false;
  if (user.role === 'CREATOR') return true;
  if (user.role === 'HOST_CHEF') return !!user.hostBusinessId && user.hostBusinessId === (productHostId || hostBusinessId);
  return false;
}

export function getRolePermissions(role: UserRole): PermissionAction[] {
  return [...(rolePermissions[role] || [])];
}

export function canAccessSurface(user: User, surface: SurfaceType): boolean {
  if (surface === 'PUBLIC' || surface === 'SHOWCASE' || surface === 'DIRECTORY' || surface === 'CONSUMER') return true;
  if (user.status === 'SUSPENDED' || user.status === 'INVITED') return false;
  if (surface === 'CREATOR') return user.role === 'CREATOR';
  if (surface === 'HOST') return user.role.startsWith('HOST_');
  if (surface === 'SUPPLIER') return user.accountType === 'SUPPLIER' && !!user.supplierId;
  if (surface === 'ADMIN') return user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  if (surface === 'SUPER_ADMIN') return user.role === 'SUPER_ADMIN';
  return false;
}
