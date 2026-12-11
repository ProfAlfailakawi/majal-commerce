import assert from 'node:assert/strict';
import test from 'node:test';
import { IDENTITY_OUTCOMES, IDENTITY_TICKET_STORAGE_KEY, identityMessage, isIdentityOutcome } from './linkedSignIn';
import {
  LINKED_PROVIDERS_STORAGE_KEY, PROVIDER_URL, addLinkedProvider, identitySurface, outcomeOf, parseIdentityReturn,
  linkingRefused, readLinkedProviders, removeLinkedProvider, signinButtonProviders, takeStoredTicket, writeLinkedProviders
} from './linkedSignInClient';

const env = (over: Partial<Parameters<typeof identitySurface>[0]> = {}) => ({
  userAgent: 'Mozilla/5.0', capacitorNative: false, iosSheetBridge: false, nativeShellBridge: false, ...over
});

test('buttons: browser yes; iPhone sheet only with the 17.4+ bridge; Android, Mac and older iPhone builds hidden', () => {
  assert.equal(identitySurface(env()), 'web');
  assert.equal(identitySurface(env({ iosSheetBridge: true, capacitorNative: true, nativeShellBridge: true })), 'ios-sheet');
  assert.equal(identitySurface(env({ capacitorNative: true })), 'none'); // Android, or iPhone before iOS 17.4
  assert.equal(identitySurface(env({ nativeShellBridge: true })), 'none'); // Mac app
});

test('the return query is parsed strictly', () => {
  assert.deepEqual(parseIdentityReturn('?idp=continue&provider=google'), { outcome: 'continue', provider: 'google', kind: 'signin' });
  assert.deepEqual(parseIdentityReturn('?idp=not-linked&provider=apple&kind=link'), { outcome: 'not-linked', provider: 'apple', kind: 'link' });
  assert.deepEqual(parseIdentityReturn('?idp=failed&provider=facebook'), { outcome: 'failed', provider: null, kind: 'signin' });
  assert.equal(parseIdentityReturn('?idp=<script>'), null);
  assert.equal(parseIdentityReturn('?drop=1'), null);
});

test('the stored ticket is read once and validated', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (k: string) => values.get(k) ?? null, removeItem: (k: string) => void values.delete(k) };
  const ticket = 'T'.repeat(43);
  values.set(IDENTITY_TICKET_STORAGE_KEY, JSON.stringify({ ticket, kind: 'link', provider: 'google' }));
  assert.deepEqual(takeStoredTicket(storage), { ticket, kind: 'link', provider: 'google' });
  assert.equal(takeStoredTicket(storage), null);
  values.set(IDENTITY_TICKET_STORAGE_KEY, JSON.stringify({ ticket: 'short', provider: 'google' }));
  assert.equal(takeStoredTicket(storage), null);
  values.set(IDENTITY_TICKET_STORAGE_KEY, '{not json');
  assert.equal(takeStoredTicket(storage), null);
  assert.equal(takeStoredTicket(null), null);
});

test('only the two providers\' own sign-in pages are followed', () => {
  assert.ok(PROVIDER_URL.test('https://accounts.google.com/o/oauth2/v2/auth?x=1'));
  assert.ok(PROVIDER_URL.test('https://appleid.apple.com/auth/authorize?x=1'));
  assert.ok(!PROVIDER_URL.test('https://accounts.google.com.evil.example/'));
  assert.ok(!PROVIDER_URL.test('http://appleid.apple.com/'));
});

test('every outcome has an Arabic message, and server codes map back to outcomes', () => {
  for (const outcome of IDENTITY_OUTCOMES) {
    const text = identityMessage(outcome, 'google');
    assert.match(text, /[؀-ۿ]/, outcome);
    // Brand names stay as the providers write them; no other Latin words in the copy.
    assert.equal(text.replace(/Apple|Google/g, '').match(/[A-Za-z]{2,}/), null, outcome);
  }
  assert.ok(isIdentityOutcome('not-linked'));
  assert.equal(outcomeOf({ ok: false, status: 401, data: { code: 'mfa-required' } }), 'mfa-required');
  assert.equal(outcomeOf({ ok: false, status: 429, data: {} }), 'too-many');
  assert.equal(outcomeOf({ ok: false, status: 401, data: { code: 'AUTH_REQUIRED' } }), 'session-ended');
  assert.equal(outcomeOf({ ok: false, status: 500, data: {} }), 'failed');
});

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => void values.set(k, String(v)),
    removeItem: (k: string) => void values.delete(k)
  };
};
const BOTH_ON = { apple: true, google: true };

test('login buttons: none without the device flag, even when the server enables both', () => {
  const storage = memoryStorage();
  assert.deepEqual(readLinkedProviders(storage), []);
  assert.deepEqual(signinButtonProviders(BOTH_ON, readLinkedProviders(storage)), []);
  assert.deepEqual(signinButtonProviders(BOTH_ON, readLinkedProviders(null)), []);
});

test('login buttons: shown for a flagged provider only, and only while the server enables it', () => {
  const storage = memoryStorage();
  addLinkedProvider(storage, 'google');
  assert.deepEqual(signinButtonProviders(BOTH_ON, readLinkedProviders(storage)), ['google']);
  assert.deepEqual(signinButtonProviders({ apple: true, google: false }, readLinkedProviders(storage)), []);
  addLinkedProvider(storage, 'apple');
  addLinkedProvider(storage, 'apple');
  assert.deepEqual(signinButtonProviders(BOTH_ON, readLinkedProviders(storage)), ['apple', 'google']);
});

test('login buttons: unlinking removes the provider, and an empty links list clears the flag', () => {
  const storage = memoryStorage();
  writeLinkedProviders(storage, ['apple', 'google']);
  removeLinkedProvider(storage, 'google');
  assert.deepEqual(signinButtonProviders(BOTH_ON, readLinkedProviders(storage)), ['apple']);
  removeLinkedProvider(storage, 'apple');
  assert.deepEqual(signinButtonProviders(BOTH_ON, readLinkedProviders(storage)), []);
  assert.equal(storage.values.has(LINKED_PROVIDERS_STORAGE_KEY), false);
  writeLinkedProviders(storage, ['google']);
  writeLinkedProviders(storage, []); // the signed-in user's list came back empty
  assert.equal(storage.values.has(LINKED_PROVIDERS_STORAGE_KEY), false);
});

test('the device flag holds provider names only, never ids, emails, subjects or tokens', () => {
  const storage = memoryStorage();
  writeLinkedProviders(storage, ['google', 'user@example.com', { sub: 'abc' }, 'eyJhbGciOi', 'facebook', 'apple']);
  assert.equal(storage.values.get(LINKED_PROVIDERS_STORAGE_KEY), '["apple","google"]');
  storage.values.set(LINKED_PROVIDERS_STORAGE_KEY, JSON.stringify(['google', 'sub-123', 'x@y.z']));
  assert.deepEqual(readLinkedProviders(storage), ['google']);
  storage.values.set(LINKED_PROVIDERS_STORAGE_KEY, '{broken');
  assert.deepEqual(readLinkedProviders(storage), []);
});

test('accounts the server refuses to link get no linking UI', () => {
  assert.equal(linkingRefused({ available: false, reason: 'role-excluded', providers: BOTH_ON, links: [] }), true);
  assert.equal(linkingRefused({ available: true, providers: BOTH_ON, links: [] }), false);
  assert.equal(linkingRefused({ available: false, providers: BOTH_ON, links: [] }), false); // e.g. unknown origin: not a role refusal
  assert.equal(linkingRefused(null), false);
});
