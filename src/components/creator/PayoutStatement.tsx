import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Printer, Receipt, Undo2 } from 'lucide-react';
import { DnaStepper, DnaStep, dnaDrawDelay, DnaDraw } from '../dna/DnaKit';
import { payoutStationDone, visiblePayoutStations } from '../../lib/payoutStages';
import { commerceClient, CreatorStatement, StatementLine } from '../../lib/commerceClient';
import { formatFils } from '../../lib/money';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { shortRef } from '../../lib/displayRef';
import { store } from '../../lib/store';
import { tr, LOCALE, DIR } from '../../i18n';

const STAGES: { key: Exclude<StatementLine['stage'], 'REVERSED'>; label: string }[] = [
  { key: 'PENDING', label: tr('قيد الانتظار') },
  { key: 'APPROVED', label: tr('معتمد') },
  { key: 'PAID', label: tr('مدفوع') }
];
const day = (iso: string | null) => iso ? new Date(iso).toLocaleDateString(LOCALE) : '—';

/* Static table rows; only the first row may play its intro (`reveal`), once per session. No per-row chains. A reversed line shows only pending then the reversal: the server does not
   say whether it had been approved or paid first, so those stations are left out rather than shown as skipped. */
const Timeline: React.FC<{ line: StatementLine; reveal?: boolean }> = ({ line, reveal = false }) => {
  const dates = { PENDING: line.timeline.pendingAt, APPROVED: line.timeline.approvedAt, PAID: line.timeline.paidAt };
  const reversed = line.stage === 'REVERSED';
  const steps: DnaStep[] = visiblePayoutStations(line.stage).map(key => {
    const done = payoutStationDone(line.stage, key);
    return {
      key,
      state: done ? 'done' : 'pending',
      label: (
        <>
          <span className="block">{STAGES.find(s => s.key === key)!.label}</span>
          {done && dates[key] && <span className="block text-xs font-normal tabular-nums"><bdi>{day(dates[key])}</bdi></span>}
        </>
      ),
    };
  });
  if (reversed) steps.push({ key: 'REVERSED', state: 'returned', icon: <Undo2 />, label: tr('ملغى (استرجاع)') });
  return (
    <DnaStepper
      size="sm"
      className="max-w-sm"
      reveal={reveal}
      playKey={reveal ? 'payout-first-row' : undefined}
      stepMs={450}
      ariaLabel={tr('مراحل الصرف')}
      stateText={{ done: tr('تمّت'), pending: tr('لم تبدأ'), returned: tr('ملغى (استرجاع)') }}
      steps={steps}
    />
  );
};


type Totals = CreatorStatement['totals'];
interface Seg { label: string; fils: number; bar: string; dot: string }

/** One proportional bar with its legend; every figure stays printed beside its swatch. */
const SplitBar: React.FC<{ title: string; total: number; totalLabel: string; segs: Seg[] }> = ({ title, total, totalLabel, segs }) => (
  <DnaDraw draw={`payout-split:${title}`} className="rounded-2xl p-4 bg-white/5 border border-white/10 space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <span className="text-xs font-bold text-slate-300">{title}</span>
      <span className="text-xs text-slate-300 whitespace-nowrap">{totalLabel} <b className="text-gold-300 text-base font-black tabular-nums whitespace-nowrap">{formatFils(total)}</b></span>
    </div>
    <div role="img" aria-label={`${title}: ${segs.map(g => `${g.label} ${formatFils(g.fils)}`).join(tr('، '))}`} className="flex h-3 w-full overflow-hidden rounded-full bg-white/5 gap-px dna-draw-stack" dir={DIR}>
      {total > 0 && segs.filter(g => g.fils > 0).map((g, i) => <span key={g.label} className={`${g.bar} dna-draw-bar`} style={{ width: `${(g.fils / total) * 100}%`, ...dnaDrawDelay(i) }} />)}
    </div>
    <dl className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-x-4 gap-y-2 text-xs">
      {segs.map(g => (
        <div key={g.label} className="min-w-0">
          <dt className="flex items-center gap-1.5 text-slate-300"><span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${g.dot}`} />{g.label}</dt>
          <dd className="font-black text-slate-100 mt-0.5 tabular-nums whitespace-nowrap">{formatFils(g.fils)}</dd>
        </div>
      ))}
    </dl>
  </DnaDraw>
);

const EarningsSplit: React.FC<{ totals: Totals }> = ({ totals }) => (
  <div className="grid lg:grid-cols-2 gap-3">
    <SplitBar title={tr('توزيع إجمالي المبيعات')} totalLabel={tr('إجمالي المبيعات')} total={totals.grossFils} segs={[
      { label: tr('مستحقك'), fils: totals.creatorPayoutFils, bar: 'bg-gold-400', dot: 'bg-gold-400' },
      { label: tr('حصة المنشأة'), fils: totals.hostShareFils, bar: 'bg-steel-400', dot: 'bg-steel-400' },
      { label: tr('عمولة المنصة'), fils: totals.commissionFils, bar: 'bg-slate-500', dot: 'bg-slate-500' }
    ]} />
    <SplitBar title={tr('مراحل مستحقك')} totalLabel={tr('مستحقك')} total={totals.creatorPayoutFils} segs={[
      { label: tr('مدفوع فعليًا'), fils: totals.paidFils, bar: 'bg-emerald-400', dot: 'bg-emerald-400' },
      { label: tr('معتمد'), fils: totals.approvedFils, bar: 'bg-gold-400', dot: 'bg-gold-400' },
      { label: tr('قيد الانتظار'), fils: totals.pendingFils, bar: 'bg-slate-500', dot: 'bg-slate-500' }
    ]} />
  </div>
);

/**
 * Server-computed payout statement: per order price − platform commission − host share =
 * creator payout. "Paid" appears only when the settlement carries the provider's transfer
 * reference. Exports: Arabic CSV (server) and a printable view (browser "Save as PDF").
 */
/** Demo only: the same statement shape the server returns, derived from the local demo ledger. No network. */
function buildDemoStatement(): CreatorStatement {
  const creatorId = store.activeUser.creatorId || '';
  const fils = (kwd: number) => Math.round(kwd * 1000);
  const lines: StatementLine[] = store.accruals
    .filter(a => a.creatorId === creatorId)
    .map(a => {
      const order = store.orders.find(o => o.id === a.orderId);
      const product = store.products.find(p => p.id === order?.productId);
      const stage: StatementLine['stage'] = a.settlementStatus === 'PAID' ? 'PAID' : a.settlementStatus === 'SETTLEMENT_LOCKED' ? 'APPROVED' : 'PENDING';
      const gross = fils(a.grossSaleKwd);
      const commission = fils(order?.platformFeeKwd ?? a.grossSaleKwd * 0.05);
      const creatorPayout = fils(a.accruedAmountKwd);
      return {
        accrualId: a.id, orderId: a.orderId, productName: product?.publicName || tr('منتج'), units: order?.unitsCount ?? 1, orderedAt: order?.createdAt || a.createdAt,
        grossFils: gross, commissionFils: commission, hostShareFils: Math.max(0, gross - commission - creatorPayout), creatorPayoutFils: creatorPayout,
        stage,
        timeline: { pendingAt: a.createdAt, approvedAt: stage === 'PENDING' ? null : a.createdAt, paidAt: stage === 'PAID' ? a.createdAt : null },
        providerReference: stage === 'PAID' ? tr('مرجع-تحويل-تجريبي') : null
      };
    })
    .sort((x, y) => y.orderedAt.localeCompare(x.orderedAt));
  const sum = (pick: (l: StatementLine) => number, stages?: StatementLine['stage'][]) => lines.filter(l => !stages || stages.includes(l.stage)).reduce((t, l) => t + pick(l), 0);
  return {
    creatorId, currency: 'KWD', lines,
    totals: {
      grossFils: sum(l => l.grossFils), commissionFils: sum(l => l.commissionFils), hostShareFils: sum(l => l.hostShareFils), creatorPayoutFils: sum(l => l.creatorPayoutFils),
      pendingFils: sum(l => l.creatorPayoutFils, ['PENDING']), approvedFils: sum(l => l.creatorPayoutFils, ['APPROVED']), paidFils: sum(l => l.creatorPayoutFils, ['PAID'])
    }
  };
}

export const PayoutStatement: React.FC = () => {
  const [data, setData] = useState<CreatorStatement | null>(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(50);
  useEffect(() => {
    if (IS_DEMO_MODE) { setData(buildDemoStatement()); return; }
    commerceClient.statement().then(setData).catch(() => setError(tr('تعذّر تحميل كشف المستحقات من الخادم.')));
  }, []);

  return (
    <section className="glass-panel rounded-3xl border border-white/10 p-6 space-y-4 print-area" aria-labelledby="payout-statement-title">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
        <h3 id="payout-statement-title" className="font-black flex items-center gap-2"><Receipt className="w-5 h-5 text-gold-300" aria-hidden="true" /> {tr('كشف الصرف التفصيلي')}</h3>
        <div className="flex gap-2 print:hidden">
          {!IS_DEMO_MODE && <a href={commerceClient.statementCsvUrl} download className="flex items-center gap-2 px-3 py-2 bg-white/5 hover:bg-white/10 text-gold-300 font-bold rounded-xl border border-white/10 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300"><FileSpreadsheet className="w-4 h-4" aria-hidden="true" /> {tr('CSV بالعربية')}</a>}
          <button type="button" onClick={() => window.print()} className="flex items-center gap-2 px-3 py-2 bg-white/5 hover:bg-white/10 text-gold-300 font-bold rounded-xl border border-white/10 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300"><Printer className="w-4 h-4" aria-hidden="true" /> {tr('طباعة / PDF')}</button>
        </div>
      </div>
      {error && <div role="alert" className="text-xs text-rose-300 font-bold">{error}</div>}
      {!data && !error && <div role="status" className="text-xs text-slate-300">{tr('جارٍ التحميل…')}</div>}
      {data && (
        <>
          <EarningsSplit totals={data.totals} />
          {data.lines.length === 0 ? <p className="text-xs text-slate-300">{tr('لا توجد طلبات مدفوعة بعد.')}</p> : (
            <div className="payout-cap-wrap">
              {data.lines.length > 6 && <input id="payout-cap-toggle" type="checkbox" className="payout-cap-toggle sr-only md:hidden" />}
              <div className="overflow-x-auto">
              <table className="mobile-cards w-full text-xs text-start">
                <caption className="sr-only">{tr('تفصيل المستحقات لكل طلب')}</caption>
                <thead className="text-slate-300">
                  <tr className="border-b border-white/10">
                    <th scope="col" className="py-2 text-start">{tr('الطلب')}</th><th scope="col" className="text-start">{tr('السعر')}</th><th scope="col" className="text-start">{tr('العمولة')}</th><th scope="col" className="text-start">{tr('حصة المنشأة')}</th><th scope="col" className="text-start">{tr('مستحقك')}</th><th scope="col" className="text-start">{tr('المراحل')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.lines.slice(0, shown).map((line, idx) => (
                    <tr key={line.accrualId} className="border-b border-white/5 align-top">
                      <td data-label={tr('الطلب')} className="py-2"><div className="font-bold text-slate-100">{line.productName}</div><div className="text-slate-300"><span title={line.orderId}>{shortRef(line.orderId, tr('ط'))}</span> · {line.units} {tr('وحدة ·')} {day(line.orderedAt)}</div></td>
                      <td data-label={tr('السعر')} className="tabular-nums">{formatFils(line.grossFils)}</td>
                      <td data-label={tr('العمولة')} className="tabular-nums">−{formatFils(line.commissionFils)}</td>
                      <td data-label={tr('حصة المنشأة')} className="tabular-nums">−{formatFils(line.hostShareFils)}</td>
                      <td data-label={tr('مستحقك')} className="tabular-nums font-black text-gold-300">{formatFils(line.creatorPayoutFils)}</td>
                      <td data-label={tr('المراحل')} className="mc-full"><Timeline line={line} reveal={idx === 0} />{line.providerReference && <div className="text-slate-300 mt-1">{tr('مرجع التحويل:')} <span dir="ltr">{line.providerReference}</span></div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              {data.lines.length > shown && (
                <button type="button" onClick={() => setShown(v => v + 100)} className="mt-4 mx-auto flex w-fit min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 text-xs font-bold text-gold-300 hover:bg-white/10">{tr('عرض المزيد (')}{data.lines.length - shown} {tr('متبقٍ)')}
                </button>
              )}
              {data.lines.length > 6 && (
                <label htmlFor="payout-cap-toggle" className="payout-cap-btn mt-4 mx-auto flex w-fit min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-bold text-gold-300 hover:bg-white/10 md:hidden print:hidden">
                  <span className="payout-cap-more">{tr('عرض الكل (')}{data.lines.length})</span>
                  <span className="payout-cap-less">{tr('عرض أقل')}</span>
                </label>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
