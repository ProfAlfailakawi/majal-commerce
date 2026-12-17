import { createHash } from 'node:crypto';
import type { LiveContentState, LiveKind, LivePhase } from './live-activity-state';
import { googleAccessToken } from './secure-storage';

export type MajalLiveFcmAction = 'start' | 'update' | 'end';
export type MajalLiveFcmData = Record<string, string>;
export interface MajalLiveFcmSender {
  configured(): boolean;
  send(token: string, data: MajalLiveFcmData, highPriority?: boolean): Promise<{ ok: boolean; gone?: boolean; skipped?: boolean; reason?: string }>;
}

const KINDS = new Set<LiveKind>(['launch', 'fulfil', 'order', 'decide', 'gates', 'mine', 'review', 'verify', 'waitlist']);
const PHASES = new Set<LivePhase>(['soon', 'live', 'soldout', 'queue', 'clear', 'received', 'delivered', 'gates', 'ready', 'pending', 'approved', 'returned', 'verified', 'action', 'waiting']);
const bounded = (value: unknown, max: number) => String(Math.max(0, Math.min(max, Math.floor(Number(value) || 0))));

export function hashedLiveKey(key: unknown) {
  return createHash('sha256').update(String(key ?? '')).digest('hex');
}

export function validMajalFcmToken(token: unknown): token is string {
  return typeof token === 'string' && token.length >= 80 && token.length <= 4096 && /^[A-Za-z0-9_:-]+$/.test(token);
}

/** Data-only privacy choke point. No title, product name, person, amount, URL, free text, or raw database key. */
export function majalLiveFcmData(action: MajalLiveFcmAction, state: LiveContentState, key: unknown, deviceKeyHash: unknown, expiresAtMs: number, revision: number): MajalLiveFcmData | null {
  const rawKey = String(key ?? ''), binding = String(deviceKeyHash ?? '');
  if (!KINDS.has(state.kind) || !PHASES.has(state.phase) || !/^[a-f0-9]{64}$/.test(rawKey)
      || !/^[a-f0-9]{64}$/.test(binding) || !Number.isSafeInteger(revision) || revision < 1
      || !Number.isFinite(expiresAtMs) || expiresAtMs < 0) return null;
  return {
    liveVersion: '1', liveAction: action, liveKind: state.kind, liveKey: rawKey,
    liveDeviceKeyHash: binding, livePhase: state.phase, liveExpiresAt: String(Math.floor(expiresAtMs)),
    liveRevision: String(revision), liveSold: bounded(state.sold, 1000000), liveCap: bounded(state.cap, 1000000),
    liveCount: bounded(state.count, 100000), liveAlerts: bounded(state.alerts, 100000),
    liveOpensAt: state.opensAt === undefined ? '' : String((state.opensAt + 978307200) * 1000),
    liveSinceAt: state.since === undefined ? '' : String((state.since + 978307200) * 1000),
    liveOthers: bounded(state.others, 100000), liveStep: state.step === undefined ? '' : bounded(state.step, 100),
    liveSteps: state.steps === undefined ? '' : bounded(state.steps, 100)
  };
}

export function createMajalLiveFcmSender(options: { enabled?: () => boolean; projectId?: () => string; accessToken?: () => Promise<string>; fetcher?: typeof fetch } = {}) {
  const enabled = options.enabled ?? (() => process.env.MAJAL_ANDROID_LIVE_FCM === '1');
  const projectId = options.projectId ?? (() => process.env.FCM_PROJECT_ID?.trim() || '');
  const accessToken = options.accessToken ?? googleAccessToken;
  const fetcher = options.fetcher ?? fetch;
  return {
    configured: () => enabled() && Boolean(projectId()),
    async send(token: string, data: MajalLiveFcmData, highPriority = true) {
      if (!enabled()) return { ok: false, skipped: true, reason: 'FCM_DISABLED' };
      if (!validMajalFcmToken(token)) return { ok: false, gone: true, reason: 'FCM_TOKEN_INVALID' };
      const project = projectId();
      if (!project) return { ok: false, skipped: true, reason: 'FCM_PROJECT_NOT_CONFIGURED' };
      try {
        const response = await fetcher(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`, {
          method: 'POST',
          headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
          body: JSON.stringify({ message: { token, data, android: { priority: highPriority ? 'high' : 'normal', ttl: '900s', collapse_key: 'majal-live' } } }),
          signal: AbortSignal.timeout(12_000)
        });
        if (response.ok) return { ok: true };
        return { ok: false, gone: response.status === 404 || response.status === 410, reason: `FCM_${response.status}` };
      } catch (error) {
        return { ok: false, skipped: false, reason: error instanceof Error ? error.name : 'FCM_SEND_FAILED' };
      }
    }
  };
}

/** Home Screen widgets: «ask again», nothing else. Off without an FCM project; WIDGET_PUSH=off stops it too. */
export function createMajalWidgetFcmSender(options: { projectId?: () => string; accessToken?: () => Promise<string>; fetcher?: typeof fetch } = {}) {
  const projectId = options.projectId ?? (() => process.env.FCM_PROJECT_ID?.trim() || '');
  const accessToken = options.accessToken ?? googleAccessToken;
  const fetcher = options.fetcher ?? fetch;
  return {
    configured: () => Boolean(projectId()),
    async send(token: string) {
      const project = projectId();
      if (!project) return { sent: false, reason: 'FCM_NOT_CONFIGURED' };
      try {
        const response = await fetcher(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`, {
          method: 'POST',
          headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
          body: JSON.stringify({ message: { token, data: { glance: '1' }, android: { priority: 'normal', ttl: '3600s', collapse_key: 'glance' } } }),
          signal: AbortSignal.timeout(12_000)
        });
        if (response.ok) return { sent: true };
        // The message is fixed, so a 400 can only be the token.
        return { sent: false, dead: [400, 404, 410].includes(response.status), reason: `FCM_${response.status}` };
      } catch (error) {
        return { sent: false, reason: error instanceof Error ? error.name : 'FCM_SEND_FAILED' };
      }
    }
  };
}
