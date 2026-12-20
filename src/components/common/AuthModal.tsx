import React, { FormEvent, useState } from 'react';
import { Building2, Eye, EyeOff, KeyRound, LogIn, RefreshCcw, ShieldCheck, Sparkles, Store, Truck, UserPlus, X } from 'lucide-react';
import { AuthApiError, AuthSession, login, register } from '../../lib/authClient';
import { MajalLoader } from '../brand/MajalLoader';
import { legalLinkProps } from '../../lib/nativeShell';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { UserRole } from '../../types/majal';
import { DemoEntryButton } from './DemoEntryButton';
import { LinkedSignInButtons } from './LinkedSignIn';
import { tr } from '../../i18n';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (session: AuthSession) => void | Promise<void>;
}

// Mirrors the server-side reset token shape (server/auth.ts): 32 random bytes encoded as
// base64url, i.e. exactly 43 characters. The bounds here are input hygiene only — the server
// is the authority.
const RESET_TOKEN_MIN_LENGTH = 43;
const RESET_TOKEN_MAX_LENGTH = 64;



export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onAuthenticated }) => {
  const dialogRef = useDialogBehavior<HTMLDivElement>(isOpen, onClose);
  const [mode, setMode] = useState<'LOGIN' | 'REGISTER' | 'RESET_REQUEST' | 'RESET_VERIFY'>('LOGIN');
  const [role, setRole] = useState<UserRole>('CREATOR');
  const [accountType, setAccountType] = useState<'STANDARD' | 'SUPPLIER'>('STANDARD');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [commercialName, setCommercialName] = useState('');
  const [businessType, setBusinessType] = useState<'RESTAURANT' | 'BAKERY' | 'CENTRAL_KITCHEN' | 'CAFE' | 'FACTORY'>('RESTAURANT');
  const [commercialRegistrationNo, setCommercialRegistrationNo] = useState('');
  const [supplierCommercialName, setSupplierCommercialName] = useState('');
  const [supplierCategory, setSupplierCategory] = useState('');
  const [supplierRegistrationNo, setSupplierRegistrationNo] = useState('');
  const [supplierDescription, setSupplierDescription] = useState('');
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const resetMode = (nextMode: 'LOGIN' | 'REGISTER' | 'RESET_REQUEST') => {
    setMode(nextMode);
    setNeedsMfa(false);
    setMfaCode('');
    setResetCode('');
    setError('');
    setSuccessMsg('');
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      if (mode === 'LOGIN') {
        const session = await login(email, password, needsMfa ? mfaCode : undefined);
        await onAuthenticated(session);
        onClose();
      } else if (mode === 'RESET_REQUEST') {
        const { requestPasswordReset } = await import('../../lib/authClient');
        const res = await requestPasswordReset(email);
        setSuccessMsg(res.message);
        setMode('RESET_VERIFY');
      } else if (mode === 'RESET_VERIFY') {
        const { verifyPasswordReset } = await import('../../lib/authClient');
        const session = await verifyPasswordReset(email, resetCode, password);
        await onAuthenticated(session);
        onClose();
      } else {
        const session = await register({
          name,
          email,
          phone,
          password,
          termsAccepted: true,
          privacyAccepted: true,
          role,
          accountType,
          ...(role === 'HOST_OWNER' ? {
            organization: {
              commercialName,
              businessType,
              ...(commercialRegistrationNo.trim() ? { commercialRegistrationNo: commercialRegistrationNo.trim() } : {})
            }
          } : {}),
          ...(accountType === 'SUPPLIER' ? {
            supplier: {
              commercialName: supplierCommercialName,
              category: supplierCategory,
              ...(supplierRegistrationNo.trim() ? { commercialRegistrationNo: supplierRegistrationNo.trim() } : {}),
              ...(supplierDescription.trim() ? { description: supplierDescription.trim() } : {})
            }
          } : {})
        });
        await onAuthenticated(session);
        onClose();
      }
    } catch (caught) {
      if (caught instanceof AuthApiError && caught.code === 'MFA_REQUIRED') {
        setNeedsMfa(true);
        setError(tr('أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة.'));
      } else {
        setError(caught instanceof Error ? caught.message : tr('تعذّر إكمال العملية.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-dialog-title"
        className="w-full max-w-lg glass-panel rounded-[28px] border border-white/10 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="p-5 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-gold-500/15 border border-gold-300/20 grid place-items-center text-gold-300">
              {needsMfa ? <KeyRound className="w-5 h-5" /> : (mode === 'RESET_REQUEST' || mode === 'RESET_VERIFY') ? <RefreshCcw className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
            </span>
            <div>
              <h2 id="auth-dialog-title" className="font-black text-slate-100 text-base">
                {needsMfa ? tr('التحقق بخطوتين') : mode === 'LOGIN' ? tr('دخول إلى منصة مجال') : (mode === 'RESET_REQUEST' || mode === 'RESET_VERIFY') ? tr('إعادة تعيين كلمة المرور') : tr('إنشاء حساب جديد في مجال')}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">{tr('جلسة آمنة ومشفّرة — بيانات وتحليلات فورية')}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer" aria-label={tr('إغلاق نافذة الدخول')}><X className="w-5 h-5" /></button>
        </div>

        {!needsMfa && mode !== 'RESET_VERIFY' && (
          <div className="grid grid-cols-3 gap-1 p-1.5 mx-5 mt-4 rounded-2xl bg-slate-950/50 border border-white/10" role="tablist" aria-label={tr('نوع الحساب')}>
            <button type="button" role="tab" aria-selected={mode === 'LOGIN'} onClick={() => resetMode('LOGIN')} className={`py-2 rounded-xl text-xs font-bold transition cursor-pointer ${mode === 'LOGIN' ? 'bg-gold-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'}`}>{tr('تسجيل الدخول')}</button>
            <button type="button" role="tab" aria-selected={mode === 'RESET_REQUEST'} onClick={() => resetMode('RESET_REQUEST')} className={`py-2 rounded-xl text-xs font-bold transition cursor-pointer ${mode === 'RESET_REQUEST' ? 'bg-gold-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'}`}>{tr('نسيت كلمة المرور')}</button>
            <button type="button" role="tab" aria-selected={mode === 'REGISTER'} onClick={() => resetMode('REGISTER')} className={`py-2 rounded-xl text-xs font-bold transition cursor-pointer ${mode === 'REGISTER' ? 'bg-gold-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'}`}>{tr('إنشاء حساب')}</button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">

          {mode === 'REGISTER' && !needsMfa && (
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-200 block">{tr('اختر نوع الحساب في المنصة:')}</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  { id: 'CREATOR', label: tr('مبدع'), icon: <Sparkles className="w-4 h-4" />, desc: tr('صاحب الخلطة أو الوصفة والمنتج الإبداعي') },
                  { id: 'HOST_OWNER', label: tr('منشأة'), icon: <Building2 className="w-4 h-4" />, desc: tr('مطعم أو مقهى أو مصنع يحتضن المنتج ويطلقه') },
                  { id: 'SUPPLIER', label: tr('مورد'), icon: <Truck className="w-4 h-4" />, desc: tr('مواد ومكونات وتغليف وخدمات توريد موثقة') },
                  { id: 'CONSUMER', label: tr('عميل'), icon: <Store className="w-4 h-4" />, desc: tr('تصفح وتجربة المنتجات والفرص العامة') }
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'SUPPLIER') { setRole('CONSUMER'); setAccountType('SUPPLIER'); }
                      else { setRole(item.id as UserRole); setAccountType('STANDARD'); }
                    }}
                    className={`p-3 rounded-xl border text-start transition cursor-pointer ${
                      (item.id === 'SUPPLIER' ? accountType === 'SUPPLIER' : accountType === 'STANDARD' && role === item.id)
                        ? 'bg-gold-500/15 border-gold-300 text-slate-100 shadow-sm'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                    }`}
                  >
                    <div className="text-xs font-black text-slate-100 flex items-center gap-1.5">{item.icon}<span>{item.label}</span></div>
                    <div className="text-xs text-slate-400 mt-0.5">{item.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'REGISTER' && !needsMfa && (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200">{tr('الاسم الكامل')}</span>
              <input value={name} onChange={event => setName(event.target.value)} autoComplete="name" required minLength={2} maxLength={120} placeholder={tr('مثال: محمد عبدالله')} className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-gold-300/50 focus-visible:ring-2 focus-visible:ring-gold-300" />
            </label>
          )}

          {mode === 'REGISTER' && !needsMfa && role === 'HOST_OWNER' && (
            <div className="grid sm:grid-cols-2 gap-3 rounded-2xl bg-sky-500/5 border border-sky-400/15 p-4">
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-bold text-slate-200">{tr('الاسم التجاري للمنشأة')}</span>
                <input
                  value={commercialName}
                  onChange={event => setCommercialName(event.target.value)}
                  required
                  minLength={2}
                  maxLength={160}
                  placeholder={tr('مثال: مطبخ الديرة المركزي')}
                  className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-sky-300/50 focus-visible:ring-2 focus-visible:ring-gold-300"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-200">{tr('نوع النشاط')}</span>
                <select
                  value={businessType}
                  onChange={event => setBusinessType(event.target.value as typeof businessType)}
                  className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-sky-300/50 focus-visible:ring-2 focus-visible:ring-gold-300"
                >
                  <option value="RESTAURANT">{tr('مطعم')}</option>
                  <option value="CAFE">{tr('مقهى')}</option>
                  <option value="BAKERY">{tr('مخبز / حلويات')}</option>
                  <option value="CENTRAL_KITCHEN">{tr('مطبخ مركزي')}</option>
                  <option value="FACTORY">{tr('مصنع غذائي')}</option>
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-200">{tr('رقم السجل التجاري')} <span className="text-slate-400">{tr('(اختياري الآن)')}</span></span>
                <input
                  value={commercialRegistrationNo}
                  onChange={event => setCommercialRegistrationNo(event.target.value)}
                  minLength={3}
                  maxLength={80}
                  dir="ltr"
                  placeholder="CR / license no."
                  className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-sky-300/50 text-end focus-visible:ring-2 focus-visible:ring-gold-300"
                />
              </label>
              <p className="sm:col-span-2 text-xs leading-5 text-slate-400">{tr('تُنشأ المنشأة لك وحدك فورًا، وتبقى «غير موثقة» إلى أن يكتمل التحقق من السجل والتصاريح. لا يتم ربط حسابك بأي منشأة موجودة مسبقًا.')}
              </p>
            </div>
          )}

          {mode === 'REGISTER' && !needsMfa && accountType === 'SUPPLIER' && (
            <div className="grid sm:grid-cols-2 gap-3 rounded-2xl bg-emerald-500/5 border border-emerald-400/15 p-4">
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-bold text-slate-200">{tr('الاسم التجاري للمورد')}</span>
                <input value={supplierCommercialName} onChange={event => setSupplierCommercialName(event.target.value)} required minLength={2} maxLength={160} placeholder={tr('مثال: شركة التوريد الكويتية')} className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-300/50 focus-visible:ring-2 focus-visible:ring-gold-300" />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-200">{tr('فئة التوريد')}</span>
                <input value={supplierCategory} onChange={event => setSupplierCategory(event.target.value)} required minLength={2} maxLength={120} placeholder={tr('مواد خام، تغليف، معدات…')} className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-300/50 focus-visible:ring-2 focus-visible:ring-gold-300" />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-200">{tr('رقم السجل التجاري')} <span className="text-slate-400">{tr('(اختياري الآن)')}</span></span>
                <input value={supplierRegistrationNo} onChange={event => setSupplierRegistrationNo(event.target.value)} minLength={3} maxLength={80} dir="ltr" placeholder="CR / license no." className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-300/50 text-end focus-visible:ring-2 focus-visible:ring-gold-300" />
              </label>
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-bold text-slate-200">{tr('نبذة قصيرة')} <span className="text-slate-400">{tr('(اختياري)')}</span></span>
                <textarea value={supplierDescription} onChange={event => setSupplierDescription(event.target.value)} maxLength={1200} rows={2} placeholder={tr('ما الذي تورّده ولأي نوع من المنشآت؟')} className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-300/50 resize-none focus-visible:ring-2 focus-visible:ring-gold-300" />
              </label>
              <p className="sm:col-span-2 text-xs leading-5 text-slate-400">{tr('يُنشأ ملف المورد مستقلًا ولا يظهر للعامة قبل تحقق الإدارة واعتماد المورد.')}</p>
            </div>
          )}

          {!needsMfa && mode !== 'RESET_VERIFY' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200">{tr('البريد الإلكتروني')}</span>
              <input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" required maxLength={254} dir="ltr" placeholder="name@domain.com" className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-gold-300/50 text-end focus-visible:ring-2 focus-visible:ring-gold-300" />
            </label>
          )}

          {mode === 'REGISTER' && !needsMfa && (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200">{tr('رقم الهاتف')}</span>
              <input type="tel" value={phone} onChange={event => setPhone(event.target.value)} autoComplete="tel" required minLength={7} maxLength={24} dir="ltr" placeholder="+965 99999999" className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-gold-300/50 text-end focus-visible:ring-2 focus-visible:ring-gold-300" />
            </label>
          )}

          {mode === 'RESET_VERIFY' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200">{tr('رمز التوثيق (المرسل للبريد)')}</span>
              {/* The reset token is a 43-char base64url credential (256 bits of entropy), not a
                  6-digit OTP: accept it verbatim without stripping characters. */}
              <input type="text" value={resetCode} onChange={event => setResetCode(event.target.value.trim().slice(0, RESET_TOKEN_MAX_LENGTH))} required minLength={RESET_TOKEN_MIN_LENGTH} maxLength={RESET_TOKEN_MAX_LENGTH} autoComplete="one-time-code" spellCheck={false} dir="ltr" placeholder={tr('الصق الرمز المرسل إليك')} className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-3 text-sm font-mono text-center text-slate-100 outline-none focus:border-gold-300/50 focus-visible:ring-2 focus-visible:ring-gold-300" />
            </label>
          )}

          {!needsMfa && mode !== 'RESET_REQUEST' ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="text-xs font-bold text-slate-200">{mode === 'RESET_VERIFY' ? tr('كلمة المرور الجديدة') : tr('كلمة المرور')}</label>
                {(mode === 'REGISTER' || mode === 'RESET_VERIFY') && (
                  <span className="text-xs text-slate-400">{tr('12 محرفًا على الأقل')}</span>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  autoComplete={mode === 'LOGIN' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'LOGIN' ? 1 : 12}
                  maxLength={128}
                  placeholder="••••••••"
                  className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-2.5 pe-11 text-sm text-slate-100 outline-none focus:border-gold-300/50 text-end focus-visible:ring-2 focus-visible:ring-gold-300"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
                  title={showPassword ? tr('إخفاء كلمة المرور') : tr('إظهار كلمة المرور')}
                  aria-label={showPassword ? tr('إخفاء كلمة المرور') : tr('إظهار كلمة المرور')}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {mode === 'LOGIN' && (
                <div className="flex justify-end pt-1">
                  <button type="button" onClick={() => resetMode('RESET_REQUEST')} className="text-xs text-gold-300 hover:underline cursor-pointer">{tr('نسيت كلمة المرور؟')}
                  </button>
                </div>
              )}
            </div>
          ) : needsMfa ? (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200">{tr('رمز المصادقة الثنائية')}</span>
              <input inputMode="numeric" pattern="[0-9]{6}" value={mfaCode} onChange={event => setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" required maxLength={6} dir="ltr" className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-3 text-xl tracking-[0.4em] text-center text-slate-100 outline-none focus:border-gold-300/50 focus-visible:ring-2 focus-visible:ring-gold-300" />
            </label>
          ) : null}

          {error && <div role="alert" aria-live="assertive" className="rounded-xl bg-rose-500/10 border border-rose-400/20 px-4 py-2.5 text-xs text-rose-200 leading-5">{error}</div>}
          {successMsg && <div role="alert" aria-live="polite" className="rounded-xl bg-emerald-500/10 border border-emerald-400/20 px-4 py-2.5 text-xs text-emerald-200 leading-5">{successMsg}</div>}

          {mode === 'REGISTER' && !needsMfa && (
            <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs leading-5 text-slate-300">
              <input
                type="checkbox"
                checked={legalAccepted}
                onChange={event => setLegalAccepted(event.target.checked)}
                required
                className="mt-1 accent-amber-400"
              />
              <span>{tr('أوافق على')} <a href="/terms" {...legalLinkProps} className="text-gold-300 underline">{tr('الشروط والأحكام')}</a>
                {' '}{tr('و')}<a href="/privacy" {...legalLinkProps} className="text-gold-300 underline">{tr('سياسة الخصوصية')}</a>{tr('، وأفهم أن بيانات الحساب تُستخدم لتشغيل المنصة وحمايتها.')}
              </span>
            </label>
          )}

          <button disabled={submitting || (mode === 'REGISTER' && !legalAccepted) || (needsMfa && mfaCode.length !== 6) || (mode === 'RESET_VERIFY' && resetCode.length < RESET_TOKEN_MIN_LENGTH)} aria-busy={submitting} className="w-full py-3.5 rounded-2xl bg-gradient-to-l from-gold-500 to-gold-300 text-slate-950 font-black text-sm disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-lg hover:brightness-105 transition">
            {submitting ? <MajalLoader size={16} label={tr('جارٍ معالجة الطلب…')} /> : mode === 'LOGIN' ? <LogIn className="w-4 h-4" /> : (mode === 'RESET_REQUEST' || mode === 'RESET_VERIFY') ? <RefreshCcw className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            {submitting ? tr('جارٍ المعالجة…') : needsMfa ? tr('تحقق وادخل') : mode === 'LOGIN' ? tr('دخول فوري') : mode === 'RESET_REQUEST' ? tr('إرسال رمز التوثيق للبريد') : mode === 'RESET_VERIFY' ? tr('توثيق الرمز وتعيين كلمة المرور') : tr('إنشاء حساب ({0})', accountType === 'SUPPLIER' ? tr('مورد') : role === 'SUPER_ADMIN' ? tr('سوبر أدمن') : role === 'ADMIN' ? tr('أدمن') : role === 'CREATOR' ? tr('مبدع') : role === 'HOST_OWNER' ? tr('منشأة') : tr('عميل'))}
          </button>

          {mode === 'LOGIN' && !needsMfa && <LinkedSignInButtons disabled={submitting} onSignedIn={async session => { await onAuthenticated(session); onClose(); }} />}

          {mode === 'LOGIN' && !needsMfa && <DemoEntryButton className="pt-1" />}
        </form>
      </div>
    </div>
  );
};
