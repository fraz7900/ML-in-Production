import Fastify, { type FastifyInstance } from "fastify";

const ALLOWED_MESSAGES = new Set(["request", "request_error", "server_started", "server_stopped"]);
const ALLOWED_CODES = new Set(["bad_request", "not_found", "internal_error"]);

// Every log line goes through this allowlist, so nothing user-derived (URL, query, IP, error
// name/message, stack) can reach the output, whichever Fastify or pino code path emitted it.
function allowlist(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const { method, route, statusCode, durationMs, code } = obj;
  if (typeof method === "string" && /^[A-Z]{3,7}$/.test(method)) out.method = method;
  if (typeof route === "string" && (route === "unknown" || /^\/[A-Za-z0-9_:/-]*$/.test(route))) {
    out.route = route;
  }
  if (typeof statusCode === "number") out.statusCode = statusCode;
  if (typeof durationMs === "number") out.durationMs = durationMs;
  if (typeof code === "string" && ALLOWED_CODES.has(code)) out.code = code;
  return out;
}

export function buildApp(options?: { logStream?: NodeJS.WritableStream }) {
  const app = Fastify({
    disableRequestLogging: true,
    logger: {
      level: "info",
      base: null,
      formatters: {
        bindings: () => ({}),
        log: (obj) => allowlist(obj),
      },
      hooks: {
        logMethod(args, method) {
          const first: unknown = args[0];
          const isPlain =
            typeof first === "object" && first !== null && !(first instanceof Error);
          const rawMsg: unknown = isPlain ? args[1] : first;
          const msg = typeof rawMsg === "string" && ALLOWED_MESSAGES.has(rawMsg) ? rawMsg : "redacted";
          method.call(this, isPlain ? (first as object) : {}, msg);
        },
      },
      ...(options?.logStream ? { stream: options.logStream } : {}),
    },
  });

  app.addHook("onResponse", async (request, reply) => {
    request.log.info(
      {
        method: request.method,
        route: request.is404 ? "unknown" : (request.routeOptions?.url ?? "unknown"),
        statusCode: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
      },
      "request",
    );
  });

  app.setNotFoundHandler(async (request, reply) => {
    request.log.info({ code: "not_found" }, "request_error");
    return reply.code(404).send({ error: "not_found" });
  });

  app.setErrorHandler(async (error: Error & { statusCode?: number }, request, reply) => {
    const statusCode =
      typeof error.statusCode === "number" && error.statusCode >= 400 ? error.statusCode : 500;
    const code = statusCode < 500 ? "bad_request" : "internal_error";
    request.log.error({ code, statusCode }, "request_error");
    return reply.code(statusCode).send({ error: statusCode < 500 ? "bad_request" : "internal" });
  });

  app.get("/healthz", async () => ({ ok: true }));

  return app;
}

export async function startServer(app: FastifyInstance, port: number): Promise<number> {
  app.addHook("onClose", async () => {
    app.log.info({}, "server_stopped");
  });
  await app.listen({ host: "127.0.0.1", port, listenTextResolver: () => "server_started" });
  const address = app.server.address();
  return typeof address === "object" && address !== null ? address.port : port;
}
