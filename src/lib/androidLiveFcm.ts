import { authCsrfToken } from './authClient';
import { apiFetch } from './apiFetch';

type Registration = { token?: string; deviceId?: string; registrationId?: string; deviceKey?: string; registeredToken?: string; registeredAt?: number; registeredUserId?: string; revokeToken?: string; revokeDeviceId?: string; revokeRegistrationId?: string };
type Plugin = {
  registration: () => Promise<Registration>;
  markRegistered: (input: { token: string; deviceKey: string; deviceId: string; registrationId: string; userId: string }) => Promise<{ stored?: boolean }>;
  setActiveUser: (input: { userId: string }) => Promise<unknown>;
  clear: (input?: { preserveTargetUser?: boolean }) => Promise<unknown>;
  clearRevocation: (input: { token: string; deviceId: string; registrationId: string }) => Promise<unknown>;
};
const plugin = (): Plugin | null => {
  try {
    const cap = (window as any).Capacitor;
    if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== 'android') return null;
    return cap.Plugins?.MajalLiveFcm ?? null;
  } catch { return null; }
};

let activeUser = '';
let queue: Promise<unknown> = Promise.resolve();
let focusBound = false;
const serialize = <T,>(operation: () => Promise<T>) => {
  const next = queue.then(operation, operation); queue = next.then(() => undefined, () => undefined); return next;
};
async function post(path: string, body: Record<string, unknown>) {
  const response = await apiFetch(`/api/v1/live-activity/${path}`, {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'X-CSRF-Token': authCsrfToken() }, body: JSON.stringify(body)
  });
  return response.ok ? await response.json().catch(() => ({})) : null;
}

async function syncOne(userId: string) {
  if (!userId || userId !== activeUser) return;
  const p = plugin(); if (!p) return;
  await p.setActiveUser({ userId });
  let device = await p.registration();
  if (userId !== activeUser || !device.token || !device.deviceId || !device.registrationId) return;
  if (device.revokeToken && device.revokeDeviceId && device.revokeRegistrationId) {
    const revoked = await post('android-token/remove', { fcmToken: device.revokeToken, deviceId: device.revokeDeviceId, registrationId: device.revokeRegistrationId });
    if (!revoked) return;
    await p.clearRevocation({ token: device.revokeToken, deviceId: device.revokeDeviceId, registrationId: device.revokeRegistrationId });
    if (userId !== activeUser) return;
  }
  if (device.registeredUserId && device.registeredUserId !== userId) {
    await p.clear({ preserveTargetUser: true });
    if (userId !== activeUser) return;
    device = await p.registration();
    if (userId !== activeUser || !device.token || !device.deviceId || !device.registrationId) return;
  }
  if (device.registeredToken === device.token && device.deviceKey && device.registeredUserId === userId
      && Date.now() - Number(device.registeredAt || 0) < 7 * 24 * 3600_000) return;
  const registered = await post('android-token', {
    fcmToken: device.token, deviceId: device.deviceId, registrationId: device.registrationId,
    deviceKey: device.deviceKey || ''
  }) as { deviceKey?: string } | null;
  if (!registered?.deviceKey) return;
  if (userId !== activeUser) { await p.clear({ preserveTargetUser: true }); return; }
  const stored = await p.markRegistered({ token: device.token, deviceKey: registered.deviceKey, deviceId: device.deviceId, registrationId: device.registrationId, userId });
  if (!stored.stored) await p.clear({ preserveTargetUser: true });
}

export function initAndroidLiveFcm(userId: string | null) {
  const next = userId || '';
  if (next !== activeUser) activeUser = next;
  const p = plugin(); if (!p) return;
  if (!focusBound) {
    focusBound = true;
    const retry = () => { if (activeUser) void serialize(() => syncOne(activeUser)).catch(() => undefined); };
    window.addEventListener('focus', retry);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retry(); });
  }
  void serialize(async () => {
    if (!next) { await p.setActiveUser({ userId: '' }); await p.clear(); return; }
    await syncOne(next);
  }).catch(() => undefined);
}
