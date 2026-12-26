// P1 (F-T-055-153): the friendship in the answer to an accept, against the list, under races and lost commits.
import { FriendRequestAnswer, INTRO_PROMPTS, newOpaqueId } from "@yaarian/shared";
import { Client, type Pool } from "pg";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

describe("P1", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let sent: Array<{ to: string; what: unknown }> = [];
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    await app.ready();
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => { await app?.close(); await suite?.close(); });
  beforeEach(() => {
    sent = [];
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined as never);
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async (accounts, event) => {
      for (const to of accounts) sent.push({ to, what: event });
    });
    vi.spyOn(Delivery.prototype, "standard").mockImplementation((to, payload) => { sent.push({ to, what: payload }); });
  });
  afterEach(() => vi.restoreAllMocks());

  const CARD = { interests: ["music"], languages: ["en"] };
  const pair = async () => {
    const [a, b] = [await people.person(), await people.person()];
    for (const one of [a, b]) await people.send("PUT", "/v1/me/profile", one, CARD);
    return [a, b] as const;
  };
  const ask = async (by: Person, to: Person, id: keyof typeof INTRO_PROMPTS) => {
    const { placeholder } = INTRO_PROMPTS[id];
    const reply = await people.send("POST", "/v1/friend-requests", by, { to: to.accountId, introPromptId: id,
      ...(placeholder === "language" ? { introLanguage: "en" } : {}), ...(placeholder === "interest" ? { introInterest: "music" } : {}) });
    expect(reply.statusCode, reply.body).toBe(201);
    return reply.json<{ id: string }>().id;
  };
  const act = (by: Person, id: string, action = "accept", on = app) => on.inject({ method: "POST", url: `/v1/friend-requests/${id}/actions`,
    headers: { authorization: `Bearer ${by.sessionToken}` }, payload: { requestId: id, action } });
  const list = async (by: Person) => (await people.send("GET", "/v1/friendships", by)).json<{ items: Array<{ id: string }> }>().items;

  it("EQUAL for every prompt, in both orders of the account ids", async () => {
    for (const id of Object.keys(INTRO_PROMPTS) as Array<keyof typeof INTRO_PROMPTS>) {
      const [a, b] = await pair();
      for (const [from, to] of [[a, b], [b, a]] as const) {
        const request = await ask(from, to, id);
        const reply = await act(to, request);
        expect(reply.statusCode, reply.body).toBe(200);
        const { friendship, ...rest } = reply.json();
        const [row] = await list(to);
        expect(JSON.stringify(friendship)).toBe(JSON.stringify(row));
        expect("opener" in friendship).toBe(INTRO_PROMPTS[id].kind === "question");
        const shown = (await people.send("GET", "/v1/friend-requests", to)).json<{ items: Array<{ id: string }> }>().items.find((r) => r.id === request);
        expect(rest).toEqual(shown);
        FriendRequestAnswer.parse(reply.json());
        await sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [friendship.id]);
      }
    }
  });

  it("OLDER 199, 200 and 260 older friends", async () => {
    for (const older of [199, 200, 260]) {
      const [a, b] = await pair();
      const request = await ask(a, b, "ask_song");
      const ids = Array.from({ length: older }, () => newOpaqueId("acct"));
      const letters = (n: number) => String(n).padStart(4, "0").split("").map((d) => "abcdefghij"[Number(d)]).join("");
      await sql(`INSERT INTO accounts (id, handle, terms_version, status, declared_adult)
        SELECT id, h, '2026-01-01', 'active', true FROM unnest($1::text[], $2::text[]) AS t(id, h)`,
      [ids, ids.map((_, i) => `o${letters(older)}${letters(i)}`)]);
      const pairs = ids.map((id) => [id, b.accountId].sort());
      await sql(`INSERT INTO friendships (id, account_a, account_b, since)
        SELECT i, a, b, clock_timestamp() - interval '1 day' FROM unnest($1::text[], $2::text[], $3::text[]) AS t(i, a, b)`,
      [ids.map(() => newOpaqueId("fshp")), pairs.map((p) => p[0]), pairs.map((p) => p[1])]);
      const { friendship } = (await act(b, request)).json();
      const items = await list(b);
      expect(items).toHaveLength(Math.min(200, older + 1));
      expect(items.some((item) => item.id === friendship.id)).toBe(older < 200);
      await sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE (account_a = $1 OR account_b = $1) AND id <> $2", [b.accountId, friendship.id]);
      expect(await list(b)).toEqual([friendship]);
    }
  });

  it("NO KEY for decline and cancel, and events, pushes and the sender's answers as before", async () => {
    const [a, b] = await pair();
    for (const [by, action] of [[b, "decline"], [a, "cancel"]] as const) {
      const reply = await act(by, await ask(a, b, "ask_song"), action);
      expect(reply.statusCode).toBe(200);
      expect(reply.body).not.toContain("friendship");
      expect(reply.body).not.toContain("opener");
    }
    const request = await ask(a, b, "ask_song");
    await new Promise((resolve) => setTimeout(resolve, 50));
    sent = [];
    const { friendship, ...rest } = (await act(b, request)).json();
    await expect.poll(() => sent.length).toBe(3);
    expect(sent).toEqual(expect.arrayContaining([
      { to: a.accountId, what: { type: "friend.request.updated", request: rest } },
      { to: b.accountId, what: { type: "friend.request.updated", request: rest } },
      { to: a.accountId, what: { kind: "friend.request.accepted", friendshipId: friendship.id } }]));
    for (const by of [a, b]) {
      expect((await people.send("GET", "/v1/friend-requests", by)).body).not.toContain("friendship");
      const again = await act(by, request, by === a ? "cancel" : "accept");
      expect([again.statusCode, again.body.includes("fshp_")]).toEqual([409, false]);
    }
  });

  // A pool whose COMMIT goes wrong for one application only.
  const withCommit = async (how: "lost" | "fails", run: (other: typeof app) => Promise<void>) => {
    const { createAppPool } = await import("@src/app.js");
    const pool: Pool = createAppPool(suite.config.DATABASE_URL);
    let armed = false;
    pool.on("connect", (client) => {
      const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
      Object.assign(client, { query: async (...args: unknown[]) => {
        const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
        if (armed && text === "COMMIT") {
          armed = false;
          if (how === "lost") await query(...args); else await query("ROLLBACK");
          throw Object.assign(new Error("terminating connection"), { code: "08006" });
        }
        return query(...args);
      } });
    });
    const other = buildApp({ config: suite.config, pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    await other.ready();
    try {
      Object.defineProperty(other, "arm", { value: () => { armed = true; } });
      await run(other);
    } finally { await other.close(); await pool.end(); }
  };
  it.each(["lost", "fails"] as const)("COMMIT %s: no friendship in the answer", async (how) => {
    expect(Client).toBeDefined();
    await withCommit(how, async (other) => {
      const [a, b] = await pair();
      const request = await ask(a, b, "ask_song");
      // Only the COMMIT of the accept, not of an earlier transaction: the prechecks end in ROLLBACK.
      (other as unknown as { arm: () => void }).arm();
      await new Promise((resolve) => setTimeout(resolve, 100));
      sent = [];
      const reply = await act(b, request, "accept", other);
      await new Promise((resolve) => setTimeout(resolve, 100));
      console.log("COMMIT", how, reply.statusCode, reply.body, "told", sent.length, "friends", (await list(b)).length);
      expect(reply.statusCode).toBeGreaterThanOrEqual(500);
      expect(reply.body).not.toContain("fshp_");
      expect(await list(b)).toHaveLength(how === "lost" ? 1 : 0);
      const again = await act(b, request);
      expect(again.statusCode).toBe(how === "lost" ? 409 : 200);
      if (how === "lost") expect(again.body).not.toContain("fshp_");
    });
  });

  it("TWO accepts at once: one friendship, one 409", async () => {
    for (let i = 0; i < 15; i++) {
      const [a, b] = await pair();
      const request = await ask(a, b, "ask_song");
      const replies = await Promise.all([act(b, request), act(b, request), act(b, request)]);
      expect(replies.map((r) => r.statusCode).sort()).toEqual([200, 409, 409]);
      expect(replies.filter((r) => r.body.includes("fshp_"))).toHaveLength(1);
      expect(await list(b)).toEqual([replies.find((r) => r.statusCode === 200)!.json().friendship]);
    }
  });

  const status = (who: Person, to: string) => async (db: Pick<Pool, "query">) => {
    await db.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [who.accountId]);
    await db.query("UPDATE accounts SET status = $2 WHERE id = $1", [who.accountId, to]);
  };
  it("SENDER goes first (suspended, banned, closed, deleted, a block): 404 as for the list", async () => {
    for (const how of ["suspended", "banned"]) {
      const [a, b] = await pair();
      const request = await ask(a, b, "ask_song");
      const reply = await people.whileHeld(status(a, how), () => act(b, request));
      console.log("SENDER", how, reply.statusCode, reply.body);
      expect([reply.statusCode, reply.body.includes("fshp_"), await list(b)]).toEqual([404, false, []]);
    }
    const [a, b] = await pair();
    const request = await ask(a, b, "ask_song");
    const [gone, reply] = await Promise.all([people.send("DELETE", "/v1/account", a), act(b, request)]);
    console.log("DELETE beside", gone.statusCode, reply.statusCode, reply.body.includes("fshp_"), (await list(b)).length);
    expect([200, 404, 409]).toContain(reply.statusCode);
    expect(reply.body.includes("fshp_")).toBe(reply.statusCode === 200);
    const [c, d] = await pair();
    const held = await ask(c, d, "ask_song");
    await people.block(c, d);
    const after = await act(d, held);
    expect([after.statusCode, after.body.includes("fshp_")]).toEqual([409, false]);
  });

  it("ACCEPT goes first, the sender is suspended behind it: the answer is what was true at the commit", async () => {
    const [a, b] = await pair();
    const request = await ask(a, b, "ask_song");
    const client = await suite.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("LOCK TABLE friendships IN SHARE ROW EXCLUSIVE MODE");
      const running = act(b, request);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const suspend = (async () => {
        const other = await suite.pool.connect();
        try { await other.query("BEGIN"); await status(a, "suspended")(other); await other.query("COMMIT"); } finally { other.release(); }
      })();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect((await sql("SELECT status FROM accounts WHERE id = $1", [a.accountId]))[0].status).toBe("active");
      await client.query("COMMIT");
      const reply = await running;
      await suspend;
      expect([reply.statusCode, reply.body.includes("fshp_"), (await list(b)).length]).toEqual([200, true, 0]);
    } finally { client.release(); }
  });

  it("HELD request and a bar from practice calls", async () => {
    const [a, b] = await pair();
    const request = await ask(a, b, "ask_song");
    await sql("UPDATE friend_requests SET held = true WHERE id = $1", [request]);
    const reply = await act(b, request);
    const none = await act(b, newOpaqueId("freq"));
    expect([reply.statusCode, reply.body]).toEqual([none.statusCode, none.body]);
    expect((await act(a, request, "accept")).statusCode).toBe(404);
  });
});
