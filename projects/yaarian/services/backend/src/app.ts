import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";

function safeStatusCode(error: unknown): number {
  try {
    if (typeof error !== "object" || error === null) return 500;
    const value: unknown = (error as { statusCode?: unknown }).statusCode;
    return typeof value === "number" && Number.isInteger(value) && value >= 400 && value < 500
      ? value
      : 500;
  } catch {
    return 500;
  }
}

// Logging is disabled until the logging design lands in T-009.
export function buildApp() {
  const app = Fastify({
    logger: false,
    frameworkErrors: (_error, _req, reply) => {
      void (reply as FastifyReply).code(400).send({ error: "bad_request" });
    },
  });

  app.setNotFoundHandler(async (_request, reply) => reply.code(404).send({ error: "not_found" }));

  app.setErrorHandler(async (error: unknown, _request, reply) => {
    const statusCode = safeStatusCode(error);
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
