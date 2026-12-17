import Fastify from "fastify";

export function buildApp(options?: { logStream?: NodeJS.WritableStream }) {
  const app = Fastify({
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

  app.get("/healthz", async () => ({ ok: true }));

  return app;
}
