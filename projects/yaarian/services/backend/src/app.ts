import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo, Socket } from "node:net";

import Fastify, { LogController, type FastifyInstance, type RawServerDefault, type FastifyReply, type FastifyRequest } from "fastify";
import { Redis } from "ioredis";
import { Pool, type PoolClient } from "pg";

import { registerAdmission } from "./admission.js";
import { registerAccountStatus } from "./auth/account-status.js";
import { secondLook } from "./auth/barred.js";
import { registerAccountDeletion } from "./auth/delete-account.js";
import { markIngress } from "./auth/deadline.js";
import { registerAuth } from "./auth/routes.js";
import { startMustEnd } from "./calls/must-end.js";
import { expireRingingCalls, reconcileAcceptedCalls, registerCalls } from "./calls/routes.js";
import { registerChat } from "./chat.js";
import { markVersionDependent, refuseOldApps } from "./client-version.js";
import { FILES_POOL_SIZE, readConfig, type Config } from "./config.js";
import { registerConsent, warmEligibleFriendships } from "./consent/routes.js";
import { enforceEraBarrier } from "./consent/era.js";
import { findNoticePairs, NOTICE_SWEEP_INTERVAL_MS, NoticeQueue, runNoticeJob } from "./consent/notice.js";
import { orderedDelivery, registerConsentV3 } from "./consent/v3.js";
import { CLIENT_EXPIRY_MARGIN_MS, DEFAULT_STATEMENT_TIMEOUT_MS, isConnectionLost, migrate, POOL_CHECKOUT_TIMEOUT_MS, type AppPools } from "./db.js";
import { change, Delivery, registerEvents, type Push } from "./delivery.js";
import { ENDED_CHANNEL, endedListener } from "./staff/tell.js";
import { registerFileGive } from "./files/give.js";
import { KINDS, type ServedKind } from "./files/kinds.js";
import { createReceiver, type Receiver } from "./files/receive.js";
import type { UploadTimes } from "./files/receive-parts.js";
import { expireRequests, registerFriends } from "./friends.js";
import { HttpError, noConnectionWord } from "./http.js";
import { RateLimiter } from "./limits.js";
import { createLogging } from "./logging.js";
import { registerProfiles } from "./profiles.js";
import { createReadiness, createReadyPool, writable } from "./ready.js";
import { closeUnknownAttendance } from "./rooms/attendance.js";
import { joinChecker } from "./rooms/join-check.js";
import { liveKitMedia, retryRoomCleanup } from "./rooms/media.js";
import { createOccupancy, startOccupancy } from "./rooms/occupancy.js";
import { registerRooms } from "./rooms/routes.js";
import { startSweep } from "./rooms/sweep.js";
import { startSmallClean } from "./auth/small-clean.js";
import { createEraseLoop } from "./safety/erase/loop.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import { deleteExpiredReports, registerSafety } from "./safety/routes.js";
import { registerUnfriend } from "./safety/unfriend.js";
import type { Services } from "./services.js";
import { sweepTalkRequests } from "./talk/end.js";
import { deleteOldTalkRequests } from "./talk/retention.js";
import { registerTalkReads } from "./talk/reads.js";
import { registerTalk } from "./talk/routes.js";

declare module "fastify" {
  interface FastifyInstance {
    // Address of the internal LiveKit webhook listener, once bound (join-check design 1); undefined while it is off.
    webhookAddress(): AddressInfo | undefined;
  }
}

interface Options {
  config?: Config;
  pool?: Pool;
  pools?: AppPools;
  redisPrefix?: string;
  push?: Push;
  media?: Services["media"];
  log?: (line: string) => void;
  maintenance?: boolean;
  /** Test-only override for UPGRADE_LIMIT_MS (F-T-051-452). Production uses UPGRADE_LIMIT_MS (30_000). */
  upgradeLimitMs?: number;
  /** Test-only: the kinds of file (the server's own list is empty), the routes that take them in and shortened times
   * (T-056). */
  fileKinds?: readonly ServedKind[];
  fileRoutes?: (receive: Receiver) => void;
  fileTimes?: Partial<UploadTimes>;
}

const WEBHOOK_HOST = "127.0.0.1";
// The ring sweep runs beside the maintenance pass, not in it (F-T-041-401), on the maintenance pool (3 by default). Who draws
// on it: the pass 1, this sweep 1, the notice jobs 2, the loop that ends what may not go on 1, the loop for abandoned calls 1
// when its switch is on, the small cleaning 1, the erase loop 1, join checks, the room sweep, and the webhook's own writes,
// above all the leaves. So more can be wanted than there are: the first five of these alone can want 6 (F-T-041-1744). Whoever gets no connection within 2.5 s
// (POOL_CHECKOUT_TIMEOUT_MS) fails and logs it; a join check that gets none in JOIN_CHECK_LOCK_WAIT_MS (5 s) removes the
// person who joined, which the measurement of D-422 should count. The ring sweep comes again a second later. The loop that ends what may not
// go on logs call_must_end_failed and comes again 3 s later, so that an end can take longer than the README says. Design
// test 13 measured three as enough beside the two loops; the pool is measured once more before calls are switched on (D-422).
const RING_SWEEP_INTERVAL_MS = 1_000;

function safeStatusCode(error: unknown): number {
  try {
    if (typeof error !== "object" || error === null) return 500;
    if (noConnectionWord(error) !== undefined) return 503;
    const value: unknown = (error as { statusCode?: unknown }).statusCode;
    return typeof value === "number" && Number.isInteger(value) && value >= 400 && value < 500 ? value : 500;
  } catch {
    return 500;
  }
}

// Matches REQUEST_TIMEOUT_MS (30 s): aggregate cutoff for signing in the events socket (app.ts subscribes to two
// LISTEN channels after authentication, so worst-case individual delays stacked together can hit 30 s and the client
// retries), while a stop still finishes within the 60 s that the README names (F-T-051-311, 414, 461). A socket that is
// open has no such limit, however silent.
export const UPGRADE_LIMIT_MS = 30_000;
// Time for the whole request, including headers and the body capped at PUBLIC_BODY_LIMIT_BYTES.
export const REQUEST_TIMEOUT_MS = 30_000;
const PUBLIC_BODY_LIMIT_BYTES = 16 * 1024;
// How often Node looks for a request over its time; its own 30 s would double the limit.
const TIMEOUT_CHECK_MS = 1_000;

// Node takes an upgraded connection out of its own time limits, and @fastify/websocket closes it only if its hook has run.
// Jobs (F-T-051-71, 111, 121, 131 to 135): (1) an upgrade that gets an HTTP answer is closed once the answer is out; (2) one
// that gets none, or whose answer stops moving, is closed after UPGRADE_LIMIT_MS (`ws` takes that limit off a real
// WebSocket); (3) one sent while an earlier answer is still owed, a 417 too, is closed at once; (4) when the server closes,
// later upgrades are ordinary requests, an idle connection goes about a second after its last answer, and what is still
// open after the request limit is cut, because Node stops checking that limit at a close.
function limitConnections(app: FastifyInstance, upgradeLimitMs: number): void {
  // The newest answer of each connection, while it is not out.
  const latest = new WeakMap<Socket, ServerResponse>();
  // Track upgraded sockets so a stop can destroy unread upgrade responses past requestTimeout (F-T-051-451).
  const upgraded = new Set<Socket>();
  const owe = (request: IncomingMessage, response: ServerResponse) => {
    const { socket } = request;
    latest.set(socket, response);
    response.once("close", () => { if (latest.get(socket) === response) latest.delete(socket); });
  };
  app.server.on("request", owe);
  // Node answers an unknown `Expect` by itself and tells no `request` listener.
  app.server.on("checkExpectation", (request: IncomingMessage, response: ServerResponse) => {
    owe(request, response);
    response.writeHead(417, { "content-length": 0 }).end();
  });
  // Registered before the plugin's own `upgrade` listener.
  app.server.on("upgrade", (_request: IncomingMessage, socket: Socket) => {
    upgraded.add(socket);
    socket.once("close", () => upgraded.delete(socket));
    // `injectWS` has no real connection.
    socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());
    if (latest.get(socket)?.writableFinished === false) socket.destroy();
    // Until the upgrade is answered, a phone that ends has left: it gives up its sign-in (F-T-056-690).
    const written = socket.bytesWritten;
    socket.once("end", () => { if (socket.bytesWritten === written) socket.destroy(); });
  });
  // The first `preClose` hook, ahead of the plugin's, which would leave ours as the only `upgrade` listener.
  app.addHook("preClose", async () => {
    app.server.removeAllListeners("upgrade");
    app.server.keepAliveTimeout = 1;
    const cut = setTimeout(() => {
      app.server.closeAllConnections();
      for (const socket of upgraded) socket.destroy();
    }, app.server.requestTimeout);
    app.server.once("close", () => clearTimeout(cut));
  });
  const routing = app.routing;
  app.routing = function (this: FastifyInstance, request: IncomingMessage, response: ServerResponse) {
    if (request.headers.upgrade !== undefined) response.once("finish", () => request.socket?.destroy());
    return routing.call(this, request, response);
  } as typeof app.routing;
}

export function createAppPool(connectionString: string, max?: number, applicationName?: string): Pool {
  const pool = new Pool({
    connectionString,
    max,
    application_name: applicationName,
    connectionTimeoutMillis: POOL_CHECKOUT_TIMEOUT_MS,
    statement_timeout: DEFAULT_STATEMENT_TIMEOUT_MS,
    query_timeout: DEFAULT_STATEMENT_TIMEOUT_MS + CLIENT_EXPIRY_MARGIN_MS,
    idle_in_transaction_session_timeout: 30_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5_000,
    // T-048 S6, D-400: every query here is short, and PostgreSQL compiled the discovery list for longer than it ran,
    // because it prices the sign-in condition far too high. pg takes a URL's own `options` instead of this one.
    options: "-c jit=off",
  });
  // A connection that breaks emits on the client, or on the pool when idle, and without a listener the process ends with a
  // raw error, a command's too (F-T-053-256). The query that was running still fails. buildApp adds the logging.
  pool.on("connect", (client) => client.on("error", () => undefined));
  pool.on("error", () => undefined);
  return pool;
}

function createAppPools(config: Config): AppPools {
  const { DATABASE_URL: url } = config;
  return {
    foreground: createAppPool(url, config.DB_FOREGROUND_POOL_SIZE, "yaarian_foreground"),
    maintenance: createAppPool(url, config.DB_MAINTENANCE_POOL_SIZE, "yaarian_maintenance"),
    delivery: createAppPool(url, config.DB_DELIVERY_POOL_SIZE, "yaarian_delivery"),
    preAuth: createAppPool(url, config.DB_PRE_AUTH_POOL_SIZE, "yaarian_pre_auth"),
    // readConfig never returns `on` until the file store is built (T-056); until then only a test comes here.
    ...(config.FILES === "on" ? { files: createAppPool(url, FILES_POOL_SIZE, "yaarian_files") } : {}),
  };
}

export function buildApp(options: Options = {}) {
  const config = options.config ?? readConfig();
  const shared = options.pool;
  const pools = options.pools ?? (shared
    ? { foreground: shared, maintenance: shared, delivery: shared, preAuth: shared }
    : createAppPools(config));
  const { foreground: pool, maintenance: maintenancePool } = pools;
  const distinctPools = [...new Set(Object.values(pools))];
  const redis = new Redis(config.REDIS_URL, {
    lazyConnect: true, connectTimeout: 1500, commandTimeout: 1500, maxRetriesPerRequest: 1,
    retryStrategy: () => 1000,
  });
  const logging = createLogging(options.log ?? (() => undefined));
  const errorCodes = new WeakMap<FastifyRequest, string>();
  const app = Fastify<RawServerDefault>({
    loggerInstance: logging.logger,
    logController: new LogController({ disableRequestLogging: true }),
    exposeHeadRoutes: false,
    bodyLimit: PUBLIC_BODY_LIMIT_BYTES,
    requestTimeout: REQUEST_TIMEOUT_MS,
    // Node swaps the two limits if the one for headers (60 s by itself) is the longer, so it is set to the same.
    http: { headersTimeout: REQUEST_TIMEOUT_MS, connectionsCheckingInterval: TIMEOUT_CHECK_MS },
    frameworkErrors: (_error, req, response) => {
      const reply = response as FastifyReply;
      logging.request({ method: req.method, route: "unknown", status: 400, error: "bad_request" });
      void reply.code(400).send({ error: "bad_request" });
    },
  });
  const loggedDbClients = new WeakSet<object>();
  const guardedDbClients = new WeakSet<object>();
  const logLostClient = (client: unknown) => {
    if (client && typeof client === "object") {
      if (loggedDbClients.has(client)) return;
      loggedDbClients.add(client);
    }
    logging.logger.error("database");
  };
  const guardClient = (client: PoolClient) => {
    if (guardedDbClients.has(client)) return;
    guardedDbClients.add(client);
    client.on("error", () => logLostClient(client));
  };
  for (const partition of distinctPools) {
    partition.on("error", (_error: Error, client: PoolClient) => logLostClient(client));
    partition.on("connect", guardClient);
    partition.on("acquire", guardClient);
    partition.on("release", (error: Error | undefined, client: PoolClient) => {
      if (error instanceof Error && isConnectionLost(error)) logLostClient(client);
    });
  }
  redis.on("error", () => logging.logger.error("cache"));

  limitConnections(app, options.upgradeLimitMs ?? UPGRADE_LIMIT_MS);
  app.addHook("onRoute", (route) => { logging.routes.add(route.url); });
  app.addHook("onRequest", async (request) => { markIngress(request); });
  // Before every route's own work, so that a refused app reads nothing and uses no limit (T-051 H12a).
  if (config.MIN_CLIENT_VERSION !== undefined) app.addHook("onRequest", refuseOldApps(config.MIN_CLIENT_VERSION));
  app.addHook("onSend", markVersionDependent);
  app.addHook("onResponse", async (request, reply) => {
    const route = request.is404 ? "unknown" : request.routeOptions.url ?? "unknown";
    if (route === "/health" || route === "/healthz" || route === "/readyz") return;
    const error = errorCodes.get(request);
    logging.request({ method: request.method, route, status: reply.statusCode, duration: reply.elapsedTime,
      ...(error ? { error } : {}) });
  });
  app.setNotFoundHandler(async (request, reply) => {
    errorCodes.set(request, "not_found");
    return reply.code(404).send({ error: "not_found" });
  });
  app.setErrorHandler(async (thrown: unknown, request, reply) => {
    // T-053: no 401 leaves for a signed-in request before the session has been read once more.
    const error = await secondLook(pool, request, thrown);
    const statusCode = error instanceof HttpError ? error.status : safeStatusCode(error);
    const code = error instanceof HttpError ? error.code : statusCode < 500 ? "bad_request" : "internal";
    // `files_full` stands in the log once a minute, by its notice (T-056): the request's line does not say it again.
    if (code !== "files_full") errorCodes.set(request, (error instanceof HttpError ? error.logCode : noConnectionWord(error)) ?? code);
    return reply.code(statusCode).send({ error: code });
  });

  // The pair notice job queue (T-029 S2b): jobs run on the maintenance pool, at most two at once.
  const notice = new NoticeQueue({
    run: (friendshipId) => runNoticeJob({ ...services, pool: maintenancePool }, friendshipId),
    find: (after) => findNoticePairs(maintenancePool, after),
    onError: () => logging.warnNotice("notice_job_failed"),
    onDropped: () => logging.warnNotice("notice_dropped"),
  });
  app.decorate("notice", notice);
  const services: Services = {
    pool, config, delivery: new Delivery(options.push, logging.warnDeliveryDropped,
      (of) => logging.warnNotice(`${of}_event_failed`)),
    rate: new RateLimiter(redis, options.redisPrefix),
    notice,
    media: options.media ?? liveKitMedia(config),
    warnRoomCleanup: logging.warnRoomCleanup,
    warnBlockRoomClose: () => logging.warnNotice("block_room_close_failed"),
    warnUnfriendRoomClose: () => logging.warnNotice("unfriend_room_close_failed"),
    warnTalkSweep: () => logging.warnNotice("talk_sweep_failed"),
    warnJoinRefused: logging.warnJoinRefused,
    warnAttendanceUnwritten: logging.warnAttendanceUnwritten,
    warnUnpersistedRemoval: logging.warnUnpersistedRemoval,
    warnOccupancy: logging.warnOccupancy,
    // Shared by the loop and the join check's arrival hook (T-041 S4d). Without maintenance no loop runs, and nothing may
    // be remembered for one (F-T-041-1321).
    ...(config.CALL_OCCUPANCY_ENABLED && options.maintenance ? { occupancy: createOccupancy() } : {}),
  };
  const admit = registerAdmission(app, pools, config.DB_VIEWER_SLOTS);
  app.get("/health", async () => ({ ok: true }));
  app.get("/healthz", async () => ({ ok: true }));
  let migrated = false;
  const readyPool = createReadyPool(config.DATABASE_URL);
  const ready = createReadiness({
    migrated: () => migrated,
    postgres: () => writable(readyPool),
    redis: () => redis.ping(),
  }, logging.warnReady);
  app.get("/readyz", async (_request, reply) =>
    await ready() ? { ok: true } : reply.code(503).send({ error: "not_ready" }));
  let closing = false;
  let occupancyLoop: ReturnType<typeof startOccupancy> | undefined;
  let occupancyClosed: Promise<void> | undefined;
  // Stopping the loop is the first thing a close does: onClose waits for the open requests first, and this hook stays
  // above registerEvents, whose own preClose starts releasing the listening connection without waiting (waiting is in onClose).
  // From here no question and no end, and an onReady hook that Fastify gave up on does not start it. Awaited in onClose.
  app.addHook("preClose", async () => {
    closing = true;
    occupancyClosed = occupancyLoop?.close();
  });
  // The loop that ends what may not go on (T-041 S5c1). Stopping it is the first thing a close does, so this hook stays
  // above registerEvents, whose preClose starts releasing the listening connection without waiting (waiting is in onClose).
  let closeRequested = false;
  let mustEnd: ReturnType<typeof startMustEnd> | undefined;
  let mustEndClosed: Promise<void> | undefined;
  app.addHook("preClose", async () => {
    closeRequested = true;
    mustEndClosed = mustEnd?.close();
  });
  // What a staff command ended is read and told on the maintenance pool: it costs no request.
  const closeRevocations = registerEvents(app, pools, services.delivery, services.rate, admit, config.CONSENT_V3_ENABLED ? orderedDelivery(services) : undefined,
    { channel: ENDED_CHANNEL, heard: endedListener(pools.maintenance, services.delivery, () => mustEnd?.now()) });
  registerAuth(app, services);
  registerAccountStatus(app, services);
  registerAccountDeletion(app, services, pools.preAuth);
  registerProfiles(app, services);
  registerFriends(app, services);
  registerChat(app, services);
  registerConsent(app, services);
  if (config.CONSENT_V3_ENABLED) registerConsentV3(app, services);
  registerSafety(app, services);
  registerUnfriend(app, services);
  registerTalk(app, services);
  registerTalkReads(app, services);
  const fileKinds = options.fileKinds ?? KINDS;
  // Not there without the pool for files, which only `FILES=on` makes.
  if (pools.files) registerFileGive(app, services, { files: pools.files, admit, kinds: fileKinds });
  // Taking files in (T-056): only with the pool for files and a kind. The server's own list of kinds is empty.
  if (pools.files && fileKinds.length > 0) {
    options.fileRoutes?.(createReceiver(app, { kinds: fileKinds, pool: pools.files, preAuth: pools.preAuth,
      rate: services.rate, admit, maxTotalMb: config.FILES_MAX_TOTAL_MB, warn: logging.warnNotice,
      times: options.fileTimes }));
  }

  const maintenanceServices = { ...services, pool: maintenancePool };
  let webhook: FastifyInstance | undefined;
  app.decorate("webhookAddress", () => {
    const address = webhook?.server.address();
    return typeof address === "object" && address !== null ? address : undefined;
  });
  // Startup order (D-188, F-T-019-2381): one step runs the migrations and main's consent era barrier, exactly once, then
  // binds the webhook listener, and only then registers the call and token routes. A join must never be checked against
  // consents the barrier has not reset yet, so nothing accepts one before the barrier commits. A bind or barrier failure
  // rejects ready(), so the API never listens. onReady no longer migrates or runs the barrier.
  // F-T-019-2301: the startup keeps running after ready() timed out or close() began, so it checks `closing` after every
  // await and onClose waits for it to settle before it closes the listener.
  let startup: Promise<void> | undefined;
  const startWebhook = async (): Promise<void> => {
    const listener = buildWebhookApp({ pool: maintenancePool, config, ...(options.log ? { log: options.log } : {}),
      ...joinChecker(maintenanceServices) });
    try {
      await listener.listen({ host: WEBHOOK_HOST, port: config.LIVEKIT_WEBHOOK_PORT });
    } catch (error) {
      await listener.close();
      throw error;
    }
    if (closing) {
      await listener.close();
      return;
    }
    webhook = listener;
  };
  const start = async (): Promise<void> => {
    if (options.maintenance) {
      await migrate(maintenancePool);
      if (closing) return; // a closed app must not go on to the irreversible consent reset (F-T-019-2502)
      await enforceEraBarrier(maintenancePool, config.CONSENT_ERA);
      migrated = true;
    }
    if (closing || !config.LIVEKIT_WEBHOOK_ENABLED) return;
    await startWebhook();
  };
  app.register(async (scope) => {
    startup = start();
    await startup;
    if (closing) return;
    registerCalls(scope, services);
    registerRooms(scope, services);
  });
  const removals = joinChecker(maintenanceServices).createRemovalRetries(logging.warnUnpersistedRemoval);
  let timer: NodeJS.Timeout | undefined;
  let maintenance: Promise<void> | undefined;
  let sweep: ReturnType<typeof startSweep> | undefined;
  let noticeTimer: NodeJS.Timeout | undefined;
  let ringTimer: NodeJS.Timeout | undefined;
  let ringSweep: Promise<void> | undefined;
  let smallClean: ReturnType<typeof startSmallClean> | undefined;
  const eraseLoop = options.maintenance ? createEraseLoop({ pool: maintenancePool, mode: config.ERASING,
    consentEra: config.CONSENT_ERA, warn: logging.warnNotice }) : undefined;
  if (options.maintenance) {
    app.addHook("onReady", async () => {
      await redis.ping().catch(() => {
        throw Object.assign(new Error("redis_unreachable"), { startupCode: "redis_unreachable" });
      });
      // A plain close() during the ping reaches preClose only after this hook: the intervals may start, that close ends them.
      if (closing) return;
      timer = setInterval(() => {
        if (maintenance) return;
        maintenance = (async () => {
          await retryRoomCleanup(maintenanceServices);
          await removals.retryInbox();
          await reconcileAcceptedCalls(maintenanceServices);
          await change(maintenancePool, (db, deliver) => expireRequests(db, deliver, services.delivery));
          await warmEligibleFriendships(maintenanceServices);
          await deleteExpiredReports(maintenancePool);
        })().catch(() => logging.logger.error("maintenance"))
          // Last, and also after an earlier step that failed (F-T-041-905).
          .then(() => closeUnknownAttendance(maintenancePool)).catch(() => logging.logger.error("maintenance"))
          .then(() => deleteOldTalkRequests(maintenancePool, config.TALK_REQUEST_RETENTION_HOURS))
          .catch(() => logging.warnNotice("talk_delete_failed"))
          .finally(() => { maintenance = undefined; });
      }, 1000);
      timer.unref();
      ringTimer = setInterval(() => {
        if (ringSweep) return;
        // Practice requests after the rings, also when those failed: each has its own line in the log (D-430).
        ringSweep = expireRingingCalls(maintenanceServices)
          .catch(() => logging.warnNotice("ring_sweep_failed"))
          .then(() => sweepTalkRequests(maintenanceServices))
          .catch(() => logging.warnNotice("talk_sweep_failed")).finally(() => { ringSweep = undefined; });
      }, RING_SWEEP_INTERVAL_MS);
      ringTimer.unref();
      noticeTimer = setInterval(() => { notice.sweep().catch(() => logging.warnNotice("notice_sweep_failed")); }, NOTICE_SWEEP_INTERVAL_MS);
      noticeTimer.unref();
      if (config.LIVEKIT_SWEEP_ENABLED) {
        sweep = startSweep(maintenanceServices, { retain: removals.retain }, () => logging.logger.error("sweep"));
      }
      if (maintenanceServices.occupancy && !closing) {
        occupancyLoop = startOccupancy(maintenanceServices, maintenanceServices.occupancy);
      }
      // A late onReady hook can run after the close began (F-T-041-1082).
      if (!closeRequested) {
        mustEnd = startMustEnd(maintenanceServices, () => logging.warnNotice("call_must_end_failed"));
        smallClean = startSmallClean(maintenancePool, logging.warnNotice);
        eraseLoop?.start();
      }
    });
  }
  app.addHook("onClose", async () => {
    closing = true;
    await startup?.catch(() => undefined);
    clearInterval(timer);
    clearInterval(noticeTimer);
    clearInterval(ringTimer);
    await notice.close();
    await maintenance;
    await ringSweep;
    await sweep?.close();
    await occupancyClosed;
    await mustEndClosed;
    const closedJobs = await Promise.allSettled([smallClean?.close(), eraseLoop?.close()]);
    await webhook?.close();
    await removals.close();
    redis.disconnect();
    await closeRevocations();
    // The ready pool and the pools that the app made: each is closed, also when another one fails to.
    const made = options.pool || options.pools ? [] : distinctPools;
    const closedPools = await Promise.allSettled([readyPool, ...made].map((partition) => partition.end()));
    for (const job of [...closedJobs, ...closedPools]) {
      if (job.status === "rejected") throw job.reason;
    }
  });

  return app;
}

export async function startServer(app: FastifyInstance, port: number): Promise<number> {
  await app.listen({ host: "127.0.0.1", port });
  const address = app.server.address();
  return typeof address === "object" && address !== null ? address.port : port;
}
