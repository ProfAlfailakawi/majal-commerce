import { tr } from '../i18n';
/**
 * Appearance. The visitor picks a PREFERENCE: «تلقائي» (follow the device, the default), «نهاري»,
 * «ليلي» or «تباين عالٍ». The preference resolves to one of three token sets on <html data-theme>
 * (dark is the base set, so dark = no attribute). public/boot.js repeats the same resolution before
 * first paint so there is no flash of the wrong theme; keep the two in step.
 *
 * Storage: the preference lives under `majal-theme-pref` and is written only when the visitor
 * chooses. The legacy `majal-theme` key was rewritten with "light" on every visit (light used to be
 * the forced default), so only its explicit "dark"/"contrast" values are carried over.
 */
export type MajalTheme = 'dark' | 'light' | 'contrast';
export type ThemePref = 'auto' | MajalTheme;

export const THEME_PREFS: { id: ThemePref; label: string; hint: string }[] = [
  { id: 'auto', label: tr('تلقائي'), hint: tr('يتبع إعداد الجهاز') },
  { id: 'light', label: tr('نهاري'), hint: tr('خلفية فاتحة') },
  { id: 'dark', label: tr('ليلي'), hint: tr('خلفية داكنة') },
  { id: 'contrast', label: tr('تباين عالٍ'), hint: tr('أعلى وضوح للنص') }
];

export const PREF_KEY = 'majal-theme-pref';
export const LEGACY_KEY = 'majal-theme';
export const DEFAULT_PREF: ThemePref = 'auto';
export const THEME_COLOR: Record<MajalTheme, string> = { light: '#f7f4ec', dark: '#0b1220', contrast: '#000000' };
export const THEME_EVENT = 'majal:theme';

export function isTheme(value: unknown): value is MajalTheme {
  return value === 'dark' || value === 'light' || value === 'contrast';
}
export function isThemePref(value: unknown): value is ThemePref {
  return value === 'auto' || isTheme(value);
}

/** Reads the stored preference from a Storage-like getter (pure; exported for tests). */
export function prefFromStorage(get: (key: string) => string | null): ThemePref {
  const stored = get(PREF_KEY);
  if (isThemePref(stored)) return stored;
  const legacy = get(LEGACY_KEY);
  return legacy === 'dark' || legacy === 'contrast' ? legacy : DEFAULT_PREF;
}

export function readThemePref(): ThemePref {
  try { return prefFromStorage(k => window.localStorage.getItem(k)); } catch { return DEFAULT_PREF; }
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): MajalTheme {
  return pref === 'auto' ? (systemDark ? 'dark' : 'light') : pref;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';
export function systemPrefersDark(): boolean {
  try { return typeof window !== 'undefined' && !!window.matchMedia?.(DARK_QUERY).matches; } catch { return false; }
}

/** What the native Apple shell understands (NativeShell.swift): high contrast is a dark UI. */
export function nativeThemePref(pref: ThemePref): 'auto' | 'light' | 'dark' {
  return pref === 'auto' ? 'auto' : pref === 'light' ? 'light' : 'dark';
}

/** داخل التطبيق: شريط الحالة يوافق السمة (نص فاتح على الداكن، داكن على الفاتح). لا أثر في المتصفح. */
export function statusBarStyleFor(theme: MajalTheme): 'LIGHT' | 'DARK' { return theme === 'light' ? 'DARK' : 'LIGHT'; }
function syncStatusBar(theme: MajalTheme) {
  try {
    const sb = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { StatusBar?: { setStyle?: (o: { style: string }) => Promise<unknown> } } } }).Capacitor;
    if (sb?.isNativePlatform?.()) void sb.Plugins?.StatusBar?.setStyle?.({ style: statusBarStyleFor(theme) })?.catch?.(() => undefined);
  } catch { /* لا شيء */ }
}

/** Paints the resolved theme: attribute, browser chrome colour, color-scheme, native status bar. */
export function applyResolvedTheme(theme: MajalTheme) {
  const root = document.documentElement;
  if (theme === 'dark') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
  document.querySelectorAll('meta[name="theme-color"]').forEach(meta => meta.setAttribute('content', THEME_COLOR[theme]));
  const scheme = document.querySelector('meta[name="color-scheme"]');
  if (scheme) scheme.setAttribute('content', theme === 'light' ? 'only light' : 'dark');
  syncStatusBar(theme);
}

/** Applies a preference. `persist` is true only for an explicit choice by the visitor. */
export function applyThemePref(pref: ThemePref, persist = false): MajalTheme {
  const theme = resolveTheme(pref, systemPrefersDark());
  applyResolvedTheme(theme);
  if (persist) {
    try { window.localStorage.setItem(PREF_KEY, pref); window.localStorage.removeItem(LEGACY_KEY); } catch { /* private mode: session-only */ }
  }
  try { window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { pref, theme } })); } catch { /* old engines */ }
  return theme;
}

/** Calls back when the device switches between light and dark. Returns the unsubscribe. */
export function watchSystemTheme(onChange: () => void): () => void {
  try {
    const mq = window.matchMedia?.(DARK_QUERY);
    if (!mq) return () => undefined;
    if (mq.addEventListener) { mq.addEventListener('change', onChange); return () => mq.removeEventListener('change', onChange); }
    mq.addListener(onChange); return () => mq.removeListener(onChange);
  } catch { return () => undefined; }
}

/** Once per page (main.tsx): paint the stored preference and follow the device while on «تلقائي». */
let installed = false;
export function installThemeSync() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  applyThemePref(readThemePref());
  // The Apple shell's native appearance picker (تلقائي / نهاري / ليلي) asks the page to apply and remember the choice.
  (window as unknown as { __nativeThemeSet?: (pref: unknown) => void }).__nativeThemeSet = pref => { applyThemePref(isThemePref(pref) ? pref : DEFAULT_PREF, true); };
  watchSystemTheme(() => { if (readThemePref() === 'auto') applyThemePref('auto'); });
  // Another tab changed the choice.
  window.addEventListener('storage', e => { if (e.key === PREF_KEY || e.key === null) applyThemePref(readThemePref()); });
}
