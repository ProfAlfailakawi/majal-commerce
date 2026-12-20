import React from 'react';
import { CheckCircle2, Clock3, LockKeyhole, ShieldCheck, XCircle } from 'lucide-react';
import { store } from '../../lib/store';
import { tr, LOCALE } from '../../i18n';

interface RecipeAccessRequestsProps {
  creatorId: string;
}

const DAY = 86_400_000;

/** Remaining-days arc: how much of the grant's window is left. The date stays printed beside it. */
const DaysArc: React.FC<{ from?: string; until: string }> = ({ from, until }) => {
  const end = new Date(until).getTime();
  const start = from ? new Date(from).getTime() : NaN;
  if (!Number.isFinite(end)) return null;
  const days = Math.max(0, Math.ceil((end - Date.now()) / DAY));
  const span = Number.isFinite(start) && end > start ? end - start : Math.max(days, 1) * DAY;
  const left = Math.max(0, Math.min(1, (end - Date.now()) / span));
  const r = 17, c = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid place-items-center w-11 h-11 shrink-0" role="img" aria-label={tr('المتبقي {0} يوم', days)}>
      <svg viewBox="0 0 44 44" className="absolute inset-0 w-full h-full -rotate-90" aria-hidden="true">
        <circle cx="22" cy="22" r={r} fill="none" strokeWidth="3" className="stroke-white/10" />
        <circle cx="22" cy="22" r={r} fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-emerald-400" strokeDasharray={c} strokeDashoffset={c * (1 - left)} />
      </svg>
      <span className="relative text-xs font-black text-slate-100 tabular-nums leading-none">{days}</span>
    </span>
  );
};

export const RecipeAccessRequests: React.FC<RecipeAccessRequestsProps> = ({ creatorId }) => {
  const requests = store.recipeGrants.filter(g => g.creatorId === creatorId && (g.status === 'REQUESTED' || g.status === 'APPROVED'));

  if (!requests.length) return null;

  return (
    <section className="glass-panel rounded-3xl border border-white/10 p-5 md:p-6 space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-fuchsia-500/10 border border-fuchsia-400/20 flex items-center justify-center text-fuchsia-300"><LockKeyhole className="w-6 h-6" /></div>
        <div>
          <h3 className="text-lg font-black text-slate-100">{tr('أذونات الوصفات')}</h3>
          <p className="text-xs text-slate-400 mt-1">{tr('أنت تقرر من يرى، ولأي مدة، وبأي مستوى.')}</p>
        </div>
      </div>

      <div className="space-y-3">
        {requests.map(grant => {
          const product = store.products.find(p => p.id === grant.productId);
          const host = store.hosts.find(h => h.id === grant.hostBusinessId);
          return (
            <div key={grant.id} className="rounded-2xl p-4 bg-white/5 border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-black text-slate-100">{product?.publicName}</span>
                  <span className={`px-2.5 py-1 rounded-full text-xs font-black ${grant.status === 'REQUESTED' ? 'bg-gold-500/10 text-gold-300 border border-gold-400/20' : 'bg-emerald-500/10 text-emerald-300 border border-emerald-400/20'}`}>
                    {grant.status === 'REQUESTED' ? tr('طلب جديد') : tr('إذن فعّال')}
                  </span>
                </div>
                <div className="text-xs text-slate-400 mt-2 flex items-center gap-2 flex-wrap">
                  <span>{host?.commercialName}</span>
                  <span className="inline-flex items-center gap-1.5" role="img" aria-label={tr('درجة الاطلاع {0} من 3', grant.disclosureLevel)}>
                    <span className="flex gap-0.5" aria-hidden="true">
                      {[1, 2, 3].map(n => <span key={n} className={`h-1.5 w-4 rounded-full ${n <= grant.disclosureLevel ? 'bg-gold-400' : 'bg-white/15'}`} />)}
                    </span>
                    <strong className="text-slate-200"><bdi>{grant.disclosureLevel}</bdi></strong>/<bdi>3</bdi>
                  </span>
                </div>
                <div className="text-xs text-slate-400 mt-1">{tr('السبب:')} {grant.purpose}</div>
              </div>

              {grant.status === 'REQUESTED' ? (
                <div className="flex flex-wrap gap-2">
                  <button onClick={async () => { await Promise.resolve(store.approveRecipeAccess(grant.id, Math.min(grant.disclosureLevel, 2) as 0 | 1 | 2 | 3)); }} className="px-3 py-2 rounded-xl bg-sky-400 text-slate-950 text-xs font-black flex items-center gap-1.5"><ShieldCheck className="w-4 h-4" /> {tr('اعتماد حتى الدرجة 2')}</button>
                  <button onClick={async () => { await Promise.resolve(store.approveRecipeAccess(grant.id, grant.disclosureLevel)); }} className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-black flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> {tr('اعتماد المطلوب')}</button>
                  <button onClick={async () => { await Promise.resolve(store.revokeRecipeAccess(grant.id)); }} className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-300 text-xs font-black flex items-center gap-1.5"><XCircle className="w-4 h-4" /> {tr('رفض')}</button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-1.5 rounded-xl bg-emerald-500/8 border border-emerald-400/15 text-emerald-300 text-xs font-black flex items-center gap-2">{grant.expiresAt ? <DaysArc from={grant.grantedAt || grant.requestedAt} until={grant.expiresAt} /> : <Clock3 className="w-4 h-4" />} {tr('حتى')} <bdi className="whitespace-nowrap">{grant.expiresAt ? new Date(grant.expiresAt).toLocaleDateString(LOCALE) : tr('غير محدد')}</bdi></span>
                  <button onClick={async () => { await Promise.resolve(store.revokeRecipeAccess(grant.id)); }} className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-400/20 text-rose-300 text-xs font-black">{tr('سحب الإذن')}</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
