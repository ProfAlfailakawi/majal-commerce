import React from 'react';
import { Bot, Check, Contrast, FlaskConical, LogIn, LogOut, Moon, RefreshCw, Shield, ShieldCheck, Sun, SunMoon, X } from 'lucide-react';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { applyThemePref, THEME_PREFS, ThemePref } from '../../lib/theme';
import { useThemePref } from './ThemeToggle';
import { MajalLoader } from '../brand/MajalLoader';
import { NativePushSwitch } from './NativePushSwitch';
import { tr } from '../../i18n';

const ICONS: Record<ThemePref, React.ReactNode> = {
  auto: <SunMoon className="w-4 h-4" aria-hidden="true" />,
  dark: <Moon className="w-4 h-4" aria-hidden="true" />,
  light: <Sun className="w-4 h-4" aria-hidden="true" />,
  contrast: <Contrast className="w-4 h-4" aria-hidden="true" />
};

interface Props {
  isOpen: boolean;
  onClose: () => void;
  authStatus: 'LOADING' | 'AUTHENTICATED' | 'ANONYMOUS';
  demo: boolean;
  demoAvailable: boolean;
  name: string;
  roleLabel: string;
  isAdmin: boolean;
  onLogin: () => void;
  onSecurity: () => void;
  /** Present when the assistant is enabled: in the app its page buttons are hidden on iPhone Duo. */
  onAssistant?: () => void;
  onLogout: () => void;
  onAdminPanel: () => void;
  onEnterDemo: () => void;
  onResetDemo: () => void;
  onExitDemo: () => void;
}

const row = 'w-full min-h-12 flex items-center gap-3 px-3 py-2 rounded-xl text-start text-sm font-bold border border-white/10 bg-white/5 hover:bg-white/10 text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300';

/**
 * «الحساب والإعدادات» لقشرة تطبيق Apple: صفّ الحساب في «المزيد» والشريط الجانبي وقائمة الماك ينادي هذه الورقة.
 * هي نفسها أزرار رأس الصفحة (دخول، أمان الحساب، الخروج، المظهر) مجمّعة في مكان واحد؛ لا تضيف صلاحية ولا تغيّر ما يراه أحد.
 */
export const NativeAccountSheet: React.FC<Props> = (p) => {
  const dialogRef = useDialogBehavior<HTMLDivElement>(p.isOpen, p.onClose);
  const pref = useThemePref();
  if (!p.isOpen) return null;
  const run = (fn: () => void) => () => { p.onClose(); fn(); };
  return (
    <div className="fixed inset-0 z-[85] bg-slate-950/85 backdrop-blur-md grid place-items-center p-4" onMouseDown={e => e.target === e.currentTarget && p.onClose()}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="native-account-title" className="w-full max-w-md glass-panel rounded-[28px] border border-white/10 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between gap-3 p-4 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <span className="grid w-10 h-10 shrink-0 rounded-full bg-gold-500/20 text-gold-300 place-items-center font-black" aria-hidden="true">{p.authStatus === 'AUTHENTICATED' || p.demo ? p.name.slice(0, 1) : tr('؟')}</span>
            <div className="min-w-0">
              <h2 id="native-account-title" className="text-sm font-black text-slate-100 truncate">{p.authStatus === 'AUTHENTICATED' || p.demo ? p.name : tr('الحساب والإعدادات')}</h2>
              <p className="text-xs text-gold-300 font-semibold truncate">{p.authStatus === 'LOADING' ? tr('جاري التحقق من الجلسة') : p.authStatus === 'AUTHENTICATED' || p.demo ? p.roleLabel : tr('أنت تتصفح كزائر')}</p>
            </div>
          </div>
          <button type="button" onClick={p.onClose} className="grid place-items-center w-11 h-11 shrink-0 rounded-xl text-slate-300 hover:bg-white/10" aria-label={tr('إغلاق')}><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
        <div className="p-4 space-y-2 overflow-y-auto overscroll-contain">
          {p.authStatus === 'LOADING' && !p.demo && <div className="flex items-center gap-2 text-xs text-slate-300 p-2"><MajalLoader size={16} label={tr('جاري التحقق من الجلسة')} /><span>{tr('جاري التحقق من الجلسة…')}</span></div>}
          {p.authStatus === 'ANONYMOUS' && !p.demo && <button type="button" className={row} onClick={run(p.onLogin)}><LogIn className="w-4 h-4 text-gold-300" aria-hidden="true" /><span>{tr('دخول أو إنشاء حساب')}</span></button>}
          {p.authStatus === 'ANONYMOUS' && !p.demo && p.demoAvailable && <button type="button" className={row} onClick={run(p.onEnterDemo)}><FlaskConical className="w-4 h-4 text-amber-300" aria-hidden="true" /><span>{tr('تجربة العرض ببيانات مصطنعة')}</span></button>}
          {p.authStatus === 'AUTHENTICATED' && !p.demo && p.isAdmin && <button type="button" className={row} onClick={run(p.onAdminPanel)}><ShieldCheck className="w-4 h-4 text-gold-300" aria-hidden="true" /><span>{tr('لوحة الإدارة')}</span></button>}
          {p.authStatus === 'AUTHENTICATED' && !p.demo && <button type="button" className={row} onClick={run(p.onSecurity)}><Shield className="w-4 h-4 text-emerald-300" aria-hidden="true" /><span>{tr('أمان الحساب والمصادقة الثنائية')}</span></button>}
          {p.onAssistant && <button type="button" className={row} onClick={run(p.onAssistant)}><Bot className="w-4 h-4 text-gold-300" aria-hidden="true" /><span>{tr('مساعد مجال الذكي')}</span></button>}
          {p.authStatus === 'AUTHENTICATED' && !p.demo && <NativePushSwitch />}
          {p.demo && <button type="button" className={row} onClick={run(p.onResetDemo)}><RefreshCw className="w-4 h-4 text-amber-300" aria-hidden="true" /><span>{tr('إعادة تعيين البيانات التجريبية')}</span></button>}
          {p.demo && <button type="button" className={row} onClick={run(p.onExitDemo)}><LogOut className="w-4 h-4 text-slate-300" aria-hidden="true" /><span>{tr('الخروج من البيئة التجريبية')}</span></button>}
          {p.authStatus === 'AUTHENTICATED' && !p.demo && <button type="button" className={row} onClick={run(p.onLogout)}><LogOut className="w-4 h-4 text-rose-300" aria-hidden="true" /><span>{tr('تسجيل الخروج')}</span></button>}

          <div role="radiogroup" aria-label={tr('المظهر')} className="pt-3 mt-1 border-t border-white/10 space-y-1.5">
            <div className="px-1 text-xs font-bold text-slate-400">{tr('المظهر')}</div>
            {THEME_PREFS.map(t => {
              const active = t.id === pref;
              return (
                <button key={t.id} type="button" role="radio" aria-checked={active} onClick={() => applyThemePref(t.id, true)}
                  className={`w-full min-h-12 flex items-center gap-3 px-3 py-2 rounded-xl text-start border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300 ${active ? 'bg-gold-500/12 border-gold-300/30 text-gold-200' : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'}`}>
                  <span className={active ? 'text-gold-300' : 'text-slate-400'}>{ICONS[t.id]}</span>
                  <span className="flex-1 min-w-0"><span className="block text-sm font-bold leading-tight">{t.label}</span><span className="block text-xs text-slate-400 leading-snug">{t.hint}</span></span>
                  {active && <Check className="w-4 h-4 text-gold-300 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
