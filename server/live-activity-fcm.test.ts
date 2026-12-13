import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createMajalLiveFcmSender, hashedLiveKey, majalLiveFcmData } from './live-activity-fcm';
import type { LiveContentState } from './live-activity-state';

const state: LiveContentState = { kind: 'launch', phase: 'soon', title: 'private product name', opensAt: 800_000_000, sold: 0, cap: 40, count: 0, alerts: 0 };
const binding = createHash('sha256').update('device-secret').digest('hex');

test('Majal FCM payload is a fixed data-only allowlist with opaque key and real event time', () => {
  const key = hashedLiveKey('launch:launch-123');
  const data = majalLiveFcmData('start', state, key, binding, (state.opensAt! + 978307200) * 1000, 1)!;
  assert.deepEqual(Object.keys(data).sort(), [
    'liveVersion', 'liveAction', 'liveKind', 'liveKey', 'liveDeviceKeyHash', 'livePhase', 'liveExpiresAt', 'liveRevision',
    'liveSold', 'liveCap', 'liveCount', 'liveAlerts', 'liveOpensAt', 'liveSinceAt', 'liveOthers', 'liveStep', 'liveSteps'
  ].sort());
  assert.equal(data.liveKey, key);
  assert.equal(data.liveExpiresAt, data.liveOpensAt);
  assert.equal(JSON.stringify(data).includes(state.title), false);
  assert.equal(majalLiveFcmData('start', state, 'launch:launch-123', binding, 1, 1), null, 'raw database keys are rejected');
  assert.equal(majalLiveFcmData('start', { ...state, phase: 'unknown' as any }, key, binding, 1, 1), null, 'unknown phases are rejected');
});

test('Majal FCM sender is fail-closed and emits only high-priority data messages when enabled', async () => {
  let requests = 0;
  const off = createMajalLiveFcmSender({ enabled: () => false, projectId: () => 'project', accessToken: async () => 'fake', fetcher: async () => { requests++; return new Response('', { status: 200 }); } });
  assert.deepEqual(await off.send('t'.repeat(100), { liveVersion: '1' }), { ok: false, skipped: true, reason: 'FCM_DISABLED' });
  assert.equal(requests, 0);
  let body: any;
  const on = createMajalLiveFcmSender({ enabled: () => true, projectId: () => 'project', accessToken: async () => 'fake', fetcher: async (_input, init) => { requests++; body = JSON.parse(String(init?.body)); return new Response('{}', { status: 200 }); } });
  assert.deepEqual(await on.send('t'.repeat(100), { liveVersion: '1' }), { ok: true });
  assert.deepEqual(body.message.data, { liveVersion: '1' });
  assert.equal(body.message.notification, undefined);
  assert.equal(body.message.android.priority, 'high');
  assert.equal(body.message.android.ttl, '900s');
});
