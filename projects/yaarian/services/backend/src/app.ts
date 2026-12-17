import Fastify from "fastify";

export function buildApp(options?: { logStream?: NodeJS.WritableStream }) {
  const app = Fastify({
    disableRequestLogging: true,
    logger: {
      level: "info",
      base: null,
      serializers: {
        req: (req) => ({ method: req.method, route: req.routeOptions?.url ?? "unmatched" }),
        res: (res) => ({ statusCode: res.statusCode }),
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

  app.setNotFoundHandler(async (_request, reply) => reply.code(404).send({ error: "not_found" }));

  app.setErrorHandler(async (error: Error & { statusCode?: number }, request, reply) => {
    const statusCode =
      typeof error.statusCode === "number" && error.statusCode >= 400 ? error.statusCode : 500;
    request.log.error({ errName: error.name, statusCode }, "request_error");
    return reply.code(statusCode).send({ error: statusCode < 500 ? "bad_request" : "internal" });
  });

  app.get("/healthz", async () => ({ ok: true }));

  return app;
}
