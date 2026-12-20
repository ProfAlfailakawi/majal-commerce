import React, { useEffect, useState } from 'react';
import { Wallet, ArrowDownRight, CheckCircle2, FileSpreadsheet, ShieldCheck, Clock3, ChevronDown } from 'lucide-react';
import { shortRef } from '../../lib/displayRef';
import { store } from '../../lib/store';
import type { Accrual } from '../../types/majal';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { commerceClient } from '../../lib/commerceClient';
import { EmptyState } from '../common/EmptyState';
import { ShareDonut } from '../common/ShareDonut';
import { CapGrid } from '../common/CapGrid';
import { PayoutStatement } from './PayoutStatement';
import { tr, LOCALE } from '../../i18n';

export const CreatorEarnings: React.FC = () => {
  const currentCreatorId = store.activeUser.creatorId || '';
  // Outside demo mode the browser store holds no order ledger: the server statement is the
  // source of truth. Reading the (empty) store showed 0.000 beside a statement worth hundreds.
  const [serverAccruals, setServerAccruals] = useState<Accrual[] | null>(null);
  useEffect(() => {
    if (IS_DEMO_MODE) return;
    let active = true;
    commerceClient.statement().then(statement => {
      if (!active) return;
      setServerAccruals(statement.lines.filter(line => line.stage !== 'REVERSED').map(line => ({
        id: line.accrualId,
        creatorId: currentCreatorId,
        collaborationId: '',
        orderId: line.orderId,
        grossSaleKwd: line.grossFils / 1000,
        royaltyRatePercent: line.grossFils > 0 ? Math.round((line.creatorPayoutFils / line.grossFils) * 1000) / 10 : 0,
        accruedAmountKwd: line.creatorPayoutFils / 1000,
        settlementStatus: line.stage === 'PAID' ? 'PAID' : line.stage === 'APPROVED' ? 'SETTLEMENT_LOCKED' : line.released ? 'SETTLEMENT_ELIGIBLE' : 'ACCRUED',
        createdAt: line.orderedAt
      })));
    }).catch(() => { if (active) setServerAccruals([]); });
    return () => { active = false; };
  }, [currentCreatorId]);
  const creatorAccruals = IS_DEMO_MODE ? store.accruals.filter(a => a.creatorId === currentCreatorId) : (serverAccruals ?? []);
  const creatorSettlements = store.settlements.filter(s => s.creatorId === currentCreatorId);

  const eligible = creatorAccruals.filter(a => a.settlementStatus === 'SETTLEMENT_ELIGIBLE').reduce((sum, a) => sum + a.accruedAmountKwd, 0);
  const locked = creatorAccruals.filter(a => a.settlementStatus === 'SETTLEMENT_LOCKED').reduce((sum, a) => sum + a.accruedAmountKwd, 0);
  const paid = IS_DEMO_MODE
    ? creatorSettlements.filter(s => s.status === 'PAID').reduce((sum, s) => sum + s.totalAmountKwd, 0)
    : creatorAccruals.filter(a => a.settlementStatus === 'PAID').reduce((sum, a) => sum + a.accruedAmountKwd, 0);
  const accrued = creatorAccruals.filter(a => a.settlementStatus === 'ACCRUED').reduce((sum, a) => sum + a.accruedAmountKwd, 0);
  const totals = { eligible, locked, paid, accrued, lifetime: eligible + locked + paid + accrued };

  const [exported, setExported] = useState(false);
  const [shown, setShown] = useState(25);
  const visibleAccruals = creatorAccruals.slice(0, shown);

  const handleDownloadStatement = () => {
    const rows = [
      ['order_id','created_at','gross_sale_kwd','royalty_percent','creator_accrual_kwd','settlement_status'],
      ...creatorAccruals.map(a => [a.orderId, a.createdAt, a.grossSaleKwd.toFixed(3), String(a.royaltyRatePercent), a.accruedAmountKwd.toFixed(3), a.settlementStatus])
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `majal-earnings-${currentCreatorId}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setExported(true);
    setTimeout(() => setExported(false), 3000);
  };

  const statusLabel = (status: typeof creatorAccruals[number]['settlementStatus']) => {
    if (status === 'PAID') return [tr('تم الدفع'), 'bg-emerald-500/10 text-emerald-300 border-emerald-400/20'];
    if (status === 'SETTLEMENT_LOCKED') return [tr('ضمن دفعة معتمدة'), 'bg-sky-500/10 text-sky-300 border-sky-400/20'];
    if (status === 'SETTLEMENT_ELIGIBLE') return [tr('مؤهل للتسوية'), 'bg-gold-500/10 text-gold-300 border-gold-400/20'];
    return [tr('متراكم'), 'bg-white/5 text-slate-400 border-white/10'];
  };

  const maxGross = Math.max(...creatorAccruals.map(x => x.grossSaleKwd), 0);
  return (
    <div className="space-y-6 text-slate-100">
      <section className="glass-panel rounded-3xl p-6 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-gold-500/10 text-gold-300 rounded-2xl border border-gold-300/20"><Wallet className="w-6 h-6" /></div>
          <div>
            <h2 className="text-xl font-black">{tr('مستحقاتي')}</h2>
            <p className="text-xs text-slate-400 mt-1 leading-6">{tr('سجل محاسبي للحقوق الناتجة عن المبيعات. الاعتماد داخل مجال منفصل عن تأكيد التحويل البنكي الخارجي.')}</p>
          </div>
        </div>
        <button type="button" onClick={handleDownloadStatement} className="flex items-center justify-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-gold-300 font-bold rounded-xl border border-white/10 text-xs transition-colors">
          <FileSpreadsheet className="w-4 h-4" /><span>{tr('تصدير كشف CSV')}</span>
        </button>
      </section>

      {exported && <div className="p-3 bg-emerald-500/10 border border-emerald-400/20 text-emerald-300 font-bold text-xs rounded-xl">{tr('تم إنشاء كشف فعلي من البيانات الحالية وتنزيله بصيغة CSV.')}</div>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="majal-rise glass-card p-4 sm:p-5 rounded-2xl border border-white/10"><div className="text-xs text-slate-400">{tr('إجمالي الحقوق المسجلة')}</div><div className="text-xl sm:text-2xl font-black text-gold-300 mt-2">{totals.lifetime.toFixed(3)} <span className="text-xs">{tr('د.ك')}</span></div></div>
        <div className="majal-rise glass-card p-4 sm:p-5 rounded-2xl border border-gold-400/15"><div className="flex items-center justify-between text-xs text-gold-300"><span>{tr('مؤهل للتسوية')}</span><ArrowDownRight className="w-4 h-4" /></div><div className="text-xl sm:text-2xl font-black text-gold-300 mt-2">{totals.eligible.toFixed(3)} <span className="text-xs">{tr('د.ك')}</span></div></div>
        <div className="majal-rise glass-card p-4 sm:p-5 rounded-2xl border border-sky-400/15"><div className="flex items-center justify-between text-xs text-sky-300"><span>{tr('ضمن دفعة معتمدة')}</span><Clock3 className="w-4 h-4" /></div><div className="text-xl sm:text-2xl font-black text-sky-300 mt-2">{totals.locked.toFixed(3)} <span className="text-xs">{tr('د.ك')}</span></div></div>
        <div className="majal-rise glass-card p-5 rounded-2xl border border-emerald-400/15"><div className="flex items-center justify-between text-xs text-emerald-300"><span>{tr('مدفوع ومؤكد')}</span><CheckCircle2 className="w-4 h-4" /></div><div className="text-2xl font-black text-emerald-300 mt-2">{totals.paid.toFixed(3)} <span className="text-xs">{tr('د.ك')}</span></div></div>
      </div>

      {totals.lifetime > 0 && (
        <div className="glass-card rounded-2xl border border-white/10 p-4 sm:p-5">
          <ShareDonut
            formatValue={v => tr('{0} د.ك', v.toFixed(3))}
              ariaLabel={tr('توزيع الحقوق حسب حالة التسوية')}
            total={totals.lifetime}
            draw="creator-earnings-donut"
            icon={<Wallet className="w-6 h-6" />}
            segments={[
              { key: 'accrued', label: tr('بانتظار تنفيذ الطلب'), value: totals.accrued, strokeClass: 'stroke-slate-500', dotClass: 'bg-slate-500' },
              { key: 'eligible', label: tr('مؤهل للتسوية'), value: totals.eligible, strokeClass: 'stroke-gold-400', dotClass: 'bg-gold-400' },
              { key: 'locked', label: tr('ضمن دفعة معتمدة'), value: totals.locked, strokeClass: 'stroke-slate-400', dotClass: 'bg-slate-400' },
              { key: 'paid', label: tr('مدفوع ومؤكد'), value: totals.paid, strokeClass: 'stroke-emerald-400', dotClass: 'bg-emerald-400' }
            ]}
          />
        </div>
      )}

      <section className="glass-panel rounded-3xl border border-white/10 p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-white/10 pb-3"><h3 className="font-black">{tr('تفاصيل الحقوق حسب الطلب')}</h3><span className="text-xs text-slate-400">{creatorAccruals.length} {tr('سجلات')}</span></div>
        <div className="md:hidden"><CapGrid className="grid grid-cols-1 gap-2.5 text-xs">
          {visibleAccruals.map(a => {
            const [label, cls] = statusLabel(a.settlementStatus);
            const barW = maxGross > 0 ? Math.max(8, (a.grossSaleKwd / maxGross) * 100) : 0;
            const shareW = a.grossSaleKwd > 0 ? Math.min(100, (a.accruedAmountKwd / a.grossSaleKwd) * 100) : 0;
            return (
              <details key={a.id} className="group rounded-2xl border border-white/10 bg-white/[0.03]">
                <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer p-3.5 min-h-[44px] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-200 text-sm" title={a.orderId}>{shortRef(a.orderId, tr('ط'))}</span>
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${cls}`}>{label}</span>
                  </div>
                  <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-slate-400">{tr('حق المبدع')}</div>
                      <div className="text-lg font-black text-gold-300"><bdi dir="ltr">{a.accruedAmountKwd.toFixed(3)}</bdi> <span className="text-xs">{tr('د.ك')}</span></div>
                    </div>
                    <span className="flex items-center gap-1 text-xs font-bold text-slate-400 min-h-[44px]">{tr('عرض التفاصيل')}<ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden="true" /></span>
                  </div>
                  <span aria-hidden="true" className="block h-1.5 rounded-full bg-white/10 overflow-hidden" style={{ width: `${barW}%`, minWidth: 24 }}><span className="block h-full rounded-full bg-gold-400" style={{ width: `${shareW}%`, minWidth: 2 }} /></span>
                </summary>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-white/10 p-3.5 pt-3">
                  <div className="col-span-2"><dt className="text-xs text-slate-400">{tr('التاريخ')}</dt><dd className="text-slate-300">{new Date(a.createdAt).toLocaleString(LOCALE)}</dd></div>
                  <div><dt className="text-xs text-slate-400">{tr('المبيعات')}</dt><dd className="font-bold"><bdi dir="ltr">{a.grossSaleKwd.toFixed(3)}</bdi> {tr('د.ك')}</dd></div>
                  <div><dt className="text-xs text-slate-400">{tr('النسبة')}</dt><dd className="text-gold-300 font-bold"><bdi dir="ltr">{a.royaltyRatePercent}%</bdi></dd></div>
                </dl>
              </details>
            );
          })}
        </CapGrid></div>
        <div className="hidden md:block overflow-x-auto text-xs">
          <table className="mobile-cards mc-compact w-full text-start md:min-w-[760px]">
            <thead><tr className="border-b border-white/10 text-slate-400"><th className="py-3 px-3">{tr('الطلب')}</th><th className="py-3 px-3">{tr('التاريخ')}</th><th className="py-3 px-3">{tr('المبيعات')}</th><th className="py-3 px-3">{tr('النسبة')}</th><th className="py-3 px-3">{tr('حق المبدع')}</th><th className="py-3 px-3">{tr('الحالة')}</th></tr></thead>
            <tbody className="divide-y divide-white/5">
              {visibleAccruals.map(a => {
                const [label, cls] = statusLabel(a.settlementStatus);
                const barW = maxGross > 0 ? Math.max(8, (a.grossSaleKwd / maxGross) * 100) : 0;
                const shareW = a.grossSaleKwd > 0 ? Math.min(100, (a.accruedAmountKwd / a.grossSaleKwd) * 100) : 0;
                return <tr key={a.id} className="hover:bg-white/3"><td data-label={tr('الطلب')} className="py-3 px-3 text-slate-200" title={a.orderId}>{shortRef(a.orderId, tr('ط'))}</td><td data-label={tr('التاريخ')} className="py-3 px-3 text-slate-400">{new Date(a.createdAt).toLocaleString(LOCALE)}</td><td data-label={tr('المبيعات')} className="py-3 px-3 font-bold">{a.grossSaleKwd.toFixed(3)} {tr('د.ك')}</td><td data-label={tr('النسبة')} className="py-3 px-3 text-gold-300 font-bold">{a.royaltyRatePercent}%</td><td data-label={tr('حق المبدع')} className="py-3 px-3 text-gold-300 font-black"><div>{a.accruedAmountKwd.toFixed(3)} {tr('د.ك')}<span aria-hidden="true" className="block mt-1.5 h-1 rounded-full bg-white/10 overflow-hidden" style={{ width: `${barW}%`, minWidth: 24 }}><span className="block h-full rounded-full bg-gold-400" style={{ width: `${shareW}%`, minWidth: 2 }} /></span></div></td><td data-label={tr('الحالة')} className="py-3 px-3"><span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${cls}`}>{label}</span></td></tr>;
              })}
            </tbody>
          </table>
        </div>
        {creatorAccruals.length > shown && (
          <button type="button" onClick={() => setShown(v => v + 50)} className="mx-auto flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 text-xs font-bold text-gold-300 hover:bg-white/10">{tr('عرض المزيد (')}{creatorAccruals.length - shown} {tr('متبقٍ)')}
          </button>
        )}
      </section>

      <section className="glass-panel rounded-3xl border border-white/10 p-6 space-y-4">
        <h3 className="font-black border-b border-white/10 pb-3">{tr('دفعات التسوية')}</h3>
        <div className="space-y-3">
          {creatorSettlements.length === 0 ? <EmptyState
            variant="inline"
            icon={<Wallet className="w-6 h-6" />}
            title={tr('ما فيه دفعات تسوية بعد')}
            body={tr('المستحقات تتجمّع مع كل عملية بيع، وتنتقل هنا عند إقفال أول دورة تسوية.')}
          /> : creatorSettlements.map(batch => (
            <div key={batch.id} className="p-4 rounded-2xl bg-slate-950/35 border border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3"><div className={`p-2 rounded-xl border ${batch.status === 'PAID' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/20' : 'bg-gold-500/10 text-gold-300 border-gold-400/20'}`}><ShieldCheck className="w-5 h-5" /></div><div><span className="font-bold text-slate-100 block text-sm"><span title={batch.id}>{tr('دفعة')} {shortRef(batch.id, tr('ت'))}</span></span><span className="text-slate-400 text-xs">{new Date(batch.periodStart).toLocaleDateString(LOCALE)} — {new Date(batch.periodEnd).toLocaleDateString(LOCALE)}</span></div></div>
              <div className="sm:text-end"><span className="block font-black text-gold-300 text-lg">{batch.totalAmountKwd.toFixed(3)} {tr('د.ك')}</span><span className="text-xs text-slate-400">{batch.status === 'PAID' && batch.paidAt ? tr('تأكيد الدفع: {0}', new Date(batch.paidAt).toLocaleDateString(LOCALE)) : tr('معتمدة — بانتظار تأكيد الدفع الخارجي')}</span></div>
            </div>
          ))}
        </div>
      </section>

      <PayoutStatement />
    </div>
  );
};
