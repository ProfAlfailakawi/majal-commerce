import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Sparkles,
  Building2,
  Store,
  ShieldCheck,
  Globe,
  UserCheck,
  ChevronDown,
  Bell,
  Bot,
  Crown,
  Shield,
  Factory,
  Truck,
  Users,
  LayoutGrid,
  Zap,
  LogIn,
  LogOut,
  FlaskConical,
  RefreshCw,
  ArrowLeft,
  Tag,
  Search
} from 'lucide-react';
import { SurfaceType, User, UserRole } from '../types/majal';
import { MajalMark } from './brand/MajalMark';
import { GlassSectionBar, useGlassBarTheme } from './common/GlassSectionBar';
import { MajalLoader } from './brand/MajalLoader';
import { store } from '../lib/store';
import { AI_ASSISTANT_ENABLED, INTEGRATION_SIMULATORS_ENABLED, IS_DEMO_MODE, DEMO_AVAILABLE, enterDemoMode, exitDemoMode, resetDemoData } from '../lib/runtime';
import { fetchNotifications, markAllNotificationsRead, markNotificationRead, NotificationItem } from '../lib/notificationClient';
import { usePopoverDismiss } from '../hooks/usePopoverDismiss';
import { NativePushSwitch } from './common/NativePushSwitch';
import { initNativePush } from '../lib/nativePush';
import { initAndroidLiveFcm } from '../lib/androidLiveFcm';
import { Avatar } from './common/Avatar';
import { NativeAccountSheet } from './common/NativeAccountSheet';
import { clearNativeSections, getNativeSections, parseSectionId, requestNativeSection, subscribeNativeSections } from '../native/nativeSections';
import { ThemeToggle, useThemePref } from './common/ThemeToggle';
import { nativeThemePref } from '../lib/theme';
import { publishNativeNav, NativeNavItem } from '../native/nativeNav';

interface NavbarProps {
  activeSurface: SurfaceType;
  onSurfaceChange: (surface: SurfaceType) => void;
  activeUser: User;
  onUserChange: (user: User) => void;
  onOpenAiDrawer: () => void;
  onOpenIntegrations: () => void;
  authStatus: 'LOADING' | 'AUTHENTICATED' | 'ANONYMOUS';
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenSecurity: () => void;
}

const roleLabels: Record<UserRole, string> = {
  SUPER_ADMIN: 'سوبر أدمن المنصة',
  ADMIN: 'أدمن تشغيلي وامتثال',
  HOST_OWNER: 'مالك منشأة',
  HOST_OPERATIONS: 'إدارة التشغيل',
  HOST_CHEF: 'الشيف / تطوير المنتج',
  HOST_FINANCE: 'المالية',
  HOST_MARKETING: 'التسويق',
  HOST_SUPPORT: 'الدعم',
  CREATOR: 'مبدع',
  CONSUMER: 'عميل / جمهور'
};

const roleToSurface = (role: UserRole): SurfaceType => {
  if (role === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (role === 'ADMIN') return 'ADMIN';
  if (role === 'CREATOR') return 'CREATOR';
  if (role.startsWith('HOST_')) return 'HOST';
  if (role === 'CONSUMER') return 'CONSUMER';
  return 'PUBLIC';
};

export const Navbar: React.FC<NavbarProps> = ({
  activeSurface,
  onSurfaceChange,
  activeUser,
  onUserChange,
  onOpenAiDrawer,
  onOpenIntegrations,
  authStatus,
  onOpenAuth,
  onLogout,
  onOpenSecurity
}) => {
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const notificationsRef = usePopoverDismiss<HTMLDivElement>(showNotifications, () => setShowNotifications(false));
  const roleMenuRef = usePopoverDismiss<HTMLDivElement>(showRoleDropdown, () => setShowRoleDropdown(false));
  const [serverNotifications, setServerNotifications] = useState<NotificationItem[]>([]);
  const [serverUnreadCount, setServerUnreadCount] = useState(0);
  const [showMore, setShowMore] = useState(false);
  const moreRef = usePopoverDismiss<HTMLDivElement>(showMore, () => setShowMore(false));

  // Short names for the phone tab bar (one word each so six tabs fit 320px at 13px).
  const shortLabels: Record<SurfaceType, string> = {
    PUBLIC: 'الرئيسية', SHOWCASE: 'للبيع', DIRECTORY: 'الموردون', CONSUMER: 'السوق', CREATOR: 'مساحتي',
    HOST: 'المنشأة', SUPPLIER: 'التوريد', ADMIN: 'الأدمن', SUPER_ADMIN: 'القيادة'
  };
  // The bar shrinks once the page moves, so content gets the screen back.
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const onScroll = () => setCompact(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Sticky portal tabs sit right under the bar: publish its live height (it shrinks on scroll).
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const publish = () => document.documentElement.style.setProperty('--mj-head-h', `${Math.round(el.getBoundingClientRect().height)}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const surfaces = useMemo<{ id: SurfaceType; labelAr: string; icon: React.ReactNode }[]>(() => {
    const all: { id: SurfaceType; labelAr: string; icon: React.ReactNode }[] = [
      { id: 'PUBLIC', labelAr: 'عن مجال', icon: <Globe className="w-4 h-4" /> },
      { id: 'SHOWCASE', labelAr: 'مشاريع للبيع', icon: <Tag className="w-4 h-4" /> },
      { id: 'DIRECTORY', labelAr: 'دليل الموردين', icon: <Truck className="w-4 h-4" /> },
      { id: 'CONSUMER', labelAr: 'السوق', icon: <Store className="w-4 h-4" /> },
      { id: 'CREATOR', labelAr: 'المبدعون', icon: <Sparkles className="w-4 h-4" /> },
      { id: 'HOST', labelAr: 'المنشآت', icon: <Factory className="w-4 h-4" /> },
      { id: 'SUPPLIER', labelAr: 'المورد', icon: <Truck className="w-4 h-4" /> },
      { id: 'ADMIN', labelAr: 'الأدمن', icon: <ShieldCheck className="w-4 h-4" /> },
      { id: 'SUPER_ADMIN', labelAr: 'السوبر أدمن', icon: <Crown className="w-4 h-4" /> }
    ];

    if (activeUser.role === 'SUPER_ADMIN') return all.filter(s => ['PUBLIC', 'SHOWCASE', 'DIRECTORY', 'CONSUMER', 'ADMIN', 'SUPER_ADMIN'].includes(s.id));
    if (activeUser.role === 'ADMIN') return all.filter(s => ['PUBLIC', 'SHOWCASE', 'DIRECTORY', 'CONSUMER', 'ADMIN'].includes(s.id));
    if (activeUser.role === 'CREATOR') return all.filter(s => ['PUBLIC', 'SHOWCASE', 'DIRECTORY', 'CONSUMER', 'CREATOR'].includes(s.id));
    if (activeUser.role.startsWith('HOST_')) return all.filter(s => ['PUBLIC', 'SHOWCASE', 'DIRECTORY', 'CONSUMER', 'HOST'].includes(s.id));
    if (activeUser.accountType === 'SUPPLIER') return all.filter(s => ['PUBLIC', 'SHOWCASE', 'DIRECTORY', 'CONSUMER', 'SUPPLIER'].includes(s.id));
    return all.filter(s => ['PUBLIC', 'SHOWCASE', 'DIRECTORY', 'CONSUMER'].includes(s.id));
  }, [activeUser.role, activeUser.accountType]);

  // Desktop bar: with a portal in the list (five or six sections) the two reference pages move under «المزيد».
  const grouped: SurfaceType[] = surfaces.length > 4 ? ['PUBLIC', 'DIRECTORY'] : [];
  const primary = surfaces.filter(s => !grouped.includes(s.id));
  const more = surfaces.filter(s => grouped.includes(s.id));

  // تطبيق Apple (NativeShell.swift): أقسام المنصة + أقسام دور الحساب الداخلية (تبويبات بوابته) وجهاتٍ أصلية؛
  // الاختيار ينادي الدوال نفسها التي تناديها أزرار الموقع (onSurfaceChange / onChange لتبويبات البوابة).
  const onSurfaceChangeRef = useRef(onSurfaceChange); onSurfaceChangeRef.current = onSurfaceChange;
  const themePref = useThemePref();
  const [showAccount, setShowAccount] = useState(false);
  const [sectionsTick, setSectionsTick] = useState(0);
  useEffect(() => subscribeNativeSections(() => setSectionsTick(n => n + 1)), []);
  // «split» (iPad/Mac/Duo المفتوح): الشريط الجانبي يعلّم القسم الحالي؛ على الجوال يعلّم تبويب المساحة نفسها.
  const [shellPlace, setShellPlace] = useState(() => (typeof document === 'undefined' ? '' : document.documentElement.getAttribute('data-native-shell') ?? ''));
  useEffect(() => {
    const on = () => setShellPlace(document.documentElement.getAttribute('data-native-shell') ?? '');
    window.addEventListener('native-shell-place', on);
    return () => window.removeEventListener('native-shell-place', on);
  }, []);
  // لا يبقى شيء من أقسام حساب لحساب آخر.
  const sessionSettledRef = useRef(false);
  useEffect(() => {
    clearNativeSections({ keepRequest: !sessionSettledRef.current });
    if (authStatus !== 'LOADING') sessionSettledRef.current = true;
  }, [activeUser.id, authStatus]);
  useEffect(() => {
    const sym: Record<SurfaceType, string> = { PUBLIC: 'house', SHOWCASE: 'tag', DIRECTORY: 'truck.box', CONSUMER: 'storefront', CREATOR: 'sparkles', HOST: 'building.2', SUPPLIER: 'shippingbox', ADMIN: 'checkmark.shield', SUPER_ADMIN: 'crown' };
    const portalLabel: Partial<Record<SurfaceType, string>> = { CREATOR: 'مساحة المبدع', HOST: 'مساحة المنشأة', SUPPLIER: 'مساحة المورد', ADMIN: 'مركز العمليات', SUPER_ADMIN: 'مركز القيادة' };
    const own = surfaces.filter(s => !['PUBLIC', 'SHOWCASE', 'DIRECTORY', 'CONSUMER'].includes(s.id));
    const tabIds = new Set<SurfaceType>(['PUBLIC', 'CONSUMER', 'SHOWCASE', ...(own[0] ? [own[0].id] : ['DIRECTORY' as SurfaceType])]);
    const known = new Set(surfaces.map(s => s.id as string));
    const items: NativeNavItem[] = [];
    for (const s of surfaces) {
      const portal = portalLabel[s.id];
      items.push({ id: s.id, label: shortLabels[s.id], symbol: sym[s.id] ?? 'circle', tab: tabIds.has(s.id), group: portal ?? (tabIds.has(s.id) ? undefined : 'مجال') });
      const sec = portal ? getNativeSections(s.id) : null;
      // أقسام البوابة (من تبويباتها نفسها) تحت اسم المساحة في الشريط الجانبي و«المزيد». عدّاداتها إجماليات لا إشعارات، فلا تُنشر شارات.
      if (sec && known.has(s.id)) for (const it of sec.items) items.push({ id: it.id, label: it.label, symbol: it.symbol, group: sec.group });
    }
    const sectionActive = getNativeSections(activeSurface);
    const activeSection = shellPlace === 'split' && sectionActive?.mounted ? `${activeSurface}:${sectionActive.active}` : activeSurface;
    publishNativeNav(
      { items, active: items.some(i => i.id === activeSection) ? activeSection : activeSurface, themePref: nativeThemePref(themePref), search: true },
      {
        open: (id) => {
          const sec = parseSectionId(id);
          if (!sec) { onSurfaceChangeRef.current(id as SurfaceType); return; }
          requestNativeSection(sec.surface, sec.tab, () => onSurfaceChangeRef.current(sec.surface as SurfaceType));
        },
        account: () => setShowAccount(true),
        search: () => window.dispatchEvent(new Event('majal:open-search')),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaces, activeSurface, themePref, sectionsTick, shellPlace, authStatus]);

  const demoNotifications = useMemo(() => {
    const items: string[] = [];
    if (activeUser.role === 'CREATOR' && activeUser.creatorId) {
      const accessRequests = store.recipeGrants.filter(g => g.creatorId === activeUser.creatorId && g.status === 'REQUESTED').length;
      const pendingOffers = store.collaborations.filter(c => c.creatorId === activeUser.creatorId && c.currentOffer?.status === 'PENDING' && c.currentOffer.senderRole === 'HOST').length;
      const eligible = store.accruals.filter(a => a.creatorId === activeUser.creatorId && a.settlementStatus === 'SETTLEMENT_ELIGIBLE').length;
      if (accessRequests) items.push(`${accessRequests} طلب وصول للوصفة ينتظر قرارك.`);
      if (pendingOffers) items.push(`${pendingOffers} عرض تجاري جديد يحتاج مراجعتك.`);
      if (eligible) items.push(`${eligible} سجل مستحقات مؤهل لدورة التسوية القادمة.`);
    }
    if (activeUser.role.startsWith('HOST_') && activeUser.hostBusinessId) {
      const cols = store.collaborations.filter(c => c.hostBusinessId === activeUser.hostBusinessId);
      const prelaunch = cols.filter(c => c.stage === 'PRE_LAUNCH' || c.stage === 'SIGNED').length;
      const creatorOffers = cols.filter(c => c.currentOffer?.status === 'PENDING' && c.currentOffer.senderRole === 'CREATOR').length;
      if (prelaunch) items.push(`${prelaunch} تعاون قريب من الإطلاق ويحتاج إكمال بوابة الإطلاق.`);
      if (creatorOffers) items.push(`${creatorOffers} عرض مقابل من مبدع ينتظر قرار المنشأة.`);
    }
    if (activeUser.role === 'ADMIN' || activeUser.role === 'SUPER_ADMIN') {
      const disputes = store.disputes.filter(d => ['OPEN', 'UNDER_INVESTIGATION'].includes(d.status)).length;
      const expiring = store.compliance.filter(c => c.status === 'EXPIRING_SOON' || c.status === 'EXPIRED').length;
      const approvedPayments = store.settlements.filter(s => s.status === 'APPROVED').length;
      if (disputes) items.push(`${disputes} حالة نزاع أو تحقيق تحتاج متابعة.`);
      if (expiring) items.push(`${expiring} مستند امتثال يحتاج تجديدًا أو مراجعة.`);
      if (approvedPayments) items.push(`${approvedPayments} دفعة معتمدة بانتظار تأكيد الدفع الخارجي.`);
    }
    if (activeUser.accountType === 'SUPPLIER') {
      items.push('طلب التوثيق قيد مراجعة الإدارة. سنخبرك فور اعتماده.');
      items.push('وصل طلب توظيف جديد على إعلانك في بوابة التوظيف.');
    }
    if (activeUser.role === 'CONSUMER' && activeUser.accountType !== 'SUPPLIER') {
      items.push('طلبك قيد التجهيز. سنخبرك عند جاهزيته.');
      items.push('قيّم طلبك الأخير لتساعد غيرك على الاختيار.');
    }
    if (!items.length) items.push('لا توجد إجراءات حرجة معلقة لحسابك الآن.');
    return items.slice(0, 6);
  }, [activeUser.id, activeUser.role, store.auditLogs.length, store.recipeGrants.length, store.settlements.length]);

  const refreshServerNotifications = () => {
    if (IS_DEMO_MODE || authStatus !== 'AUTHENTICATED') return;
    fetchNotifications()
      .then(page => {
        setServerNotifications(page.items);
        setServerUnreadCount(page.unreadCount);
      })
      .catch(() => {
        setServerNotifications([]);
        setServerUnreadCount(0);
      });
  };

  // Portrait phones: up to five sections sit on one piece of glass (GlassSectionBar). Six sections (السوبر أدمن),
  // the iPhone Duo and the high-contrast theme keep the classic bar.
  const glassTheme = useGlassBarTheme();
  const glassBar = glassTheme !== '' && surfaces.length <= 5;

  // On phones the section strip scrolls sideways; keep the current section in view.
  const mobileNavRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const active = mobileNavRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    active?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [activeSurface]);

  useEffect(() => {
    refreshServerNotifications();
  }, [authStatus, activeUser.id]);

  // iOS app only: refresh the device token and open the page a tapped notification points to.
  useEffect(() => {
    if (!IS_DEMO_MODE && authStatus === 'AUTHENTICATED') void initNativePush().catch(() => undefined);
  }, [authStatus]);

  useEffect(() => {
    initAndroidLiveFcm(!IS_DEMO_MODE && authStatus === 'AUTHENTICATED' ? activeUser.id : null);
  }, [authStatus, activeUser.id]);

  const notificationCards = IS_DEMO_MODE
    ? demoNotifications.map((body, index) => ({
        id: `demo-${index}`,
        title: index === 0 ? 'الخطوة التالية' : 'للمتابعة',
        body,
        priority: index === 0 ? 'NOW' : 'WATCH',
        occurrence_count: 1,
        status: 'UNREAD'
      } as const))
    : serverNotifications;
  const unreadCount = IS_DEMO_MODE ? notificationCards.length : serverUnreadCount;

  const openNotification = async (item: typeof notificationCards[number]) => {
    if (!IS_DEMO_MODE && item.status === 'UNREAD') {
      await markNotificationRead(item.id).catch(() => undefined);
      setServerNotifications(current => current.map(entry => entry.id === item.id ? { ...entry, status: 'READ' } : entry));
      setServerUnreadCount(current => Math.max(0, current - 1));
    }
    if ('action_surface' in item && item.action_surface) {
      onSurfaceChange(item.action_surface);
      setShowNotifications(false);
    }
  };

  return (
    <header ref={headerRef} data-keep={IS_DEMO_MODE || INTEGRATION_SIMULATORS_ENABLED ? "true" : undefined} data-compact={compact ? "true" : undefined} className="mj2-nav sticky top-0 z-40 glass-nav text-slate-100 shadow-xl">
      <div className="max-w-7xl mx-auto px-4 max-[374px]:px-3 sm:px-6 lg:px-8">
        <div className="majal-header-row mj2-nav-pill px-3 sm:px-5 flex items-center justify-between max-sm:flex-nowrap max-sm:min-h-14 max-sm:py-2 sm:h-20 gap-2 sm:gap-4">
          <div className="majal-header-brand flex items-center gap-2 max-[374px]:gap-1.5 sm:gap-3 min-w-0">
            <button onClick={() => onSurfaceChange('PUBLIC')} className="majal-header-brand-button flex items-center gap-2 max-[374px]:gap-1.5 sm:gap-3 text-start group focus:outline-none shrink-0 xl:shrink xl:min-w-0 focus-visible:ring-2 focus-visible:ring-gold-300" aria-label="العودة إلى صفحة مجال العامة">
              <span className="majal-header-brand-mark grid place-items-center w-11 h-11 rounded-2xl bg-white/[0.04] border border-gold-300/15 shrink-0 transition-all duration-200 group-hover:border-gold-300/35 group-hover:bg-gold-500/10">
                <MajalMark size={26} />
              </span>
              <div className="min-w-0">
                <span className="majal-header-wordmark text-xl max-[374px]:text-lg sm:text-2xl font-black majal-wordmark block truncate leading-tight">
                  مجال
                </span>
                <span className="majal-brand-tagline max-lg:hidden text-xs text-slate-400 font-medium whitespace-nowrap">
                  منصة الحاضن التجاري المرخّص
                </span>
              </div>
            </button>

            {IS_DEMO_MODE ? (
              /* Deliberately the loudest chip on the bar. Anyone glancing at a
                 shared screen should be able to tell that none of this inventory,
                 these orders or these payouts are real. */
              <span className="majal-demo-chip inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-black whitespace-nowrap shrink-0 bg-amber-500/15 text-amber-300 border border-amber-400/35">
                <FlaskConical className="w-3.5 h-3.5 max-[374px]:hidden" aria-hidden="true" />
                <span title="بيئة تجريبية — بيانات مصطنعة">تجريبي</span>
                <button
                  type="button"
                  onClick={() => exitDemoMode()}
                  title="الخروج من البيئة التجريبية"
                  aria-label="الخروج من البيئة التجريبية"
                  className="relative hidden xl:grid place-items-center w-6 h-6 rounded-full hover:bg-white/15 transition-colors after:content-[''] after:absolute after:-inset-2.5"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              </span>
            ) : (
              <span className="hidden md:inline-flex xl:hidden 2xl:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-gold-500/10 text-gold-300 border border-gold-300/15">
                <LayoutGrid className="w-3.5 h-3.5" />
                منصة مجال
              </span>
            )}
          </div>

          <nav aria-label="التنقل الرئيسي" className="majal-desktop-nav hidden xl:flex items-center gap-1 glass-card p-1 rounded-2xl border border-white/10">
            {primary.map(s => {
              const isActive = activeSurface === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => onSurfaceChange(s.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-2 px-3 py-2 min-h-10 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 transition-all ${
                    isActive ? 'bg-gold-500 text-slate-950 font-black shadow-sm' : 'text-slate-300 hover:text-slate-100 hover:bg-white/5'
                  }`}
                >
                  {s.icon}
                  <span>{s.labelAr}</span>
                </button>
              );
            })}
            {more.length > 0 && <div className="relative" ref={moreRef}>
              <button
                type="button"
                onClick={() => { setShowMore(v => !v); setShowNotifications(false); setShowRoleDropdown(false); }}
                aria-expanded={showMore}
                className={`flex items-center gap-1.5 px-3 py-2 min-h-10 rounded-xl text-sm font-medium whitespace-nowrap transition-all ${more.some(s => s.id === activeSurface) ? 'majal-more-current' : ''} ${
                  more.some(s => s.id === activeSurface) ? 'bg-gold-500 text-slate-950 font-black shadow-sm' : 'text-slate-300 hover:text-slate-100 hover:bg-white/5'
                }`}
              >
                <span>{more.find(s => s.id === activeSurface)?.labelAr ?? 'المزيد'}</span>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              {showMore && <div className="absolute top-full end-0 mt-2 w-52 bg-ink-700 border border-white/10 rounded-2xl shadow-2xl p-1.5 z-50">
                {more.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => { onSurfaceChange(s.id); setShowMore(false); }}
                    aria-current={activeSurface === s.id ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 px-3 min-h-11 rounded-xl text-sm text-start ${activeSurface === s.id ? 'bg-gold-500/15 text-gold-200 font-bold' : 'text-slate-300 hover:bg-white/5'}`}
                  >
                    {s.icon}
                    <span>{s.labelAr}</span>
                  </button>
                ))}
              </div>}
            </div>}
          </nav>

          <div className="majal-header-actions flex items-center gap-1 sm:gap-2.5 shrink-0">
            {!IS_DEMO_MODE && authStatus === 'LOADING' && <span className="p-2.5 text-gold-300"><MajalLoader size={16} label="جاري التحقق من الجلسة" /></span>}

            {/* Offered only to a visitor with no live session: a signed-in operator
                must log out first, so a real identity never looks at synthetic stock. */}
            {/* أيقونة صامتة: المدخل ثانويّ بجانب زر الدخول، ولا يستحق عبارة. */}
            {!IS_DEMO_MODE && DEMO_AVAILABLE && authStatus === 'ANONYMOUS' && <button
              onClick={() => { void enterDemoMode().then(result => { if (!result.ok) window.alert(result.message ?? 'تعذّر الدخول إلى البيئة التجريبية.'); }); }}
              title="تجربة العرض — بيئة تجريبية ببيانات مصطنعة"
              aria-label="تجربة العرض"
              className="grid place-items-center w-11 h-11 rounded-xl border border-amber-400/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 transition-colors"
            >
              <FlaskConical className="w-4 h-4" aria-hidden="true" />
            </button>}

            {!IS_DEMO_MODE && authStatus === 'ANONYMOUS' && <button
              onClick={onOpenAuth}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl whitespace-nowrap bg-gold-500 text-slate-950 font-black text-xs hover:bg-gold-400 transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>دخول</span>
            </button>}

            {!IS_DEMO_MODE && authStatus === 'AUTHENTICATED' && <div className="flex items-center gap-2 px-2 sm:px-3 py-2 rounded-xl bg-white/5 border border-white/10">
              {/* Name/role are hidden on phones, but security + logout stay reachable. */}
              <span className="grid w-7 h-7 rounded-full bg-gold-500/20 text-gold-300 place-items-center font-black text-xs" aria-hidden="true">{activeUser.name.slice(0, 1)}</span>
              <div className="hidden sm:flex flex-col text-start">
                <span className="max-w-28 truncate text-xs font-bold text-slate-100" title={activeUser.name}>{activeUser.name}</span>
                <span className="text-xs text-gold-300 font-semibold">{activeUser.accountType === 'SUPPLIER' ? 'مورد' : roleLabels[activeUser.role]}</span>
              </div>
              {['SUPER_ADMIN', 'ADMIN'].includes(activeUser.role) && (
                <button
                  onClick={() => onSurfaceChange(activeUser.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN')}
                  className="px-2.5 py-1 rounded-lg bg-gold-500/20 hover:bg-gold-500/30 text-gold-300 text-xs font-bold border border-gold-300/30 transition cursor-pointer"
                  title="الانتقال المباشر للوحة التحكم"
                >
                  لوحة الإدارة
                </button>
              )}
              <button onClick={onOpenSecurity} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer" aria-label="أمان الحساب والمصادقة الثنائية"><Shield className="w-4 h-4" /></button>
              <button onClick={onLogout} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer" aria-label="تسجيل الخروج"><LogOut className="w-4 h-4" /></button>
            </div>}

            {INTEGRATION_SIMULATORS_ENABLED && <button
              onClick={onOpenIntegrations}
              className="flex items-center gap-1.5 px-3 py-2 min-h-10 rounded-xl bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 border border-amber-500/30 text-xs font-bold transition-colors cursor-pointer"
              title="مختبر محاكاة التكاملات المحلية"
            >
              <Zap className="w-4 h-4 text-amber-400" />
              <span className="hidden lg:inline">مختبر الربط</span>
            </button>}

            {AI_ASSISTANT_ENABLED && <button
              onClick={onOpenAiDrawer}
              className={`majal-header-ai ${IS_DEMO_MODE ? 'max-sm:hidden' : ''} flex items-center justify-center gap-1.5 px-3 max-sm:px-0 py-2 min-h-11 min-w-11 max-sm:min-w-10 rounded-xl bg-gold-500/10 text-gold-200 hover:bg-gold-500/15 border border-gold-300/20 text-xs font-medium transition-colors cursor-pointer`}
              title="مساعد مجال الذكي"
              aria-label="مساعد مجال الذكي"
            >
              <Bot className="w-4 h-4 text-gold-300" />
              <span className="hidden 2xl:inline">مساعد مجال</span>
            </button>}

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('majal:open-search'))}
              className="majal-header-search grid place-items-center w-11 h-11 rounded-xl text-slate-300 hover:text-slate-100 hover:bg-white/5 transition-colors"
              aria-label="بحث في مجال"
              data-rail-dup="search"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
            </button>

            <ThemeToggle />

            {(IS_DEMO_MODE || authStatus === 'AUTHENTICATED') && <div className="relative" ref={notificationsRef} data-rail-dup="bell">
              <button
                onClick={() => {
                  const next = !showNotifications;
                  setShowNotifications(next);
                  if (next) {
                    setShowRoleDropdown(false);
                    refreshServerNotifications();
                  }
                }}
                className="grid place-items-center w-11 h-11 rounded-xl text-slate-300 hover:text-slate-100 hover:bg-white/5 transition-colors relative"
                aria-label={unreadCount > 0 ? `فتح التنبيهات: ${unreadCount} غير مقروء` : "فتح التنبيهات"}
                aria-expanded={showNotifications}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && <span aria-hidden="true" className="absolute top-0.5 end-0.5 min-w-4 h-4 px-1 rounded-full bg-gold-500 text-slate-950 text-xs font-black leading-4 text-center tabular-nums">{unreadCount > 99 ? '99+' : unreadCount}</span>}
              </button>

              {showNotifications && (
                <div className="majal-duo-pop fixed inset-x-3 top-[4.5rem] sm:absolute sm:inset-x-auto sm:top-auto sm:end-0 mt-2 sm:w-96 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-6rem)] overflow-y-auto bg-ink-700 sm:bg-ink-700/95 border border-white/10 rounded-2xl shadow-2xl p-4 text-xs text-slate-200 z-50 animate-in fade-in slide-in-from-top-2" data-fade>
                  <div className="font-bold pb-3 mb-3 flex justify-between items-center text-gold-300 border-b border-white/10">
                    <div><span className="block">مركز القرار</span><span className="text-xs text-slate-400 font-medium">الأهم أولاً، والمتكرر يُدمج</span></div>
                    <div className="flex items-center gap-2">
                      {!IS_DEMO_MODE && unreadCount > 0 && <button onClick={() => markAllNotificationsRead().then(() => { setServerNotifications(current => current.map(item => ({ ...item, status: 'READ' }))); setServerUnreadCount(0); }).catch(() => undefined)} className="text-xs text-slate-300 hover:text-white">قرأت الكل</button>}
                      <span className="text-xs text-slate-400">{unreadCount} غير مقروء</span>
                    </div>
                  </div>
                  {!IS_DEMO_MODE && authStatus === 'AUTHENTICATED' && <NativePushSwitch />}
                  <div className="space-y-2.5">
                    {notificationCards.length ? notificationCards.map(item => (
                      <button key={item.id} onClick={() => openNotification(item)} className={`w-full p-3 rounded-xl border text-start transition-colors ${item.status === 'UNREAD' ? 'bg-white/7 border-gold-300/20' : 'bg-white/[0.03] border-white/5 opacity-75'}`}>
                        <span className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-bold text-slate-100">{item.title}</span>
                          <span className={`text-xs px-2 py-0.5 rounded-full ${item.priority === 'URGENT' ? 'bg-rose-500/15 text-rose-200' : item.priority === 'NOW' ? 'bg-gold-500/15 text-gold-200' : 'bg-white/5 text-slate-400'}`}>{item.priority === 'URGENT' ? 'عاجل' : item.priority === 'NOW' ? 'الآن' : item.priority === 'SOON' ? 'قريباً' : 'راقب'}</span>
                        </span>
                        <span className="block text-slate-300 leading-6">{item.body}</span>
                        {item.occurrence_count > 1 && <span className="block mt-1 text-xs text-slate-400">تكرر {item.occurrence_count} مرات وتم دمجه هنا</span>}
                        {'action_label' in item && item.action_label && <span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-gold-300">{item.action_label} <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /></span>}
                      </button>
                    )) : <div className="p-4 rounded-xl bg-white/[0.03] border border-white/5 text-center text-slate-400">لا توجد قرارات معلقة الآن.</div>}
                  </div>
                </div>
              )}
            </div>}

            {IS_DEMO_MODE && <div className="relative" ref={roleMenuRef}>
              <button
                onClick={() => {
                  const next = !showRoleDropdown;
                  setShowRoleDropdown(next);
                  if (next) setShowNotifications(false);
                }}
                className="flex items-center gap-1 sm:gap-2 max-sm:min-h-11 p-1.5 ps-1.5 max-[374px]:p-1 sm:ps-2.5 rounded-2xl bg-ink-700/80 hover:bg-ink-500 border border-white/10 text-xs font-medium transition-colors"
                aria-label="تبديل هوية العرض المحلية"
                aria-expanded={showRoleDropdown}
              >
                <Avatar name={activeUser.name} src={activeUser.avatar} size={32} />
                <div className="text-start hidden 2xl:block max-w-[150px]">
                  <span className="block font-bold text-slate-200 text-xs leading-tight truncate" title={activeUser.name}>{activeUser.name}</span>
                  <span className="block text-xs text-gold-300 truncate">{activeUser.accountType === 'SUPPLIER' ? 'مورد' : roleLabels[activeUser.role]}</span>
                </div>
                <ChevronDown className="hidden sm:block w-3.5 h-3.5 text-slate-400" />
              </button>

              {showRoleDropdown && (
                <div role="menu" aria-label="تبديل هوية العرض المحلية" className="majal-duo-pop fixed inset-x-3 top-[4.5rem] sm:absolute sm:inset-x-auto sm:top-auto sm:end-0 mt-2 sm:w-80 max-w-[calc(100vw-1.5rem)] bg-ink-700 sm:bg-ink-700 border border-white/10 rounded-2xl shadow-2xl p-2 z-50 text-xs text-slate-200 max-h-[calc(100dvh-6rem)] sm:max-h-[70dvh] overflow-y-auto overscroll-contain">
                  <div className="px-2 py-2 text-xs text-slate-400 font-bold border-b border-white/10 mb-1">
                    هوية العرض: مبدع · منشأة · مورد · أدمن · سوبر أدمن
                  </div>
                  {/* Reset lives here at every width; exit is also on the chip itself on desktop. */}
                  <div className="grid grid-cols-2 gap-2 p-1 pb-2 mb-1 border-b border-white/10">
                    <button type="button" role="menuitem" onClick={() => resetDemoData()} className="min-h-11 flex items-center justify-center gap-2 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-200 text-sm font-bold"><RefreshCw className="w-4 h-4" aria-hidden="true" />إعادة التعيين</button>
                    <button type="button" role="menuitem" onClick={() => exitDemoMode()} className="min-h-11 flex items-center justify-center gap-2 rounded-xl bg-white/5 border border-white/10 text-slate-200 text-sm font-bold"><LogOut className="w-4 h-4" aria-hidden="true" />خروج من العرض</button>
                    {/* The narrow header has no room for the assistant beside the demo chip. */}
                    {AI_ASSISTANT_ENABLED && <button type="button" role="menuitem" onClick={() => { setShowRoleDropdown(false); onOpenAiDrawer(); }} className="majal-menu-ai sm:hidden col-span-2 min-h-11 flex items-center justify-center gap-2 rounded-xl bg-gold-500/10 border border-gold-300/30 text-gold-200 text-sm font-bold"><Bot className="w-4 h-4" aria-hidden="true" />مساعد مجال</button>}
                  </div>
                  {store.users.filter(u => !u.role.startsWith('HOST_') || u.role === 'HOST_OWNER').map(u => (
                    <button
                      key={u.id}
                      role="menuitem"
                      disabled={u.status === 'SUSPENDED'}
                      onClick={() => {
                        onUserChange(u);
                        onSurfaceChange(u.accountType === 'SUPPLIER' ? 'SUPPLIER' : roleToSurface(u.role));
                        setShowRoleDropdown(false);
                      }}
                      className={`w-full max-sm:min-h-12 flex items-center justify-between max-sm:gap-2 p-2.5 rounded-xl text-start transition-colors ${u.status === 'SUSPENDED' ? 'opacity-40 cursor-not-allowed' : ''} ${
                        activeUser.id === u.id ? 'bg-gold-500/15 text-gold-200 font-bold border border-gold-300/15' : 'hover:bg-white/5 text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar name={u.name} src={u.avatar} size={32} />
                        <div className="min-w-0 text-start">
                          <span className="block text-sm sm:text-xs font-medium sm:truncate leading-snug" title={u.name}>{u.name}</span>
                          <span className="block text-xs text-slate-400 sm:truncate">{u.accountType === 'SUPPLIER' ? 'مورد' : roleLabels[u.role]}{u.status === 'SUSPENDED' ? ' — موقوف' : ''}</span>
                        </div>
                      </div>
                      {activeUser.id === u.id ? <UserCheck className="w-4 h-4 text-gold-300" /> : <Users className="w-4 h-4 text-slate-400" />}
                    </button>
                  ))}
                </div>
              )}
            </div>}
          </div>
        </div>

        <div ref={mobileNavRef} className="majal-section-rail xl:hidden flex flex-nowrap items-center gap-2 py-2 sm:py-2.5 border-t border-white/10 text-xs overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="أقسام المنصة" data-glass={glassBar ? '' : undefined}>
          {glassBar ? (
            <GlassSectionBar
              theme={glassTheme}
              label="أقسام المنصة"
              active={activeSurface}
              onSelect={id => onSurfaceChange(id as SurfaceType)}
              sections={surfaces.map(s => ({
                id: s.id, long: s.labelAr, short: shortLabels[s.id],
                // Same icon, without its size classes: the glass sizes it.
                icon: React.isValidElement<{ className?: string }>(s.icon) ? React.cloneElement(s.icon, { className: undefined }) : s.icon,
              }))}
            />
          ) : surfaces.map(s => {
            const isActive = activeSurface === s.id;
            return (
              <button
                key={s.id}
                onClick={() => onSurfaceChange(s.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`majal-section-chip flex items-center justify-center gap-1.5 px-3 py-2 min-h-11 rounded-xl whitespace-nowrap shrink-0 text-sm font-medium ${
                  isActive ? 'bg-gold-500 text-slate-950 font-black' : 'bg-white/5 text-slate-300'
                }`}
              >
                {s.icon}
                <span className="majal-chip-long">{s.labelAr}</span>
                <span className="majal-chip-short" aria-hidden="true">{shortLabels[s.id]}</span>
              </button>
            );
          })}
        </div>
      </div>
    {createPortal(
      <NativeAccountSheet
        isOpen={showAccount}
        onClose={() => setShowAccount(false)}
        authStatus={authStatus}
        demo={IS_DEMO_MODE}
        demoAvailable={DEMO_AVAILABLE}
        name={activeUser.name}
        roleLabel={activeUser.accountType === 'SUPPLIER' ? 'مورد' : roleLabels[activeUser.role]}
        isAdmin={['SUPER_ADMIN', 'ADMIN'].includes(activeUser.role)}
        onLogin={onOpenAuth}
        onSecurity={onOpenSecurity}
        onAssistant={AI_ASSISTANT_ENABLED ? onOpenAiDrawer : undefined}
        onLogout={onLogout}
        onAdminPanel={() => onSurfaceChange(activeUser.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN')}
        onEnterDemo={() => { void enterDemoMode().then(result => { if (!result.ok) window.alert(result.message ?? 'تعذّر الدخول إلى البيئة التجريبية.'); }); }}
        onResetDemo={() => resetDemoData()}
        onExitDemo={() => exitDemoMode()}
      />,
      document.body
    )}
    </header>
  );
};
