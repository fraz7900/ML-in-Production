// T-055 slice 1: the bio on the card, the question on top of a friendship, and the bio kept with a report.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import { callPeople } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const CARD = { interests: ["music"], languages: ["en"] };

describe.skipIf(skipDbTests)("T-055 bio and question (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const logged: string[] = [];
  type Person = Awaited<ReturnType<ReturnType<typeof callPeople>["person"]>>;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;

  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
      log: (line) => logged.push(line) });
    await app.ready();
    people = callPeople(app, suite.pool);
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await suite?.close();
  }, 20_000);

  const put = (by: Person, body: object) => people.send("PUT", "/v1/me/profile", by, { ...CARD, ...body });
  const write = async (by: Person, bio: string) => expect((await put(by, { bio })).statusCode).toBe(200);
  const profile = async (by: Person, of: Person) => people.send("GET", `/v1/profiles/${of.accountId}`, by);
  const found = async (by: Person, of: Person) => {
    const reply = await people.send("GET", "/v1/discovery?limit=50&interests=music", by);
    expect(reply.statusCode).toBe(200);
    return reply.json().items.find((item: { accountId: string }) => item.accountId === of.accountId);
  };
  const stored = async (of: Person) => (await sql("SELECT bio FROM accounts WHERE id = $1", [of.accountId]))[0].bio;
  const two = async () => {
    const [a, b] = [await people.person(), await people.person()];
    await put(a, {});
    await put(b, {});
    return [a, b] as const;
  };

  it("keeps a bio without the key, takes it away with null, and shows it wherever a card is given", async () => {
    const [a, b] = await two();
    expect((await profile(a, b)).json()).not.toHaveProperty("bio");
    await write(b, "I cook on Sundays.");
    expect((await put(b, {})).json().bio).toBe("I cook on Sundays.");
    expect((await people.send("GET", "/v1/me/profile", b)).json().bio).toBe("I cook on Sundays.");
    expect((await profile(a, b)).json().bio).toBe("I cook on Sundays.");
    expect((await found(a, b)).bio).toBe("I cook on Sundays.");
    const emptied = await put(b, { bio: null });
    expect([emptied.json().bio, await stored(b), (await found(a, b)).bio]).toEqual([undefined, "", undefined]);
  });

  it("refuses what the contract refuses, stores nothing of it and logs none of it", async () => {
    const [a] = await two();
    for (const bio of [" spaced ", "call 0300 1234567", "me@example.com", "x".repeat(161), ""]) {
      const reply = await put(a, { bio });
      expect([reply.statusCode, reply.body.includes("example")]).toEqual([400, false]);
    }
    expect(await stored(a)).toBe("");
    await write(a, "A quiet secretword");
    expect(logged.join("\n")).not.toMatch(/secretword|example\.com|1234567/);
    await expect(sql("UPDATE accounts SET bio = $2 WHERE id = $1", [a.accountId, "x".repeat(321)])).rejects.toThrow(/bio/);
  });

  it("never fails to give a card because of a bio that today's rules refuse", async () => {
    const [a, b] = await two();
    const old = `call 0300 1234567 ${"x".repeat(200)}`;
    await sql("UPDATE accounts SET bio = $2 WHERE id = $1", [b.accountId, old]);
    expect((await profile(a, b)).json().bio).toBe(old);
    expect((await found(a, b)).bio).toBe(old);
  });

  it("does not show the bio to whoever may not see the card", async () => {
    const [a, b] = await two();
    await write(b, "Hidden from you.");
    await people.block(a, b);
    for (const how of ["block", "suspended"]) {
      expect((await profile(a, b)).statusCode).toBe(404);
      expect(await found(a, b)).toBeUndefined();
      if (how === "block") await sql("DELETE FROM blocks");
      await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [b.accountId]);
    }
  });

  it("holds somebody who changes the bio again and again, and not a profile without one", async () => {
    vi.spyOn(RateLimiter.prototype, "check");
    const [a] = await two();
    const statuses = [];
    for (let n = 0; n < 25; n++) statuses.push((await put(a, { bio: `version ${n}` })).statusCode);
    expect(statuses.filter((status) => status === 200)).toHaveLength(20);
    expect((await put(a, {})).statusCode).toBe(200);
    vi.restoreAllMocks();
  });

  const listed = async (by: Person) => (await people.send("GET", "/v1/friendships", by)).json().items;
  const ask = async (by: Person, other: Person, introPromptId: string) => (await people.send("POST",
    "/v1/friend-requests", by, { to: other.accountId, introPromptId })).json();
  const accept = (by: Person, id: string) =>
    people.send("POST", `/v1/friend-requests/${id}/actions`, by, { requestId: id, action: "accept" });

  it("keeps the question on the friendship for both, once, and none for a hello or a new friendship", async () => {
    const [a, b] = await two();
    const request = await ask(a, b, "ask_song");
    expect((await accept(b, request.id)).statusCode).toBe(200);
    expect((await accept(b, request.id)).statusCode).toBe(409);
    const opener = { askedBy: a.accountId, introPromptId: "ask_song" };
    expect((await listed(a))[0].opener).toEqual(opener);
    expect((await listed(b))[0].opener).toEqual(opener);
    // It goes with the friendship: the next one, from a hello, has none.
    await people.block(a, b);
    await sql("DELETE FROM blocks");
    await accept(b, (await ask(a, b, "new_here")).id);
    const [again] = await listed(a);
    expect(again.friend).toBe(b.accountId);
    expect(again).not.toHaveProperty("opener");
    // Nothing is stored for a hello either: the reply would drop it, so the row is read.
    expect(await sql("SELECT opener_asked_by, opener_prompt_id FROM friendships WHERE removed_at IS NULL"))
      .toEqual([{ opener_asked_by: null, opener_prompt_id: null }]);
    expect(await sql("SELECT count(*)::int AS n FROM messages")).toEqual([{ n: 0 }]);
  });

  const reports = () => sql("SELECT context, bio FROM reports ORDER BY created_at, id");
  const report = (by: Person, target: Person, context: string) => people.send("POST", "/v1/reports", by,
    { targetAccountId: target.accountId, category: "other", context });

  it("keeps with a report from the profile the bio of that moment, and no later change reaches it", async () => {
    const [a, b] = await two();
    await write(b, "What I said then.");
    expect((await report(a, b, "profile")).statusCode).toBe(204);
    // The first report is named by its id: two can share a millisecond and a clock can step back, so no time is used.
    const first = await sql("SELECT id FROM reports");
    expect(first).toHaveLength(1);
    await write(b, "What I say now.");
    await put(b, { bio: null });
    expect((await report(a, b, "profile")).statusCode).toBe(204);
    expect(await sql("SELECT context, bio FROM reports ORDER BY id = $1 DESC", [first[0].id]))
      .toEqual([{ context: "profile", bio: "What I said then." }, { context: "profile", bio: null }]);
    await write(b, "Third.");
    await sql("DELETE FROM reports");
    await people.enabled(a, b);
    await report(a, b, "chat");
    expect(await reports()).toEqual([{ context: "chat", bio: null }]);
  });
});
