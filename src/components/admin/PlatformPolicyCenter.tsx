import React, { useEffect, useState } from 'react';
import { Settings2, Save, ShieldCheck, Gauge, Clock3, ShoppingCart, Percent, KeyRound, Radar, ScanSearch, Undo2, ArrowLeft } from 'lucide-react';
import { store } from '../../lib/store';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { ServerPolicy, fetchPolicy, savePolicy } from '../../lib/adminOverview';
import { tr } from '../../i18n';

export const PlatformPolicyCenter: React.FC = () => {
  const [, setTick] = useState(0);
  useEffect(() => store.subscribe(() => setTick(t => t + 1)), []);
  // Real mode: the policy lives on the server (audit-logged); the browser store only holds the demo copy.
  const [serverPolicy, setServerPolicy] = useState<ServerPolicy | null>(null);
  useEffect(() => { if (!IS_DEMO_MODE) fetchPolicy().then(setServerPolicy).catch(() => undefined); }, []);
  const policy = IS_DEMO_MODE ? store.policy : (serverPolicy ?? store.policy);
  const [draft, setDraft] = useState(() => ({ ...policy }));
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setDraft({ ...policy });
  }, [policy.updatedAt]);

  const update = (key: keyof typeof draft, value: number) => setDraft(prev => ({ ...prev, [key]: value }));
  const save = async () => {
    const values = {
      platformFeePercent: Number(draft.platformFeePercent),
      recipeGrantDays: Number(draft.recipeGrantDays),
      maxOrderUnits: Number(draft.maxOrderUnits),
      complianceWarningDays: Number(draft.complianceWarningDays),
      strongMatchThreshold: Number(draft.strongMatchThreshold),
      settlementCycleDays: Number(draft.settlementCycleDays),
      paymentHoldMinutes: Number(draft.paymentHoldMinutes),
      platformFeeCapPercent: Number(draft.platformFeeCapPercent)
    };
    if (!IS_DEMO_MODE) {
      try {
        setServerPolicy(await savePolicy(values));
        setNotice(tr('تم اعتماد سياسة المنصة وتسجيل التغيير في سجل التدقيق.'));
      } catch (e) {
        setNotice(e instanceof Error ? e.message : tr('تعذر حفظ السياسة.'));
      }
      setTimeout(() => setNotice(null), 5000);
      return;
    }
    const result = store.updatePlatformPolicy(values);
    // Surface the ACTUAL guard reason (e.g. blocked in production) instead of always
    // blaming the operator's input values.
    setNotice(result ? tr('تم اعتماد سياسة المنصة وتسجيل التغيير في سجل التدقيق.') : (store.lastGuardMessage || tr('تعذر حفظ السياسة.')));
    setTimeout(() => setNotice(null), 5000);
  };

  const fields = [
    { key: 'platformFeePercent', label: tr('عمولة مجال الافتراضية'), suffix: '%', min: 0, max: 30, icon: <Percent className="w-4 h-4" />, help: tr('تستخدم كقيمة افتراضية عندما لا يحدد عرض تجاري نسبة مختلفة.') },
    { key: 'recipeGrantDays', label: tr('مدة إذن الوصفة'), suffix: tr('يوم'), min: 1, max: 365, icon: <KeyRound className="w-4 h-4" />, help: tr('مدة صلاحية الوصول بعد موافقة المبدع قبل أن ينتهي تلقائيًا.') },
    { key: 'maxOrderUnits', label: tr('الحد الأعلى لوحدات الطلب'), suffix: tr('وحدة'), min: 1, max: 100, icon: <ShoppingCart className="w-4 h-4" />, help: tr('حاجز الحماية في طبقة الحالة يطبَّق حتى لو استدعيت العملية خارج الواجهة.') },
    { key: 'complianceWarningDays', label: tr('نافذة تحذير الامتثال'), suffix: tr('يوم'), min: 1, max: 120, icon: <Clock3 className="w-4 h-4" />, help: tr('قبل انتهاء المستند بهذه المدة يُصنَّف «قريب الانتهاء».') },
    { key: 'strongMatchThreshold', label: tr('عتبة المطابقة القوية'), suffix: '%', min: 50, max: 100, icon: <Radar className="w-4 h-4" />, help: tr('تستخدم في مؤشرات نبض مجال وقياس الفرص عالية الملاءمة.') },
    { key: 'settlementCycleDays', label: tr('دورة التسوية'), suffix: tr('يوم'), min: 1, max: 90, icon: <Gauge className="w-4 h-4" />, help: tr('تحدد النافذة الافتراضية لكشف التسوية، ولا تعني أن التحويل البنكي تم.') },
    { key: 'paymentHoldMinutes', label: tr('مدة حجز الدفع'), suffix: tr('دقيقة'), min: 5, max: 60, icon: <Clock3 className="w-4 h-4" />, help: tr('تُحجز كمية الطلب بانتظار الدفع هذه المدة ثم تتحرر تلقائيًا.') },
    { key: 'platformFeeCapPercent', label: tr('سقف عمولة العرض'), suffix: '%', min: 1, max: 30, icon: <Percent className="w-4 h-4" />, help: tr('أعلى عمولة يقبلها الخادم في أي عرض تجاري جديد.') }
  ] as const;

  const changes = fields.filter(field => Number(draft[field.key]) !== Number(policy[field.key]));
  const impactSignals = [
    changes.some(item => item.key === 'platformFeePercent') && tr('{0} عرضاً قائماً يحتاج مراجعة؛ القيمة الجديدة لا تعيد كتابة العروض السابقة.', store.collaborations.filter(item => item.currentOffer).length),
    changes.some(item => item.key === 'recipeGrantDays') && tr('{0} إذن وصفة نشط يبقى بتاريخ انتهائه الحالي؛ السياسة تطبق على الأذونات الجديدة.', store.recipeGrants.filter(item => item.status === 'APPROVED').length),
    changes.some(item => item.key === 'paymentHoldMinutes') && tr('الطلبات المعلّقة الحالية تحتفظ بمهلتها؛ المدة الجديدة تسري على الطلبات الجديدة.'),
    changes.some(item => item.key === 'platformFeeCapPercent') && tr('العروض القائمة لا تتغير؛ السقف الجديد يسري على العروض الجديدة فقط.'),
    changes.some(item => item.key === 'maxOrderUnits') && tr('{0} إطلاق حي سيتأثر بحد الطلب الجديد.', store.launches.filter(item => ['LIVE', 'PERMANENT'].includes(item.status)).length),
    changes.some(item => item.key === 'complianceWarningDays') && tr('{0} مستند امتثال ستعاد قراءة نافذة تحذيره عند التحديث القادم.', store.compliance.length),
    changes.some(item => item.key === 'strongMatchThreshold') && tr('{0} مطابقة ستصنف قوية وفق العتبة المقترحة.', store.matches.filter(item => item.matchScore.overallScore >= Number(draft.strongMatchThreshold)).length),
    changes.some(item => item.key === 'settlementCycleDays') && tr('{0} مبدعين لديهم مستحقات مؤهلة؛ الاعتماد لا ينفذ دفعاً.', new Set(store.accruals.filter(item => item.settlementStatus === 'SETTLEMENT_ELIGIBLE').map(item => item.creatorId)).size)
  ].filter(Boolean) as string[];

  return (
    <section className="glass-panel rounded-3xl p-5 md:p-6 border border-white/10 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gold-300/10 border border-gold-300/20 flex items-center justify-center text-gold-300"><Settings2 className="w-6 h-6" /></div>
          <div>
            <h2 className="text-lg font-black">{tr('مركز سياسات المنصة')}</h2>
            <p className="text-xs text-slate-400 mt-1">{tr('سياسات تشغيل عالمية لا يمكن تعديلها إلا من السوبر أدمن.')}</p>
          </div>
        </div>
        <div className="text-xs text-slate-400 leading-5">{tr('آخر تحديث:')} {new Date(policy.updatedAt).toLocaleString('ar-KW-u-nu-latn')}<br />{tr('بواسطة:')} {policy.updatedBy === 'system-default' ? tr('الإعداد الافتراضي للنظام') : policy.updatedBy}
        </div>
      </div>

      {notice && <div className={`rounded-2xl px-4 py-3 text-xs font-bold border ${notice.startsWith('تم') ? 'bg-emerald-500/10 border-emerald-400/20 text-emerald-300' : 'bg-rose-500/10 border-rose-400/20 text-rose-300'}`}>{notice}</div>}

      <div className="grid sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {fields.map(field => (
          <label key={field.key} className="rounded-2xl p-4 bg-slate-950/40 border border-white/10 space-y-3">
            <div className="flex items-center gap-2 text-slate-200 font-bold text-sm">{field.icon}<span>{field.label}</span></div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={field.min}
                max={field.max}
                value={draft[field.key] as number}
                onChange={e => update(field.key, Number(e.target.value))}
                className="glass-input w-full rounded-xl px-3 py-2.5 text-sm outline-none font-mono"
              />
              <span className="text-xs text-slate-400 whitespace-nowrap">{field.suffix}</span>
            </div>
            <p className="text-xs text-slate-400 leading-5">{field.help}</p>
          </label>
        ))}
      </div>

      {changes.length > 0 && <div className="rounded-2xl p-4 bg-sky-500/5 border border-sky-400/20 space-y-3" aria-live="polite">
        <div className="flex items-center gap-2 text-sky-200 font-black text-sm"><ScanSearch className="w-4 h-4" /><span>{tr('معاينة أثر القرار قبل اعتماده')}</span></div>
        <div className="flex flex-wrap gap-2">
          {changes.map(item => <span key={item.key} className="px-2.5 py-1 rounded-lg bg-slate-950/40 border border-white/10 text-xs text-slate-300 inline-flex items-center gap-1.5">{item.label}: <bdi>{policy[item.key]}</bdi> <ArrowLeft className="w-3 h-3 text-gold-300" aria-label={tr('يصبح')} /> <bdi>{draft[item.key]}</bdi></span>)}
        </div>
        <ul className="space-y-1.5 text-xs text-slate-400 leading-5">
          {impactSignals.map(signal => <li key={signal} className="flex items-start gap-2"><span className="mt-2 w-1.5 h-1.5 shrink-0 rounded-full bg-sky-300" aria-hidden="true" /><span>{signal}</span></li>)}
        </ul>
      </div>}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-4 border-t border-white/10">
        <div className="flex items-start gap-2 text-xs text-slate-400 leading-6 max-w-2xl">
          <ShieldCheck className="w-4 h-4 mt-1 shrink-0 text-emerald-300" />
          <span>{tr('تعديل هذه القيم يغيّر منطق النظام نفسه، وليس مجرد نص في الواجهة. كل تغيير يُسجل باسم السوبر أدمن في سجل التدقيق.')}</span>
        </div>
        <div className="flex items-center gap-2">
          {changes.length > 0 && <button onClick={() => setDraft({ ...policy })} className="px-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-slate-300 hover:text-white text-xs font-bold flex items-center gap-2"><Undo2 className="w-4 h-4" /> {tr('إلغاء المسودة')}</button>}
          <button onClick={save} disabled={!changes.length} className="px-6 py-3.5 rounded-2xl bg-gold-300 hover:bg-gold-200 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-black text-xs flex items-center justify-center gap-2">
            <Save className="w-4 h-4" /> {tr('اعتماد')} {changes.length || 0} {tr('تغييرات')}
          </button>
        </div>
      </div>
    </section>
  );
};
