import { createHash, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";

import type { FastifyInstance } from "fastify";
import { AccessToken } from "livekit-server-sdk";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1c (design 1): internal LiveKit webhook intake into the inbox. The listener that acts on the inbox is 1d.

const KEY = "devkey";
const SECRET = "secret"; // pragma: allowlist secret
const MAX_BODY = 64 * 1024;
const now = () => Math.floor(Date.now() / 1000);

async function token(body: Buffer, { secret = SECRET, ttl = 60, hash = body }: { secret?: string; ttl?: number; hash?: Buffer } = {}) {
  const jwt = new AccessToken(KEY, secret, { ttl });
  jwt.sha256 = createHash("sha256").update(hash).digest("base64");
  return jwt.toJwt();
}

interface Reply { status: number; body: string }

describe.skipIf(skipDbTests)("webhook intake (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: FastifyInstance;
  let port: number;
  let lines: string[] = [];
  const extraPools: Pool[] = [];

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildWebhookApp({ pool: db.pool, config: db.config, log: (line) => lines.push(line) });
    await app.listen({ host: "127.0.0.1", port: 0 });
    port = (app.server.address() as AddressInfo).port;
  }, 15_000);
  afterEach(() => { lines = []; });
  afterAll(async () => {
    await Promise.all(extraPools.map((pool) => pool.end()));
    await app?.close();
    await db?.close();
  }, 15_000);

  const event = (over: Record<string, unknown> = {}) => ({
    id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: now(),
    room: { name: `call_${randomUUID()}`, sid: `RM_${randomUUID()}` },
    participant: { identity: `cp_${randomUUID()}`, sid: `PA_${randomUUID()}` }, ...over,
  });

  async function post(body: Buffer | string, headers: Record<string, string | string[]> = {}, chunks = 0, target = port): Promise<Reply> {
    const buffer = Buffer.from(body);
    const send: Record<string, string | string[]> = { "content-type": "application/webhook+json", ...headers };
    if (!chunks) send["content-length"] = String(buffer.length);
    return new Promise((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port: target, method: "POST", path: "/internal/livekit", headers: send }, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (part: Buffer) => parts.push(part));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(parts).toString() }));
        res.on("error", reject);
      });
      // F-T-019-1014: a connection error is never a status. Only a response the server really sent counts.
      req.on("error", reject);
      const size = chunks ? Math.ceil(buffer.length / chunks) : buffer.length;
      for (let at = 0; at < buffer.length; at += size) req.write(buffer.subarray(at, at + size));
      req.end();
    });
  }
  const signed = async (payload: object | Buffer, opts: Parameters<typeof token>[1] = {}) => {
    const body = Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload));
    return post(body, { authorization: await token(body, opts) });
  };
  const rows = async (id: string) => (await db.pool.query("SELECT * FROM livekit_inbox WHERE event_id = $1", [id])).rows;
  const total = async () => Number((await db.pool.query("SELECT count(*) FROM livekit_inbox")).rows[0].count);

  it("creates an inbox table whose done rows keep no targets and whose event id is bounded", async () => {
    const insert = (id: string, state: string, room: string | null, identity: string | null) => db.pool.query(
      `INSERT INTO livekit_inbox (event_id, kind, event_created_at, state, room_name, room_sid, identity, participant_sid)
       VALUES ($1, 'participant_joined', 1, $2, $3, $3, $4, $4)`, [id, state, room, identity]);
    await expect(insert("EV_ok_pending", "pending", "r", "i")).resolves.toBeDefined();
    await expect(insert("EV_ok_done", "done", null, null)).resolves.toBeDefined();
    await expect(insert("EV_bad_done", "done", "r", "i")).rejects.toThrow();
    await expect(insert("EV_bad_pending", "pending", null, null)).rejects.toThrow();
    await expect(insert("E".repeat(129), "pending", "r", "i")).rejects.toThrow();
  });

  it("stores a verified participant_joined as one pending inbox row with only opaque targets and answers 204 empty", async () => {
    const e = event();
    const reply = await signed(e);
    expect(reply).toEqual({ status: 204, body: "" });
    expect(await rows(e.id)).toEqual([expect.objectContaining({
      kind: "participant_joined", state: "pending", attempts: 0, event_created_at: String(e.createdAt),
      room_name: e.room.name, room_sid: e.room.sid, identity: e.participant.identity, participant_sid: e.participant.sid })]);
  });

  it("stores a verified room_started with room targets only", async () => {
    const e = event({ event: "room_started", participant: undefined });
    expect((await signed(e)).status).toBe(204);
    expect(await rows(e.id)).toEqual([expect.objectContaining({
      kind: "room_started", room_name: e.room.name, room_sid: e.room.sid, identity: null, participant_sid: null })]);
  });

  it("is idempotent per event id, including concurrent deliveries, and gives distinct ids separate rows", async () => {
    const e = event();
    const replies = await Promise.all(Array.from({ length: 5 }, () => signed(e)));
    expect(replies.map((reply) => reply.status)).toEqual([204, 204, 204, 204, 204]);
    expect(await rows(e.id)).toHaveLength(1);
    const other = event({ room: e.room, participant: e.participant });
    expect((await signed(other)).status).toBe(204);
    expect(await rows(other.id)).toHaveLength(1);
  });

  it("acknowledges other verified event types without storing them", async () => {
    const e = event({ event: "room_finished" });
    expect(await signed(e)).toEqual({ status: 204, body: "" });
    expect(await rows(e.id)).toHaveLength(0);
  });

  it("rejects unsigned and invalid requests with 401 and no effects", async () => {
    const e = event();
    const body = Buffer.from(JSON.stringify(e));
    const good = await token(body);
    const replies = [
      await post(body),
      await post(body, { authorization: "" }),
      await post(body, { authorization: "garbage" }),
      await post(body, { authorization: await token(body, { secret: "wrong-secret-wrong-secret-wrong-secret" }) }), // pragma: allowlist secret
      await post(body, { authorization: await token(body, { hash: Buffer.from("other body") }) }),
      await post(body, { authorization: await token(body, { ttl: -120 }) }),
      await post(body, { authorization: [good, good] }),
      await post(Buffer.from(JSON.stringify({ ...e, id: "EV_tampered" })), { authorization: good }),
    ];
    expect(replies).toEqual(Array(8).fill({ status: 401, body: "" }));
    expect(await rows(e.id)).toHaveLength(0);
    expect(await rows("EV_tampered")).toHaveLength(0);
  });

  it("accepts only application/webhook+json in UTF-8 without content encoding (415)", async () => {
    const body = Buffer.from(JSON.stringify(event()));
    const authorization = await token(body);
    const statuses = [
      (await post(body, { authorization, "content-type": "application/json" })).status,
      (await post(body, { authorization, "content-type": "text/plain" })).status,
      (await post(body, { authorization, "content-type": "application/webhook+json; charset=latin1" })).status,
      (await post(body, { authorization, "content-encoding": "gzip" })).status,
    ];
    expect(statuses).toEqual([415, 415, 415, 415]);
    expect((await post(body, { authorization, "content-type": "application/webhook+json; charset=utf-8" })).status).toBe(204);
    expect(await total()).toBeGreaterThan(0);
  });

  it("caps the body at 64 KiB, chunked bodies included (413), and accepts exactly 64 KiB", async () => {
    const base = JSON.stringify({ ...event(), pad: "" });
    const withSize = (size: number) => Buffer.from(JSON.stringify({ ...JSON.parse(base), pad: "x".repeat(size - base.length) }));
    const exact = withSize(MAX_BODY);
    const over = withSize(MAX_BODY + 1);
    expect(exact.length).toBe(MAX_BODY);
    expect((await signed(exact)).status).toBe(204);
    expect((await signed(over)).status).toBe(413);
    const chunked = await post(over, { authorization: await token(over) }, 8);
    expect(chunked.status).toBe(413);
    expect(chunked.body).toBe("");
  });

  it("rejects a signed body that is not valid UTF-8 (400) and stores nothing", async () => {
    const e = event();
    const bad = Buffer.concat([Buffer.from(JSON.stringify({ ...e, pad: "" }).slice(0, -2)), Buffer.from([0xff, 0xfe]), Buffer.from('"}')]);
    expect(await signed(bad)).toEqual({ status: 400, body: "" });
    expect(await rows(e.id)).toHaveLength(0);
  });

  it("answers 400 with a fixed-code count for missing or oversized ids and missing targets", async () => {
    const e = event();
    const malformed = [
      { ...e, id: "" }, { ...e, id: "E".repeat(129) }, { ...e, id: undefined }, { ...e, event: "" }, { ...e, createdAt: undefined },
      { ...e, participant: { identity: "i" } }, { ...e, participant: undefined }, { ...e, room: { name: e.room.name } },
      { ...e, event: "room_started", room: { sid: e.room.sid } },
    ];
    for (const payload of malformed) expect((await signed(payload)).status).toBe(400);
    expect(await rows(e.id)).toHaveLength(0);
    expect(lines.filter((line) => line.includes('"livekit_event_malformed"'))).toHaveLength(malformed.length);
  });

  it("processes stale and future-dated verified events, counting them under a fixed code", async () => {
    const old = event({ createdAt: now() - 3600 });
    const future = event({ createdAt: now() + 60 });
    const fresh = event();
    for (const e of [old, future, fresh]) expect((await signed(e)).status).toBe(204);
    expect(await rows(old.id)).toHaveLength(1);
    expect(await rows(future.id)).toHaveLength(1);
    expect(lines.filter((line) => line.includes('"livekit_event_stale"'))).toHaveLength(2);
  });

  it("F-T-019-1001 answers a verified but undecodable body with 400 and the malformed count, not 401", async () => {
    const e = event();
    const notJson = Buffer.from("this is not json");
    const wrongType = Buffer.from(JSON.stringify({ ...e, id: 5 }));
    expect(await signed(notJson)).toEqual({ status: 400, body: "" });
    expect(await signed(wrongType)).toEqual({ status: 400, body: "" });
    expect(lines.filter((line) => line.includes('"livekit_event_malformed"'))).toHaveLength(2);
    // An unverified body stays an authentication failure, whatever it contains.
    expect((await post(notJson, { authorization: await token(Buffer.from("other"), { hash: Buffer.from("other") }) })).status).toBe(401);
    expect(await rows(e.id)).toHaveLength(0);
  });

  it("F-T-019-1002 bounds the inbox insert with a 2 s statement timeout: a blocked insert answers 503 and counts", async () => {
    const e = event();
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
        VALUES ($1,'participant_joined',1,'r','s','i','p')`, [e.id]);
      const started = Date.now();
      expect(await signed(e)).toEqual({ status: 503, body: "" });
      expect(Date.now() - started).toBeGreaterThanOrEqual(1900);
      expect(Date.now() - started).toBeLessThan(4500);
      expect(lines.some((line) => line.includes('"livekit_inbox_unavailable"'))).toBe(true);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }, 15_000);

  it("F-T-019-1002 caps every stored target at 256 bytes: 256 is stored, 257 answers 400 with a count", async () => {
    const ok = event({ room: { name: "r".repeat(256), sid: "s".repeat(256) }, participant: { identity: "i".repeat(256), sid: "p".repeat(256) } });
    expect((await signed(ok)).status).toBe(204);
    expect(await rows(ok.id)).toHaveLength(1);
    const long = "x".repeat(257);
    const base = event();
    const tooLong = [
      { ...base, room: { ...base.room, name: long } }, { ...base, room: { ...base.room, sid: long } },
      { ...base, participant: { ...base.participant, identity: long } }, { ...base, participant: { ...base.participant, sid: long } },
    ];
    for (const payload of tooLong) expect((await signed(payload)).status).toBe(400);
    expect(await rows(base.id)).toHaveLength(0);
    expect(lines.filter((line) => line.includes('"livekit_event_malformed"'))).toHaveLength(tooLong.length);
  });

  it("never logs tokens, bodies, ids, targets or the client address", async () => {
    const e = event();
    const body = Buffer.from(JSON.stringify(e));
    const authorization = await token(body);
    await post(body, { authorization });
    await post(body, { authorization: "bad-token-value" });
    // Properly signed events that do log (a stale count and a malformed count), carrying the sensitive values.
    await signed({ ...e, createdAt: now() - 600 });
    await signed({ ...e, participant: undefined });
    const log = lines.join("");
    expect(lines.map((line) => JSON.parse(line))).toEqual([{ error: "livekit_event_stale" }, { error: "livekit_event_malformed" }]);
    for (const secret of [authorization, "bad-token-value", e.id, e.room.name, e.room.sid, e.participant.identity,
      e.participant.sid, "127.0.0.1", "::1", "access_token", "/internal/livekit?"]) {
      expect(log).not.toContain(secret);
    }
  });

  it("answers 503 with an empty body and a fixed code when the database is unavailable, and stores nothing", async () => {
    const dead = new Pool({ connectionString: "postgresql://nobody@127.0.0.1:1/none", connectionTimeoutMillis: 300 }); // pragma: allowlist secret
    dead.on("error", () => undefined);
    extraPools.push(dead);
    const broken = buildWebhookApp({ pool: dead, config: db.config, log: (line) => lines.push(line) });
    await broken.listen({ host: "127.0.0.1", port: 0 });
    try {
      const body = Buffer.from(JSON.stringify(event()));
      const reply = await post(body, { authorization: await token(body) }, 0, (broken.server.address() as AddressInfo).port);
      expect(reply).toEqual({ status: 503, body: "" });
      expect(lines.some((line) => line.includes('"livekit_inbox_unavailable"'))).toBe(true);
    } finally {
      await broken.close();
    }
  });

  it("is not part of the public app: the main app has no /internal/livekit route", async () => {
    const main = buildApp({ config: readConfig(), pool: db.pool, redisPrefix: db.redisPrefix });
    try {
      const reply = await main.inject({ method: "POST", url: "/internal/livekit", headers: { "content-type": "application/webhook+json" }, payload: "{}" });
      expect(reply.statusCode).toBe(404);
    } finally {
      await main.close();
    }
  });

  // Fix pass 1 (round-1 reviews of 6af6625): F-T-019-1011 to 1015, F-T-019-1001 and 1002.
  it("preserves signed JSON whitespace and accepts the chunked limit", async () => {
    const base = JSON.stringify(event(), null, 2);
    const buffer = Buffer.from(base.padEnd(MAX_BODY));
    expect(await post(buffer, { authorization: await token(buffer) }, 8)).toEqual({ status: 204, body: "" });
    expect(await rows(JSON.parse(base).id)).toHaveLength(1);
  });

  it("bounds a blocked insert with the 2 s statement timeout, rolls back, and a retry succeeds", async () => {
    const holder = await db.pool.connect();
    const e = event();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE livekit_inbox IN ACCESS EXCLUSIVE MODE");
      const release = setTimeout(() => { void holder.query("ROLLBACK"); }, 4000);
      const start = Date.now();
      const response = await signed(e);
      clearTimeout(release);
      expect(response).toEqual({ status: 503, body: "" });
      expect(Date.now() - start).toBeGreaterThan(1800);
      expect(Date.now() - start).toBeLessThan(3500);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect(await rows(e.id)).toHaveLength(0);
    expect((await signed(e)).status).toBe(204);
  });

  it("measures event ids in bytes", async () => {
    expect((await signed(event({ id: "é".repeat(64) }))).status).toBe(204);
    expect((await signed(event({ id: "é".repeat(65) }))).status).toBe(400);
  });

  it("caps each target at 256 bytes (400 and a count), measured in bytes", async () => {
    const e = event();
    const fields = (value: string) => [
      { ...e, room: { ...e.room, name: value } }, { ...e, room: { ...e.room, sid: value } },
      { ...e, participant: { ...e.participant, identity: value } }, { ...e, participant: { ...e.participant, sid: value } },
    ];
    for (const payload of fields("é".repeat(129))) expect((await signed(payload)).status).toBe(400);
    expect(await rows(e.id)).toHaveLength(0);
    expect(lines.filter((line) => line.includes('"livekit_event_malformed"'))).toHaveLength(4);
    for (const payload of fields("é".repeat(128))) expect((await signed({ ...payload, id: `EV_${randomUUID()}` })).status).toBe(204);
  });

  it("keeps query strings and metadata out of logs", async () => {
    const body = Buffer.from(JSON.stringify(event({ metadata: "sample_metadata" })));
    const reply = await app.inject({ method: "POST", url: "/internal/livekit?access_token=sample_query",
      headers: { authorization: await token(body), "content-type": "application/webhook+json" }, payload: body });
    expect(reply.statusCode).toBe(204);
    expect(lines.some((line) => /access_token|sample_query|sample_metadata/.test(line))).toBe(false);
  });

  it("logs only fixed codes and counts, never a per-request record (F-T-019-1011)", async () => {
    await signed(event({ createdAt: now() - 600 }));
    await signed(event());
    await post("{}", { authorization: "bad" });
    expect(lines.map((line) => JSON.parse(line))).toEqual([{ error: "livekit_event_stale" }]);
  });

  it.each(["-1", "9007199254740993", "9223372036854775807", "-9223372036854775808"])(
    "stores and counts stale int64 createdAt %s instead of rejecting it (F-T-019-1012)", async (createdAt) => {
      const e = event({ createdAt });
      expect(await signed(e)).toEqual({ status: 204, body: "" });
      expect((await rows(e.id))[0].event_created_at).toBe(createdAt);
      expect(lines.filter((line) => line.includes("livekit_event_stale"))).toHaveLength(1);
    });

  it("answers 400 and counts a malformed event for a verified body that cannot be decoded (F-T-019-1001)", async () => {
    const e = event();
    const undecodable = ["not json", JSON.stringify({ ...e, createdAt: "abc" }), JSON.stringify({ ...e, room: 5 })];
    for (const body of undecodable) expect(await signed(Buffer.from(body))).toEqual({ status: 400, body: "" });
    expect(await rows(e.id)).toHaveLength(0);
    expect(lines.filter((line) => line.includes('"livekit_event_malformed"'))).toHaveLength(undecodable.length);
    const mismatch = Buffer.from("not json");
    expect((await post(mismatch, { authorization: await token(mismatch, { hash: Buffer.from("x") }) })).status).toBe(401);
  });

  it("accepts a quoted UTF-8 charset (F-T-019-1013)", async () => {
    const body = Buffer.from(JSON.stringify(event()));
    const reply = await post(body, { authorization: await token(body), "content-type": 'application/webhook+json; charset="UTF-8"' });
    expect(reply.status).toBe(204);
  });

  it("rejects conflicting Content-Type lines (F-T-019-1013)", async () => {
    const e = event();
    const body = Buffer.from(JSON.stringify(e));
    const authorization = await token(body);
    for (const types of [["application/webhook+json", "text/plain"], ["application/webhook+json", "application/webhook+json"]]) {
      expect((await post(body, { authorization, "content-type": types })).status).toBe(415);
    }
    expect(await rows(e.id)).toHaveLength(0);
  });

  it("surfaces a connection error instead of reporting a status (F-T-019-1014)", async () => {
    const killer = buildWebhookApp({ pool: db.pool, config: db.config });
    killer.addHook("onRequest", async (request) => { request.raw.destroy(); });
    await killer.listen({ host: "127.0.0.1", port: 0 });
    try {
      await expect(post("{}", { authorization: "x" }, 0, (killer.server.address() as AddressInfo).port)).rejects.toThrow();
    } finally {
      await killer.close();
    }
  });
});
