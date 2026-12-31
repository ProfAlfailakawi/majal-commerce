import { directHostGuard } from './server/direct-host-guard';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import dotenv from 'dotenv';
import { rateLimit as expressRateLimit } from 'express-rate-limit';
import { generateProductCopyPolish, explainHostMatch } from './server/gemini';
import { dealRoomCopilot, enrichSemanticMatch, groundOpportunityRadar, launchMarketReadout, defaultAiDeps, type AiAuditEvent } from './server/ai-intelligence';
import { AuthenticatedRequest, createAuthConfig, createAuthRouter, purgeExpiredSessions, requireAuth, requireCsrf } from './server/auth';
import { createCatalogRouter } from './server/catalog';
import { createIdentityRouter, identityAppDoneHandler } from './server/identity-links';
import { IDENTITY_APP_DONE_PATH } from './src/lib/linkedSignIn';
import { databaseHealth, MajalDatabase, openMajalDatabase } from './server/database';
import { createDemoAwareDb, createDemoRegistry, createDemoRouter, demoContext, demoGuard } from './server/demo-sandbox';
import { createNotificationRouter } from './server/notifications';
import { createPaciCallbackHandler, createPaciRegistry, createPaciRouter } from './server/paci';
import { createPaymentRegistry, createPaymentRouter, createPaymentWebhookHandler } from './server/payments';
import { createDomainRouter } from './server/domain';
import { createWorkspaceRouter } from './server/workspace';
import { createEcosystemRouter } from './server/ecosystem';
import { createShowcaseRouter } from './server/showcase';
import { createTeamRouter } from './server/team';
import { createAudienceRouter } from './server/audience';
import { createAdvancedRouter } from './server/advanced';
import { createOrdersRouter, createPublicReviewsRouter } from './server/orders';
import { createAdminMetricsRouter } from './server/admin-metrics';
import { msUntilNextLaunchEvent, sweepLaunchSchedule } from './server/launch-schedule';
import { activityTracker, retryWhenUnreachable, startAdaptiveLoop } from './server/idle-aware';
import { createModerationRouter } from './server/moderation';
import { createSafetyRouter } from './server/safety';
import { createCommercePublicRouter, createCommerceRouter } from './server/commerce-ops';
import { expireStaleHolds } from './server/checkout';
import { deliveryReadiness, startNotificationDeliveryWorker } from './server/delivery';
import { apnsReadiness, createApnsSender } from './server/apns-push';
import { createWidgetRouter, createWidgets } from './server/widget-reading';
import { createLiveActivityRouter, dispatchLiveActivities } from './server/live-activity';
import { createMajalLiveFcmSender, createMajalWidgetFcmSender } from './server/live-activity-fcm';
import { createGoogleIdTokenVerifier, createWakeBooker, liveWakeAuth, spacedRunner } from './server/live-activity-wake';
import { installProcessSafetyHandlers, reportError, reportSweeperError, requestTelemetry, resolveTrustProxyHops, structuredLog } from './server/observability';
import { secureStorageReadiness } from './server/secure-storage';
import { closeRateLimitStore, initRateLimitStore, rateLimitBackend, rateLimitStore } from './server/rate-limit-store';
import { staticCompression } from './server/static-compression';
import { updatingPageCsp } from './server/updating-page';
import { MAIN_CSP, glisseStyleHashSource, inlineStyleHashSources } from './server/csp-style';

dotenv.config({ quiet: true });
installProcessSafetyHandlers();

const isProduction = process.env.NODE_ENV === 'production';
const simulatorsEnabled = !isProduction && process.env.ENABLE_INTEGRATION_SIMULATORS === 'true';
const aiEnabled = process.env.ENABLE_AI_API === 'true';
// In AI Studio environment, dev server must bind to port 3000 and host 0.0.0.0.
// On Cloud Run the platform assigns the port via PORT (8080 by default) and the
// container MUST listen there — a hardcoded 3000 fails the revision health check
// and the deploy dies with "failed to start and listen on the port". Seen live.
const port = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 3000;
const bindHost = '0.0.0.0';

// Limiter options for express-rate-limit. The library is called inline at each route so
// code scanning can see the limiter guarding the handler. Counters live in Redis when
// REDIS_URL is set (shared by every instance) and in memory otherwise.
// Shared/distributed limits across instances still need a Redis store (see AGENTS.md).
const limitOptions = (limit: number, windowMs: number, scope = 'global'): Parameters<typeof expressRateLimit>[0] => ({
  windowMs,
  limit,
  standardHeaders: 'draft-6',
  legacyHeaders: false,
  keyGenerator: req => `${req.ip}:${scope}`,
  // trust proxy is configured explicitly via TRUST_PROXY_HOPS; skip the library's heuristics.
  validate: { trustProxy: false, xForwardedForHeader: false },
  handler: (_req, res) => { res.status(429).json({ error: 'تم تجاوز الحد المؤقت للطلبات. حاول لاحقًا.' }); },
  store: rateLimitStore(scope),
  // The store already falls back to memory on Redis errors; never fail a request over it.
  passOnStoreError: true
});
const textValue = (value: unknown, min: number, max: number) => {
  if (typeof value !== 'string') return undefined;
  const clean = value.trim();
  return clean.length >= min && clean.length <= max ? clean : undefined;
};
const jsonError = (res: Response, status: number, message: string, code?: string) => res.status(status).json({ error: message, ...(code ? { code } : {}) });

interface BootState {
  phase: 'BOOTING' | 'READY' | 'FAILED';
  startedAt: string;
  readyAt?: string;
  failureCode?: string;
}
// <style> elements must be self-hosted or hash-pinned (boot splash in index.html); only style ATTRIBUTES keep 'unsafe-inline'.
let inlineStyleHashes = '';
const boot: BootState = { phase: 'BOOTING', startedAt: new Date().toISOString() };

function safeStartupCode(error: unknown) {
  const message = error instanceof Error ? error.message : 'UNKNOWN_STARTUP_ERROR';
  if (/AUTH_SESSION_SECRET/.test(message)) return 'AUTH_SESSION_SECRET_INVALID';
  if (/AUTH_ENCRYPTION_KEY/.test(message)) return 'AUTH_ENCRYPTION_KEY_INVALID';
  if (/DATABASE_URL/.test(message)) return 'DATABASE_URL_MISSING';
  if (/client bundle/i.test(message)) return 'CLIENT_BUNDLE_MISSING';
  if (/SECURE_STORAGE/.test(message)) return 'SECURE_STORAGE_NOT_CONFIGURED';
  if (/ECONN|database|postgres|pg/i.test(message)) return 'DATABASE_STARTUP_FAILED';
  return message.replace(/[^A-Z0-9_:-]/gi, '_').slice(0, 120) || 'STARTUP_FAILED';
}

async function initializeApplication(app: express.Express) {
  const authConfig = createAuthConfig(isProduction);
  // Must resolve before any limiter is created: each one binds its store at registration.
  await initRateLimitStore();
  const realDb = await openMajalDatabase();
  // الصندوق التجريبي: داخل طلب يحمل معرّف صندوق صالحًا يتحوّل `db` إلى نسخة SQLite خاصة بالزائر في
  // الذاكرة؛ خارجه هو القاعدة الحقيقية. الحلقات الخلفية تعمل خارج أي سياق فتبقى على الحقيقية.
  const demoRegistry = createDemoRegistry({ secret: process.env.AUTH_SESSION_SECRET });
  const db = createDemoAwareDb(realDb, demoRegistry);
  const stopDemoSweep = setInterval(() => void demoRegistry.sweep(), 60_000);
  stopDemoSweep.unref();
  const paymentRegistry = createPaymentRegistry();
  const paciRegistry = createPaciRegistry();
  const paymentReady = paymentRegistry.readiness;
  const paciReady = paciRegistry.readiness;

  // App-wide ceiling registered before every route, so each handler (API, static files,
  // SPA shell) is rate-limited — including routes added later. Tighter per-route limits
  // below still apply. Skipped in development, where Vite serves hundreds of modules.
  app.use(expressRateLimit({ ...limitOptions(1200, 60_000, 'all'), skip: () => !isProduction }));

  // الطبقة الأولى للصندوق التجريبي: قائمة سماح تسبق كل موجّه (الويب هوك والدفع وPACI والذكاء وغيرها).
  app.use(demoGuard(demoRegistry));

  // Widgets hear that something was written only after the answer has gone: nothing waits for them.
  let widgetsWritten = () => {};
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && !req.path.startsWith('/api/v1/widget/')) {
      res.once('finish', () => { if (res.statusCode < 400) widgetsWritten(); });
    }
    next();
  });

  app.post('/api/v1/payments/webhooks/:provider', expressRateLimit(limitOptions(300, 60_000, 'payment-webhook')), express.raw({ type: 'application/json', limit: '256kb' }), createPaymentWebhookHandler(db, paymentRegistry));
  app.post('/api/v1/paci/internal/callback', expressRateLimit(limitOptions(120, 60_000, 'paci-callback')), express.raw({ type: 'application/json', limit: '64kb' }), createPaciCallbackHandler(db));

  // Only the document extraction endpoint receives a larger JSON envelope.
  app.use('/api/v1/domain/innovations/zero-form/extract', express.json({ limit: '2200kb', strict: true }));
  app.use(express.json({ limit: '64kb', strict: true }));
  // الطبقة الثانية: تُشغّل ما بعدها داخل سياق الصندوق. بعد قراءة الجسم عمدًا (قراءته تُضيّع السياق).
  app.use(demoContext(demoRegistry, undefined, expressRateLimit(limitOptions(20, 15 * 60_000, 'demo-entry'))));
  // Per-IP budgets are wrong for a consumer product: Kuwaiti mobile carriers, offices and
  // households put many people behind one address, and a signed-in page makes ~20 calls on load
  // plus minute-by-minute refreshes. A flat 240 calls / 15 min / IP turned three simultaneous
  // users into a site-wide 429. Signed-in traffic is therefore budgeted per session cookie (the
  // IP is still part of the key), and only cookie-less traffic shares the per-IP budget. The
  // app-wide ceiling above still bounds a single address, and credential/registration/payment
  // routes keep their own strict per-IP limiters.
  const sessionKeyOf = (req: Request) => {
    const match = /(?:^|;\s*)(?:__session|majal_session)=([^;]+)/.exec(req.headers.cookie || '');
    return match ? createHash('sha256').update(match[1]).digest('hex').slice(0, 16) : '';
  };
  app.use('/api', expressRateLimit({
    ...limitOptions(900, 15 * 60_000, 'api-session'),
    skip: req => !sessionKeyOf(req),
    keyGenerator: req => `${req.ip}:${sessionKeyOf(req)}`
  }));
  app.use('/api', expressRateLimit({ ...limitOptions(600, 15 * 60_000, 'api'), skip: req => Boolean(sessionKeyOf(req)) }));

  /*
   * نقطة خفيفة تعرض بصمة البناء الحالية على الخادم: هي الحقيقة الوحيدة التي يقارنها
   * العميل بثابت الحزمة (__BUILD_ID__)، وتُكتب في dist/build-id.json عند البناء.
   */
  let cachedBuildId = '';
  const currentBuildId = () => {
    if (cachedBuildId) return cachedBuildId;
    try {
      cachedBuildId = String(JSON.parse(fs.readFileSync(path.join(process.cwd(), 'dist', 'build-id.json'), 'utf8')).build || '');
    } catch { cachedBuildId = ''; }
    if (!cachedBuildId) cachedBuildId = process.env.BUILD_ID || 'dev';
    return cachedBuildId;
  };
  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ build: currentBuildId() });
  });

  app.get('/api/health', async (_req, res) => {
    const database = await databaseHealth(db);
    const status = database.ready ? 'ok' : 'degraded';
    // Production keeps the public probe minimal: which integrations are configured and
    // which env vars are missing is reconnaissance data, not something anonymous callers need.
    if (isProduction && process.env.EXPOSE_HEALTH_DETAILS !== 'true') {
      return res.status(database.ready ? 200 : 503).json({ status, service: 'MAJAL Commerce Platform' });
    }
    res.json({
      status, service: 'MAJAL Commerce Platform', version: '5.1.0',
      mode: isProduction ? 'production' : 'development', database,
      integrations: {
        payments: paymentReady.configured ? 'READY' : 'NOT_CONFIGURED',
        paci: paciReady.configured ? 'READY' : 'NOT_CONFIGURED',
        secureStorage: secureStorageReadiness(),
        notifications: deliveryReadiness(),
        nativePush: apnsReadiness(),
        rateLimit: rateLimitBackend()
      }
    });
  });

  app.use('/api/v1/demo', createDemoRouter(demoRegistry, expressRateLimit(limitOptions(20, 15 * 60_000, 'demo-entry'))));

  // The auth surface is split into three budgets (all per client IP):
  //  - credential attempts (login / reset / MFA): only FAILED attempts count. Counting
  //    successful logins locked whole offices and mobile-carrier NATs out of the site during
  //    a busy hour, while adding no protection (per-account lockout already stops guessing).
  //  - registration: every attempt counts, to keep sign-up spam bounded.
  //  - session probe (/me) and /logout: every page load of a signed-in user calls /me, so they
  //    get a much larger ceiling and never consume the credential budget.
  const isSessionProbe = (req: Request) => (req.method === 'GET' && req.path === '/me') || (req.method === 'POST' && req.path === '/logout');
  const isRegister = (req: Request) => req.method === 'POST' && req.path === '/register';
  app.use('/api/v1/auth', expressRateLimit({ ...limitOptions(60, 15 * 60_000, 'auth'), skip: req => isSessionProbe(req) || isRegister(req), skipSuccessfulRequests: true }));
  app.use('/api/v1/auth', expressRateLimit({ ...limitOptions(60, 15 * 60_000, 'auth-register'), skip: req => !isRegister(req) }));
  app.use('/api/v1/auth', expressRateLimit({ ...limitOptions(1500, 15 * 60_000, 'auth-session'), skip: req => !isSessionProbe(req) }), createAuthRouter(db, authConfig));
  // «حسابٌ واحد»: linked Apple/Google sign-in (server/identity-links.ts). Off until IDENTITY_* is set.
  app.use('/api/v1/auth/identity', createIdentityRouter(db, authConfig, {
    production: isProduction,
    limiter: (scope, limit, options) => expressRateLimit({ ...limitOptions(limit, 60_000, scope), skipSuccessfulRequests: options?.failuresOnly === true })
  }).router);
  app.get(IDENTITY_APP_DONE_PATH, expressRateLimit(limitOptions(120, 60_000, 'identity-app-done')), identityAppDoneHandler());
  app.use('/api/v1/catalog', createCatalogRouter(db, authConfig));
  app.use('/api/v1/notifications', createNotificationRouter(db, authConfig));
  app.use('/api/v1/payments', createPaymentRouter(db, authConfig, paymentRegistry));
  app.use('/api/v1/paci', createPaciRouter(db, authConfig, paciRegistry));
  app.use('/api/v1/domain', createDomainRouter(db, authConfig));
  app.use('/api/v1/workspace', createWorkspaceRouter(db, authConfig));
  app.use('/api/v1/ecosystem', createEcosystemRouter(db, authConfig));
  app.use('/api/v1/showcase', createShowcaseRouter(db, authConfig));
  app.use('/api/v1/team', createTeamRouter(db, authConfig));
  app.use('/api/v1/audience', createAudienceRouter(db, authConfig));
  app.use('/api/v1/advanced', createAdvancedRouter(db, authConfig));
  app.use('/api/v1/orders', createOrdersRouter(db, authConfig, paymentRegistry));
  app.use('/api/v1/admin', createAdminMetricsRouter(db, authConfig));
  // قائمة الحسابات الإدارية قراءة فقط ومحصورة بالسوبر أدمن؛ حدّ إضافي يمنع كشطها.
  app.get('/api/v1/moderation/users', expressRateLimit(limitOptions(60, 5 * 60_000, 'moderation-users')));
  app.use('/api/v1/moderation', createModerationRouter(db, authConfig));
  // App Store 1.2 / 5.1.1(v): الإبلاغ عن تقييم، وطلب حذف الحساب (حدّ أضيق لطلب الحذف لأنه يعيد التحقق بكلمة المرور).
  app.post('/api/v1/safety/account/deletion-request', expressRateLimit(limitOptions(5, 15 * 60_000, 'account-deletion')));
  app.use('/api/v1/safety', expressRateLimit(limitOptions(60, 15 * 60_000, 'safety')), createSafetyRouter(db, authConfig));
  // تقييمات الإطلاق عامة القراءة (كتالوج عام)، فلا تمرّ بحارس المصادقة.
  app.use('/api/v1/public', createPublicReviewsRouter(db));
  app.use('/api/v1/public', createCommercePublicRouter(db, paymentRegistry));
  app.use('/api/v1/commerce', createCommerceRouter(db, authConfig));

  // Live Activity (Lock Screen / Dynamic Island): it only reads launches, orders and stock and talks to Apple. No payment,
  // cart or checkout code calls it or waits on it. Cloud Run gives CPU only during requests, so Cloud Tasks (signed with the
  // one trigger account) wakes it when something is due; scripts/setup-live-activity-events.sh creates the queue.
  const liveSender = createApnsSender();
  const liveAndroidSender = createMajalLiveFcmSender();
  const bookLiveWake = createWakeBooker(() => {
    const queue = process.env.LIVE_TASKS_QUEUE || '', url = process.env.LIVE_WAKE_URL || '', serviceAccount = process.env.LIVE_TRIGGER_SA || '';
    return queue && url && serviceAccount ? { queue, url, serviceAccount } : null;
  });
  // Home Screen widgets: a read-only key per device and an «ask again» push; no data travels in the push.
  const widgets = createWidgets({ db: realDb, sender: liveSender, fcm: createMajalWidgetFcmSender() });
  app.use('/api/v1/widget', createWidgetRouter(realDb, authConfig, widgets, (name, limit, options = {}) => expressRateLimit({
    ...limitOptions(limit, 10 * 60_000, name),
    ...(options.key ? { keyGenerator: options.key } : {}),
    ...(options.skip ? { skip: options.skip } : {}),
    ...(options.only401 ? { skipSuccessfulRequests: true, requestWasSuccessful: (_req, res) => res.statusCode !== 401 } : {}),
  })));
  widgetsWritten = () => void widgets.changed();
  const runLiveDispatch = spacedRunner(async () => {
    try {
      const result = await dispatchLiveActivities({ db: realDb, sender: liveSender, androidSender: liveAndroidSender });
      if (result.nextWakeAt !== null) await bookLiveWake(result.nextWakeAt);
    } catch (error) {
      // A failed run must not end the chain: book a fallback wake-up, then let the failure be seen (Cloud Tasks retries a 503 too).
      await bookLiveWake(Date.now() + 3 * 60_000).catch(() => false);
      throw error;
    }
  }, 5_000);
  const liveVerifier = createGoogleIdTokenVerifier();
  const liveWakeLimiter = expressRateLimit({ ...limitOptions(30, 10 * 60_000, 'live-wake-refused'), skip: () => false });
  app.use('/api/v1/live-activity', createLiveActivityRouter(db, authConfig, {
    limits: {
      register: expressRateLimit(limitOptions(60, 10 * 60_000, 'live-register')),
      unregister: expressRateLimit(limitOptions(120, 10 * 60_000, 'live-unregister')),
      state: expressRateLimit(limitOptions(120, 10 * 60_000, 'live-state'))
    },
    wakeAuth: liveWakeAuth({
      serviceAccount: () => process.env.LIVE_TRIGGER_SA || '',
      audienceHosts: () => process.env.LIVE_EVENTS_HOSTS || '',
      verify: liveVerifier,
      // Only refused calls spend the limit: a verified wake-up never meets it, so strangers cannot lock the real one out.
      refused: (req, res, status) => liveWakeLimiter(req, res, () => res.status(status).end())
    }),
    wake: runLiveDispatch,
    scheduleWake: bookLiveWake
  }));

  const authenticated = requireAuth(db, authConfig);
  const csrfProtected = requireCsrf(authConfig);
  const requireAiAccess = (_req: Request, res: Response, next: NextFunction) => {
    if (!aiEnabled) return jsonError(res, 503, 'المساعد الذكي غير مفعّل في هذه البيئة.', 'AI_NOT_ENABLED');
    if (!process.env.GEMINI_API_KEY) return jsonError(res, 503, 'مفتاح خدمة الذكاء الاصطناعي غير مهيأ.', 'AI_KEY_MISSING');
    next();
  };

  app.post('/api/ai/polish-description', expressRateLimit(limitOptions(10, 60_000, 'ai-polish')), authenticated, csrfProtected, requireAiAccess, async (req, res) => {
    const description = textValue(req.body?.description, 10, 1_500), category = textValue(req.body?.category, 2, 80), story = textValue(req.body?.story, 2, 800);
    if (!description || !category || !story) return jsonError(res, 400, 'بيانات الوصف أو الفئة أو القصة غير صالحة.');
    try { res.json({ polishedText: await generateProductCopyPolish(description, category, story) }); }
    catch { jsonError(res, 502, 'تعذّر الوصول إلى خدمة الذكاء الاصطناعي.'); }
  });

  app.post('/api/ai/match-explainer', expressRateLimit(limitOptions(10, 60_000, 'ai-match')), authenticated, csrfProtected, requireAiAccess, async (req, res) => {
    const productName = textValue(req.body?.productName, 2, 120), category = textValue(req.body?.category, 2, 80), hostName = textValue(req.body?.hostName, 2, 120);
    const equipment = Array.isArray(req.body?.equipment) ? req.body.equipment.map((item: unknown) => textValue(item, 1, 80)).filter(Boolean).slice(0, 30) as string[] : [];
    const marginScore = Number(req.body?.marginScore);
    if (!productName || !category || !hostName || !Number.isFinite(marginScore) || marginScore < 0 || marginScore > 100) return jsonError(res, 400, 'بيانات المطابقة غير صالحة.');
    try { res.json({ explanation: await explainHostMatch(productName, category, hostName, equipment, marginScore) }); }
    catch { jsonError(res, 502, 'تعذّر الوصول إلى خدمة الذكاء الاصطناعي.'); }
  });

  // MAJAL Intelligence Layer — enrichment only, on top of deterministic + permission-filtered context.
  const stringList = (value: unknown, maxItems: number, maxLen: number) =>
    Array.isArray(value) ? value.map(item => textValue(item, 1, maxLen)).filter(Boolean).slice(0, maxItems) as string[] : [];
  const auditSink = (req: Request) => (event: AiAuditEvent) => {
    const auth = (req as AuthenticatedRequest).auth;
    structuredLog('INFO', 'ai_action', { ...event, actorRole: auth?.user.role ?? 'UNKNOWN' });
    defaultAiDeps.audit(event);
  };
  const tenantOf = (req: Request) => {
    const user = (req as AuthenticatedRequest).auth!.user;
    return { tenantId: user.hostBusinessId || user.creatorId || user.id, actorUserId: user.id };
  };
  const aiGuard = [authenticated, csrfProtected, requireAiAccess] as const;

  app.post('/api/ai/semantic-match', expressRateLimit(limitOptions(10, 60_000, 'ai-semantic')), ...aiGuard, async (req, res) => {
    const productName = textValue(req.body?.productName, 2, 120), category = textValue(req.body?.category, 2, 80), hostName = textValue(req.body?.hostName, 2, 120);
    const deterministicReasons = stringList(req.body?.deterministicReasons, 8, 400);
    const evidenceText = textValue(req.body?.evidenceText, 2, 2_000) || '';
    if (!productName || !category || !hostName || !deterministicReasons.length) return jsonError(res, 400, 'سياق المطابقة غير صالح.');
    try {
      const { tenantId, actorUserId } = tenantOf(req);
      res.json(await enrichSemanticMatch({ tenantId, actorUserId, productName, category, hostName, deterministicReasons, evidenceText }, { ...defaultAiDeps, audit: auditSink(req) }));
    } catch { jsonError(res, 502, 'تعذّر الوصول إلى خدمة الذكاء الاصطناعي.'); }
  });

  app.post('/api/ai/opportunity-radar', expressRateLimit(limitOptions(10, 60_000, 'ai-radar')), ...aiGuard, async (req, res) => {
    const query = textValue(req.body?.query, 4, 300);
    if (!query) return jsonError(res, 400, 'استعلام السوق غير صالح.');
    try {
      const { tenantId, actorUserId } = tenantOf(req);
      res.json(await groundOpportunityRadar({ tenantId, actorUserId, query }, { ...defaultAiDeps, audit: auditSink(req) }));
    } catch { jsonError(res, 502, 'تعذّر جلب إشارات السوق.'); }
  });

  app.post('/api/ai/deal-room', expressRateLimit(limitOptions(10, 60_000, 'ai-deal')), ...aiGuard, async (req, res) => {
    const stage = textValue(req.body?.stage, 2, 60), contractStatus = textValue(req.body?.contractStatus, 2, 60);
    const optionSummaries = stringList(req.body?.optionSummaries, 5, 300);
    const gatePassed = req.body?.gatePassed === true;
    if (!stage || !contractStatus) return jsonError(res, 400, 'سياق الصفقة غير صالح.');
    try {
      const { tenantId, actorUserId } = tenantOf(req);
      res.json(await dealRoomCopilot({ tenantId, actorUserId, stage, contractStatus, optionSummaries, gatePassed }, { ...defaultAiDeps, audit: auditSink(req) }));
    } catch { jsonError(res, 502, 'تعذّر تلخيص الصفقة.'); }
  });

  app.post('/api/ai/launch-readout', expressRateLimit(limitOptions(10, 60_000, 'ai-launch')), ...aiGuard, async (req, res) => {
    const query = textValue(req.body?.query, 4, 300);
    if (!query) return jsonError(res, 400, 'استعلام الإطلاق غير صالح.');
    try {
      const { tenantId, actorUserId } = tenantOf(req);
      res.json(await launchMarketReadout({ tenantId, actorUserId, query }, { ...defaultAiDeps, audit: auditSink(req) }));
    } catch { jsonError(res, 502, 'تعذّر جلب قراءة السوق.'); }
  });

  app.get('/api/v1/compliance/jurisdiction-config', (_req, res) => res.json({
    country: 'KW', currency: 'KWD', currencySymbol: 'د.ك', legalConfigurationStatus: 'COUNSEL_SIGNOFF_REQUIRED',
    requiredDocs: [
      { type: 'COMMERCIAL_LICENSE', name: 'الرخصة التجارية' },
      { type: 'HEALTH_PERMIT', name: 'ترخيص تداول الأغذية' },
      { type: 'FIRE_SAFETY', name: 'شهادة الإطفاء والسلامة' }
    ],
    legalBasisReferences: ['Kuwait Law No. 20 of 2014 (Electronic Transactions)', 'PACI Kuwait Mobile ID / Digital Signature service-provider requirements'],
    note: 'الإعداد التقني لا يمثل اعتمادًا قانونيًا؛ يلزم اعتماد مستشار كويتي والجهات/المزودين المختصين قبل الأثر الملزم.'
  }));

  if (simulatorsEnabled) {
    app.post('/api/v1/pos/connect', (req, res) => {
      const hostBusinessId = textValue(req.body?.hostBusinessId, 3, 100), provider = textValue(req.body?.provider, 3, 30);
      if (!hostBusinessId || !provider || !['FOODICS', 'DELIVERECT', 'URBAN_PIPER', 'SYRVE'].includes(provider)) return jsonError(res, 400, 'بيانات ربط POS غير صالحة.');
      res.json({ success: true, simulated: true, connectionId: `sim_pos_${Date.now()}`, provider, hostBusinessId, status: 'SIMULATED_CONNECTED', legalEffect: 'NONE' });
    });
    app.post('/api/v1/pos/webhook/:hostBusinessId', (_req, res) => res.json({ received: true, simulated: true, processed: false, royaltyAccrued: false, legalEffect: 'NONE' }));
  } else {
    app.all('/api/v1/pos/{*rest}', (_req, res) => jsonError(res, 503, 'تكامل POS غير مربوط، والمحاكي مقفول في هذه البيئة.', 'POS_NOT_CONFIGURED'));
  }

  // The deck lives in public/presentation and ships inside dist (served by Vite in dev).

  // Unknown API paths answer JSON 404 in every mode instead of falling through to the SPA shell.
  app.all('/api/{*rest}', (_req, res) => jsonError(res, 404, 'المسار غير موجود.', 'NOT_FOUND'));

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({ server: { middlewareMode: true, hmr: disableHmr ? false : undefined, watch: disableHmr ? null : undefined }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist'), indexPath = path.join(distPath, 'index.html');
    if (!fs.existsSync(indexPath)) throw new Error('Production client bundle is missing. Run npm run build first.');
    inlineStyleHashes = inlineStyleHashSources(fs.readFileSync(indexPath, 'utf8')) + glisseStyleHashSource();
    // Gzip/brotli for the built client and the HTML shell only. Every API, webhook and health
    // route is registered above, so none of them reaches this middleware; its filter also
    // refuses /api, /internal, webhook paths and text/event-stream (server/static-compression.ts).
    app.use(staticCompression());
    // صفحة «نُحدّث البرنامج» تحمل سكربتها مضمَّناً (يقدّمها عامل الخدمة والخادم لا يجيب)،
    // فلها وحدها سياسة تسمح ببصمة ذلك السكربت لا غير (server/updating-page.ts).
    const updatingPath = path.join(distPath, 'updating.html');
    const updatingCsp = fs.existsSync(updatingPath) ? updatingPageCsp(fs.readFileSync(updatingPath, 'utf8')) : null;
    app.use(express.static(distPath, {
      index: false,
      maxAge: '1h',
      immutable: false,
      setHeaders(res, filePath) {
        // الغلاف وعامل الخدمة وبصمة البناء لا تُخزَّن: نسخة قديمة منها تُجمّد التبويب
        // على إصدار سابق ولا يرى المتصفح تحديثاً أصلاً.
        if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('build-id.json') || filePath.endsWith('asset-history.json')) {
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          if (updatingCsp && filePath === updatingPath) res.setHeader('Content-Security-Policy', updatingCsp);
        } else if (/[-.][A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }));
    // og:image / canonical must be absolute for link previews (WhatsApp, X, LinkedIn). The build has no APP_URL
    // (Cloud Run injects it at runtime), so the placeholder is filled once here from configuration, never from
    // request data; with no valid APP_URL it collapses to a root-relative path.
    const configuredOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const publicOrigin = /^https?:\/\/[\w.:-]+$/.test(configuredOrigin) ? configuredOrigin : '';
    const indexHtml = fs.readFileSync(indexPath, 'utf8').replaceAll('__PUBLIC_ORIGIN__', publicOrigin);
    app.get('/{*rest}', expressRateLimit(limitOptions(600, 60_000, 'spa-shell')), (req, res) => {
      if (path.extname(req.path)) return jsonError(res, 404, 'الملف غير موجود.');
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.type('html').send(indexHtml);
    });
  }

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const status = typeof err === 'object' && err !== null ? Number((err as { status?: unknown; statusCode?: unknown }).status ?? (err as { statusCode?: unknown }).statusCode) : NaN;
    const code = Number.isInteger(status) && status >= 400 && status < 600 ? status : 500;
    const context = { requestId: (req as Request & { requestId?: string }).requestId, method: req.method, path: req.path, status: code };
    // Server faults go to Error Reporting with their stack; client mistakes stay a warning.
    if (code >= 500) reportError('request_failed', err, context);
    else structuredLog('WARNING', 'request_rejected', { ...context, errorType: err instanceof Error ? err.name : 'UnknownError' });
    if (!res.headersSent) jsonError(res, code, code >= 500 ? 'حدث خطأ غير متوقع.' : 'الطلب غير صالح.');
  });

  const stopDeliveryWorker = startNotificationDeliveryWorker(db);
  const stopCleanup = startAdaptiveLoop(() => retryWhenUnreachable(() => purgeExpiredSessions(db)), { activeMs: 30 * 60_000 });
  // Pending-payment holds release their reserved stock once the payment window elapses.
  const stopHolds = startAdaptiveLoop(() => retryWhenUnreachable(() => expireStaleHolds(db)).catch(error => reportSweeperError('hold_sweeper_failed', error, {})), { activeMs: 60_000 });
  // Scheduled launches: remind the waitlist an hour ahead and announce the opening.
  const stopLaunches = startAdaptiveLoop(
    () => retryWhenUnreachable(() => sweepLaunchSchedule(db)).then(swept => { if (swept.reminded || swept.opened) widgetsWritten(); }).catch(error => reportSweeperError('launch_schedule_sweeper_failed', error, {})),
    { activeMs: 60_000, wakeInMs: () => msUntilNextLaunchEvent(db) }
  );
  // A safety net for when no wake-up is booked (queue not set up): runs while the instance is serving people, never alone.
  const stopLive = startAdaptiveLoop(() => runLiveDispatch().catch(error => reportSweeperError('live_activity_sweeper_failed', error, {})), { activeMs: 60_000 });
  return {
    db,
    shutdown: async () => {
      stopLive(); stopDeliveryWorker(); stopCleanup(); stopHolds(); stopLaunches(); clearInterval(stopDemoSweep); await demoRegistry.closeAll(); await closeRateLimitStore(); await realDb.close();
    }
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  // SECURITY: `req.ip` feeds rate limiting, login lockout and auth audit logs. Behind Cloud Run
  // the client address only survives when Express is told how many proxy hops to trust — the
  // previous default of 0 made every request look like it came from the proxy, turning the
  // per-client limiter into a single global bucket.
  const trustedProxyHops = resolveTrustProxyHops(process.env.TRUST_PROXY_HOPS, isProduction);
  app.set('trust proxy', trustedProxyHops);
  app.use(directHostGuard());
  app.use(activityTracker);
  structuredLog('INFO', 'trust_proxy_configured', { hops: trustedProxyHops });
  app.use(requestTelemetry());
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      // fonts.googleapis.com serves only the @font-face stylesheet and fonts.gstatic.com
      // only the font binaries; neither can execute script under this policy.
      res.setHeader('Content-Security-Policy', MAIN_CSP.replace('__STYLE_HASHES__', inlineStyleHashes));
    }
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/live', (_req, res) => res.json({ status: 'live', boot: boot.phase, startedAt: boot.startedAt }));
  app.get('/api/ready', (_req, res) => res.status(boot.phase === 'READY' ? 200 : 503).json({ ready: boot.phase === 'READY', phase: boot.phase, failureCode: boot.failureCode ?? null }));

  // The port opens before the routes exist (Cloud Run needs the listener early), so a
  // request that lands during initialisation used to fall through to Express's default
  // 404 — every cold start showed visitors "not found". Hold such requests until boot
  // settles, then serve them normally; a failed or overlong boot answers 503 instead.
  let settleBoot: () => void = () => undefined;
  const bootSettled = new Promise<void>(resolve => { settleBoot = resolve; });
  const BOOT_WAIT_MS = 20_000;
  app.use(async (_req: Request, res: Response, next: NextFunction) => {
    if (boot.phase === 'BOOTING') {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([bootSettled, new Promise<void>(resolve => { timer = setTimeout(resolve, BOOT_WAIT_MS); })]);
      clearTimeout(timer);
    }
    if (boot.phase === 'READY') return next();
    res.setHeader('Retry-After', '5');
    return jsonError(res, 503, 'الخدمة قيد التشغيل أو غير جاهزة. أعد المحاولة بعد لحظات.', boot.phase === 'FAILED' ? boot.failureCode : 'STARTING');
  });

  let resources: { db: MajalDatabase; shutdown: () => Promise<void> } | undefined;
  const server = app.listen(port, bindHost, () => {
    structuredLog('INFO', 'server_listening', { mode: isProduction ? 'production' : 'development', host: bindHost, port });
  });

  try {
    resources = await initializeApplication(app);
    boot.phase = 'READY'; boot.readyAt = new Date().toISOString();
    structuredLog('INFO', 'server_ready', { readyAt: boot.readyAt, port });
    settleBoot();
  } catch (error) {
    boot.phase = 'FAILED'; boot.failureCode = safeStartupCode(error);
    structuredLog('CRITICAL', 'startup_failed_after_bind', { failureCode: boot.failureCode });
    // Fail closed while keeping the port open so startup diagnostics are truthful: the boot
    // gate above now answers every request (except /api/live and /api/ready) with 503.
    settleBoot();
    // In production a broken revision must not keep receiving traffic behind a TCP probe:
    // exit so the platform marks the instance unhealthy and keeps the previous revision.
    if (isProduction && process.env.KEEP_ALIVE_ON_BOOT_FAILURE !== 'true') setTimeout(() => process.exit(1), 2_000).unref();
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return; shuttingDown = true;
    structuredLog('INFO', 'shutdown_started', { signal });
    const hardStop = setTimeout(() => process.exit(1), 25_000); hardStop.unref();
    server.close(async () => {
      try { await resources?.shutdown(); } finally { clearTimeout(hardStop); process.exit(0); }
    });
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

void startServer();
