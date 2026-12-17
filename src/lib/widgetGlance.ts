/**
 * GlanceKit's server half (the phone half is apple/GlanceKit and google/android/GlanceKit). The same file in every app's server: change it in
 * Order-New-2026 first, then copy it. It knows nothing about orders, lectures or any other app's data.
 *
 * A widget holds one random key. The server keeps only its SHA-256, with whose reading it opens. The key is read-only:
 * it can fetch that one reading, hand over the widget's push token, and withdraw itself.
 */
import { createHash } from 'node:crypto';

export type GlanceRecord = {
  /** Whose reading the key opens, in the app's own terms (never sent to the phone). */
  owner: string;
  language: 'ar' | 'en';
  /** Anything the app needs to re-check access on every read, such as the role. */
  scope?: string;
  deviceId: string;
  /** The widget extension's WidgetKit push token (iOS 26 and later). */
  push?: string | null;
  /** The app's ordinary APNs token, used only for a silent refresh on iOS 17 to 25. */
  device?: string | null;
  /** An Android widget's FCM registration token. Never set beside the APNs two. */
  fcm?: string | null;
  /** The reading this phone last fetched, and the one it was last told about. */
  seen?: string | null;
  told?: string | null;
  toldAt?: number;
  updatedAt: number;
};

export type GlanceStore = {
  get(id: string): Promise<GlanceRecord | null>;
  set(id: string, value: GlanceRecord): Promise<void>;
  /** Changes a record that still exists; a withdrawn one is never brought back. */
  patch(id: string, value: Partial<GlanceRecord>): Promise<void>;
  remove(id: string): Promise<void>;
  byOwner(owner: string): Promise<Array<{ id: string; record: GlanceRecord }>>;
};

export type GlancePushResult = { sent: boolean; dead?: boolean; reason?: string };
export type GlanceOptions = {
  store: GlanceStore;
  /** The words-only reading; null when there is nothing to show; 'refused' when this person may no longer see it. Throws when the data could not be read. */
  read(record: GlanceRecord): Promise<object | null | 'refused'>;
  send(kind: 'widgets' | 'background', token: string): Promise<GlancePushResult>;
  /** The Android refresh. A server without it leaves Android widgets to their own schedule. */
  sendFcm?(token: string): Promise<GlancePushResult>;
  now?: () => number;
  /** The kill switches, read on every call. */
  readingOn?: () => boolean;
  pushOn?: () => boolean;
  perOwner?: number;
};

/** One ordinary refresh per phone in this time. A decisive moment does not wait. */
export const GLANCE_MIN_GAP_MS = 15 * 60 * 1000;
/** A phone that has not renewed or fetched for this long has gone. */
export const GLANCE_TTL_MS = 60 * 24 * 60 * 60 * 1000;
const TOUCH_AFTER_MS = 24 * 60 * 60 * 1000;

export const glanceSha = (value: string) => createHash('sha256').update(value).digest('hex');
export const validGlanceKey = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const validApnsToken = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{16,400}$/.test(value);
export const validFcmToken = (value: unknown): value is string => typeof value === 'string' && value.length >= 80 && value.length <= 4096 && /^[A-Za-z0-9_:-]+$/.test(value);
export const glanceBearer = (header: unknown): string => {
  const key = /^Bearer ([a-f0-9]{64})$/.exec(String(header ?? ''))?.[1];
  return key ?? '';
};
export const glanceHash = (reading: object) => glanceSha(JSON.stringify(reading)).slice(0, 32);

/** The APNs headers (besides authorization) and body of a refresh. It carries no data: it only says «ask again». */
export function glanceApns(kind: 'widgets' | 'background', bundleId: string): { headers: Record<string, string>; body: string } {
  return kind === 'widgets'
    ? { headers: { 'apns-push-type': 'widgets', 'apns-topic': `${bundleId}.push-type.widgets`, 'apns-priority': '10' }, body: JSON.stringify({ aps: { 'content-changed': true } }) }
    : { headers: { 'apns-push-type': 'background', 'apns-topic': bundleId, 'apns-priority': '5' }, body: JSON.stringify({ aps: { 'content-available': 1 }, glance: 1 }) };
}

/** The Android refresh over the server's own Firebase Messaging: data only, normal priority, no content. */
export function glanceFcmSender(messaging: () => { send(message: any): Promise<string> } | null) {
  return async (token: string): Promise<GlancePushResult> => {
    const at = messaging();
    if (!at) return { sent: false, reason: 'FCM_NOT_CONFIGURED' };
    try {
      await at.send({ token, data: { glance: '1' }, android: { priority: 'normal', ttl: 60 * 60 * 1000, collapseKey: 'glance' } });
      return { sent: true };
    } catch (error: any) {
      const code = String(error?.code || '');
      // The message is fixed, so an «invalid argument» can only be the token.
      const dead = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'].includes(code);
      return { sent: false, dead, reason: code || 'FCM_SEND_FAILED' };
    }
  };
}

type Answer = { status: number; body?: object };

export function createGlance(options: GlanceOptions) {
  const now = options.now ?? Date.now;
  const readingOn = options.readingOn ?? (() => true);
  const pushOn = options.pushOn ?? (() => true);
  const perOwner = options.perOwner ?? 10;
  const { store } = options;

  /** The caller has already proved who this is. */
  async function enroll(input: { key: unknown; owner: string; language: unknown; deviceId: unknown; scope?: string; device?: unknown }): Promise<Answer> {
    if (!readingOn()) return { status: 503 };
    const deviceId = String(input.deviceId ?? '').trim();
    if (!validGlanceKey(input.key) || !input.owner || !deviceId || deviceId.length > 80) return { status: 400 };
    const id = glanceSha(input.key);
    const known = await store.get(id);
    // A key belongs to the first person it was given to.
    if (known && known.owner !== input.owner) return { status: 403 };
    const device = String(input.device ?? '').toLowerCase();
    await store.set(id, {
      ...known, owner: input.owner, language: input.language === 'en' ? 'en' : 'ar', deviceId, updatedAt: now(),
      ...(input.scope === undefined ? {} : { scope: input.scope }),
      device: validApnsToken(device) ? device : null,
    });
    const mine = (await store.byOwner(input.owner)).filter((entry) => entry.id !== id);
    const sameDevice = mine.filter((entry) => entry.record.deviceId === deviceId);
    // The newest devices win; a reinstall never locks its owner out.
    const rest = mine.filter((entry) => entry.record.deviceId !== deviceId).sort((a, b) => b.record.updatedAt - a.record.updatedAt);
    await Promise.all([...sameDevice, ...rest.slice(perOwner - 1)].map((entry) => store.remove(entry.id)));
    return { status: 200, body: { ok: true } };
  }

  async function snapshot(key: string, input: { known?: unknown; push?: unknown; fcm?: unknown }): Promise<Answer> {
    if (!readingOn()) return { status: 503 };
    if (!validGlanceKey(key)) return { status: 401 };
    const id = glanceSha(key);
    const record = await store.get(id);
    if (!record) return { status: 401 };
    if (now() - record.updatedAt > GLANCE_TTL_MS) { await store.remove(id); return { status: 401 }; }
    const reading = await options.read(record);
    if (reading === 'refused') { await store.remove(id); return { status: 401 }; }
    const hash = reading ? glanceHash(reading) : 'empty';
    const patch: Partial<GlanceRecord> = {};
    const push = String(input.push ?? '').toLowerCase();
    if (validApnsToken(push) && push !== record.push) patch.push = push;
    if (validFcmToken(input.fcm) && input.fcm !== record.fcm) patch.fcm = input.fcm;
    if (hash !== record.seen) patch.seen = hash;
    if (Object.keys(patch).length || now() - record.updatedAt > TOUCH_AFTER_MS) await store.patch(id, { ...patch, updatedAt: now() });
    if (!reading) return { status: 204 };
    return input.known === hash ? { status: 200, body: { same: true } } : { status: 200, body: { reading, hash } };
  }

  async function revoke(key: string): Promise<Answer> {
    if (validGlanceKey(key)) await store.remove(glanceSha(key));
    return { status: 200, body: { ok: true } };
  }

  async function revokeOwner(owner: string): Promise<void> {
    await Promise.all((await store.byOwner(owner)).map((entry) => store.remove(entry.id)));
  }

  /** Something this person's widgets may show has changed. Phones that already have the reading are left alone. */
  async function changed(owner: string, { urgent = false } = {}): Promise<number> {
    if (!readingOn() || !pushOn()) return 0;
    let told = 0;
    let failed = 0;
    await Promise.all((await store.byOwner(owner)).map(async ({ id, record }) => {
      const at = now();
      if (at - record.updatedAt > GLANCE_TTL_MS) { await store.remove(id); return; }
      const fcm = options.sendFcm && record.fcm;
      if (!record.push && !record.device && !fcm) return;
      const reading = await options.read(record);
      if (reading === 'refused') { await store.remove(id); return; }
      const hash = reading ? glanceHash(reading) : 'empty';
      if (hash === record.seen || hash === record.told) return;
      if (!urgent && at - Number(record.toldAt || 0) < GLANCE_MIN_GAP_MS) return;
      const apple = record.push || record.device;
      const result = apple ? await options.send(record.push ? 'widgets' : 'background', apple) : await options.sendFcm!(String(fcm));
      if (result.dead) await store.patch(id, record.push ? { push: null } : record.device ? { device: null } : { fcm: null });
      else if (result.sent) { told += 1; await store.patch(id, { told: hash, toldAt: at }); }
      else if (result.reason !== 'APNS_NOT_CONFIGURED' && result.reason !== 'FCM_NOT_CONFIGURED') failed += 1;
    }));
    // The caller tries this person again later.
    if (failed) throw new Error('GLANCE_PUSH_FAILED');
    return told;
  }

  return { enroll, snapshot, revoke, revokeOwner, changed };
}

/**
 * Tells only the people who hold a widget key, and only about a change. One run at a time; a person whose push failed is
 * tried again on the next run, three times at most. The list of key holders is read once and renewed every half hour.
 */
export function createOwnerDispatch(options: { owners(): Promise<string[]>; changed(owner: string): Promise<unknown>; now?: () => number }) {
  const now = options.now ?? Date.now;
  let holders: Set<string> | null = null;
  let loadedAt = 0;
  const last = new Map<string, string>();
  const tries = new Map<string, number>();
  let running: Promise<void> | null = null;
  let next: ((wanted: Set<string>) => Map<string, string>) | null = null;

  async function once(hashes: (wanted: Set<string>) => Map<string, string>) {
    if (!holders || now() - loadedAt > 30 * 60 * 1000) {
      holders = new Set(await options.owners());
      loadedAt = now();
    }
    if (!holders.size) return;
    for (const [owner, hash] of hashes(holders)) {
      if (last.get(owner) === hash) continue;
      try {
        await options.changed(owner);
        last.set(owner, hash);
        tries.delete(owner);
      } catch (error) {
        const count = (tries.get(owner) ?? 0) + 1;
        tries.set(owner, count);
        if (count >= 3) { last.set(owner, hash); tries.delete(owner); }
        console.warn('[Widgets] push not delivered:', error);
      }
    }
  }

  return {
    add(owner: string) { holders?.add(owner); },
    /** A call made while one is running is remembered, newest only, and runs right after it. */
    run(hashes: (wanted: Set<string>) => Map<string, string>): Promise<void> {
      next = hashes;
      running ??= (async () => {
        while (next) { const work = next; next = null; await once(work); }
      })().finally(() => { running = null; });
      return running;
    },
  };
}

/** A small Firestore collection as the store. `db` is the Admin SDK's Firestore. */
export function firestoreGlanceStore(db: () => any, collection = 'widgetKeys'): GlanceStore {
  const col = () => {
    const at = db();
    if (!at) throw new Error('GLANCE_STORAGE_UNAVAILABLE');
    return at.collection(collection);
  };
  return {
    get: async (id) => { const snap = await col().doc(id).get(); return snap.exists ? snap.data() : null; },
    set: async (id, value) => { await col().doc(id).set(value); },
    patch: async (id, value) => {
      try { await col().doc(id).update(value); } catch (error: any) { if (error?.code !== 5) throw error; } // 5: withdrawn meanwhile
    },
    remove: async (id) => { await col().doc(id).delete(); },
    byOwner: async (owner) => (await col().where('owner', '==', owner).limit(50).get()).docs.map((doc: any) => ({ id: doc.id, record: doc.data() })),
  };
}
