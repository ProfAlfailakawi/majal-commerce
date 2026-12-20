import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Compass,
  Crown,
  Gauge,
  Globe,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store as StoreIcon,
  Truck,
  X
} from 'lucide-react';
import { store } from '../../lib/store';
import { canAccessSurface, roleLabel } from '../../lib/permissions';
import { SurfaceType } from '../../types/majal';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { tr } from '../../i18n';

type ExperienceMode = 'SIMPLE' | 'GUIDED' | 'EXPERT';

/** Display-only Arabic names for the three detail levels. */
const MODE_LABELS: Record<ExperienceMode, string> = { SIMPLE: tr('مبسّط'), GUIDED: tr('موجّه'), EXPERT: tr('خبير') };

interface ExperienceGuideProps {
  activeSurface: SurfaceType;
  onSurfaceChange: (surface: SurfaceType) => void;
}

const surfaceMeta: Record<SurfaceType, { label: string; icon: React.ReactNode; keywords: string }> = {
  PUBLIC: { label: tr('عن مجال'), icon: <Globe className="w-4 h-4" />, keywords: tr('الرئيسية معلومات home public') },
  SHOWCASE: { label: tr('مشاريع للبيع'), icon: <StoreIcon className="w-4 h-4" />, keywords: tr('بيع مشروع مشاريع للبيع تقبيل showcase business sale') },
  DIRECTORY: { label: tr('دليل الموردين'), icon: <Truck className="w-4 h-4" />, keywords: tr('دليل موردين مورد تغليف بهارات directory suppliers') },
  CONSUMER: { label: tr('السوق والإطلاقات'), icon: <StoreIcon className="w-4 h-4" />, keywords: tr('سوق شراء منتجات consumer market') },
  CREATOR: { label: tr('مساحة المبدع'), icon: <Sparkles className="w-4 h-4" />, keywords: tr('مبدع منتج وصفة creator product recipe') },
  HOST: { label: tr('مساحة المنشأة'), icon: <Building2 className="w-4 h-4" />, keywords: tr('منشأة مصنع مطعم host factory') },
  SUPPLIER: { label: tr('مساحة المورد'), icon: <Truck className="w-4 h-4" />, keywords: tr('مورد توريد مواد تغليف supplier supply') },
  ADMIN: { label: tr('مركز العمليات'), icon: <ShieldCheck className="w-4 h-4" />, keywords: tr('ادمن امتثال نزاعات admin compliance') },
  SUPER_ADMIN: { label: tr('مركز القيادة'), icon: <Crown className="w-4 h-4" />, keywords: tr('سوبر سياسة مستخدمين super admin policy') }
};

/** Platform-neutral shortcut hint: ⌘K on Apple devices, Ctrl K elsewhere. */
export const SHORTCUT_HINT = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Ctrl K';

const preferredModeKey = 'majal_experience_mode_v1';

function deriveNextMove(activeSurface: SurfaceType) {
  const user = store.activeUser;
  if (user.role === 'CREATOR' && user.creatorId) {
    const profile = store.creators.find(item => item.id === user.creatorId);
    const accessRequests = store.recipeGrants.filter(item => item.creatorId === user.creatorId && item.status === 'REQUESTED').length;
    const pendingOffers = store.collaborations.filter(item => item.creatorId === user.creatorId && item.currentOffer?.status === 'PENDING' && item.currentOffer.senderRole === 'HOST').length;
    if (accessRequests) return { eyebrow: tr('قرار يحمي أصولك'), title: tr('راجع {0} طلب وصول', accessRequests), reason: tr('الطلب ينتظر قرارك قبل أن يرى الطرف الآخر تفاصيل إضافية.'), action: tr('راجع الآن'), surface: 'CREATOR' as SurfaceType, signal: accessRequests };
    if (pendingOffers) return { eyebrow: tr('فرصة تجارية'), title: tr('لديك {0} عرض ينتظر الرد', pendingOffers), reason: tr('فتح العرض الآن أقصر طريق لنقل المنتج إلى الاتفاق.'), action: tr('افتح الصفقة'), surface: 'CREATOR' as SurfaceType, signal: pendingOffers };
    if (profile && profile.completionScore < 90) return { eyebrow: tr('ارفع فرص المطابقة'), title: tr('أكمل جواز المبدع'), reason: tr('اكتماله الحالي {0}%؛ البيانات الناقصة تقلل جودة المطابقة.', profile.completionScore), action: tr('أكمل الجواز'), surface: 'CREATOR' as SurfaceType, signal: profile.completionScore };
    if (!store.products.some(item => item.creatorId === user.creatorId)) return { eyebrow: tr('ابدأ من هنا'), title: tr('حوّل فكرتك إلى منتج'), reason: tr('مسار قصير يحفظ الوصفة ويجهزها للمطابقة دون كشف السر.'), action: tr('أنشئ منتجاً'), surface: 'CREATOR' as SurfaceType, signal: 0 };
    return { eyebrow: tr('أفضل خطوة الآن'), title: tr('افحص فرص المطابقة الجديدة'), reason: tr('رتّب الفرص حسب ملاءمة القدرة والهامش قبل بدء أي تفاوض.'), action: tr('افتح الفرص'), surface: 'CREATOR' as SurfaceType, signal: store.matches.length };
  }

  if (user.role.startsWith('HOST_') && user.hostBusinessId) {
    const complianceIssues = store.compliance.filter(item => item.hostBusinessId === user.hostBusinessId && ['EXPIRED', 'EXPIRING_SOON'].includes(item.status)).length;
    const pendingLaunches = store.collaborations.filter(item => item.hostBusinessId === user.hostBusinessId && ['SIGNED', 'PRE_LAUNCH'].includes(item.stage)).length;
    const creatorOffers = store.collaborations.filter(item => item.hostBusinessId === user.hostBusinessId && item.currentOffer?.status === 'PENDING' && item.currentOffer.senderRole === 'CREATOR').length;
    if (complianceIssues) return { eyebrow: tr('يحمي الإطلاق'), title: tr('عالج {0} مستند امتثال', complianceIssues), reason: tr('المستند الناقص قد يوقف بوابة الإطلاق حتى لو كان المنتج جاهزاً.'), action: tr('راجع الجاهزية'), surface: 'HOST' as SurfaceType, signal: complianceIssues };
    if (pendingLaunches) return { eyebrow: tr('أقرب قيمة للإيراد'), title: tr('أكمل {0} بوابة إطلاق', pendingLaunches), reason: tr('هذه التعاونات تجاوزت التفاوض؛ إغلاق المتطلبات ينقلها إلى السوق.'), action: tr('أكمل الإطلاق'), surface: 'HOST' as SurfaceType, signal: pendingLaunches };
    if (creatorOffers) return { eyebrow: tr('قرار ينتظرك'), title: tr('راجع {0} عرض مقابل', creatorOffers), reason: tr('الرد السريع يحافظ على زخم الصفقة ويقلل دورة التفاوض.'), action: tr('راجع العرض'), surface: 'HOST' as SurfaceType, signal: creatorOffers };
    return { eyebrow: tr('أفضل خطوة الآن'), title: tr('اكتشف منتجاً مناسباً لقدراتك'), reason: tr('ابدأ من القدرة التشغيلية والهامش، ثم افتح الوصفة بالمستوى اللازم فقط.'), action: tr('افتح الاكتشاف'), surface: 'HOST' as SurfaceType, signal: store.matches.length };
  }

  if (user.accountType === 'SUPPLIER' && user.supplierId) {
    return { eyebrow: tr('مساحة المورد'), title: tr('حدّث التوريد أو أرسل فرصة كويتية'), reason: tr('عروض التوريد والوظائف تبقى في مسار مستقل وواضح، وكل إعلان توظيف يمر باعتماد الإدارة.'), action: tr('افتح مساحة المورد'), surface: 'SUPPLIER' as SurfaceType, signal: 1 };
  }

  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
    const openDisputes = store.disputes.filter(item => ['OPEN', 'UNDER_INVESTIGATION'].includes(item.status)).length;
    const complianceIssues = store.compliance.filter(item => ['EXPIRED', 'EXPIRING_SOON'].includes(item.status)).length;
    if (openDisputes) return { eyebrow: tr('أعلى مخاطرة الآن'), title: tr('احسم {0} حالة نزاع', openDisputes), reason: tr('رتّبتها مجال حسب أثرها على المستخدم والإطلاق، لا حسب وقت وصولها فقط.'), action: tr('افتح الحالات'), surface: 'ADMIN' as SurfaceType, signal: openDisputes };
    if (complianceIssues) return { eyebrow: tr('منع استباقي'), title: tr('تابع {0} وثيقة امتثال', complianceIssues), reason: tr('المعالجة المبكرة تمنع توقف الإطلاقات في آخر لحظة.'), action: tr('راجع الامتثال'), surface: 'ADMIN' as SurfaceType, signal: complianceIssues };
    if (user.role === 'SUPER_ADMIN') return { eyebrow: tr('نبض المنصة'), title: tr('راجع الجاهزية والسياسة'), reason: tr('ابدأ بالاختناق الذي يؤثر في أكبر عدد من الصفقات قبل تعديل أي سياسة.'), action: tr('افتح القيادة'), surface: 'SUPER_ADMIN' as SurfaceType, signal: store.users.length };
    return { eyebrow: tr('المنصة مستقرة'), title: tr('راجع سجل التدقيق الاستثنائي'), reason: tr('لا توجد حالة حرجة؛ ركز على الأنماط غير المعتادة بدلاً من كل الأحداث.'), action: tr('افتح العمليات'), surface: 'ADMIN' as SurfaceType, signal: store.auditLogs.length };
  }

  const liveLaunches = store.launches.filter(item => item.status === 'LIVE' || item.status === 'PERMANENT').length;
  return activeSurface === 'CONSUMER'
    ? { eyebrow: tr('اكتشاف بدون ضجيج'), title: liveLaunches ? (liveLaunches === 1 ? tr('استكشف إطلاقًا واحدًا متاحًا') : liveLaunches === 2 ? tr('استكشف إطلاقين متاحين') : liveLaunches <= 10 ? tr('استكشف {0} إطلاقات متاحة', liveLaunches) : tr('استكشف {0} إطلاقًا متاحًا', liveLaunches)) : tr('كن أول من يعرف الإطلاق القادم'), reason: liveLaunches ? tr('المنتجات الحية فقط؛ لا بطاقات وهمية ولا وعود غير متاحة.') : tr('لا يوجد إطلاق حي الآن، لذلك لن نطلب منك البحث في سوق فارغ.'), action: tr('استكشف السوق'), surface: 'CONSUMER' as SurfaceType, signal: liveLaunches }
    : { eyebrow: tr('أقصر طريق للفهم'), title: tr('شاهد الرحلة من الابتكار إلى السوق'), reason: tr('ابدأ بصرياً، ثم انتقل للمساحة التي تخصك عندما تكون جاهزاً.'), action: tr('ابدأ من السوق'), surface: 'CONSUMER' as SurfaceType, signal: 6 };
}

const CommandPalette: React.FC<{ open: boolean; onClose: () => void; onSurfaceChange: (surface: SurfaceType) => void }> = ({ open, onClose, onSurfaceChange }) => {
  const dialogRef = useDialogBehavior<HTMLDivElement>(open, onClose);
  const [query, setQuery] = useState('');
  const actions = useMemo(() => Object.entries(surfaceMeta)
    .filter(([surface]) => canAccessSurface(store.activeUser, surface as SurfaceType))
    .map(([surface, meta]) => ({ surface: surface as SurfaceType, ...meta })), [store.activeUser.id, store.activeUser.role, store.activeUser.accountType]);
  const normalized = query.trim().toLowerCase();
  const filtered = actions.filter(item => !normalized || `${item.label} ${item.keywords}`.toLowerCase().includes(normalized));
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/80 backdrop-blur-md flex items-start justify-center p-4 pt-[12vh]" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="command-title" className="w-full max-w-xl glass-panel rounded-[28px] border border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 p-4 border-b border-white/10">
          <Search className="w-5 h-5 text-gold-300" />
          <label htmlFor="majal-command-search" id="command-title" className="sr-only">{tr('ابحث عن وجهتك أو المهمة')}</label>
          <input id="majal-command-search" value={query} onChange={event => setQuery(event.target.value)} placeholder={tr('اكتب: السوق، وصفة، امتثال، قيادة…')} className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-400 outline-none focus-visible:ring-2 focus-visible:ring-gold-300" />
          <button onClick={onClose} aria-label={tr('إغلاق الأوامر')} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-2 max-h-[55dvh] overflow-y-auto">
          {filtered.map(item => <button key={item.surface} onClick={() => { onSurfaceChange(item.surface); onClose(); }} className="w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl text-start hover:bg-white/5 transition-colors">
            <span className="flex items-center gap-3"><span className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 grid place-items-center text-gold-300">{item.icon}</span><span><span className="block text-sm font-bold text-slate-100">{item.label}</span><span className="block text-xs text-slate-400 mt-1">{tr('متاح لدور')} {store.activeUser.accountType === 'SUPPLIER' ? tr('مورد') : roleLabel(store.activeUser.role)}</span></span></span>
            <ArrowLeft className="w-4 h-4 text-slate-400" />
          </button>)}
          {!filtered.length && <div className="p-8 text-center text-sm text-slate-400">{tr('لا توجد وجهة متاحة بهذه العبارة.')}</div>}
        </div>
      </div>
    </div>
  );
};

export const ExperienceGuide: React.FC<ExperienceGuideProps> = ({ activeSurface, onSurfaceChange }) => {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mode, setMode] = useState<ExperienceMode>(() => {
    if (typeof window === 'undefined') return 'GUIDED';
    const saved = sessionStorage.getItem(preferredModeKey);
    return saved === 'SIMPLE' || saved === 'EXPERT' ? saved : 'GUIDED';
  });
  const nextMove = deriveNextMove(activeSurface);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(current => !current);
      }
    };
    // The phone header carries its own search icon (the guide strip is folded away there).
    const openSearch = () => setPaletteOpen(true);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('majal:open-search', openSearch);
    return () => { window.removeEventListener('keydown', handleKey); window.removeEventListener('majal:open-search', openSearch); };
  }, []);

  useEffect(() => {
    if (!store.guardNotice) return;
    const timer = window.setTimeout(() => store.dismissGuardNotice(), 6_000);
    return () => window.clearTimeout(timer);
  }, [store.guardNotice?.occurredAt]);

  const cycleMode = () => {
    const next = mode === 'SIMPLE' ? 'GUIDED' : mode === 'GUIDED' ? 'EXPERT' : 'SIMPLE';
    setMode(next);
    sessionStorage.setItem(preferredModeKey, next);
  };

  return (
    <>
      <section aria-label={tr('التوجيه الذكي')} className="majal-guide relative z-20 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-3">
        <div className="rounded-2xl border border-gold-300/15 bg-gold-500/[0.05] px-3.5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <span className="w-10 h-10 shrink-0 rounded-xl bg-gold-500/15 border border-gold-300/20 grid place-items-center text-gold-300"><Compass className="w-5 h-5" /></span>
            <div className="min-w-0">
              <span className="majal-guide-eyebrow block text-xs font-black text-gold-300">{nextMove.eyebrow}</span>
              <span className="block text-sm font-black text-slate-100 sm:truncate" title={nextMove.title}>{nextMove.title}</span>
              {mode !== 'SIMPLE' && <span className="majal-guide-reason block text-xs text-slate-400 mt-1 leading-5" title={nextMove.reason}>{nextMove.reason}</span>}
              {mode === 'EXPERT' && <span className="inline-flex mt-1 text-xs text-sky-300">{tr('إشارة السياق:')} {nextMove.signal} {tr('· السطح الحالي:')} {surfaceMeta[activeSurface].label}</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <button onClick={cycleMode} className="px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-300 hover:text-white flex items-center gap-1.5" aria-label={tr('مستوى التفاصيل: {0}. اضغط للتبديل بين مبسّط وموجّه وخبير', MODE_LABELS[mode])} title={tr('مستوى التفاصيل: مبسّط / موجّه / خبير')}><Gauge className="w-4 h-4" /><span className="text-xs font-bold">{MODE_LABELS[mode]}</span></button>
            <button data-rail-dup="search" onClick={() => setPaletteOpen(true)} className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-300 hover:text-white text-xs font-bold flex items-center gap-2"><Search className="w-4 h-4" /><span>{tr('بحث')}</span><kbd className="hidden lg:inline text-slate-400 font-sans" dir="ltr">{SHORTCUT_HINT}</kbd></button>
            {!(activeSurface === 'PUBLIC' && nextMove.surface === 'CONSUMER') && <button onClick={() => onSurfaceChange(nextMove.surface)} className="px-4 py-2.5 rounded-xl bg-gold-500 text-slate-950 text-xs font-black flex items-center gap-2 whitespace-nowrap hover:bg-gold-400"><span>{nextMove.action}</span><ArrowLeft className="w-4 h-4" /></button>}
          </div>
        </div>
      </section>

      {store.guardNotice && <div role="alert" aria-live="assertive" className="majal-duo-toast fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] start-5 z-[95] w-[min(420px,calc(100vw-2.5rem))] rounded-2xl bg-ink-600/98 border border-rose-400/25 shadow-2xl p-4 flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-300 grid place-items-center shrink-0"><ShieldAlert className="w-5 h-5" /></span>
        <div className="flex-1"><span className="block text-xs font-black text-slate-100">{tr('منعت مجال هذه الخطوة')}</span><span className="block mt-1 text-xs leading-6 text-slate-300">{store.guardNotice.message}</span></div>
        <button onClick={() => store.dismissGuardNotice()} aria-label={tr('إغلاق سبب المنع')} className="p-1.5 text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
      </div>}

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onSurfaceChange={onSurfaceChange} />
    </>
  );
};
