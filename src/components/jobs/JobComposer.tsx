import React, { FormEvent, useState } from 'react';
import { BriefcaseBusiness, CheckCircle2, Send, X } from 'lucide-react';
import { createKuwaitiJob } from '../../lib/ecosystemClient';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { hapticError, hapticSuccess } from '../../lib/nativeHaptics';
import { tr } from '../../i18n';

interface Props { isOpen: boolean; onClose: () => void; onCreated?: () => void; employerLabel?: string; }

export const JobComposer: React.FC<Props> = ({ isOpen, onClose, onCreated, employerLabel }) => {
  const dialogRef = useDialogBehavior<HTMLDivElement>(isOpen, onClose);
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [employmentType, setEmploymentType] = useState<'FULL_TIME'|'PART_TIME'|'CONTRACT'|'INTERNSHIP'>('FULL_TIME');
  const [location, setLocation] = useState(tr('الكويت'));
  const [description, setDescription] = useState('');
  const [requirements, setRequirements] = useState('');
  const [salaryMin, setSalaryMin] = useState('');
  const [salaryMax, setSalaryMax] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  if (!isOpen) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setSuccess(''); setBusy(true);
    try {
      const result = await createKuwaitiJob({
        title, department, employmentType, location, description,
        requirements: requirements.split('\n').map(v => v.trim()).filter(Boolean),
        ...(salaryMin ? { salaryMinFils: Math.round(Number(salaryMin) * 1000) } : {}),
        ...(salaryMax ? { salaryMaxFils: Math.round(Number(salaryMax) * 1000) } : {})
      });
      hapticSuccess();
      setSuccess(result.message);
      onCreated?.();
    } catch (caught) { hapticError(); setError(caught instanceof Error ? caught.message : tr('تعذّر إرسال الإعلان.')); }
    finally { setBusy(false); }
  };

  return <div className="fixed inset-0 z-[90] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="job-composer-title" className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto glass-panel rounded-[28px] border border-white/10 shadow-2xl">
      <div className="sticky top-0 z-10 p-5 border-b border-white/10 bg-ink-700/90 backdrop-blur-xl flex items-center justify-between">
        <div className="flex items-center gap-3"><span className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-400/20 grid place-items-center"><BriefcaseBusiness className="w-5 h-5 text-emerald-300" /></span><div><h2 id="job-composer-title" className="font-black">{tr('بوابة توظيف كويتي')}</h2><p className="text-xs text-slate-400 mt-1">{employerLabel || tr('إعلان جهة العمل')} {tr('— كل إعلان يمر على اعتماد إدارة مجال قبل النشر.')}</p></div></div>
        <button onClick={onClose} aria-label={tr('إغلاق')} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5"><X className="w-5 h-5" /></button>
      </div>
      {success ? <div className="p-8 text-center space-y-4"><CheckCircle2 className="w-12 h-12 text-emerald-300 mx-auto" /><h3 className="font-black text-lg">{tr('وصل الإعلان للإدارة')}</h3><p className="text-sm text-slate-400 leading-7 max-w-md mx-auto">{success}</p><button onClick={onClose} className="px-5 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-slate-950 font-black text-xs">{tr('تم')}</button></div> :
      <form onSubmit={submit} className="p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="sm:col-span-2 text-xs font-bold text-slate-300">{tr('المسمى الوظيفي')}<input value={title} onChange={e=>setTitle(e.target.value)} required minLength={2} maxLength={160} className="mt-1.5 w-full glass-input rounded-xl px-4 py-3 text-sm outline-none" placeholder={tr('مثال: مشرف تشغيل مطبخ')} /></label>
          <label className="text-xs font-bold text-slate-300">{tr('القسم')}<input value={department} onChange={e=>setDepartment(e.target.value)} maxLength={120} className="mt-1.5 w-full glass-input rounded-xl px-4 py-3 text-sm outline-none" placeholder={tr('التشغيل')} /></label>
          <label className="text-xs font-bold text-slate-300">{tr('نوع العمل')}<select value={employmentType} onChange={e=>setEmploymentType(e.target.value as typeof employmentType)} className="mt-1.5 w-full glass-input rounded-xl px-4 py-3 text-sm outline-none"><option value="FULL_TIME">{tr('دوام كامل')}</option><option value="PART_TIME">{tr('دوام جزئي')}</option><option value="CONTRACT">{tr('عقد')}</option><option value="INTERNSHIP">{tr('تدريب')}</option></select></label>
          <label className="sm:col-span-2 text-xs font-bold text-slate-300">{tr('الموقع')}<input value={location} onChange={e=>setLocation(e.target.value)} required maxLength={160} className="mt-1.5 w-full glass-input rounded-xl px-4 py-3 text-sm outline-none" /></label>
          <label className="sm:col-span-2 text-xs font-bold text-slate-300">{tr('وصف الوظيفة')}<textarea value={description} onChange={e=>setDescription(e.target.value)} required minLength={20} maxLength={4000} rows={4} className="mt-1.5 w-full glass-input rounded-xl px-4 py-3 text-sm outline-none resize-none" placeholder={tr('المهام، بيئة العمل، وما الذي سيقوم به الموظف...')} /></label>
          <label className="sm:col-span-2 text-xs font-bold text-slate-300">{tr('المتطلبات')} <span className="text-slate-400 font-medium">{tr('(كل شرط في سطر)')}</span><textarea value={requirements} onChange={e=>setRequirements(e.target.value)} rows={3} className="mt-1.5 w-full glass-input rounded-xl px-4 py-3 text-sm outline-none resize-none" placeholder={tr('خبرة في التشغيل\nإجادة التعامل مع فرق العمل')} /></label>
          <label className="text-xs font-bold text-slate-300">{tr('راتب من')} <span className="text-slate-400">{tr('د.ك — اختياري')}</span><input value={salaryMin} onChange={e=>setSalaryMin(e.target.value)} inputMode="decimal" className="mt-1.5 w-full glass-input rounded-xl px-4 py-3 text-sm outline-none" /></label>
          <label className="text-xs font-bold text-slate-300">{tr('راتب إلى')} <span className="text-slate-400">{tr('د.ك — اختياري')}</span><input value={salaryMax} onChange={e=>setSalaryMax(e.target.value)} inputMode="decimal" className="mt-1.5 w-full glass-input rounded-xl px-4 py-3 text-sm outline-none" /></label>
        </div>
        <div className="rounded-2xl p-4 bg-emerald-500/5 border border-emerald-400/15 text-xs text-slate-300 leading-6">{tr('هذه البوابة مخصصة لفرص توظيف الكويتيين. الإعلان يبقى')} <strong className="text-amber-300">{tr('بانتظار المراجعة')}</strong> {tr('ولا يظهر للعامة إلا بعد موافقة إدارة مجال.')}</div>
        {error && <div role="alert" className="rounded-xl p-3 bg-rose-500/10 border border-rose-400/20 text-xs text-rose-200">{error}</div>}
        <button disabled={busy} className="w-full py-3.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-slate-950 text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50"><Send className="w-4 h-4" />{busy ? tr('جارٍ الإرسال…') : tr('إرسال للإدارة للموافقة')}</button>
      </form>}
    </div>
  </div>;
};
