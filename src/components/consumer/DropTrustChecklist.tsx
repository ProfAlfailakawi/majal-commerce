import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, ShieldCheck, XCircle } from 'lucide-react';
import { DnaDraw, DnaRing } from '../dna/DnaKit';
import { commerceClient, TrustChecklist, TrustItem } from '../../lib/commerceClient';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { tr, LOCALE } from '../../i18n';

const STATUS: Record<TrustItem['status'], { label: string; tone: string; icon: React.ReactNode }> = {
  PASS: { label: tr('مُتحقق'), tone: 'text-emerald-300', icon: <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> },
  EXPIRING: { label: tr('ينتهي قريبًا'), tone: 'text-amber-300', icon: <Clock3 className="w-4 h-4" aria-hidden="true" /> },
  DECLARED: { label: tr('مُصرّح به'), tone: 'text-sky-300', icon: <ShieldCheck className="w-4 h-4" aria-hidden="true" /> },
  PENDING_REVIEW: { label: tr('قيد المراجعة'), tone: 'text-amber-300', icon: <Clock3 className="w-4 h-4" aria-hidden="true" /> },
  EXPIRED: { label: tr('منتهٍ'), tone: 'text-rose-300', icon: <XCircle className="w-4 h-4" aria-hidden="true" /> },
  MISSING: { label: tr('غير متوفر'), tone: 'text-slate-300', icon: <AlertTriangle className="w-4 h-4" aria-hidden="true" /> }
};

const dateAr = (iso: string) => new Date(iso).toLocaleDateString(LOCALE, { year: 'numeric', month: 'long', day: 'numeric' });

/** Public Launch Gate checklist for a Drop: licence, allergens, halal, food-safety expiry. */
export const DropTrustChecklist: React.FC<{ launchId: string }> = ({ launchId }) => {
  const [data, setData] = useState<TrustChecklist | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (IS_DEMO_MODE) return;
    let live = true;
    commerceClient.trust(launchId).then(result => { if (live) setData(result); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [launchId]);

  if (IS_DEMO_MODE || failed) return null;
  if (!data) return <div className="text-xs text-slate-300" role="status">{tr('جارٍ تحميل قائمة الامتثال…')}</div>;
  return (
    <DnaDraw as="section" draw={`trust-checklist:${launchId}`} aria-labelledby={`trust-${launchId}`} className="rounded-2xl p-4 bg-white/5 border border-white/10 space-y-3">
      <div className="flex items-center gap-3">
        <DnaRing value={data.items.length ? data.items.filter(i => i.status === 'PASS').length : null} max={Math.max(1, data.items.length)} size={48} stroke={4} tone="accent" label={`${data.items.filter(i => i.status === 'PASS').length}/${data.items.length}`} ariaLabel={tr('{0} من {1} بنود متحقق منها', data.items.filter(i => i.status === 'PASS').length, data.items.length)} />
        <div>
          <h4 id={`trust-${launchId}`} className="text-xs font-black text-slate-100 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-emerald-300" aria-hidden="true" /> {tr('قائمة بوابة الإطلاق')}</h4>
          <div className="text-xs text-slate-300 mt-0.5">{data.items.filter(i => i.status === 'PASS').length} {tr('من')} {data.items.length} {tr('بنود مُتحقق منها')}</div>
        </div>
      </div>
      <ul className="space-y-2">
        {data.items.map((item, i) => {
          const s = STATUS[item.status];
          return (
            <li key={item.key} className="dna-draw-item flex items-start justify-between gap-3 text-xs" style={{ ['--draw-delay' as string]: `${500 + Math.min(i, 6) * 60}ms` } as React.CSSProperties}>
              <div>
                <div className="font-bold text-slate-100">{item.labelAr}</div>
                {item.detail && <div className="text-slate-300 mt-0.5">{item.detail}</div>}
                {item.expiresAt && <div className="text-slate-300 mt-0.5">{tr('ساري حتى')} {dateAr(item.expiresAt)}</div>}
              </div>
              <span className={`shrink-0 inline-flex items-center gap-1 font-black ${s.tone}`}>{s.icon}{s.label}</span>
            </li>
          );
        })}
      </ul>
    </DnaDraw>
  );
};
