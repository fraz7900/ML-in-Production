// Whose account, how often, and what is left when the connection dies at each step.
import { createHash, randomBytes } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, type Kit } from "./kit.js";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

describe("the person's own side", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 8 }); });
  afterAll(async () => { await k?.close(); });

  const remove = (who: Person) => k.people.send("DELETE", "/v1/account", who);
  const status = async (who: Person) => (await k.sql("SELECT status FROM accounts WHERE id = $1", [who.accountId]))[0].status;
  const phone = async (who: Person, seconds = 86_400) => {
    const token = `yr1_${randomBytes(32).toString("base64url")}`;
    await k.sql("INSERT INTO sessions VALUES ($1, $2, clock_timestamp() + make_interval(secs => $3))", [hash(token), who.accountId, seconds]);
    return { ...who, sessionToken: token };
  };
  const holdKey = async (who: Person) => {
    const holder = await k.outside.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [who.accountId]);
    return async () => { await holder.query("ROLLBACK"); holder.release(); };
  };

  it("a sign-in that ends while the deletion waits deletes nothing", async () => {
    const seen: Record<string, unknown> = {};
    for (const how of ["runs out", "signs out"]) {
      const who = await k.people.person();
      const old = await phone(who, how === "runs out" ? 1 : 86_400);
      const free = await holdKey(who);
      const reply = Promise.resolve(remove(old));
      await delay(300);
      if (how === "signs out") expect((await k.people.send("DELETE", "/v1/session", old)).statusCode).toBe(204);
      else await delay(1_200);
      await free();
      seen[how] = [(await reply).statusCode, await status(who), (await k.people.send("GET", "/v1/account/status", who)).statusCode];
    }
    process.stderr.write(`ENDS ${JSON.stringify(seen)}\n`);
    expect(seen["runs out"]).toEqual([401, "active", 200]);
    expect(seen["signs out"]).toEqual([401, "active", 200]);
  });

  it("two phones at once, and renewal, sign-out and socket beside it", async () => {
    const seen: Record<string, number> = {};
    for (let n = 0; n < 40; n++) {
      const who = await k.people.person();
      const other = await phone(who);
      const replies = await Promise.all([remove(who), remove(other), remove(who),
        k.people.send("POST", "/v1/session/renew", who), k.people.send("POST", "/v1/session/renew", other)]);
      const codes = replies.map((r) => r.statusCode).join(" ");
      seen[codes] = (seen[codes] ?? 0) + 1;
      const [again, second] = [await remove(who), await remove(other)];
      const rows = await k.sql("SELECT due_at FROM account_erasures WHERE account_id = $1", [who.accountId]);
      expect(rows.length).toBe(1);
      expect([again.statusCode, second.statusCode].sort()).toEqual([200, 401]);
      const right = again.statusCode === 200 ? again : second;
      expect(right.json()).toEqual({ eraseBy: rows[0].due_at.toISOString() });
      expect(replies.slice(0, 3).filter((r) => r.statusCode === 200).every((r) => r.body === right.body)).toBe(true);
      expect((await k.sql("SELECT 1 FROM sessions WHERE account_id = $1", [who.accountId])).length).toBe(0);
    }
    process.stderr.write(`TWO ${JSON.stringify(seen)}\n`);
  });

  it("other forms of the key and the request", async () => {
    const who = await k.people.person();
    const say = (headers: Record<string, string>, payload?: string) => k.app.inject({ method: "DELETE", url: "/v1/account", headers, ...(payload === undefined ? {} : { payload }) });
    const bearer = { authorization: `Bearer ${who.sessionToken}` };
    const seen: Record<string, unknown> = {};
    const note = async (name: string, reply: Promise<{ statusCode: number; body: string }>) => { const r = await reply; seen[name] = [r.statusCode, r.body]; };
    await note("none", say({}));
    await note("query", k.app.inject({ method: "DELETE", url: `/v1/account?access_token=${who.sessionToken}` }));
    await note("lower case key", say({ authorization: `Bearer ${who.sessionToken.toLowerCase()}` }));
    await note("space after", say({ authorization: `Bearer ${who.sessionToken} x` }));
    await note("json, empty", say({ ...bearer, "content-type": "application/json" }, ""));
    await note("json null", say({ ...bearer, "content-type": "application/json" }, "null"));
    await note("other id", say({ ...bearer, "content-type": "application/json" }, JSON.stringify({ accountId: "x" })));
    await note("post", k.app.inject({ method: "POST", url: "/v1/account", headers: bearer }));
    await note("trailing", k.app.inject({ method: "DELETE", url: "/v1/account/", headers: bearer }));
    expect(await status(who)).toBe("active");
    await note("deletes", say(bearer));
    await note("again, small letters of bearer", say({ authorization: `bearer ${who.sessionToken}` }));
    await note("again, with a body", say({ ...bearer, "content-type": "application/json" }, "{}"));
    await note("the hash as the key", say({ authorization: `Bearer ${hash(who.sessionToken)}` }));
    process.stderr.write(`FORMS ${JSON.stringify(seen, null, 1)}\n`);
    expect((seen.deletes as unknown[])[0]).toBe(200);
  });

  it("the sockets of both phones close, and the status and the renewal say 401", async () => {
    const who = await k.people.person();
    const other = await phone(who);
    const ears = [await k.listen(who, who), await k.listen(other, other)];
    await delay(300);
    const began = Date.now();
    expect((await remove(who)).statusCode).toBe(200);
    await delay(800);
    const codes = [];
    for (const by of [who, other]) for (const [method, url] of [["GET", "/v1/account/status"], ["POST", "/v1/session/renew"], ["DELETE", "/v1/session"]] as const) {
      codes.push((await k.people.send(method, url, by)).statusCode);
    }
    process.stderr.write(`SOCKETS ${JSON.stringify(ears.map((e) => [e.state.closed, e.state.closedAt - began, e.told]))} ${codes}\n`);
    expect(ears.map((e) => e.state.closed)).toEqual([1008, 1008]);
    expect(codes).toEqual([401, 401, 401, 401, 401, 401]);
    expect((await remove(who)).statusCode).toBe(200);
  });

  // The connection is lost before statement n, or after the COMMIT was stored but before its answer.
  it.each(["active", "suspended"])("a lost connection at every step leaves all or nothing: %s", async (was) => {
    const seen: string[] = [];
    for (let step = 1; step < 60; step++) {
      const { caller: who, callee, id: callId } = await k.people.friendCall("ringing");
      const asker = await k.people.person();
      await k.people.askFriend(asker, who);
      // The must-end loop of the running server ends a suspended person's call by itself: no call then.
      if (was === "suspended") expect((await k.people.action(callee, callId, "decline")).statusCode).toBe(200);
      if (was === "suspended") await k.sql("UPDATE accounts SET status = 'suspended', status_reason = 'spam' WHERE id = $1", [who.accountId]);
      const own = createAppPool(k.suite.config.DATABASE_URL, 1);
      own.on("error", () => undefined);
      own.on("connect", (client) => client.on("error", () => undefined));
      let count = 0;
      let reached = "";
      let inside = false;
      const query = pg.Client.prototype.query;
      const app = buildApp({ config: k.suite.config, pools: { foreground: own, maintenance: k.outside, delivery: k.outside, preAuth: k.outside },
        redisPrefix: k.suite.redisPrefix, media: idleMedia, log: () => undefined });
      await app.ready();
      own.on("acquire", (client) => {
        const target = client as unknown as { query: (...args: unknown[]) => unknown; connection: { stream: { destroy(): void } } };
        if (Object.hasOwn(target, "query")) return;
        target.query = (...args: unknown[]) => {
          const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
          if (text === "BEGIN") inside = true;
          if (!inside || /set_config/.test(text)) return (query as (...a: unknown[]) => unknown).apply(client, args);
          count++;
          if (count !== step) return (query as (...a: unknown[]) => unknown).apply(client, args);
          reached = text.replace(/\s+/g, " ").trim().slice(0, 60);
          if (text === "COMMIT") {
            // Stored, and the answer is lost.
            return (query as (...a: unknown[]) => Promise<unknown>).apply(client, args).then(() => { target.connection.stream.destroy(); throw new Error("Connection terminated"); });
          }
          target.connection.stream.destroy();
          return Promise.reject(new Error("Connection terminated"));
        };
      });
      const reply = await app.inject({ method: "DELETE", url: "/v1/account", headers: { authorization: `Bearer ${who.sessionToken}` } });
      const state = async () => {
        const [row] = await k.sql(`SELECT (SELECT status FROM accounts WHERE id = $1) AS status, (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS sessions,
          (SELECT count(*)::int FROM account_erasures WHERE account_id = $1) AS erasures,
          (SELECT count(*)::int FROM friend_requests WHERE status = 'pending' AND $1 IN (sender, recipient)) AS open,
          (SELECT count(*)::int FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee)) AS calls`, [who.accountId]);
        return JSON.stringify(Object.values(row));
      };
      await delay(50);
      const after = await state();
      const [nothing, all] = [JSON.stringify([was, 1, 0, 1, was === "active" ? 1 : 0]), JSON.stringify([was === "active" ? "closed" : was, 0, 1, 0, 0])];
      expect([nothing, all]).toContain(after);
      seen.push(`${step} ${reached || "-"}: ${reply.statusCode} ${after === all ? "all" : "nothing"}`);
      if (reached === "COMMIT") expect(after).toBe(all);
      expect(reply.statusCode === 200 ? after : all).toBe(all);
      const again = await remove(who);
      expect(again.statusCode).toBe(200);
      expect(await state()).toBe(all);
      void callee;
      await app.close();
      await own.end().catch(() => undefined);
      if (!reached) break;
    }
    process.stderr.write(`CRASH ${was}\n${seen.join("\n")}\n`);
    expect(seen.some((line) => line.includes("COMMIT: ") && line.endsWith("all"))).toBe(true);
    expect(seen.at(-1)).toMatch(/ -: 200 all$/);
  });

  it("the real limit: ten tries, then 429, and never after it happened", async () => {
    vi.mocked(RateLimiter.prototype.check).mockRestore();
    try {
      const who = await k.people.person();
      const other = await phone(who);
      const holder = await k.outside.connect();
      const codes: number[] = [];
      try {
        await holder.query("BEGIN");
        await holder.query("LOCK TABLE account_erasures IN ACCESS EXCLUSIVE MODE");
        codes.push(...(await Promise.all(Array.from({ length: 8 }, () => remove(who)))).map((r) => r.statusCode));
      } finally { await holder.query("ROLLBACK"); holder.release(); }
      const before = await status(who);
      codes.push((await remove(who)).statusCode);
      for (let n = 0; n < 6; n++) codes.push((await remove(who)).statusCode);
      codes.push((await remove(other)).statusCode);
      process.stderr.write(`LIMIT ${codes} before=${before}\n`);
      expect(before).toBe("active");
      expect(codes.slice(8, 15).every((code) => code === 200)).toBe(true);
      const tired = await k.people.person();
      const refused = [];
      vi.spyOn(RateLimiter.prototype, "check");
      const { Redis } = await import("ioredis");
      const redis = new Redis(k.suite.config.REDIS_URL);
      const key = `${k.suite.redisPrefix}:limit:accountDeletion:${createHash("sha256").update(tired.accountId).digest("hex")}`;
      await redis.set(key, 10, "EX", 3600);
      refused.push((await remove(tired)).statusCode, await status(tired));
      await redis.del(key);
      refused.push((await remove(tired)).statusCode, await redis.ttl(key) > 3_500);
      await redis.set(key, 500, "EX", 3600);
      refused.push((await remove(tired)).statusCode);
      await redis.quit();
      process.stderr.write(`LIMITED ${refused}\n`);
      expect(refused).toEqual([429, "active", 200, true, 200]);
    } finally { vi.restoreAllMocks(); vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(); }
  });
});
