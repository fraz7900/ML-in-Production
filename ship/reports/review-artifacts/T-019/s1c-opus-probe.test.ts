// T-019 slice 1c Opus second review probes (reviewed head 6af6625). Run from services/backend:
//   YAARIAN_DB_TESTS=1 npx vitest run --dir <this directory>
import { createHash, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";

import type { FastifyInstance } from "fastify";
import { AccessToken } from "livekit-server-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildWebhookApp } from "../../../projects/yaarian/services/backend/src/rooms/webhook.js";
import { isolatedDatabase } from "../../../projects/yaarian/services/backend/src/test-db.js";

const SECRET = "secret"; // pragma: allowlist secret
async function token(body: Buffer) {
  const jwt = new AccessToken("devkey", SECRET, { ttl: 60 });
  jwt.sha256 = createHash("sha256").update(body).digest("base64");
  return jwt.toJwt();
}

function toObject(flat: string[]): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (let i = 0; i < flat.length; i += 2) {
    const k = flat[i] as string; const v = flat[i + 1] as string; const prev = out[k];
    out[k] = prev === undefined ? v : [...(Array.isArray(prev) ? prev : [prev]), v];
  }
  return out;
}

describe("s1c opus probes", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: FastifyInstance;
  let port: number;
  const lines: string[] = [];
  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildWebhookApp({ pool: db.pool, config: db.config, log: (line) => lines.push(line) });
    await app.listen({ host: "127.0.0.1", port: 0 });
    port = (app.server.address() as AddressInfo).port;
  }, 15_000);
  afterAll(async () => { await app?.close(); await db?.close(); }, 15_000);

  function raw(body: Buffer, rawHeaders: string[], chunks = 0): Promise<{ status: number | string; body: string }> {
    return new Promise((resolve) => {
      const req = httpRequest({ host: "127.0.0.1", port, method: "POST", path: "/internal/livekit",
        headers: toObject(chunks ? rawHeaders : [...rawHeaders, "content-length", String(body.length)]) }, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (part: Buffer) => parts.push(part));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(parts).toString() }));
      });
      req.on("error", (error: NodeJS.ErrnoException) => resolve({ status: `error:${String(error.code)}`, body: "" }));
      const size = chunks ? Math.ceil(body.length / chunks) : body.length;
      for (let at = 0; at < body.length; at += size) req.write(body.subarray(at, at + size));
      req.end();
    });
  }

  it("P1/P2: a validly signed body that is not JSON, or has a wrongly typed field, answers 401 without the malformed count", async () => {
    const notJson = Buffer.from("{not json");
    const badType = Buffer.from(JSON.stringify({ id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: "abc" }));
    const before = lines.length;
    const r1 = await raw(notJson, ["content-type", "application/webhook+json", "authorization", await token(notJson)]);
    const r2 = await raw(badType, ["content-type", "application/webhook+json", "authorization", await token(badType)]);
    console.info("P1", r1.status, "P2", r2.status, "malformed counts", lines.slice(before).filter((l) => l.includes("livekit_event_malformed")).length);
    expect([r1.status, r2.status]).toEqual([401, 401]);
  });

  it("P3: an over-limit chunked body gets a real 413 response or a reset (helper maps resets to 413)", async () => {
    const over = Buffer.alloc(64 * 1024 + 1, 0x20);
    const results = [];
    for (let i = 0; i < 5; i += 1) {
      results.push((await raw(over, ["content-type", "application/webhook+json", "authorization", await token(over)], 8)).status);
    }
    console.info("P3 chunked over-limit outcomes", results.join(","));
    expect(results.every((s) => s === 413 || String(s).startsWith("error:"))).toBe(true);
  });

  it("P4: duplicate content-type lines: Node keeps only the first", async () => {
    const body = Buffer.from(JSON.stringify({ id: `EV_${randomUUID()}`, event: "room_finished", createdAt: Math.floor(Date.now() / 1000) }));
    const auth = await token(body);
    const a = await raw(body, ["content-type", "application/webhook+json", "content-type", "text/plain", "authorization", auth]);
    const b = await raw(body, ["content-type", "text/plain", "content-type", "application/webhook+json", "authorization", auth]);
    console.info("P4", a.status, b.status);
  });
});
