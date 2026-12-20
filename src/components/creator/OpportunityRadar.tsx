import React, { useEffect, useMemo, useState } from 'react';
import {
  Radar,
  Zap,
  ChevronLeft,
  Sparkles,
  Globe,
  ExternalLink
} from 'lucide-react';
import { ScoreRing, MicroBars, FoldedNote } from '../common/MatchMeter';
import { store } from '../../lib/store';
import { marketQueryForProduct } from '../../lib/intelligence';
import { intelligenceClient, type GroundedMarketSignal } from '../../lib/intelligenceClient';
import { tr } from '../../i18n';

interface OpportunityRadarProps {
  creatorId: string;
  onOpenProduct?: (productId: string) => void;
  /** Home shows the top three only; the Radar tab shows the full ranking. */
  compact?: boolean;
  onOpenAll?: () => void;
}

// SECURITY: citation URIs originate from the AI grounding layer (Google Search metadata),
// which is only semi-trusted. Rendering an arbitrary string straight into an <a href> would
// let a `javascript:`/`data:` URI execute on click. Only http(s) links become clickable.
function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

export const OpportunityRadar: React.FC<OpportunityRadarProps> = ({ creatorId, onOpenProduct, compact = false, onOpenAll }) => {
  // Real-time ranking: subscribe to the store so the radar re-ranks the instant its
  // inputs change — a host clearing verification, a product entering matching, or a
  // freshly persisted/re-scored match row. Without this, the memo below computed once
  // on mount and the panel silently went stale as the marketplace moved underneath it.
  const [storeTick, setStoreTick] = useState(0);
  useEffect(() => store.subscribe(() => setStoreTick(t => t + 1)), []);

  const opportunities = useMemo(() => {
    // The creator radar runs the SAME interpreted matching engine the host discovery
    // surface uses (store.calculateMatchScore), scored live against every verified
    // host. Reading store.matches alone left this panel blank whenever no persisted
    // match rows existed yet, even though the engine could rank hosts on demand.
    const products = store.products.filter(
      p => p.creatorId === creatorId && p.status === 'AVAILABLE_FOR_MATCHING'
    );
    const verifiedHosts = store.hosts.filter(h => h.verificationStatus === 'VERIFIED');
    const rows = products.flatMap(product =>
      verifiedHosts.map(host => {
        const persisted = store.matches.find(
          m => m.productId === product.id && m.hostBusinessId === host.id
        );
        const matchScore = persisted?.matchScore || store.calculateMatchScore(product, host);
        return {
          product,
          host,
          matchScore,
          key: `${product.id}_${host.id}`
        };
      })
    );
    return rows
      .sort((a, b) => b.matchScore.overallScore - a.matchScore.overallScore)
      .slice(0, 6);
  }, [creatorId, storeTick]);

  // Grounded market signals: optional Google-Search-backed enrichment. Absent
  // (never fabricated) when AI is disabled or no citation-backed source exists.
  const [signals, setSignals] = useState<GroundedMarketSignal[]>([]);
  const [signalNote, setSignalNote] = useState<string | null>(null);
  const topProduct = opportunities[0]?.product;
  const hasOpportunities = opportunities.length > 0;

  useEffect(() => {
    let active = true;
    setSignals([]);
    setSignalNote(null);
    if (!topProduct) return;
    intelligenceClient.opportunityRadar(marketQueryForProduct(topProduct)).then(result => {
      if (!active || !result) return;
      setSignals(result.groundedSignals);
      if (!result.groundedSignals.length && result.note) setSignalNote(result.note);
    });
    return () => { active = false; };
  }, [topProduct?.id]);

  return (
    <section className="glass-panel rounded-3xl border border-white/10 p-5 md:p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gold-500/10 border border-gold-300/25 flex items-center justify-center text-gold-300"><Radar className="w-6 h-6" /></div>
          <div>
            <h3 className="text-lg font-black text-slate-100">{tr('رادار الفرص')}</h3>
            <p className="text-xs text-slate-400 mt-1">{tr('أفضل فرص التعاون الآن بناءً على المعدات، الهامش، الفئة، السعر والقدرة التشغيلية.')}</p>
          </div>
        </div>
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-400/20 text-xs font-bold">
          <Zap className="w-4 h-4" /> {tr('تحديث حي للفرص')}
        </div>
      </div>

      {hasOpportunities ? (
        <div className="dna-draw-quick grid sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:max-lg:[&>*:last-child:nth-child(odd)]:col-span-2">
          {(compact ? opportunities.slice(0, 3) : opportunities).map(({ product, matchScore, host, key }) => (
            <div key={key} className="rounded-2xl p-5 bg-white/5 border border-white/10 hover:border-gold-300/25 transition-colors space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-400">{product.publicName}</div>
                  <h4 className="font-black text-slate-100 mt-1">{host?.commercialName || tr('منشأة مرخّصة')}</h4>
                </div>
                <ScoreRing value={matchScore.overallScore} caption={tr('تطابق')} draw={`opp-ring:${key}`} />
              </div>

              <MicroBars draw={`opp-bars:${key}`} bars={[
                { label: tr('توافق التشغيل'), value: matchScore.equipmentFit },
                { label: tr('توافق الهامش'), value: matchScore.marginFit },
                { label: tr('توافق العلامة'), value: matchScore.brandFit }
              ]} />

              <FoldedNote summary={tr('تحليل التوافق التشغيلي المفسَّر')}>{matchScore.explanationAr}</FoldedNote>

              <button
                type="button"
                onClick={() => onOpenProduct?.(product.id)}
                disabled={!onOpenProduct}
                className="w-full py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 text-xs font-black flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" /> {tr('ابدأ فرصة التعاون')} <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl p-8 bg-white/5 border border-dashed border-white/15 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/10 border border-emerald-400/20 flex items-center justify-center text-emerald-300">
            <Radar className="w-7 h-7" />
          </div>
          <h4 className="font-black text-slate-100">{tr('لا توجد فرص مطابقة الآن')}</h4>
          <p className="text-xs text-slate-400 leading-6 max-w-md mx-auto">{tr('سجّل منتجًا متاحًا للمطابقة، أو انتظر انضمام منشأة مرخّصة جديدة. الرادار يحسب الفرص حيًّا فور توفر منتج متاح ومنشأة متحققة، ولا يعرض بطاقات وهمية.')}
          </p>
        </div>
      )}

      {compact && opportunities.length > 3 && onOpenAll && (
        <button type="button" onClick={onOpenAll} className="w-full py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs font-black text-gold-300 flex items-center justify-center gap-2 hover:bg-white/10">{tr('عرض كل الفرص (')}{opportunities.length}{tr(') في تبويب الرادار')} <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>
      )}

      {(signals.length > 0 || signalNote) && (
        <div className="rounded-2xl p-4 bg-emerald-500/5 border border-emerald-400/15 space-y-3">
          <div className="flex items-center gap-2 text-xs font-black text-emerald-300"><Globe className="w-4 h-4" /> {tr('إشارات سوق مرتبطة بمصدر (Google Search)')}</div>
          {signalNote && <div className="text-xs text-slate-400 leading-6">{signalNote}</div>}
          {signals.map((signal, idx) => (
            <div key={idx} className="rounded-xl p-3 bg-slate-950/45 border border-white/10 text-xs leading-6 text-slate-300 space-y-2">
              <div>{signal.summary}</div>
              {signal.citations.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1 border-t border-white/5">
                  {signal.citations.map((cite, ci) => {
                    const href = safeHttpUrl(cite.uri);
                    return href ? (
                      <a key={ci} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-emerald-300/90 hover:text-emerald-200 text-xs">
                        <ExternalLink className="w-3 h-3" /> {cite.title.slice(0, 48)}
                      </a>
                    ) : (
                      <span key={ci} className="inline-flex items-center gap-1 text-slate-400 text-xs">
                        <ExternalLink className="w-3 h-3" /> {cite.title.slice(0, 48)}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <FoldedNote summary={tr('تنبيه: سرية الوصفة في الرادار')}>{tr('رادار الفرص لا يكشف الوصفة السرية. المطابقة تعتمد على البيانات التجارية والتشغيلية المتاحة فقط، ويظل كشف التفاصيل الحساسة خاضعًا لأذونات خزنة الوصفات.')}</FoldedNote>
    </section>
  );
};
