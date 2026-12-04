import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Rocket,
  CheckCircle2,
  Circle,
  AlertTriangle,
  ShieldCheck,
  Play,
  LockKeyhole,
  RefreshCw,
  BadgeCheck
} from 'lucide-react';
import { store } from '../../lib/store';
import { LaunchGateChecklist, Collaboration } from '../../types/majal';
import { MajalLoader } from '../brand/MajalLoader';
import { StatusPill } from '../common/StatusPill';
import { DnaRing } from '../dna/DnaKit';
import { ProductImage } from '../common/ProductImage';
import { publicProductImage } from '../../lib/productImage';
import { formatOpening } from '../consumer/LaunchCountdown';

interface LaunchGateManagerProps {
  collaboration: Collaboration;
}

const manualKeys: (keyof LaunchGateChecklist)[] = [
  'productionRecipeApproved',
  'productNamePriceApproved',
  'packagingDataCompleted',
  'productionLocationSelected',
  'settlementConfigApproved'
];

export const LaunchGateManager: React.FC<LaunchGateManagerProps> = ({ collaboration }) => {
  const [, setTick] = useState(0);
  useEffect(() => store.subscribe(() => setTick(t => t + 1)), []);

  const gate = store.getLaunchGate(collaboration.id);
  const canOperate = ['HOST_OWNER', 'HOST_OPERATIONS'].includes(store.activeUser.role) && store.activeUser.hostBusinessId === collaboration.hostBusinessId;
  const hasLaunch = !!(collaboration.activeLaunch || store.launches.find(l => l.collaborationId === collaboration.id));
  const liveLaunch = store.launches.find(l => l.collaborationId === collaboration.id && (l.status === 'LIVE' || l.status === 'PERMANENT'))
    || (collaboration.activeLaunch && ['LIVE', 'PERMANENT'].includes(collaboration.activeLaunch.status) ? collaboration.activeLaunch : undefined);
  const product = store.products.find(p => p.id === collaboration.productId);
  const [isLaunching, setIsLaunching] = useState(false);
  // Optional scheduled opening, typed as Kuwait wall-clock time (UTC+3, no daylight saving).
  const [opensLocal, setOpensLocal] = useState('');
  const [opensError, setOpensError] = useState('');
  const kuwaitWallClock = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 16);

  const itemsConfig: { key: keyof Omit<LaunchGateChecklist, 'allRequirementsPassed'>; label: string; desc: string; source: 'SYSTEM' | 'HOST' }[] = [
    { key: 'hostVerified', label: 'التحقق من المنشأة المرخّصة', desc: 'مشتق آليًا من حالة التحقق الخاصة بالمنشأة.', source: 'SYSTEM' },
    { key: 'requiredDocsValid', label: 'صلاحية مستندات الامتثال', desc: 'يحسبها النظام من المستندات وتواريخ الانتهاء.', source: 'SYSTEM' },
    { key: 'contractSigned', label: 'العقد موقع بالكامل', desc: 'لا يمكن تجاوزه يدويًا؛ يعتمد على حالة العقد الفعلية.', source: 'SYSTEM' },
    { key: 'productionRecipeApproved', label: 'اعتماد نسخة الإنتاج', desc: 'قرار تشغيلي من المالك أو فريق التشغيل بعد المختبر.', source: 'HOST' },
    { key: 'productNamePriceApproved', label: 'اعتماد الاسم والسعر', desc: 'تأكيد الاسم التجاري وسعر الإطلاق النهائي.', source: 'HOST' },
    { key: 'allergensCompleted', label: 'بيانات الحساسية مكتملة', desc: 'يحسبها النظام من بيانات المنتج المسجلة.', source: 'SYSTEM' },
    { key: 'packagingDataCompleted', label: 'اعتماد التغليف والحفظ', desc: 'تأكيد جاهزية العبوة وتعليمات الحفظ والتداول.', source: 'HOST' },
    { key: 'productionLocationSelected', label: 'تحديد موقع الإنتاج', desc: 'تأكيد فرع أو مطبخ الإنتاج المسؤول.', source: 'HOST' },
    { key: 'branchAvailabilitySelected', label: 'تحديد الفروع المتاحة', desc: 'مشتق من فروع الإطلاق الفعلية.', source: 'SYSTEM' },
    { key: 'settlementConfigApproved', label: 'اعتماد إعدادات المستحقات', desc: 'تأكيد نسب الأطراف وآلية التسوية دون إنشاء محفظة مالية افتراضية.', source: 'HOST' },
    { key: 'photosReady', label: 'الوسائط جاهزة', desc: 'يحسبها النظام من صور المنتج الموجودة.', source: 'SYSTEM' }
  ];

  const completedItems = gate ? itemsConfig.filter(item => gate[item.key]).length : 0;
  const isAllReady = !!gate?.allRequirementsPassed;

  // When the last requirement completes, the checked items calmly compress
  // toward the ready state instead of any celebratory effect.
  const wasAllReady = useRef(isAllReady);
  const [justBecameReady, setJustBecameReady] = useState(false);
  useEffect(() => {
    if (isAllReady && !wasAllReady.current) {
      setJustBecameReady(true);
      const timer = window.setTimeout(() => setJustBecameReady(false), 800);
      wasAllReady.current = isAllReady;
      return () => window.clearTimeout(timer);
    }
    wasAllReady.current = isAllReady;
  }, [isAllReady]);

  const readinessLabel = useMemo(() => {
    if (!gate) return 'غير مهيأ';
    if (isAllReady) return 'جاهز للإطلاق';
    if (completedItems >= 8) return 'قريب جدًا';
    if (completedItems >= 5) return 'قيد التجهيز';
    return 'يحتاج تجهيز';
  }, [gate, isAllReady, completedItems]);

  const handlePrepare = async () => {
    await Promise.resolve(store.prepareLaunch(collaboration.id));
  };

  const handleToggle = async (key: keyof LaunchGateChecklist) => {
    if (!gate || !manualKeys.includes(key) || !canOperate) return;
    await Promise.resolve(store.setLaunchGateItem(collaboration.id, key, !gate[key]));
  };

  const handleLaunch = async () => {
    if (isLaunching) return;
    setOpensError('');
    let opensAt: string | undefined;
    if (opensLocal) {
      const at = Date.parse(`${opensLocal}:00+03:00`);
      const ahead = at - Date.now();
      if (!Number.isFinite(at) || ahead < 2 * 60_000 || ahead > 60 * 86_400_000) { setOpensError('وقت الفتح يجب أن يكون بعد دقيقتين على الأقل وخلال 60 يومًا.'); return; }
      opensAt = new Date(at).toISOString();
    }
    setIsLaunching(true);
    try {
      await Promise.resolve(store.activateLaunch(collaboration.id, opensAt));
    } finally {
      setIsLaunching(false);
    }
  };

  return (
    <section className="glass-panel rounded-3xl border border-white/10 p-6 space-y-6 text-slate-100">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Rocket className="w-5 h-5 text-gold-300" />
            <h3 className="font-black text-lg text-slate-100">بوابة الإطلاق الحقيقية</h3>
          </div>
          <p className="text-xs text-slate-400 leading-6 max-w-3xl">
            الشروط الرقابية تُشتق من البيانات الفعلية، والشروط التشغيلية فقط يمكن اعتمادها يدويًا. لا يوجد زر قادر على تجاوز العقد أو الترخيص أو بيانات الحساسية.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="glass-card px-4 py-3 rounded-2xl border border-white/10 min-w-[130px] text-center">
            <span className="text-xs text-slate-400 block">الجاهزية</span>
            <DnaRing className="grid! mx-auto my-1.5" value={completedItems} max={itemsConfig.length} size={56} stroke={5} ariaLabel={`الجاهزية ${completedItems} من ${itemsConfig.length}`} />
            <span className="text-base font-black text-gold-300"><bdi dir="ltr">{completedItems} / {itemsConfig.length}</bdi></span>
            <span className="text-xs text-slate-400 block mt-1">{readinessLabel}</span>
          </div>
          {!hasLaunch && canOperate && (
            <button onClick={handlePrepare} className="px-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-xs font-black hover:bg-white/10 flex items-center gap-2">
              <RefreshCw className="w-4 h-4" /> تجهيز سجل الإطلاق
            </button>
          )}
        </div>
      </div>

      {!gate ? (
        <div className="rounded-2xl p-6 bg-amber-500/10 border border-amber-400/20 text-sm text-amber-200 leading-7">
          يجب أولًا إنشاء سجل إطلاق بعد اكتمال التفاوض والعقد. لا يتم افتراض جاهزية الإطلاق تلقائيًا.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3 sm:[&>*:last-child:nth-child(odd)]:col-span-2">
          {itemsConfig.map(item => {
            const checked = gate[item.key];
            const manual = item.source === 'HOST';
            const interactive = manual && canOperate;
            return (
              <button
                type="button"
                key={item.key}
                onClick={() => handleToggle(item.key)}
                disabled={!interactive}
                className={`p-4 rounded-2xl text-start transition-all flex items-start gap-3 border ${
                  checked
                    ? 'bg-emerald-500/8 border-emerald-400/20 text-slate-100'
                    : 'bg-white/4 border-white/8 text-slate-400'
                } ${interactive ? 'hover:border-gold-300/30 cursor-pointer' : 'cursor-default'} ${
                  checked && justBecameReady ? 'majal-gate-converge' : ''
                }`}
              >
                <div className="mt-0.5">
                  {checked ? <CheckCircle2 className="w-5 h-5 text-emerald-300" /> : <Circle className="w-5 h-5 text-slate-400" />}
                </div>
                <div className="space-y-1 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="block font-bold text-xs text-slate-100">{item.label}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-black border ${manual ? 'bg-gold-500/10 border-gold-300/20 text-gold-300' : 'bg-sky-500/10 border-sky-400/20 text-sky-300'}`}>
                      {manual ? 'قرار تشغيلي' : 'مشتق آليًا'}
                    </span>
                  </div>
                  <span className="block text-xs text-slate-400 leading-5">{item.desc}</span>
                </div>
                {!interactive && <LockKeyhole className="w-4 h-4 text-slate-400 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}

      {liveLaunch ? (
        /* The ready state itself becomes the Live product card — real data, no confetti. */
        <div key={liveLaunch.id} className="pt-4 border-t border-white/10">
          <div className="majal-settle-in rounded-2xl border border-emerald-400/25 bg-emerald-500/8 p-4 flex flex-col sm:flex-row sm:items-center gap-4">
            {product && (
              <ProductImage src={publicProductImage(product)} art={{ name: product.publicName, category: product.category }} alt={product.publicName} loading="lazy" markSize={30} className="w-16 h-16 rounded-2xl object-cover ring-1 ring-emerald-400/30 shrink-0" />
            )}
            <div className="flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-black text-sm text-slate-100">{product?.publicName || liveLaunch.title}</h4>
                {product && <StatusPill status={product.status} />}
              </div>
              <p className="text-xs text-slate-400 leading-5">
                {Date.parse(liveLaunch.startDate) > Date.now()
                  ? <>الإطلاق مجدول — يفتح {formatOpening(liveLaunch.startDate)} بسعر {liveLaunch.sellingPriceKwd.toFixed(3)} د.ك. يراه الجمهور بعدّ تنازلي ولا يُقبل طلب قبل الفتح.</>
                  : <>المنتج الآن {liveLaunch.status === 'PERMANENT' ? 'إطلاق دائم' : 'إطلاق حيّ'} — سعر البيع {liveLaunch.sellingPriceKwd.toFixed(3)} د.ك
                {liveLaunch.startDate ? ` — منذ ${new Date(liveLaunch.startDate).toLocaleDateString('ar-KW-u-nu-latn')}` : ''}</>}
              </p>
            </div>
            <div className="flex items-center gap-2 text-emerald-300 text-xs font-black shrink-0">
              <BadgeCheck className="w-4 h-4" />
              <span>{liveLaunch.status === 'PERMANENT' ? 'إطلاق دائم' : 'إطلاق نشط'}</span>
            </div>
          </div>
        </div>
      ) : (
      <div className="pt-4 border-t border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-2 text-xs">
          {isAllReady ? (
            <span key="ready" className="majal-settle-in flex items-start gap-2"><ShieldCheck className="w-4 h-4 text-emerald-300 mt-0.5" /><span className="text-emerald-300 font-bold">جميع المتطلبات اجتازت البوابة. يمكن تحويل الإطلاق إلى إطلاق حيّ.</span></span>
          ) : (
            <><AlertTriangle className="w-4 h-4 text-amber-300 mt-0.5" /><span className="text-amber-200">الإطلاق مقفول حتى تكتمل جميع المتطلبات النظامية والتشغيلية.</span></>
          )}
        </div>

        {canOperate && isAllReady && (
          <div className="text-xs space-y-1.5 md:max-w-xs">
            <label htmlFor="launch-opens-at" className="block font-black text-slate-200">افتح الإطلاق في وقت محدد <span className="font-normal text-slate-400">(اختياري)</span></label>
            <input
              id="launch-opens-at" type="datetime-local" value={opensLocal} min={kuwaitWallClock(Date.now() + 3 * 60_000)}
              onChange={event => { setOpensLocal(event.target.value); setOpensError(''); }}
              className="w-full glass-input rounded-xl px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300"
            />
            <p className="text-slate-400 leading-5">بتوقيت الكويت. يظهر الإطلاق للجمهور بعدّ تنازلي، وننبّه المنتظرين والمتابعين قبل الفتح بساعة وعند الفتح. اتركه فارغًا ليفتح الآن.</p>
            {opensError && <p role="alert" className="text-rose-300 font-bold">{opensError}</p>}
          </div>
        )}

        <button
          onClick={handleLaunch}
          disabled={!isAllReady || !canOperate || isLaunching}
          aria-busy={isLaunching}
          className={`px-6 py-3.5 rounded-2xl font-black text-xs transition-all flex items-center gap-2 ${
            isAllReady && canOperate
              ? 'bg-gradient-to-r from-emerald-500 to-emerald-400 text-slate-950 hover:brightness-110 shadow-xl'
              : 'bg-white/5 text-slate-400 cursor-not-allowed border border-white/10'
          }`}
        >
          {isLaunching ? <MajalLoader size={16} label="جاري تفعيل الإطلاق…" /> : isAllReady ? <BadgeCheck className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          <span>{isLaunching ? 'جاري التفعيل…' : canOperate ? (opensLocal ? 'جدولة فتح الإطلاق' : 'تحويل المنتج إلى الإطلاق الحي') : 'المشاهدة فقط حسب صلاحيتك'}</span>
        </button>
      </div>
      )}
    </section>
  );
};
