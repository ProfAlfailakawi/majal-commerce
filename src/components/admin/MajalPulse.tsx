import React from 'react';
import {
  Activity,
  ArrowUpLeft,
  Building2,
  CircleAlert,
  FileSignature,
  FlaskConical,
  Radar,
  Sparkles,
  TrendingUp,
  WalletCards
} from 'lucide-react';
import { store } from '../../lib/store';
import { useAdminOverview } from '../../lib/adminOverview';
import { DnaDraw, dnaDrawDelay } from '../dna/DnaKit';
import { tr } from '../../i18n';

export const MajalPulse: React.FC = () => {
  const overview = useAdminOverview();
  if (!overview) return null;
  const strongMatches = store.matches.filter(m => m.matchScore.overallScore >= store.policy.strongMatchThreshold).length;
  const pulse = { ...overview.pulse, strongMatches, economicValue: overview.pulse.economicValueFils / 1000, creatorValue: overview.pulse.creatorValueFils / 1000 };

  const funnel = [
    { label: tr('مبدعون متاحون'), detail: tr('جاهزون للمطابقة'), value: pulse.creatorsAvailable, icon: <Sparkles className="w-4 h-4" />, tone: 'text-emerald-300', bar: 'bg-emerald-400/70' },
    { label: tr('مطابقات قوية'), detail: tr('{0}% فأعلى', store.policy.strongMatchThreshold), value: pulse.strongMatches, icon: <Radar className="w-4 h-4" />, tone: 'text-sky-300', bar: 'bg-sky-400/70' },
    { label: tr('في المختبر'), detail: tr('تذوق أو تطوير'), value: pulse.labs, icon: <FlaskConical className="w-4 h-4" />, tone: 'text-violet-300', bar: 'bg-violet-400/70' },
    { label: tr('قريبة من الإطلاق'), detail: tr('عقد / ما قبل الإطلاق'), value: pulse.contractPipeline, icon: <FileSignature className="w-4 h-4" />, tone: 'text-fuchsia-300', bar: 'bg-fuchsia-400/70' },
    { label: tr('منتجات حية'), detail: tr('تباع الآن'), value: pulse.liveProducts, icon: <TrendingUp className="w-4 h-4" />, tone: 'text-emerald-300', bar: 'bg-emerald-400/70' }
  ];
  const funnelMax = Math.max(1, ...funnel.map(f => f.value));

  const cards = [
    { label: tr('منشآت متحققة'), value: pulse.verifiedHosts, detail: tr('قادرة على الاحتضان'), icon: <Building2 className="w-5 h-5" />, tone: 'text-gold-300' },
    { label: tr('تحتاج تدخلًا'), value: pulse.attention, detail: tr('نزاع أو امتثال'), icon: <CircleAlert className="w-5 h-5" />, tone: pulse.attention ? 'text-rose-300' : 'text-slate-400' },
    { label: tr('قيمة اقتصادية'), value: tr('{0} د.ك', pulse.economicValue.toFixed(3)), detail: tr('حقوق مبدعين {0} د.ك', pulse.creatorValue.toFixed(3)), icon: <WalletCards className="w-5 h-5" />, tone: 'text-gold-300' }
  ];

  return (
    <section className="glass-panel rounded-[28px] p-5 md:p-6 border border-white/10 relative overflow-hidden">
      <div className="majal-glow -top-[17rem] -end-16 w-[40rem] h-[40rem]" style={{ '--glow': 'rgba(52,211,153,0.08)' } as React.CSSProperties} />
      <div className="relative z-10 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 text-emerald-300 text-xs font-black"><Activity className="w-4 h-4" /> {tr('نبض مجال')}</div>
            <h2 className="text-xl md:text-2xl font-black mt-2">{tr('نبض مجال — السوق كله في شاشة واحدة')}</h2>
            <p className="text-xs text-slate-400 mt-2 leading-6">{tr('من العرض والطلب إلى الإطلاق والقيمة، مع إبراز ما يحتاج تدخّلًا.')}</p>
          </div>
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/20 text-xs text-emerald-300 font-bold">
            <ArrowUpLeft className="w-4 h-4" /> {tr('لقطة تشغيلية حية من بيانات المنصة')}
          </div>
        </div>

        <DnaDraw as="ol" draw="pulse-funnel" aria-label={tr('مسار الصفقات من المبدعين إلى الإطلاق')} className="rounded-2xl p-4 bg-slate-950/35 border border-white/10 space-y-2.5">
          {funnel.map((step, fi) => (
            <li key={step.label} className="flex flex-wrap md:flex-nowrap items-center gap-x-3 gap-y-1.5 text-xs">
              <span className={`order-1 flex items-center gap-1.5 md:w-40 shrink-0 font-bold text-slate-200`}><span className={step.tone} aria-hidden="true">{step.icon}</span>{step.label}</span>
              <span className="order-3 hidden md:block w-40 shrink-0 text-slate-400">{step.detail}</span>
              <span className="order-4 basis-full md:basis-auto md:flex-1 h-3 rounded-full bg-white/5 overflow-hidden" aria-hidden="true"><span className={`block h-full rounded-full dna-draw-bar ${step.bar}`} style={{ width: `${(step.value / funnelMax) * 100}%`, ...dnaDrawDelay(fi) }} /></span>
              <strong className={`order-2 min-w-10 text-start font-mono text-base ${step.tone}`}>{step.value}</strong>
            </li>
          ))}
        </DnaDraw>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {cards.map((card, index) => (
            <div key={index} className="majal-rise max-sm:last:col-span-2 rounded-2xl p-4 bg-slate-950/35 border border-white/10 hover:border-white/20 transition-colors">
              <div className={`${card.tone}`}>{card.icon}</div>
              <div className={`mt-3 text-xl md:text-2xl font-black ${card.tone} font-mono`}>{card.value}</div>
              <div className="text-xs font-bold text-slate-200 mt-1">{card.label}</div>
              <div className="text-xs text-slate-400 mt-1">{card.detail}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
