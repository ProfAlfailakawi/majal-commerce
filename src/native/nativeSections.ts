/**
 * وجهات كل دور داخل مساحته (تبويبات المبدع والمنشأة والمورد والأدمن والسوبر أدمن) لقشرة Apple.
 *
 * كل بوابة تعرض أقسامها عبر SurfaceTabs؛ هذه الوحدة تحفظ ما نشرته آخر مرة لكل مساحة حتى يعرض
 * الشريط الجانبي و«المزيد» أقسام الدور حتى حين يكون المستخدم في مساحة أخرى، ثم تفتح القسم المطلوب
 * عند تركيب البوابة. لا تقرّر أي صلاحية: الأقسام هي ما تعرضه البوابة نفسها لهذا الحساب، والضغط
 * ينادي onChange نفسها. في المتصفح لا يقرؤها أحد.
 */
export type NativeSection = { id: string; label: string; symbol: string; badge?: number };
type Entry = { group: string; items: NativeSection[]; active: string; mounted: boolean; open: (tab: string) => void };

const registry = new Map<string, Entry>();
const listeners = new Set<() => void>();
let pending: { surface: string; tab: string } | null = null;

const SYMBOLS: Record<string, string> = {
  HOME: 'house', OVERVIEW: 'rectangle.grid.2x2', RADAR: 'dot.radiowaves.left.and.right', PRODUCTS: 'shippingbox', DEALS: 'person.2',
  EARNINGS: 'banknote', DISCOVERY: 'scope', CHALLENGES: 'flag', LAB: 'flask', WAR_ROOM: 'bolt', FINANCE: 'chart.pie',
  TEAM: 'person.3', SUPPLY: 'shippingbox', JOBS: 'briefcase', APPROVALS: 'checkmark.seal', AUDIENCE: 'person.2.wave.2',
  COMPLIANCE: 'checkmark.shield', ACCESS: 'key', SETTLEMENTS: 'banknote', RISK: 'exclamationmark.shield', AUDIT: 'doc.text',
  COMMAND: 'crown', PERMISSIONS: 'person.badge.key', LIQUIDITY: 'scalemass', TRUST: 'exclamationmark.shield', SYSTEM: 'gearshape'
};

export const sectionId = (surface: string, tab: string) => `${surface}:${tab}`;
export const parseSectionId = (id: string) => { const i = id.indexOf(':'); return i < 0 ? null : { surface: id.slice(0, i), tab: id.slice(i + 1) }; };
const notify = () => listeners.forEach(l => l());

export function subscribeNativeSections(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export function getNativeSections(surface: string) { return registry.get(surface) ?? null; }

export function registerNativeSections(surface: string, group: string, tabs: { id: string; label: string; count?: number }[], active: string, open: (tab: string) => void) {
  const items = tabs.map(t => ({ id: sectionId(surface, t.id), label: t.label, symbol: SYMBOLS[t.id] ?? 'circle', badge: t.count }));
  registry.set(surface, { group, items, active, mounted: true, open });
  notify();
}
/** البوابة غادرت الشاشة: تبقى أقسامها معروضة في القائمة، لكنها لم تعد «نشطة». */
export function releaseNativeSections(surface: string) {
  const e = registry.get(surface);
  if (e) { registry.set(surface, { ...e, mounted: false }); notify(); }
}
/**
 * تسجيل الخروج أو تبديل الحساب: لا يبقى شيء من حساب لحساب آخر. البوابة المعروضة الآن
 * تخصّ الحساب الحالي بالضرورة فتبقى، وما غادر الشاشة يُنسى.
 */
export function clearNativeSections({ keepRequest = false } = {}) {
  for (const [surface, e] of registry) if (!e.mounted) registry.delete(surface);
  // A section asked for at cold start waits through session restoration (same account, not a switch).
  if (!keepRequest) pending = null;
  notify();
}

/** فتح قسم: إن كانت البوابة معروضة نُنفّذ فورًا، وإلا نحفظ الطلب لتأخذه عند تركيبها. */
export function requestNativeSection(surface: string, tab: string, switchSurface: () => void) {
  const e = registry.get(surface);
  if (e?.mounted) { e.open(tab); return; }
  pending = { surface, tab };
  switchSurface();
}
export function takePendingSection(surface: string): string | null {
  if (pending && pending.surface === surface) { const t = pending.tab; pending = null; return t; }
  return null;
}
