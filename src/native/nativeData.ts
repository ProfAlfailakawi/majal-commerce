/**
 * جسر بيانات الصفحة إلى الشاشات الأصلية (apple/ios/App/App/Screens).
 *
 * الصفحة هي التي تحمل الجلسة (كوكي HttpOnly) ورمز CSRF، فلا يملك التطبيق الأصلي شيئًا منهما:
 * يقرأ لقطة صغيرة للقراءة (`window.__nativeData` + الحدث `native-data`)، وأي طلب أصلي إلى الخادم
 * يُنفَّذ كـ fetch داخل الصفحة نفسها، فتصله الترويسات التي تضيفها الصفحة (`window.__nativeAuth`: رمز CSRF)
 * دون أن تخرج قيمتها إلى Swift. في المتصفح وفي أندرويد لا يقرأ شيئًا من هذا أحد.
 *
 * لا أسعار اشتراك ولا باقات هنا، والدفع يبقى في الصفحة: الشاشة الأصلية تطلب من الصفحة فتح نافذة الطلب
 * (`openDrop`) ولا تُنشئ طلبًا ولا تفتح بوابة دفع بنفسها.
 */
export type NativeData = {
  v: 1;
  /** مفتاح الكاش الأصلي: معرّف الحساب؛ null = زائر. */
  account: string | null;
  authenticated: boolean;
  /** دور الحساب كما يعرفه الخادم (للعرض فقط؛ الخادم هو الفيصل). */
  role: string | null;
  accountType: string | null;
  locale: 'ar';
  /** البيئة التجريبية تبقى كلها في الصفحة. */
  demo: boolean;
  /** 'expired': the session ran out by itself. Absent for a sign-out, a revoked session or anything unsure. */
  ended?: 'expired';
};

export function buildNativeData(input: {
  accountId?: string | null;
  role?: string | null;
  accountType?: string | null;
  authenticated: boolean;
  demo?: boolean;
  ranOut?: boolean;
}): NativeData {
  const key = input.accountId ? String(input.accountId).slice(0, 80) : null;
  const authed = input.authenticated && !!key;
  return {
    v: 1,
    account: authed ? key : null,
    authenticated: authed,
    role: authed && input.role ? String(input.role).slice(0, 32) : null,
    accountType: authed && input.accountType ? String(input.accountType).slice(0, 16) : null,
    locale: 'ar',
    demo: authed && !!input.demo,
    ...(!authed && input.ranOut ? { ended: 'expired' as const } : {}),
  };
}

export function publishNativeData(data: NativeData) {
  if (typeof window === 'undefined') return;
  (window as any).__nativeData = data;
  try {
    window.dispatchEvent(new Event('native-data'));
  } catch {
    /* */
  }
}

/** ترويسات الصفحة لطلب أصلي. تُستدعى داخل الصفحة وتُطبَّق على fetch هناك؛ لا تُرجَع إلى Swift. */
export function registerNativeAuth(getHeaders: () => Record<string, string>) {
  if (typeof window === 'undefined') return;
  (window as any).__nativeAuth = { headers: () => ({ ...getHeaders() }) };
}

/** مجموعة مغلقة من الأفعال التي تتيحها الصفحة للشاشات الأصلية (لا شيء غيرها يُستدعى). */
export type NativeDataActions = {
  refresh: () => void;
  openDrop: (launchId: string) => void;
  openPassport: (productId: string, launchId?: string) => void;
  /** يفتح «الاعتمادات» في مركز العمليات على قسم بعينه (حملات الشركات تبقى في الصفحة). */
  openApprovals: (pane: string) => void;
};
export const NATIVE_ACTION_NAMES = ['refresh', 'openDrop', 'openPassport', 'openApprovals'] as const;
export function registerNativeActions(actions: NativeDataActions) {
  if (typeof window === 'undefined') return;
  (window as any).__nativeDataActions = actions;
}

/** ما تُرسله الصفحة مع كل طلب أصلي: رمز CSRF فقط. */
export function nativeRequestHeaders(csrf: string): Record<string, string> {
  return csrf ? { 'X-CSRF-Token': csrf } : {};
}

/** معرّفات الإطلاق والمنتج التي تقبلها الأفعال الأصلية (لا شيء غير ذلك يصل إلى الصفحة). */
export const isNativeId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);

export const NATIVE_DROP_EVENT = 'majal:native-open-drop';
export const NATIVE_PASSPORT_EVENT = 'majal:native-open-passport';
export const NATIVE_APPROVALS_EVENT = 'majal:native-open-approvals';

/** أقسام «الاعتمادات» التي تقبلها الشاشة الأصلية (لا شيء غيرها يصل إلى الصفحة). */
export const NATIVE_APPROVAL_PANES = ['PRODUCTS', 'ECOSYSTEM', 'DIRECTORY', 'LISTINGS', 'CAMPAIGNS', 'SAFETY'] as const;
export type NativeApprovalPane = (typeof NATIVE_APPROVAL_PANES)[number];
export const isNativeApprovalPane = (value: unknown): value is NativeApprovalPane =>
  typeof value === 'string' && (NATIVE_APPROVAL_PANES as readonly string[]).includes(value);

/**
 * القسم المطلوب ينتظر هنا حتى يقرأه مركز العمليات: إن كان مركّباً يصله الحدث، وإن كان يُحمَّل لاحقاً (حزمة كسولة)
 * يأخذه عند التركيب. لا سباق توقيت، ويُستهلك مرة واحدة.
 */
let pendingApprovalPane: NativeApprovalPane | null = null;
export function requestApprovalPane(pane: unknown): boolean {
  if (!isNativeApprovalPane(pane)) return false;
  pendingApprovalPane = pane;
  return true;
}
export function takePendingApprovalPane(): NativeApprovalPane | null {
  const pane = pendingApprovalPane;
  pendingApprovalPane = null;
  return pane;
}
