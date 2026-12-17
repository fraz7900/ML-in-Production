import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";

// Logging is disabled until the logging design lands in T-009.
export function buildApp() {
  const app = Fastify({
    logger: false,
    frameworkErrors: (_error, _req, reply) => {
      void (reply as FastifyReply).code(400).send({ error: "bad_request" });
    },
  });

  app.setNotFoundHandler(async (_request, reply) => reply.code(404).send({ error: "not_found" }));

  app.setErrorHandler(async (error: { statusCode?: number }, _request, reply) => {
    const statusCode =
      typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 500
        ? error.statusCode
        : 500;
    return reply.code(statusCode).send({ error: statusCode < 500 ? "bad_request" : "internal" });
  });

  app.get("/healthz", async () => ({ ok: true }));

  return app;
}

export async function startServer(app: FastifyInstance, port: number): Promise<number> {
  await app.listen({ host: "127.0.0.1", port });
  const address = app.server.address();
  return typeof address === "object" && address !== null ? address.port : port;
}
