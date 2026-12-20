import React from 'react';
import {
  Building2,
  Store,
  ChevronLeft,
  Coins,
  Users,
  Tag
} from 'lucide-react';
import { SurfaceType, UserRole } from '../../types/majal';
import { store } from '../../lib/store';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { DemoEntryButton } from '../common/DemoEntryButton';
import { JourneyInfographic } from './JourneyInfographic';
import { Overture, shouldPlayOverture } from './Overture';
import { journeyStages } from '../../data/journey';
import { PRODUCT_CATEGORIES } from '../../data/catalog';
import { ProductArt } from '../common/ProductArt';
import { tr } from '../../i18n';

interface PublicLandingProps {
  onSurfaceChange: (surface: SurfaceType) => void;
}

export const PublicLanding: React.FC<PublicLandingProps> = ({ onSurfaceChange }) => {
  // The white-room overture. Decided once, synchronously, before first paint:
  // if it plays, the in-hero entrance below is held on its opening frame and
  // released as the veil lifts, so the two read as one continuous sequence.
  // Gated off (repeat session, reduced motion), nothing here exists and the
  // page renders exactly as it always has.
  const [overture, setOverture] = React.useState(() => (shouldPlayOverture() ? { mounted: true, hold: true } : { mounted: false, hold: false }));
  const releaseHold = React.useCallback(() => setOverture(o => ({ ...o, hold: false })), []);
  const dismissOverture = React.useCallback(() => setOverture({ mounted: false, hold: false }), []);

  const openDemoRole = (role: UserRole, surface: SurfaceType) => {
    if (!IS_DEMO_MODE) return;
    const user = store.users.find(u => u.role === role && u.status !== 'SUSPENDED');
    // Navigate only once the identity actually changed. Calling onSurfaceChange after a
    // failed switch evaluates the permission check against the OLD user, which silently
    // bounces back to PUBLIC and reads to the visitor as a dead button.
    if (!user || !store.setUser(user)) return;
    onSurfaceChange(surface);
  };

  // Facts about the model, stated as figures. No invented metrics.
  const trust = [
    { value: '3', label: tr('مستويات إفصاح') },
    { value: '100%', label: tr('إنتاج عبر منشأة مرخّصة') },
    { value: '0', label: tr('عمولة على بوابة البيع') }
  ];

  return (
    <div className={`majal-spread max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-6 space-y-16 ${overture.hold ? 'majal-overture-hold' : ''}`}>
      {overture.mounted && <Overture onReveal={releaseHold} onDone={dismissOverture} />}
      {/* v2 hero: one cream stage. Copy and journey stages are the app's canonical text;
          the arch card's progress and the earnings card are an explicitly labelled
          illustration, never a user's real data. */}
      <section aria-labelledby="mj2-title" className="majal-leaf-opener mj2-hero relative overflow-hidden rounded-[32px]">
        <span aria-hidden="true" className="mj2-glow" />
        <div className="mj2-grid relative">
          <div className="majal-hero-copy mj2-copy">
            <span className="mj2-eyebrow">{tr('للمبدعين والمطاعم والمخابز والمصانع الغذائية في الكويت')}</span>
            <h1 id="mj2-title" className="mj2-h1">{tr('حوّل الموهبة إلى')} <span className="mj2-h1-gold">{tr('منتج تجاري حقيقي')}</span></h1>
            <p className="mj2-lead">{tr('المبدع يملك الوصفة، المنشأة المرخّصة تحتضن وتطلق، المورد يجهّز، والسوق يقيس الطلب — في مسار واحد. فكرتك محمية، وحقك واضح في كل بيعة.')}</p>

            {IS_DEMO_MODE ? <div className="mj2-actions">
              <button type="button" onClick={() => openDemoRole('CREATOR', 'CREATOR')} className="mj2-btn-primary">
                <span>{tr('استعرض تجربة المبدع')}</span><ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => openDemoRole('HOST_OWNER', 'HOST')} className="mj2-btn-ghost">
                <Building2 className="w-4 h-4" aria-hidden="true" /><span>{tr('استعرض تجربة المنشأة')}</span>
              </button>
            </div> : <div className="mj2-actions">
              <button type="button" onClick={() => onSurfaceChange('CONSUMER')} className="mj2-btn-primary">
                <Store className="w-4 h-4" aria-hidden="true" /> {tr('استكشف السوق')}
              </button>
              <DemoEntryButton className="w-full sm:w-72" />
            </div>}

            <dl className="mj2-trust">
              {trust.map(t => (
                <div key={t.label}><dt>{t.label}</dt><dd>{t.value}</dd></div>
              ))}
            </dl>

            <div className="mj2-strip">
              <h2 className="mj2-strip-title">{tr('تصفّح السوق حسب الفئة')}</h2>
              <ul className="mj2-strip-row">
                {PRODUCT_CATEGORIES.slice(0, 3).map((c, i) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => onSurfaceChange('CONSUMER')} className="mj2-tile">
                      <ProductArt name={c.label} category={c.id} className={`mj2-swatch mj2-swatch-${i}`} />
                      <b>{c.label}</b>
                      <span>{tr('في السوق')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <aside aria-label={tr('مثال توضيحي لرحلة منتج في مجال')} className="majal-hero-monument mj2-stage">
            <div className="mj2-arch">
              <span className="mj2-medallion" data-hero-mark>
                <img src="/favicon.svg" alt="" width={80} height={80} />
              </span>
              <h3 className="mj2-arch-title">{tr('رحلة منتج في مجال')}</h3>
              <p className="mj2-arch-sub">{tr('مثال توضيحي — ليس بيانات مستخدم')}</p>
              <ol className="mj2-steps">
                {journeyStages.slice(0, 5).map((s, i) => {
                  const state = i < 2 ? 'd' : i === 2 ? 'n' : 'w';
                  return (
                    <li key={s.index} className={`mj2-step mj2-step-${state}`}>
                      <i aria-hidden="true">{state === 'd' ? '✓' : s.index}</i>
                      <div className="min-w-0"><b>{s.title}</b><small>{s.actor}</small></div>
                      {state === 'd' && <em>{tr('مكتمل')}</em>}
                      {state === 'n' && <em>{tr('جارٍ')}</em>}
                    </li>
                  );
                })}
              </ol>
            </div>
            <div className="mj2-earn" aria-hidden="true">
              <small>{tr('مستحقات المبدع — مثال توضيحي')}</small>
              <b>1,240 <span>{tr('د.ك')}</span></b>
              <svg viewBox="0 0 230 36" preserveAspectRatio="none"><path d="M0 30 L30 26 L60 28 L90 18 L120 22 L150 12 L180 16 L210 6 L230 8" fill="none" stroke="currentColor" strokeWidth="2.2" /></svg>
            </div>
          </aside>
        </div>
      </section>

      <JourneyInfographic hold={overture.mounted} />

      <section aria-labelledby="landing-showcase" className="majal-leaf-aside rounded-3xl border border-gold-300/20 bg-gold-500/[0.05] p-6 sm:p-8 grid md:grid-cols-[1fr_auto] gap-5 items-center">
        <div className="space-y-2">
          <h2 id="landing-showcase" className="font-display text-xl sm:text-2xl font-black flex items-center gap-2"><Tag className="w-5 h-5 text-gold-300" aria-hidden="true" />{tr('عندك مشروع تبي تبيعه؟')}</h2>
          <p className="text-sm sm:text-base text-slate-300 leading-7 max-w-2xl">{tr('بوابة مجانية بلا عمولة: ارفع طلبك، نعتمده، ويظهر للجمهور.')}</p>
        </div>
        <button type="button" onClick={() => onSurfaceChange('SHOWCASE')} className="px-6 py-3.5 rounded-2xl bg-gold-500 hover:bg-gold-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2">{tr('تصفّح المشاريع المعروضة')}<ChevronLeft className="w-4 h-4" aria-hidden="true" /></button>
      </section>

      <div className="majal-leaf-aside grid md:grid-cols-5 gap-5">
        {[
          { icon: <Users className="w-5 h-5" />, title: tr('فصل الأدوار'), body: tr('كل طرف يرى ما يخصه فقط، حتى داخل المنشأة.'), chips: [tr('المالك'), tr('الشيف'), tr('المالية'), tr('التسويق')], cls: 'md:col-span-3 majal-bento-lead p-6 sm:p-8 rounded-[28px]' },
          { icon: <Coins className="w-5 h-5" />, title: tr('مستحقات شفافة'), body: tr('كل طرف يتابع حصته، والأدمن يراقب دورة التسوية.'), cls: 'md:col-span-2 majal-bento-card border-s-2 border-s-gold-400/70 border border-white/10 bg-white/[0.03] p-5 sm:p-6 rounded-2xl' },
          { icon: <Store className="w-5 h-5" />, title: tr('منظومة بلا تداخل'), body: tr('هوية المبدع مستقلة عن المنشأة والمورد، وكل وظيفة تُراجَع قبل ظهورها.'), cls: 'md:col-span-5 md:flex md:items-center md:gap-6 border border-dashed border-gold-300/25 p-5 sm:p-6 rounded-3xl' }
        ].map((item, idx) => (
          <div key={idx} className={`relative overflow-hidden space-y-3 md:space-y-0 ${item.cls}`}>
            {idx === 0 && <svg aria-hidden="true" focusable="false" className="majal-bento-arch" viewBox="0 0 120 150"><path d="M4 150V60a56 56 0 0 1 112 0V150M24 150V62a36 36 0 0 1 72 0V150" fill="none" stroke="currentColor" strokeWidth="2" /></svg>}
            <div className="relative flex items-center gap-3 md:shrink-0 md:min-w-[14rem]">
              <div className={idx === 0 ? 'majal-arch-tile majal-arch-tile--lead' : 'w-11 h-11 shrink-0 rounded-xl bg-gold-500/10 border border-gold-300/20 flex items-center justify-center text-gold-300'}>{item.icon}</div>
              <h3 className={`font-display font-black text-lg ${idx === 0 ? 'majal-bento-title' : 'text-slate-100'}`}>{item.title}</h3>
            </div>
            <p className={`relative text-sm leading-7 ${idx === 0 ? 'majal-bento-body' : 'text-slate-300'} ${idx === 2 ? "" : "md:mt-3"}`}>{item.body}</p>
            {'chips' in item && item.chips && (
              <ul className="relative flex flex-wrap gap-2 mt-3 list-none p-0">
                {item.chips.map(chip => (
                  <li key={chip} className="px-2.5 py-1 rounded-full border border-current/30 majal-bento-body text-xs font-bold">{chip}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
