import React, { useEffect, useRef, useState } from 'react';
import { Check, Contrast, Moon, SunMoon, Sun } from 'lucide-react';
import { applyThemePref, MajalTheme, readThemePref, resolveTheme, systemPrefersDark, THEME_EVENT, THEME_PREFS, ThemePref, watchSystemTheme } from '../../lib/theme';
import { tr, LANG, LANG_OPTIONS, setLang } from '../../i18n';
import type { Lang } from '../../i18n';

const ICONS: Record<ThemePref, React.ReactNode> = {
  auto: <SunMoon className="w-4 h-4" aria-hidden="true" />,
  dark: <Moon className="w-4 h-4" aria-hidden="true" />,
  light: <Sun className="w-4 h-4" aria-hidden="true" />,
  contrast: <Contrast className="w-4 h-4" aria-hidden="true" />
};
const RESOLVED_LABEL: Record<MajalTheme, string> = { light: tr('نهاري'), dark: tr('ليلي'), contrast: tr('تباين عالٍ') };

/** Current preference, kept in step with other toggles and with the device setting. */
export function useThemePref(): ThemePref {
  const [pref, setPref] = useState<ThemePref>(() => (typeof window === 'undefined' ? 'auto' : readThemePref()));
  useEffect(() => {
    const onTheme = (e: Event) => setPref((e as CustomEvent<{ pref: ThemePref }>).detail?.pref ?? readThemePref());
    window.addEventListener(THEME_EVENT, onTheme);
    return () => window.removeEventListener(THEME_EVENT, onTheme);
  }, []);
  return pref;
}

/** Header appearance menu: تلقائي (device) · نهاري · ليلي · تباين عالٍ. The choice persists per browser. */
export const ThemeToggle: React.FC = () => {
  const pref = useThemePref();
  const [open, setOpen] = useState(false);
  const [systemDark, setSystemDark] = useState(() => systemPrefersDark());
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // The page itself follows the device (installThemeSync in main.tsx); this only refreshes the label.
  useEffect(() => watchSystemTheme(() => setSystemDark(systemPrefersDark())), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    wrapRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const choose = (next: ThemePref) => { applyThemePref(next, true); setOpen(false); buttonRef.current?.focus(); };
  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const items = [...(wrapRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[n]?.focus();
  };

  const current = THEME_PREFS.find(t => t.id === pref)!;
  const effective = RESOLVED_LABEL[resolveTheme(pref, systemDark)];
  const summary = pref === 'auto' ? tr('{0} ({1} الآن)', current.label, effective) : current.label;

  return (
    <div className="majal-theme-toggle relative" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(v => !v)}
        className="grid place-items-center w-11 h-11 max-[374px]:w-10 rounded-xl text-slate-300 hover:text-slate-100 hover:bg-white/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300"
        aria-label={tr('المظهر: {0}. اختيار المظهر', summary)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={tr('المظهر: {0}', summary)}
      >
        {ICONS[pref]}
      </button>
      {open && (
        <div
          role="menu"
          aria-label={tr('المظهر')}
          onKeyDown={onMenuKey}
          className="majal-duo-pop majal-theme-menu fixed inset-x-3 top-[4.5rem] sm:absolute sm:inset-x-auto sm:top-auto sm:end-0 mt-2 sm:w-64 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-10rem)] overflow-y-auto overscroll-contain bg-ink-700 border border-white/10 rounded-2xl shadow-2xl p-1.5 z-50 text-sm text-slate-200"
        >
          <div className="px-3 pt-2 pb-1.5 text-xs font-bold text-slate-400">{tr('المظهر')}</div>
          {THEME_PREFS.map(t => {
            const active = t.id === pref;
            return (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => choose(t.id)}
                className={`w-full min-h-11 flex items-center gap-3 px-3 py-2 rounded-xl text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300 ${active ? 'bg-gold-500/12 text-gold-200' : 'hover:bg-white/5 text-slate-200'}`}
              >
                <span className={active ? 'text-gold-300' : 'text-slate-400'}>{ICONS[t.id]}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-bold leading-tight">{t.label}</span>
                  <span className="block text-xs text-slate-400 leading-snug">{t.id === 'auto' ? tr('{0} · {1} الآن', t.hint, effective) : t.hint}</span>
                </span>
                {active && <Check className="w-4 h-4 text-gold-300 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
          <div className="mx-3 my-1.5 border-t border-white/10" role="separator" />
          <div className="px-3 pt-1 pb-1.5 text-xs font-bold text-slate-400">{tr('اللغة')} · Language</div>
          {LANG_OPTIONS.map(option => {
            const active = option.id === LANG;
            return (
              <button
                key={option.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                lang={option.id}
                onClick={() => { if (!active) setLang(option.id as Lang); else setOpen(false); }}
                className={`w-full min-h-11 flex items-center gap-3 px-3 py-2 rounded-xl text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300 ${active ? 'bg-gold-500/12 text-gold-200' : 'hover:bg-white/5 text-slate-200'}`}
              >
                <span className="flex-1 min-w-0 font-bold leading-tight">{option.label}</span>
                {active && <Check className="w-4 h-4 text-gold-300 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
