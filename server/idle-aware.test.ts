import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTIVE_WINDOW_MS, IDLE_MS, isActive, nextDelayMs, noteActivity, retryWhenUnreachable } from './idle-aware';

test('busy: the normal cadence; quiet: sleeps long so the database can suspend', () => {
  assert.equal(nextDelayMs({ active: true, activeMs: 5_000 }), 5_000);
  assert.equal(nextDelayMs({ active: false, activeMs: 5_000 }), IDLE_MS);
});

test('a scheduled launch wakes the loop on time even while quiet, never faster than 5s', () => {
  assert.equal(nextDelayMs({ active: false, activeMs: 60_000, wakeInMs: 90_000 }), 90_000);
  assert.equal(nextDelayMs({ active: false, activeMs: 60_000, wakeInMs: 0 }), 5_000);
  assert.equal(nextDelayMs({ active: false, activeMs: 60_000, wakeInMs: 3 * IDLE_MS }), IDLE_MS);
});

test('real visitors make it active, then it relaxes after the window', () => {
  const now = Date.now();
  noteActivity(now);
  assert.equal(isActive(now + 1_000), true);
  assert.equal(isActive(now + ACTIVE_WINDOW_MS + 1), false);
});

test('a sweep that cannot reach the database is tried again within seconds, not on the next quiet tick', async () => {
  let calls = 0;
  const flaky = async () => { calls += 1; if (calls < 3) throw new Error('Connection terminated due to connection timeout'); return 'done'; };
  assert.equal(await retryWhenUnreachable(flaky, [1, 1, 1]), 'done');
  assert.equal(calls, 3);
});

test('a database that stays down is reported once, and any other failure is never repeated', async () => {
  let calls = 0;
  await assert.rejects(retryWhenUnreachable(async () => { calls += 1; throw new Error('Connection terminated'); }, [1, 1]), /Connection terminated/);
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(retryWhenUnreachable(async () => { calls += 1; throw new Error('column "x" does not exist'); }, [1, 1]), /does not exist/);
  assert.equal(calls, 1);
});
