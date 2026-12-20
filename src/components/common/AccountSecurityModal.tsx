import React, { useState } from 'react';
import { CheckCircle2, Copy, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import { AuthApiError, beginMfaEnrollment, confirmMfaEnrollment } from '../../lib/authClient';
import { SESSION_EXPIRED_EVENT } from '../../lib/apiFetch';
import { DELETION_NOTICE, DELETION_NOTICE_EN, MODERATION_EMAIL, safetyClient } from '../../lib/safetyClient';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { MajalLoader } from '../brand/MajalLoader';
import { LinkedAccountsSection } from './LinkedSignIn';
import { tr } from '../../i18n';

export const AccountSecurityModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const dialogRef = useDialogBehavior<HTMLDivElement>(isOpen, onClose);
  const [enrollment, setEnrollment] = useState<{ manualKey: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<'IDLE' | 'LOADING' | 'CONFIRMED'>('IDLE');
  const [notice, setNotice] = useState('');
  // Set once the server says MFA is already active: re-enrolment then needs the current code.
  const [needsCurrentCode, setNeedsCurrentCode] = useState(false);
  const [currentCode, setCurrentCode] = useState('');
  // طلب حذف الحساب (5.1.1(v)): تأكيد ثم إعادة إدخال كلمة المرور، ثم يُسجَّل الطلب ويُخرَج المستخدم.
  const [deletion, setDeletion] = useState<'IDLE' | 'CONFIRM' | 'SENDING' | 'DONE'>('IDLE');
  const [deletionPassword, setDeletionPassword] = useState('');
  const [deletionError, setDeletionError] = useState('');

  if (!isOpen) return null;

  const requestDeletion = async () => {
    setDeletionError('');
    setDeletion('SENDING');
    try {
      await safetyClient.requestAccountDeletion(deletionPassword);
      setDeletionPassword('');
      setDeletion('DONE');
    } catch (error) {
      setDeletion('CONFIRM');
      setDeletionError(error instanceof Error ? error.message : tr('تعذّر تسجيل الطلب.'));
    }
  };
  // الخادم أنهى الجلسة فعلًا؛ هذا يُعيد الواجهة إلى حالة الزائر.
  const finishDeletion = () => { onClose(); window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)); };

  const begin = async () => {
    setNotice('');
    setStatus('LOADING');
    try {
      setEnrollment(await beginMfaEnrollment(needsCurrentCode ? currentCode : undefined));
    } catch (error) {
      if (error instanceof AuthApiError && error.code === 'MFA_CODE_REQUIRED') { setNeedsCurrentCode(true); setNotice(''); return; }
      setNotice(error instanceof Error ? error.message : tr('تعذّر بدء إعداد المصادقة الثنائية.'));
    } finally {
      setStatus('IDLE');
    }
  };

  const confirm = async () => {
    setNotice('');
    setStatus('LOADING');
    try {
      const result = await confirmMfaEnrollment(code);
      if (result.enabled) {
        setStatus('CONFIRMED');
      } else {
        // A non-throwing failure must not leave the spinner stuck on "جارٍ التحقق…".
        setStatus('IDLE');
        setNotice(tr('الرمز غير صحيح أو انتهت صلاحيته. حاول مرة أخرى.'));
      }
    } catch (error) {
      setStatus('IDLE');
      setNotice(error instanceof Error ? error.message : tr('تعذّر تفعيل المصادقة الثنائية.'));
    }
  };

  return <div className="fixed inset-0 z-[85] bg-slate-950/85 backdrop-blur-md grid place-items-center p-4" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="security-title" className="w-full max-w-lg glass-panel rounded-[28px] border border-white/10 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
      <div className="p-6 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3"><span className="w-11 h-11 rounded-2xl bg-emerald-500/10 border border-emerald-400/20 grid place-items-center text-emerald-300"><ShieldCheck className="w-5 h-5" /></span><div><h2 id="security-title" className="font-black text-slate-100">{tr('أمان الحساب')}</h2><p className="text-xs text-slate-400 mt-1">{tr('أضف طبقة تمنع الدخول حتى لو تسربت كلمة المرور')}</p></div></div>
        <button onClick={onClose} aria-label={tr('إغلاق إعدادات الأمان')} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5"><X className="w-5 h-5" /></button>
      </div>

      <div className="p-6 space-y-5 overflow-y-auto">
        {status === 'CONFIRMED' ? <div className="rounded-2xl p-5 bg-emerald-500/10 border border-emerald-400/20 text-center space-y-3"><CheckCircle2 className="w-10 h-10 text-emerald-300 mx-auto" /><h3 className="font-black text-emerald-200">{tr('تم تفعيل المصادقة الثنائية')}</h3><p className="text-xs text-slate-300 leading-6">{tr('سيطلب النظام رمزاً من تطبيق المصادقة عند تسجيل الدخول القادم.')}</p></div> : !enrollment ? <div className="space-y-4">
          <div className="rounded-2xl p-4 bg-white/[0.03] border border-white/10 flex gap-3"><KeyRound className="w-5 h-5 text-gold-300 shrink-0 mt-0.5" /><p className="text-xs text-slate-300 leading-6">{tr('ستُنشأ لك هوية رمز مصادقة مشفّرة. افتح أي تطبيق مصادقة موثوق، ثم أدخل المفتاح مرة واحدة.')}</p></div>
          {needsCurrentCode && <label className="block space-y-2"><span className="text-xs font-bold text-slate-200">{tr('المصادقة الثنائية مفعّلة. أدخل الرمز الحالي من تطبيق المصادقة لإعادة الإعداد')}</span><input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={currentCode} onChange={event => setCurrentCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl bg-slate-950/60 border border-white/10 p-3 text-center text-xl tracking-[0.4em] text-slate-100 outline-none focus:border-emerald-400/40 focus-visible:ring-2 focus-visible:ring-gold-300" /></label>}
          <button onClick={begin} disabled={status === 'LOADING' || (needsCurrentCode && currentCode.length !== 6)} aria-busy={status === 'LOADING'} className="w-full py-3.5 rounded-2xl bg-gold-500 text-slate-950 font-black text-sm disabled:opacity-50 flex items-center justify-center gap-2">{status === 'LOADING' ? <><MajalLoader size={16} label={tr('جارٍ تجهيز هوية المصادقة…')} /><span>{tr('جارٍ التجهيز…')}</span></> : tr('ابدأ التفعيل')}</button>
        </div> : <div className="space-y-4">
          <div className="space-y-2"><span className="text-xs font-bold text-slate-200">{tr('المفتاح اليدوي')}</span><div className="flex items-center gap-2"><code dir="ltr" className="flex-1 rounded-xl bg-slate-950/60 border border-white/10 p-3 text-center text-xs tracking-widest text-gold-300 break-all">{enrollment.manualKey}</code><button onClick={() => navigator.clipboard?.writeText(enrollment.manualKey)} className="p-3 rounded-xl bg-white/5 border border-white/10 text-slate-300 hover:text-white" aria-label={tr('نسخ مفتاح المصادقة')}><Copy className="w-4 h-4" /></button></div></div>
          <label className="block space-y-2"><span className="text-xs font-bold text-slate-200">{tr('أدخل الرمز الحالي للتأكيد')}</span><input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl bg-slate-950/60 border border-white/10 p-3 text-center text-xl tracking-[0.4em] text-slate-100 outline-none focus:border-emerald-400/40 focus-visible:ring-2 focus-visible:ring-gold-300" /></label>
          <button onClick={confirm} disabled={status === 'LOADING' || code.length !== 6} aria-busy={status === 'LOADING'} className="w-full py-3.5 rounded-2xl bg-emerald-500 text-slate-950 font-black text-sm disabled:opacity-50 flex items-center justify-center gap-2">{status === 'LOADING' ? <><MajalLoader size={16} label={tr('جارٍ التحقق من الرمز…')} /><span>{tr('جارٍ التحقق…')}</span></> : tr('فعّل المصادقة الثنائية')}</button>
        </div>}
        {notice && <div role="alert" className="rounded-xl bg-rose-500/10 border border-rose-400/20 px-4 py-3 text-xs text-rose-200 leading-6">{notice}</div>}

        <LinkedAccountsSection />

        <div className="border-t border-white/10 pt-5 space-y-3">
          {deletion === 'DONE' ? <div role="status" className="rounded-2xl p-4 bg-white/[0.04] border border-white/10 space-y-3">
            <p className="text-sm font-bold text-slate-100 leading-7">{DELETION_NOTICE}</p>
            <p dir="ltr" className="text-xs text-slate-400 leading-6">{DELETION_NOTICE_EN}</p>
            <button onClick={finishDeletion} className="w-full py-3 rounded-2xl bg-gold-500 text-slate-950 font-black text-sm">{tr('تم')}</button>
          </div> : deletion === 'IDLE' ? <button onClick={() => setDeletion('CONFIRM')} className="w-full py-3 rounded-2xl border border-rose-400/30 text-rose-200 font-black text-sm flex items-center justify-center gap-2 hover:bg-rose-500/10"><Trash2 className="w-4 h-4" aria-hidden="true" />{tr('طلب حذف الحساب')}</button> : <div className="rounded-2xl p-4 bg-rose-500/5 border border-rose-400/20 space-y-3">
            <p className="text-xs text-slate-200 leading-6">{tr('سيُسجَّل طلب حذف حسابك وتُنهى جلستك فورًا ولن تستطيع تسجيل الدخول بعدها.')} {DELETION_NOTICE}</p>
            <label className="block space-y-2"><span className="text-xs font-bold text-slate-200">{tr('أعد إدخال كلمة المرور للتأكيد')}</span><input type="password" autoComplete="current-password" value={deletionPassword} onChange={event => setDeletionPassword(event.target.value)} className="w-full rounded-xl bg-slate-950/60 border border-white/10 p-3 text-slate-100 outline-none focus:border-rose-400/40 focus-visible:ring-2 focus-visible:ring-gold-300" /></label>
            {deletionError && <div role="alert" className="text-xs text-rose-200 leading-6">{deletionError}</div>}
            <div className="flex gap-2">
              <button onClick={() => { setDeletion('IDLE'); setDeletionPassword(''); setDeletionError(''); }} disabled={deletion === 'SENDING'} className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 text-slate-200 font-black text-sm">{tr('إلغاء')}</button>
              <button onClick={requestDeletion} disabled={deletion === 'SENDING' || !deletionPassword} aria-busy={deletion === 'SENDING'} className="flex-1 py-3 rounded-2xl bg-rose-500 text-white font-black text-sm disabled:opacity-50">{deletion === 'SENDING' ? tr('جارٍ التسجيل…') : tr('تأكيد طلب الحذف')}</button>
            </div>
          </div>}
          <p className="text-xs text-slate-400 leading-6">{tr('للإبلاغ عن محتوى مخالف أو الاستفسار عن الإشراف:')} <a href={`mailto:${MODERATION_EMAIL}`} dir="ltr" className="underline font-bold text-slate-200">{MODERATION_EMAIL}</a></p>
        </div>
      </div>
    </div>
  </div>;
};
