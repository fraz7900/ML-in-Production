import Fastify, { LogController, type FastifyInstance, type RawServerDefault, type FastifyReply, type FastifyRequest } from "fastify";
import { Redis } from "ioredis";
import { Pool } from "pg";

import { markIngress } from "./auth/deadline.js";
import { registerAuth } from "./auth/routes.js";
import { expireRingingCalls, reconcileAcceptedCalls, registerCalls } from "./calls/routes.js";
import { registerChat } from "./chat.js";
import { readConfig, type Config } from "./config.js";
import { registerConsent, warmEligibleFriendships } from "./consent/routes.js";
import { enforceEraBarrier } from "./consent/era.js";
import { orderedDelivery, registerConsentV3 } from "./consent/v3.js";
import { CLIENT_EXPIRY_MARGIN_MS, DEFAULT_STATEMENT_TIMEOUT_MS, migrate } from "./db.js";
import { change, Delivery, registerEvents, type Push } from "./delivery.js";
import { expireRequests, registerFriends } from "./friends.js";
import { HttpError } from "./http.js";
import { RateLimiter } from "./limits.js";
import { createLogging } from "./logging.js";
import { registerProfiles } from "./profiles.js";
import { joinChecker } from "./rooms/join-check.js";
import { liveKitMedia, retryRoomCleanup } from "./rooms/media.js";
import { registerRooms } from "./rooms/routes.js";
import { startSweep } from "./rooms/sweep.js";
import { deleteExpiredReports, registerSafety } from "./safety/routes.js";
import type { Services } from "./services.js";

interface Options {
  config?: Config;
  pool?: Pool;
  redisPrefix?: string;
  push?: Push;
  media?: Services["media"];
  log?: (line: string) => void;
  maintenance?: boolean;
}

function safeStatusCode(error: unknown): number {
  try {
    if (typeof error !== "object" || error === null) return 500;
    const value: unknown = (error as { statusCode?: unknown }).statusCode;
    return typeof value === "number" && Number.isInteger(value) && value >= 400 && value < 500 ? value : 500;
  } catch {
    return 500;
  }
}

export function createAppPool(connectionString: string): Pool {
  return new Pool({
    connectionString,
    connectionTimeoutMillis: 2_500,
    statement_timeout: DEFAULT_STATEMENT_TIMEOUT_MS,
    query_timeout: DEFAULT_STATEMENT_TIMEOUT_MS + CLIENT_EXPIRY_MARGIN_MS,
    idle_in_transaction_session_timeout: 30_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5_000,
  });
}

export function buildApp(options: Options = {}) {
  const config = options.config ?? readConfig();
  const pool = options.pool ?? createAppPool(config.DATABASE_URL);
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
    frameworkErrors: (_error, req, response) => {
      const reply = response as FastifyReply;
      logging.request({ method: req.method, route: "unknown", status: 400, error: "bad_request" });
      void reply.code(400).send({ error: "bad_request" });
    },
  });
  pool.on("error", () => logging.logger.error("database"));
  redis.on("error", () => logging.logger.error("cache"));

  app.addHook("onRoute", (route) => { logging.routes.add(route.url); });
  app.addHook("onRequest", async (request) => { markIngress(request); });
  app.addHook("onResponse", async (request, reply) => {
    const route = request.is404 ? "unknown" : request.routeOptions.url ?? "unknown";
    if (route === "/health" || route === "/healthz") return;
    const error = errorCodes.get(request);
    logging.request({ method: request.method, route, status: reply.statusCode, duration: reply.elapsedTime,
      ...(error ? { error } : {}) });
  });
  app.setNotFoundHandler(async (request, reply) => {
    errorCodes.set(request, "not_found");
    return reply.code(404).send({ error: "not_found" });
  });
  app.setErrorHandler(async (error: unknown, request, reply) => {
    const statusCode = error instanceof HttpError ? error.status : safeStatusCode(error);
    const code = error instanceof HttpError ? error.code : statusCode < 500 ? "bad_request" : "internal";
    errorCodes.set(request, code);
    return reply.code(statusCode).send({ error: code });
  });

  const services = {
    pool, config, delivery: new Delivery(options.push, logging.warnDeliveryDropped), rate: new RateLimiter(redis, options.redisPrefix),
    media: options.media ?? liveKitMedia(config),
    warnRoomCleanup: logging.warnRoomCleanup,
    warnUnpersistedRemoval: logging.warnUnpersistedRemoval,
  };
  app.get("/health", async () => ({ ok: true }));
  app.get("/healthz", async () => ({ ok: true }));
  registerEvents(app, pool, services.delivery, services.rate, config.CONSENT_V3_ENABLED ? orderedDelivery(services) : undefined);
  registerAuth(app, pool, services.rate);
  registerProfiles(app, services);
  registerFriends(app, services);
  registerChat(app, services);
  registerConsent(app, services);
  if (config.CONSENT_V3_ENABLED) registerConsentV3(app, services);
  registerCalls(app, services);
  registerRooms(app, services);
  registerSafety(app, services);

  const removals = joinChecker(services).createRemovalRetries(logging.warnUnpersistedRemoval);
  let timer: NodeJS.Timeout | undefined;
  let maintenance: Promise<void> | undefined;
  let sweep: ReturnType<typeof startSweep> | undefined;
  if (options.maintenance) {
    app.addHook("onReady", async () => {
      await migrate(pool);
      await enforceEraBarrier(pool, config.CONSENT_ERA);
      await redis.ping();
      timer = setInterval(() => {
        if (maintenance) return;
        maintenance = (async () => {
          await retryRoomCleanup(services);
          await removals.retryInbox();
          await expireRingingCalls(services);
          await reconcileAcceptedCalls(services);
          await change(pool, (db, deliver) => expireRequests(db, deliver, services.delivery));
          await warmEligibleFriendships(services);
          await deleteExpiredReports(pool);
        })().catch(() => logging.logger.error("maintenance")).finally(() => { maintenance = undefined; });
      }, 1000);
      timer.unref();
      if (config.LIVEKIT_SWEEP_ENABLED) {
        sweep = startSweep(services, { retain: removals.retain }, () => logging.logger.error("sweep"));
      }
    });
  }
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await maintenance;
    await sweep?.close();
    await removals.close();
    redis.disconnect();
    if (!options.pool) await pool.end();
  });

  return app;
}

export async function startServer(app: FastifyInstance, port: number): Promise<number> {
  await app.listen({ host: "127.0.0.1", port });
  const address = app.server.address();
  return typeof address === "object" && address !== null ? address.port : port;
}
