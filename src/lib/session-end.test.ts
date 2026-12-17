import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNativeData } from '../native/nativeData';
import { sessionRanOut, setSessionEnd } from './sessionEnd';

test('only a session that reached its own end is told to the app as expired', async () => {
  const kept = new Map<string, string>();
  const real = globalThis.localStorage;
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) },
  });
  try {
    assert.equal(sessionRanOut(), false, 'unknown');
    setSessionEnd(new Date(Date.now() + 60_000).toISOString());
    assert.equal(sessionRanOut(), false, 'ended early');
    assert.equal(sessionRanOut(Date.now() + 120_000), true);
    setSessionEnd(null); // what logout() does before it asks the server
    assert.equal(sessionRanOut(Date.now() + 120_000), false, 'signed out');
  } finally {
    Object.assign(globalThis, { localStorage: real });
  }
  assert.equal(buildNativeData({ authenticated: false, ranOut: true }).ended, 'expired');
  assert.equal(buildNativeData({ authenticated: false }).ended, undefined);
  assert.equal(buildNativeData({ accountId: 'u1', authenticated: true, ranOut: true }).ended, undefined);
});
