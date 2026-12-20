/*
 * Interface language. Arabic (right-to-left) is the default and the source language of every string:
 * the code calls `tr('النص العربي')` and, when the visitor chose English, the same Arabic text is the key
 * into `en.json`. A missing key falls back to the Arabic text, so an untranslated string is never blank.
 * Placeholders are `{0}`, `{1}`… (template literals become `tr('… {0} …', value)`).
 *
 * The choice lives in localStorage (`majal-lang`) and is applied to <html lang dir> before first paint by
 * public/boot.js. Switching reloads the page: module-level constants and every screen then evaluate in the new
 * language, so nothing is left half translated.
 */
export type Lang = 'ar' | 'en';
export const LANG_KEY = 'majal-lang';

export function readLang(): Lang {
  try { return window.localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; }
}

export const LANG: Lang = typeof window === 'undefined' ? 'ar' : readLang();
export const IS_EN = LANG === 'en';
export const DIR: 'rtl' | 'ltr' = IS_EN ? 'ltr' : 'rtl';
/** Locale for dates and numbers: Latin digits in both languages (the app's own display rule). */
export const LOCALE = IS_EN ? 'en-GB-u-nu-latn' : 'ar-KW-u-nu-latn';

let dictionary: Record<string, string> = {};
let serverPatterns: Array<{ re: RegExp; template: string }> | null = null;

export function setDictionary(entries: Record<string, string>): void {
  dictionary = entries;
  serverPatterns = null;
}
export async function loadDictionary(): Promise<void> {
  if (!IS_EN) return;
  setDictionary((await import('./en.json')).default as Record<string, string>);
}

const fill = (text: string, args: ReadonlyArray<unknown>) => args.length ? text.replace(/\{(\d+)\}/g, (_m, i: string) => String(args[Number(i)] ?? '')) : text;

/** Translate one interface string. In Arabic it only fills placeholders. */
export function tr(key: string, ...args: unknown[]): string {
  return fill(IS_EN ? dictionary[key] ?? key : key, args);
}

/** Translate a message the server wrote in Arabic (error text, notification title/body), including its `{0}` templates. */
export function trServer(message: unknown): string {
  const text = typeof message === 'string' ? message : '';
  if (!IS_EN || !text) return text;
  const exact = dictionary[text];
  if (exact !== undefined) return exact;
  if (!serverPatterns) {
    serverPatterns = Object.keys(dictionary).filter(key => /\{\d+\}/.test(key)).map(key => ({
      re: new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\d+)\}/g, '(.+?)')}$`, 's'),
      template: dictionary[key]
    }));
  }
  for (const { re, template } of serverPatterns) {
    const match = re.exec(text);
    if (match) return fill(template, match.slice(1));
  }
  return text;
}

/** Walk plain data (demo content) and translate every Arabic string the dictionary knows. Other values pass through. */
export function localizeDeep<T>(value: T): T {
  if (!IS_EN) return value;
  const seen = new WeakMap<object, unknown>();
  const walk = (input: unknown): unknown => {
    if (typeof input === 'string') return /[\u0600-\u06FF]/.test(input) ? dictionary[input] ?? input : input;
    if (!input || typeof input !== 'object') return input;
    if (seen.has(input)) return seen.get(input);
    if (Array.isArray(input)) { const out: unknown[] = []; seen.set(input, out); for (const item of input) out.push(walk(item)); return out; }
    const proto = Object.getPrototypeOf(input);
    if (proto !== Object.prototype && proto !== null) return input;
    const out: Record<string, unknown> = {}; seen.set(input, out);
    for (const [key, item] of Object.entries(input)) out[key] = walk(item);
    return out;
  };
  return walk(value) as T;
}

/** Same walk for payloads from the server: strings go through `trServer`, so messages with `{0}` templates match too. */
export function localizeServer<T>(value: T): T {
  if (!IS_EN) return value;
  const walk = (input: unknown): unknown => {
    if (typeof input === 'string') return /[\u0600-\u06FF]/.test(input) ? trServer(input) : input;
    if (Array.isArray(input)) return input.map(walk);
    if (input && typeof input === 'object') return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, walk(v)]));
    return input;
  };
  return walk(value) as T;
}

/** Persist the choice, apply it to the document and reload so every screen re-evaluates in the new language. */
export function setLang(next: Lang): void {
  try { window.localStorage.setItem(LANG_KEY, next); } catch { /* storage blocked: the choice lasts until reload */ }
  // The demo's sample data was written in the old language: drop it (not the sandbox id) so it re-seeds in the new one.
  try { for (const key of Object.keys(window.sessionStorage)) if (/^majal_demo_(state|showcase|ecosystem)/.test(key)) window.sessionStorage.removeItem(key); } catch { /* storage blocked */ }
  document.documentElement.lang = next;
  document.documentElement.dir = next === 'en' ? 'ltr' : 'rtl';
  window.location.reload();
}

export const LANG_OPTIONS: ReadonlyArray<{ id: Lang; label: string }> = [{ id: 'ar', label: 'العربية' }, { id: 'en', label: 'English' }];
