import React, { useMemo, useState } from 'react';
import { X, Check, Briefcase, ChevronDown } from 'lucide-react';
import { DateField } from '../common/DateField';
import { store } from '../../lib/store';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { tr } from '../../i18n';

interface ChallengePublisherProps {
  isOpen: boolean;
  onClose: () => void;
}

const toLocalDate = (date: Date) => {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const ChallengePublisher: React.FC<ChallengePublisherProps> = ({ isOpen, onClose }) => {
  const dialogRef = useDialogBehavior<HTMLDivElement>(isOpen, onClose);
  const host = useMemo(() => store.hosts.find(h => h.id === store.activeUser.hostBusinessId), [store.activeUser.hostBusinessId]);
  const defaultDeadline = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return toLocalDate(d);
  }, []);

  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [category, setCategory] = useState(tr('حلويات'));
  const [targetPriceKwd, setTargetPriceKwd] = useState<number>(8.5);
  const [costCeilingKwd, setCostCeilingKwd] = useState<number>(3);
  const [estimatedVolumeUnits, setEstimatedVolumeUnits] = useState<number>(1000);
  const [deadline, setDeadline] = useState(defaultDeadline);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    const result = await store.publishChallenge({
      title: title.trim(),
      brief: brief.trim(),
      category,
      targetPriceKwd,
      costCeilingKwd,
      estimatedVolumeUnits: Math.max(1, estimatedVolumeUnits),
      deadline: new Date(`${deadline}T23:59:59`).toISOString(),
      equipmentAvailable: host?.capabilities.equipment.slice(0, 6) || [],
      dietaryConstraints: [],
      exclusivityPreference: true
    });
    if (!result) {
      setNotice(store.lastGuardMessage || tr('تعذر نشر التحدي. تأكد من العنوان، الوصف، الأسعار، الموعد والصلاحية.'));
      return;
    }
    setNotice(tr('تم نشر التحدي وربطه بالمنشأة وتسجيله في سجل التدقيق.'));
    setTimeout(onClose, 650);
  };

  const isValid = title.trim().length >= 4 && brief.trim().length >= 10 && targetPriceKwd > 0 && costCeilingKwd >= 0 && costCeilingKwd < targetPriceKwd && estimatedVolumeUnits > 0 && !!deadline;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="challenge-publisher-title" className="glass-panel border border-white/10 rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl text-slate-100 flex flex-col max-h-[92dvh]">
        <div className="p-5 bg-slate-950/45 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-gold-300/10 text-gold-300 rounded-xl border border-gold-300/20"><Briefcase className="w-5 h-5" /></div>
            <div>
              <h3 id="challenge-publisher-title" className="font-black text-base">{tr('نشر تحدي ابتكار جديد')}</h3>
              <p className="text-xs text-slate-400 mt-1">{tr('المنشأة:')} {host?.commercialName || tr('غير محددة')}</p>
            </div>
          </div>
          <button onClick={onClose} aria-label={tr('إغلاق ناشر التحدي')} className="p-2 text-slate-400 hover:text-slate-100 rounded-xl hover:bg-white/5"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 text-xs">
          {notice && <div role="status" className={`rounded-xl p-3 border font-bold ${notice.startsWith('تم') ? 'bg-emerald-500/10 border-emerald-400/20 text-emerald-300' : 'bg-rose-500/10 border-rose-400/20 text-rose-300'}`}>{notice}</div>}

          <fieldset className="mj-group">
            <legend>{tr('الفكرة')}</legend>
            <label className="block">
              <span className="mj-label">{tr('عنوان التحدي')}</span>
              <input type="text" value={title} onChange={e => setTitle(e.target.value)} placeholder={tr('مثال: حلوى كويتية جديدة لموسم الشتاء')} className="mj-field glass-input" />
            </label>
            <label className="block">
              <span className="mj-label">{tr('موجز الحاجة التجارية')}</span>
              <textarea rows={4} value={brief} onChange={e => setBrief(e.target.value)} placeholder={tr('ما نوع المنتج المطلوب؟ ما القيود التشغيلية؟ وما الذي سيجعل المقترح مناسبًا للمنشأة؟')} className="mj-field glass-input resize-none leading-6" />
            </label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="mj-label">{tr('الفئة')}</span>
                <span className="mj-select">
                  <select value={category} onChange={e => setCategory(e.target.value)} className="mj-field glass-input">
                    <option value="حلويات">{tr('حلويات وكيك')}</option>
                    <option value="صلصات">{tr('صلصات ومخللات')}</option>
                    <option value="مخبوزات">{tr('مخبوزات وفطائر')}</option>
                    <option value="وجبات">{tr('وجبات')}</option>
                  </select>
                  <ChevronDown aria-hidden="true" />
                </span>
              </label>
              <label className="block">
                <span className="mj-label">{tr('الموعد النهائي')}</span>
                <DateField min={toLocalDate(new Date())} value={deadline} onChange={e => setDeadline(e.target.value)} />
              </label>
            </div>
          </fieldset>

          <fieldset className="mj-group">
            <legend>{tr('الأرقام المستهدفة')}</legend>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="block"><span className="mj-label">{tr('سعر البيع (د.ك)')}</span><input type="number" inputMode="decimal" min="0.1" step="0.25" value={targetPriceKwd} onChange={e => setTargetPriceKwd(Number(e.target.value))} className="mj-field glass-input text-gold-300 font-bold" /></label>
              <label className="block"><span className="mj-label">{tr('سقف التكلفة (د.ك)')}</span><input type="number" inputMode="decimal" min="0" step="0.25" value={costCeilingKwd} onChange={e => setCostCeilingKwd(Number(e.target.value))} className="mj-field glass-input" /></label>
              <label className="block"><span className="mj-label">{tr('الحجم المتوقع (قطعة)')}</span><input type="number" inputMode="numeric" min="1" step="50" value={estimatedVolumeUnits} onChange={e => setEstimatedVolumeUnits(Number(e.target.value))} className="mj-field glass-input" /></label>
            </div>
          </fieldset>

          <p className="rounded-2xl p-3 bg-white/5 border border-white/10 text-xs text-slate-400 leading-6">{tr('المعدات تُؤخذ من ملف المنشأة تلقائيًا. يظهر التحدي ضمن سياق منشأتك فقط، ويُحفظ اسم من نشره في سجل التدقيق.')}
          </p>
        </div>

        <div className="p-4 bg-slate-950/45 border-t border-white/10 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2.5 bg-white/5 text-slate-300 font-bold rounded-xl text-xs border border-white/10">{tr('إلغاء')}</button>
          <button onClick={handleSubmit} disabled={!isValid} className="px-5 py-2.5 bg-gold-300 hover:bg-gold-200 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-black rounded-xl text-xs flex items-center gap-1.5"><Check className="w-4 h-4" /><span>{tr('نشر التحدي')}</span></button>
        </div>
      </div>
    </div>
  );
};
