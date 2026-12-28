import { request } from "node:http";
import type { AddressInfo } from "node:net";

import { BIO_MAX_LENGTH, CHAT_MESSAGE_MAX_LENGTH, MAX_INTERESTS, MAX_LANGUAGES, REPORT_TEXT_MAX_LENGTH } from "@yaarian/shared";
import type { FastifyServerOptions } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { INTERESTS, LANGUAGES } from "./catalog.js";
import { readConfig } from "./config.js";
import { RateLimiter } from "./limits.js";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const LIMIT = 16_384;
const PROFILE = "/v1/me/profile";
const routes = vi.hoisted(() => new Map<string, number | undefined>());
vi.mock("fastify", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fastify")>();
  return { ...actual, default: (options: FastifyServerOptions) => {
    const app = actual.default(options);
    app.addHook("onRoute", function (route) {
      if (![route.method].flat().some((method) => !["GET", "HEAD", "TRACE"].includes(method))) return;
      routes.set(`${route.method} ${route.url}`, route.bodyLimit ?? this.initialConfig.bodyLimit);
    });
    return app;
  } };
});

it("applies the 16 KiB limit to every registered body-capable route", async () => {
  routes.clear();
  const app = buildApp({ config: readConfig({ ...process.env, CONSENT_V3_ENABLED: "true", LIVEKIT_WEBHOOK_ENABLED: "false" }) });
  try {
    await app.ready();
    expect(routes.size).toBeGreaterThan(1);
    for (const [route, limit] of routes) expect(limit, route).toBe(LIMIT);
  } finally { await app.close(); }
});

const escaped = (json: string) => json.replace(/"([^"]*)"/g, (_, value: string) =>
  `"${value.replace(/[\s\S]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)}"`);
const prose = (units: number) => "𐐀".repeat(Math.floor(units / 2)) + "漢".repeat(units % 2);

describe.skipIf(skipDbTests)("public REST request bodies", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let scenario: PairLockScenario;
  const lines: string[] = [];
  beforeAll(async () => {
    db = await isolatedDatabase();
    scenario = new PairLockScenario(db, {}, undefined, (line) => lines.push(line));
  });
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => { await scenario?.finish(); await db?.close(); });

  it.each(["content-length", "transfer-encoding"])("enforces the byte boundary with %s before EOF and sign-in", async (framing) => {
    const [user] = await scenario.users(1);
    const { app, pool } = scenario.role(framing);
    const entered = vi.fn(async () => undefined);
    app.addHook("preHandler", entered);
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    const connect = vi.spyOn(pool, "connect");
    const rate = vi.spyOn(RateLimiter.prototype, "check");
    const json = JSON.stringify({ interests: ["chess"], languages: ["en"], bio: "body_marker" });
    const send = (size: number, complete: boolean) => new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
      const chunked = framing === "transfer-encoding";
      const req = request({ host: "127.0.0.1", port, path: PROFILE, method: "PUT", headers: {
        authorization: `Bearer ${user!.sessionToken}`, "content-type": "application/json",
        [framing]: chunked ? "chunked" : String(size),
      } }, async (reply) => {
        try {
          let body = "";
          for await (const part of reply.setEncoding("utf8")) body += part;
          resolve({ status: reply.statusCode, body });
        } catch (error) { reject(error); } finally { req.destroy(); }
      });
      req.on("error", reject);
      req.setTimeout(2_000, () => req.destroy(new Error("no response before the request body ended")));
      if (complete) req.end(json.padEnd(size));
      else if (chunked) req.write(json.padEnd(size));
      else req.flushHeaders();
    });
    expect((await send(LIMIT, true)).status).toBe(200);
    expect(entered).toHaveBeenCalledOnce();
    expect(connect).toHaveBeenCalled();
    expect(rate).toHaveBeenCalled();
    lines.length = 0;
    for (const spy of [entered, connect, rate]) spy.mockClear();
    expect(await send(LIMIT + 1, false)).toEqual({ status: 413, body: '{"error":"bad_request"}' });
    for (const spy of [entered, connect, rate]) expect(spy).not.toHaveBeenCalled();
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { method: "PUT", route: PROFILE, status: 413, error: "bad_request", duration: expect.any(Number) },
    ]);
  });

  it("accepts fully escaped maximum message text, report text and profile bio", async () => {
    const [sender, reporter] = await scenario.users(2);
    const friendshipId = await scenario.befriend(sender!, reporter!);
    const { app } = scenario.role("escaped");
    const send = (method: "POST" | "PUT", url: string, token: string, body: object) => app.inject({ method, url,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, payload: escaped(JSON.stringify(body)) });
    const message = await send("POST", `/v1/friendships/${friendshipId}/messages`, sender!.sessionToken,
      { friendshipId, text: prose(CHAT_MESSAGE_MAX_LENGTH) });
    expect(message.statusCode).toBe(201);
    expect((await send("POST", "/v1/reports", reporter!.sessionToken, { targetAccountId: sender!.accountId,
      messageId: message.json().id, context: "chat", category: "threats_or_violence", text: prose(REPORT_TEXT_MAX_LENGTH) })).statusCode).toBe(204);
    expect((await send("PUT", PROFILE, sender!.sessionToken, { interests: Array(MAX_INTERESTS).fill(INTERESTS[1]),
      languages: LANGUAGES.slice(0, MAX_LANGUAGES), bio: "𐐀".repeat(BIO_MAX_LENGTH) })).statusCode).toBe(200);
  });
});
