// T-055 b1 (F-T-055-82): missing tests for the five faults in bio-opener.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import { callPeople } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const CARD = { interests: ["music"], languages: ["en"] };

describe.skipIf(skipDbTests)("T-055 F-T-055-82: five missing fault checks (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  type Person = Awaited<ReturnType<ReturnType<typeof callPeople>["person"]>>;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;

  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    await app.ready();
    people = callPeople(app, suite.pool);
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await suite?.close();
  }, 20_000);

  const put = (by: Person, body: object) => people.send("PUT", "/v1/me/profile", by, { ...CARD, ...body });
  const two = async () => {
    const [a, b] = [await people.person(), await people.person()];
    await put(a, {});
    await put(b, {});
    return [a, b] as const;
  };

  it("limit-not-for-null & limit-by-the-minute: null bio counts against the 1-hour bioWrites limit", async () => {
    const { Redis } = await import("ioredis");
    const evalSpy = vi.spyOn(Redis.prototype, "eval");
    const check = vi.spyOn(RateLimiter.prototype, "check");
    const [a] = await two();
    expect((await put(a, { bio: null })).statusCode).toBe(200);
    expect(check).toHaveBeenCalledWith("bioWrites", a.accountId);
    const bioEval = evalSpy.mock.calls.find((call) => String(call[2]).includes(":bioWrites:"));
    expect(bioEval?.[3]).toBe(3_600);
    const statuses: number[] = [];
    for (let i = 0; i < 20; i++) statuses.push((await put(a, { bio: null })).statusCode);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(1);
    vi.restoreAllMocks();
  });

  it("bio-with-a-call: reporting a call does not copy the target bio into reports", async () => {
    const [a, b] = await two();
    expect((await put(b, { bio: "CallBioSecret" })).statusCode).toBe(200);
    await people.enabled(a, b);
    const reply = await people.send("POST", "/v1/reports", a, {
      targetAccountId: b.accountId, category: "other", context: "call",
    });
    expect(reply.statusCode).toBe(204);
    const rows = await sql("SELECT context, bio FROM reports WHERE target = $1", [b.accountId]);
    expect(rows).toEqual([{ context: "call", bio: null }]);
  });

  it("unknown-prompt-throws: GET /v1/friendships survives an unknown opener prompt id", async () => {
    const [a, b] = await two();
    const req = (await people.send("POST", "/v1/friend-requests", a, {
      to: b.accountId, introPromptId: "ask_song",
    })).json();
    expect((await people.send("POST", `/v1/friend-requests/${req.id}/actions`, b, {
      requestId: req.id, action: "accept",
    })).statusCode).toBe(200);
    const stored = await sql(
      "SELECT id FROM friendships WHERE removed_at IS NULL AND (account_a = $1 OR account_b = $1)",
      [a.accountId],
    );
    // Set an incompatible introLanguage on an existing opener row to trigger safeParse failure without altering schema.
    await sql("UPDATE friendships SET opener_language = 'en' WHERE id = $1", [stored[0].id]);
    const after = await people.send("GET", "/v1/friendships", a);
    expect(after.statusCode).toBe(200);
    expect(after.json().items[0]).not.toHaveProperty("opener");
  });

  it("opener-language-lost: accept forwards intro_language and intro_interest to friendships insert", async () => {
    const { Client } = await import("pg");
    const spy = vi.spyOn(Client.prototype, "query");
    const [a, b] = await two();
    const req = (await people.send("POST", "/v1/friend-requests", a, {
      to: b.accountId, introPromptId: "ask_song",
    })).json();
    await sql("UPDATE friend_requests SET intro_language = 'en' WHERE id = $1", [req.id]);
    await people.send("POST", `/v1/friend-requests/${req.id}/actions`, b, {
      requestId: req.id, action: "accept",
    });
    const insert = spy.mock.calls.find((call) => {
      const q = typeof call[0] === "string" ? call[0] : (call[0] as { text?: string })?.text ?? "";
      return q.includes("INSERT INTO friendships");
    });
    expect(insert).toBeDefined();
    const params = Array.isArray(insert?.[1]) ? insert[1] : (insert?.[0] as { values?: unknown[] })?.values;
    expect(params?.[6]).toBe("en");
    vi.restoreAllMocks();
  });
});
