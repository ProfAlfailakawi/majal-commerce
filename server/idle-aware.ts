import type { RequestHandler } from 'express';
import { TRANSIENT_DB_FAILURE } from './observability';

/*
 * لماذا هذا الملف: مؤقّتات الخادم (توصيل الإشعارات كل 5 ثوانٍ، وتحرير الحجوزات وإعلان
 * الإطلاقات كل دقيقة) كانت تستعلم قاعدة البيانات ليلاً ونهاراً. فحص الصحة كل دقيقة يُبقي
 * النسخة حيّة، والمؤقّتات تُبقي القاعدة مستيقظة، فلا تنام Neon أبداً وتستهلك حصتها المجانية
 * (ساعات الحوسبة) قبل نهاية الشهر فتُغلق القاعدة والموقع معها.
 *
 * الحل: تعمل المؤقّتات بسرعتها المعتادة ما دام الزوّار حقيقيين، وتتباطأ إلى مرّة كل
 * IDLE_MS حين لا طلبات حقيقية — مع الاستيقاظ في الموعد بالضبط لإطلاقٍ مجدول قريب.
 */

export const ACTIVE_WINDOW_MS = 10 * 60_000;
export const IDLE_MS = 20 * 60_000;
const MIN_DELAY_MS = 5_000;

let lastActivityAt = Date.now();
const QUIET_PATH = /^\/api\/(live|ready|health)(\/|$)|^\/api\/v1\/live-activity\/wake\/?$/;

export const noteActivity = (at = Date.now()) => { lastActivityAt = at; };
export const isActive = (now = Date.now(), windowMs = ACTIVE_WINDOW_MS) => now - lastActivityAt < windowMs;

/** فحوص الصحة والمراقبة ليست زواراً: لا تُبقي القاعدة مستيقظة. */
export const activityTracker: RequestHandler = (req, _res, next) => {
  if (req.method !== 'HEAD' && !QUIET_PATH.test(req.path)) noteActivity();
  next();
};

export function nextDelayMs(opts: { active: boolean; activeMs: number; idleMs?: number; wakeInMs?: number | null }) {
  let delay = opts.active ? opts.activeMs : (opts.idleMs ?? IDLE_MS);
  if (opts.wakeInMs != null) delay = Math.min(delay, Math.max(MIN_DELAY_MS, opts.wakeInMs));
  return Math.max(MIN_DELAY_MS, delay);
}

const RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

/**
 * Cloud Run freezes an idle instance between requests, so a sweep that starts in that gap can
 * resume after its 10-second connection limit has already passed and fail although the database
 * is healthy. Waiting for the next quiet tick would hold notifications for IDLE_MS, so the sweep
 * tries again within seconds. Only a database that cannot be reached is retried, and the last
 * failure still reaches the caller.
 */
export async function retryWhenUnreachable<T>(task: () => Promise<T>, delaysMs: number[] = RETRY_DELAYS_MS): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await task(); } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt >= delaysMs.length || !TRANSIENT_DB_FAILURE.test(message)) throw error;
      await new Promise(resolve => setTimeout(resolve, delaysMs[attempt]));
    }
  }
}

/** حلقة بمهلة متغيّرة (لا setInterval ثابت). تُعيد دالة الإيقاف. */
export function startAdaptiveLoop(
  task: () => Promise<unknown> | unknown,
  opts: { activeMs: number; idleMs?: number; wakeInMs?: () => Promise<number | null> }
) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const run = async () => {
    let wake: number | null = null;
    try { await task(); } catch { /* the task reports its own errors */ }
    try { wake = opts.wakeInMs ? await opts.wakeInMs() : null; } catch { wake = null; }
    if (stopped) return;
    timer = setTimeout(() => void run(), nextDelayMs({ active: isActive(), activeMs: opts.activeMs, idleMs: opts.idleMs, wakeInMs: wake }));
    timer.unref();
  };
  timer = setTimeout(() => void run(), 0);
  timer.unref();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
