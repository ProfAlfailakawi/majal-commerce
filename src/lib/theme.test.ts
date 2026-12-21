import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isTheme, isThemePref, nativeThemePref, prefFromStorage, resolveTheme } from './theme';

test('automatic is the default and follows the device', () => {
  assert.equal(prefFromStorage(() => null), 'auto');
  assert.equal(resolveTheme('auto', true), 'dark');
  assert.equal(resolveTheme('auto', false), 'light');
});

test('an explicit choice wins over the device', () => {
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('contrast', false), 'contrast');
});

test('stored preference is read; the auto-written legacy "light" is not a choice', () => {
  const store = (o: Record<string, string>) => (k: string) => o[k] ?? null;
  assert.equal(prefFromStorage(store({ 'majal-theme-pref': 'light' })), 'light');
  assert.equal(prefFromStorage(store({ 'majal-theme-pref': 'auto', 'majal-theme': 'dark' })), 'auto');
  assert.equal(prefFromStorage(store({ 'majal-theme': 'light' })), 'auto');
  assert.equal(prefFromStorage(store({ 'majal-theme': 'dark' })), 'dark');
  assert.equal(prefFromStorage(store({ 'majal-theme': 'contrast' })), 'contrast');
  assert.equal(prefFromStorage(store({ 'majal-theme-pref': 'neon' })), 'auto');
});

test('light is declared as "only light" so Safari Adaptive Dark Mode leaves it alone', () => {
  for (const file of ['../../public/boot.js', './theme.ts']) {
    assert.match(readFileSync(new URL(file, import.meta.url), 'utf8'), /'only light' : 'dark'/, file);
  }
});

test('native shell receives auto / light / dark only', () => {
  assert.equal(nativeThemePref('auto'), 'auto');
  assert.equal(nativeThemePref('light'), 'light');
  assert.equal(nativeThemePref('dark'), 'dark');
  assert.equal(nativeThemePref('contrast'), 'dark');
  assert.equal(isTheme('neon'), false);
  assert.equal(isThemePref('auto'), true);
});

test('the native appearance picker hook applies and remembers the choice', async () => {
  const store = new Map<string, string>();
  const attrs = new Map<string, string>();
  const g = globalThis as unknown as Record<string, unknown>;
  const win = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    addEventListener: () => undefined, dispatchEvent: () => true, __nativeThemeSet: undefined as undefined | ((p: unknown) => void),
  };
  g.window = win;
  g.CustomEvent = class { constructor(public type: string, public init?: unknown) {} };
  g.document = { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k) }, querySelectorAll: () => [], querySelector: () => null };
  try {
    const { installThemeSync } = await import('./theme');
    installThemeSync();
    assert.equal(typeof win.__nativeThemeSet, 'function');
    win.__nativeThemeSet!('light');
    assert.equal(store.get('majal-theme-pref'), 'light');
    assert.equal(attrs.get('data-theme'), 'light');
    win.__nativeThemeSet!('dark');
    assert.equal(store.get('majal-theme-pref'), 'dark');
    assert.equal(attrs.has('data-theme'), false, 'dark is the base set: no attribute');
    win.__nativeThemeSet!('nonsense');
    assert.equal(store.get('majal-theme-pref'), 'auto', 'anything else falls back to automatic');
  } finally { delete g.window; delete g.document; delete g.CustomEvent; }
});
