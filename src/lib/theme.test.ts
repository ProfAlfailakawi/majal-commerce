import assert from 'node:assert/strict';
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

test('native shell receives auto / light / dark only', () => {
  assert.equal(nativeThemePref('auto'), 'auto');
  assert.equal(nativeThemePref('light'), 'light');
  assert.equal(nativeThemePref('dark'), 'dark');
  assert.equal(nativeThemePref('contrast'), 'dark');
  assert.equal(isTheme('neon'), false);
  assert.equal(isThemePref('auto'), true);
});
