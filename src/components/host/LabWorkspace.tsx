import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Award, Calculator, Plus, AlertCircle, History } from 'lucide-react';
import { store } from '../../lib/store';
import { Collaboration, LabBatch } from '../../types/majal';
import { UnitEconomicsModal } from '../common/UnitEconomicsModal';
import { EmptyState } from '../common/EmptyState';
import { roleLabel } from '../../lib/permissions';
import { tr, LOCALE } from '../../i18n';

interface LabWorkspaceProps {
  collaboration: Collaboration;
}

/** Display-only Arabic names for a lab batch decision; the stored value is unchanged. */
const BATCH_DECISION_LABELS: Record<string, string> = { APPROVE_NEXT: tr('تجربة أخرى'), PRODUCTION_CANDIDATE: tr('مرشح إنتاج'), REJECT: tr('مرفوض') };

export const LabWorkspace: React.FC<LabWorkspaceProps> = ({ collaboration }) => {
  const [, setTick] = useState(0);
  useEffect(() => store.subscribe(() => setTick(t => t + 1)), []);
  const [showCalculator, setShowCalculator] = useState(false);
  const product = store.products.find(p => p.id === collaboration.productId);
  const tastingSession = store.tastings.find(t => t.collaborationId === collaboration.id);
  const recipeVersions = store.recipeVersions.filter(r => r.productId === collaboration.productId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const batches = store.labBatches.filter(b => b.collaborationId === collaboration.id).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const [recipeVersion, setRecipeVersion] = useState(product?.currentRecipeVersion || recipeVersions[0]?.versionNumber || 'V1.0');
  const [yieldQuantity, setYieldQuantity] = useState(10);
  const [measuredCostKwd, setMeasuredCostKwd] = useState(0);
  const [prepTimeMinutes, setPrepTimeMinutes] = useState(30);
  const [wastePercentage, setWastePercentage] = useState(0);
  const [batchDecisionNote, setBatchDecisionNote] = useState('');
  const [proposedChanges, setProposedChanges] = useState('');
  const [selectedBatchDecision, setSelectedBatchDecision] = useState<LabBatch['decision']>('APPROVE_NEXT');
  const [notice, setNotice] = useState('');

  const latest = batches[0];
  const improvement = useMemo(() => {
    if (batches.length < 2) return undefined;
    const previous = batches[1];
    return {
      cost: latest.measuredCostKwd - previous.measuredCostKwd,
      time: latest.prepTimeMinutes - previous.prepTimeMinutes,
      waste: latest.wastePercentage - previous.wastePercentage
    };
  }, [batches.length, latest?.id]);

  const handleRecordNewBatch = async () => {
    const batch = await store.addLabBatch(collaboration.id, {
      recipeVersion,
      batchDate: new Date().toISOString(),
      yieldQuantity,
      measuredCostKwd,
      prepTimeMinutes,
      wastePercentage,
      tastingResult: batchDecisionNote.trim() || tr('لا توجد ملاحظة تذوق إضافية.'),
      photos: [],
      proposedChanges: proposedChanges.trim() || tr('لا توجد تغييرات مقترحة.'),
      decision: selectedBatchDecision
    });
    if (!batch) {
      setNotice(store.lastGuardMessage || tr('تعذر حفظ الدفعة. تحقق من الصلاحيات والقيم المدخلة.'));
      return;
    }
    setNotice(tr('تم حفظ الدفعة {0} وربطها بالتعاون وسجل التدقيق.', batch.id));
    setBatchDecisionNote('');
    setProposedChanges('');
    setTimeout(() => setNotice(''), 3500);
  };

  return (
    <div className="grid gap-6 sm:grid-cols-2 items-start text-slate-100">
      <section className="sm:col-span-2 glass-panel p-6 rounded-3xl border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-gold-500/10 text-gold-300 rounded-2xl border border-gold-300/20"><FlaskConical className="w-6 h-6" /></div>
          <div><h3 className="text-lg font-black">{tr('مختبر تطوير المنتج')}</h3><p className="text-xs text-slate-400 mt-1 leading-6">{tr('كل دفعة محفوظة كبيانات تشغيلية قابلة للمراجعة؛ لا توجد أرقام افتراضية عند تسجيل تجربة جديدة.')}</p></div>
        </div>
        <button onClick={() => setShowCalculator(true)} className="px-4 py-2.5 bg-gold-500 hover:bg-gold-400 text-slate-950 font-black rounded-xl text-xs flex items-center gap-2"><Calculator className="w-4 h-4" /> {tr('حاسبة الجدوى')}</button>
      </section>

      {notice && <div className={`sm:col-span-2 p-3 rounded-xl text-xs font-bold border ${notice.startsWith('تم') ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/20' : 'bg-rose-500/10 text-rose-300 border-rose-400/20'}`}>{notice}</div>}

      {tastingSession && (
        <section className="sm:col-span-2 glass-panel p-6 rounded-3xl border border-white/10 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap"><div className="flex items-center gap-2 text-gold-300 font-bold text-sm"><Award className="w-5 h-5" /><span>{tr('جلسة التذوق المسجلة — التذوق الأعمى')}</span></div><span dir="ltr" className="px-2.5 py-1 rounded-full text-xs font-black bg-emerald-500/10 text-emerald-300 border border-emerald-400/20 font-mono">{tastingSession.aggregateOverallScore} / 10</span></div>
          <div className="grid sm:grid-cols-2 md:grid-cols-2 gap-4 text-xs">{tastingSession.scorecards.map((sc, i) => <div key={i} className="p-4 rounded-xl bg-slate-950/45 border border-white/10"><div className="flex items-center justify-between font-bold"><span>{sc.evaluatorName} — {roleLabel(sc.evaluatorRole as never) || sc.evaluatorRole}</span><span dir="ltr" className="text-gold-300">{sc.overallScore}/10</span></div><p className="text-slate-400 text-xs leading-6 mt-2">{sc.notes}</p></div>)}</div>
        </section>
      )}

      <section className="glass-panel p-6 rounded-3xl border border-white/10 space-y-5 text-xs">
        <div className="flex items-center gap-2"><Plus className="w-4 h-4 text-gold-300" /><h4 className="font-black text-sm">{tr('تسجيل دفعة تجريبية جديدة')}</h4></div>
        <div className="grid lg:grid-cols-2 xl:grid-cols-3 gap-4">
          <label className="space-y-1"><span className="text-slate-400 font-bold">{tr('نسخة الوصفة')}</span><select value={recipeVersion} onChange={e => setRecipeVersion(e.target.value)} className="w-full glass-input rounded-xl p-3 outline-none">{recipeVersions.map(v => <option key={v.id} value={v.versionNumber}>{v.versionNumber}</option>)}</select></label>
          <label className="space-y-1"><span className="text-slate-400 font-bold">{tr('إنتاجية الدفعة')}</span><input type="number" min="1" value={yieldQuantity} onChange={e => setYieldQuantity(Number(e.target.value))} className="w-full glass-input rounded-xl p-3 outline-none" /></label>
          <label className="space-y-1"><span className="text-slate-400 font-bold">{tr('التكلفة المقاسة د.ك')}</span><input type="number" min="0" step="0.001" value={measuredCostKwd} onChange={e => setMeasuredCostKwd(Number(e.target.value))} className="w-full glass-input rounded-xl p-3 outline-none" /></label>
          <label className="space-y-1"><span className="text-slate-400 font-bold">{tr('زمن التحضير بالدقائق')}</span><input type="number" min="1" value={prepTimeMinutes} onChange={e => setPrepTimeMinutes(Number(e.target.value))} className="w-full glass-input rounded-xl p-3 outline-none" /></label>
          <label className="space-y-1"><span className="text-slate-400 font-bold">{tr('الهدر %')}</span><input type="number" min="0" max="100" step="0.1" value={wastePercentage} onChange={e => setWastePercentage(Number(e.target.value))} className="w-full glass-input rounded-xl p-3 outline-none" /></label>
          <label className="space-y-1"><span className="text-slate-400 font-bold">{tr('القرار')}</span><select value={selectedBatchDecision} onChange={e => setSelectedBatchDecision(e.target.value as LabBatch['decision'])} className="w-full glass-input rounded-xl p-3 outline-none"><option value="APPROVE_NEXT">{tr('تجربة أخرى')}</option><option value="PRODUCTION_CANDIDATE">{tr('مرشح إنتاج')}</option><option value="REJECT">{tr('مرفوض')}</option></select></label>
        </div>
        <div className="grid xl:grid-cols-2 gap-4"><label className="space-y-1"><span className="text-slate-400 font-bold">{tr('ملاحظات التذوق/التشغيل')}</span><textarea rows={3} value={batchDecisionNote} onChange={e => setBatchDecisionNote(e.target.value)} className="w-full glass-input rounded-xl p-3 outline-none resize-none" /></label><label className="space-y-1"><span className="text-slate-400 font-bold">{tr('التغييرات المقترحة')}</span><textarea rows={3} value={proposedChanges} onChange={e => setProposedChanges(e.target.value)} className="w-full glass-input rounded-xl p-3 outline-none resize-none" /></label></div>
        <button onClick={handleRecordNewBatch} className="px-5 py-3 bg-gold-500 hover:bg-gold-400 text-slate-950 font-black rounded-xl text-xs">{tr('حفظ الدفعة وربطها بالسجل')}</button>
      </section>

      <section className="glass-panel p-6 rounded-3xl border border-white/10 space-y-4">
        <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><History className="w-4 h-4 text-sky-300" /><h4 className="font-black">{tr('سجل الدفعات')}</h4></div><span className="text-xs text-slate-400">{batches.length} {tr('دفعات')}</span></div>
        {improvement && <div className="grid grid-cols-3 gap-2 text-xs"><div className="rounded-xl p-3 bg-white/5 border border-white/10">{tr('Δ التكلفة')} <strong className={improvement.cost <= 0 ? 'text-emerald-300' : 'text-rose-300'}>{improvement.cost.toFixed(3)}</strong></div><div className="rounded-xl p-3 bg-white/5 border border-white/10">{tr('Δ الزمن')} <strong className={improvement.time <= 0 ? 'text-emerald-300' : 'text-rose-300'}>{improvement.time}</strong></div><div className="rounded-xl p-3 bg-white/5 border border-white/10">{tr('Δ الهدر')} <strong className={improvement.waste <= 0 ? 'text-emerald-300' : 'text-rose-300'}>{improvement.waste.toFixed(1)}%</strong></div></div>}
        <div className="space-y-3 text-xs">{batches.length === 0 ? <EmptyState
          variant="inline"
          icon={<FlaskConical className="w-6 h-6" />}
          title={tr('ما فيه دفعات محفوظة')}
          body={tr('سجّل أول دفعة اختبار بالكمية والتكلفة والوقت والهدر، عشان تقدر تقارن الدفعات اللاحقة عليها.')}
        /> : batches.map(b => <div key={b.id} className="p-4 rounded-2xl bg-slate-950/40 border border-white/10 space-y-3"><div className="flex items-center justify-between gap-3 flex-wrap"><span className="font-black text-gold-300">{new Date(b.batchDate).toLocaleString(LOCALE)} — {b.recipeVersion}</span><span className={`px-2.5 py-1 rounded-full text-xs font-black border ${b.decision === 'PRODUCTION_CANDIDATE' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/20' : b.decision === 'REJECT' ? 'bg-rose-500/10 text-rose-300 border-rose-400/20' : 'bg-amber-500/10 text-amber-300 border-amber-400/20'}`}>{BATCH_DECISION_LABELS[b.decision] ?? b.decision}</span></div><div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-slate-400"><div>{tr('تكلفة')} <strong className="text-slate-100">{b.measuredCostKwd.toFixed(3)}</strong></div><div>{tr('إنتاجية')} <strong className="text-slate-100">{b.yieldQuantity}</strong></div><div>{tr('زمن')} <strong className="text-slate-100">{b.prepTimeMinutes}{tr('د')}</strong></div><div>{tr('هدر')} <strong className="text-slate-100">{b.wastePercentage}%</strong></div></div><p className="text-slate-400 leading-6">{b.tastingResult}</p>{b.proposedChanges && <div className="flex gap-2 text-xs text-sky-300"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{b.proposedChanges}</div>}</div>)}</div>
      </section>

      {showCalculator && <UnitEconomicsModal isOpen={showCalculator} onClose={() => setShowCalculator(false)} />}
    </div>
  );
};
