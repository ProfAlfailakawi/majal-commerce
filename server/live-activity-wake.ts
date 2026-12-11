import { createPublicKey, createVerify } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/*
 * Who may wake the Live Activity dispatch, how often it runs, and how the next wake-up is booked.
 *
 * Cloud Run gives this service CPU only while a request is being served, so a timer cannot keep a card fresh. Instead
 * Cloud Tasks calls /api/v1/live-activity/wake at the moments that matter, each call signed with a Google-issued OIDC
 * token of ONE service account. Nothing else is let in. No Scheduler job and no always-on CPU: the free tiers only.
 */

export type TriggerClaims = { iss?: string; email?: string; email_verified?: boolean; aud?: string | string[]; exp?: number };
type Jwk = { kid?: string; kty?: string; n?: string; e?: string; alg?: string };

const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

const audienceHost = (aud: string) => {
  try {
    const url = new URL(aud);
    return url.protocol === 'https:' ? url.host.toLowerCase() : '';
  } catch {
    return '';
  }
};

/** The checks after the signature: issuer, expiry, the one service account, a verified address, an audience on one of our hosts. */
export function triggerClaimsAllowed(claims: TriggerClaims | undefined, serviceAccount: string, hosts: string, now = Date.now()): boolean {
  if (!claims || !serviceAccount || claims.email_verified !== true || claims.email !== serviceAccount) return false;
  if (!claims.iss || !ISSUERS.has(claims.iss)) return false;
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return false;
  const allowed = new Set(hosts.toLowerCase().split(/[|,\s]+/).filter(Boolean));
  return [claims.aud ?? []].flat().some(aud => allowed.has(audienceHost(aud)));
}

type Fetch = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Verifies an RS256 Google ID token against Google's published keys (cached for an hour). Throws on anything else. */
export function createGoogleIdTokenVerifier(options: { fetchKeys?: Fetch; now?: () => number } = {}) {
  const fetchKeys: Fetch = options.fetchKeys ?? (url => fetch(url, { signal: AbortSignal.timeout(8000) }));
  const clock = options.now ?? Date.now;
  let cache: { keys: Jwk[]; at: number } | null = null;
  let lastFetch = -Infinity;
  const keys = async (force = false) => {
    if (cache && (!force ? clock() - cache.at < 3_600_000 : clock() - lastFetch < 60_000)) return cache.keys;
    // A key id we do not know can make us refetch, but at most once a minute: a forged token cannot turn this into a Google-bound flood.
    lastFetch = clock();
    const response = await fetchKeys(GOOGLE_CERTS);
    if (!response.ok) throw new Error('KEYS_UNAVAILABLE');
    const body = await response.json() as { keys?: Jwk[] };
    cache = { keys: Array.isArray(body.keys) ? body.keys : [], at: clock() };
    return cache.keys;
  };
  return async (idToken: string): Promise<TriggerClaims> => {
    const parts = idToken.split('.');
    if (parts.length !== 3 || idToken.length > 4096) throw new Error('MALFORMED');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) throw new Error('ALGORITHM');
    let jwk = (await keys()).find(k => k.kid === header.kid && k.kty === 'RSA');
    if (!jwk) jwk = (await keys(true)).find(k => k.kid === header.kid && k.kty === 'RSA');
    if (!jwk) throw new Error('UNKNOWN_KEY');
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    if (!verifier.verify(createPublicKey({ key: jwk as never, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))) throw new Error('SIGNATURE');
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as TriggerClaims;
  };
}

export type TriggerAuthOptions = {
  /** The one service account Cloud Tasks signs with. Empty: nobody is let in. */
  serviceAccount: () => string;
  /** Host names this service answers on; the token's audience must be a URL on one of them. */
  audienceHosts: () => string;
  verify: (idToken: string) => Promise<TriggerClaims | undefined>;
  now?: () => number;
  /** Answers a refused request: the place for a rate limit, which a verified call never meets. */
  refused?: (req: Request, res: Response, status: 401 | 403) => unknown;
};

export function liveWakeAuth(options: TriggerAuthOptions): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const refuse = (status: 401 | 403) => void (options.refused ? options.refused(req, res, status) : res.status(status).end());
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return refuse(401);
    let claims: TriggerClaims | undefined;
    try { claims = await options.verify(token); } catch { return refuse(401); }
    if (!triggerClaimsAllowed(claims, options.serviceAccount(), options.audienceHosts(), options.now?.())) return refuse(403);
    next();
  };
}

/**
 * Runs `run` at most once per `minIntervalMs`. Calls that arrive meanwhile share one later run, so no wake-up is lost;
 * the promise settles with the run that started after the call, and rejects when that run failed.
 */
export function spacedRunner(run: () => Promise<void>, minIntervalMs: number, now: () => number = Date.now,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  let lastStart = -Infinity;
  let current: Promise<void> = Promise.resolve();
  let queued: Promise<void> | null = null;
  return (): Promise<void> => queued ??= (async () => {
    await current.catch(() => undefined);
    const gap = lastStart + minIntervalMs - now();
    if (gap > 0) await wait(gap);
    queued = null;
    lastStart = now();
    current = run();
    return current;
  })();
}

/** Cloud Tasks takes a schedule at most 30 days ahead; a farther moment is reached by chaining. */
export const MAX_SCHEDULE_AHEAD_MS = 29 * 86_400_000;

export type WakeBooking = { queue: string; url: string; serviceAccount: string };

/**
 * The task for one wake-up. It has no name on purpose: Cloud Tasks refuses to reuse a name for about an hour, so a named task
 * for a minute that already ran would answer 409 and look booked while nothing would run. A duplicate wake-up is harmless
 * (runs are spaced and every send is claimed); the booker itself books each minute once.
 */
export function wakeTask(booking: WakeBooking, atMs: number) {
  const slot = Math.floor(atMs / 60_000);
  return {
    task: {
      scheduleTime: new Date(slot * 60_000).toISOString(),
      httpRequest: { url: booking.url, httpMethod: 'POST', oidcToken: { serviceAccountEmail: booking.serviceAccount, audience: booking.url } }
    }
  };
}

type Booker = { token: () => Promise<string>; fetch: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number }> };

/** Books the next wake-up. Returns whether one is on the books (a 409 means it already was). Never throws. */
export function createWakeBooker(read: () => WakeBooking | null, deps: Partial<Booker> = {}, now: () => number = Date.now) {
  const token = deps.token ?? (async () => {
    const response = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error('NO_TOKEN');
    return String(((await response.json()) as { access_token?: string }).access_token || '');
  });
  const send = deps.fetch ?? ((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(8000) }));
  let lastBooked = 0;
  return async (atMs: number): Promise<boolean> => {
    const booking = read();
    if (!booking?.queue || !booking.url || !booking.serviceAccount) return false;
    const at = Math.min(Math.max(atMs, now() + 5_000), now() + MAX_SCHEDULE_AHEAD_MS);
    const slot = Math.floor(at / 60_000);
    if (slot === lastBooked) return true;
    try {
      const response = await send(`https://cloudtasks.googleapis.com/v2/${booking.queue}/tasks`, {
        method: 'POST', headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' }, body: JSON.stringify(wakeTask(booking, at))
      });
      if (response.ok || response.status === 409) { lastBooked = slot; return true; }
      console.warn(JSON.stringify({ severity: 'WARNING', event: 'live_wake_not_booked', status: response.status }));
    } catch (error) {
      console.warn(JSON.stringify({ severity: 'WARNING', event: 'live_wake_not_booked', error: error instanceof Error ? error.message.slice(0, 80) : 'unknown' }));
    }
    return false;
  };
}
