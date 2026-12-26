// T-055 b1, the bio at the server: who sees it in every route, the three kinds of a write, an old bio, many changes, a log, and
// the copy that a report keeps at the same moment as something else.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { ban, suspend } from "@src/staff/decide.js";
import { callPeople, type Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(() => { vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(); });

const CARD = { interests: ["music"], languages: ["en"] };
const put = (by: Person, body: object) => k.people.send("PUT", "/v1/me/profile", by, { ...CARD, ...body });
const stored = async (of: Person) => (await k.sql("SELECT bio FROM accounts WHERE id = $1", [of.accountId]))[0].bio as string;
let n = 0;
async function two() {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await put(a, {});
  const words = `Unmistakable words ${"abcdefghij"[++n % 10]}${"abcdefghij"[Math.floor(n / 10)]}`;
  expect((await put(b, { bio: words })).statusCode).toBe(200);
  return { a, b, words };
}
// Every GET route of the server with what the viewer may know of the other one, and the two writes that tell something back.
async function everywhere(a: Person, b: Person): Promise<Record<string, { status: number; body: string }>> {
  const ships = await k.sql("SELECT id FROM friendships WHERE $1 IN (account_a, account_b)", [a.accountId]);
  const calls = await k.sql("SELECT id FROM calls WHERE $1 IN (caller, callee)", [a.accountId]);
  const talks = await k.sql("SELECT id FROM talk_requests WHERE $1 IN (sender, recipient)", [a.accountId]).catch(() => []);
  const paths = [`/v1/profiles/${b.accountId}`, "/v1/friend-requests", "/v1/friend-requests?direction=outgoing", "/v1/friendships",
    "/v1/talk-requests", "/v1/me/profile", "/v1/me/practice", "/v1/me/call-settings", "/v1/account/status", "/v1/catalog",
    ...ships.map(({ id }) => `/v1/friendships/${id}/messages`), ...ships.map(({ id }) => `/v1/friendships/${id}/call-consent`),
    ...calls.map(({ id }) => `/v1/calls/${id}`), ...talks.map(({ id }) => `/v1/talk-requests/${id}`)];
  const out: Record<string, { status: number; body: string }> = {};
  for (const path of paths) {
    const reply = await k.people.send("GET", path, a);
    out[path.replace(/_[A-Za-z0-9_-]{8,}/g, "_*")] = { status: reply.statusCode, body: reply.body };
  }
  let cursor: string | undefined;
  let all = "";
  for (let page = 0; page < 40; page++) {
    const reply = await k.people.send("GET", `/v1/discovery?languages=en&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, a);
    all += reply.body;
    cursor = reply.json().nextCursor ?? undefined;
    if (!cursor) break;
  }
  out["/v1/discovery"] = { status: 200, body: all };
  return out;
}

describe("who sees the bio, in every route", () => {
  const SITUATIONS: Record<string, { sees: boolean; make: (a: Person, b: Person) => Promise<unknown> }> = {
    "a stranger": { sees: true, make: async () => undefined },
    "a friend": { sees: true, make: (a, b) => k.friends(a, b) },
    "somebody asked": { sees: true, make: (a, b) => k.people.askFriend(b, a) },
    "in a call": { sees: true, make: async (a, b) => {
      const friendshipId = await k.people.enabled(a, b);
      expect((await k.people.send("POST", "/v1/calls", a, { friendshipId })).statusCode).toBeLessThan(300);
    } },
    "the viewer has blocked": { sees: false, make: (a, b) => k.people.block(a, b) },
    "the viewer is blocked": { sees: false, make: (a, b) => k.people.block(b, a) },
    "a friend, then blocked by them": { sees: false, make: async (a, b) => { await k.friends(a, b); await k.people.block(b, a); } },
    "suspended": { sees: false, make: (_a, b) => suspend(k.services, "s1", b.accountId, RULES) },
    "a friend, suspended": { sees: false, make: async (a, b) => { await k.friends(a, b); await suspend(k.services, "s1", b.accountId, RULES); } },
    "banned": { sees: false, make: (_a, b) => ban(k.services, "s1", b.accountId, { reason: "rules" }) },
    "deleted": { sees: false, make: (_a, b) => k.remove(b) },
    "a friend, deleted": { sees: false, make: async (a, b) => { await k.friends(a, b); await k.remove(b); } },
    "no profile": { sees: false, make: (_a, b) => k.sql("UPDATE accounts SET profile_set = false WHERE id = $1", [b.accountId]) },
    "not declared an adult": { sees: false, make: (_a, b) => k.sql("UPDATE accounts SET declared_adult = false WHERE id = $1", [b.accountId]) },
  };
  it.each(Object.keys(SITUATIONS))("%s", async (name) => {
    const { a, b, words } = await two();
    const { sees, make } = SITUATIONS[name]!;
    const failed = await make(a, b).then(() => undefined, (error: Error) => error.message);
    if (failed) { say("SITUATION NOT POSSIBLE", [name, failed.slice(0, 120)]); return; }
    const replies = await everywhere(a, b);
    const where = Object.entries(replies).filter(([, { body }]) => body.includes(words)).map(([path]) => path);
    say("SEES", { name, where, statuses: Object.fromEntries(Object.entries(replies).map(([path, { status }]) => [path, status])) });
    expect.soft(where).toEqual(sees ? ["/v1/profiles/acct_*", "/v1/discovery"] : []);
    // The two routes agree on whether the card is there at all.
    expect.soft(replies["/v1/profiles/acct_*"]!.status).toBe(sees ? 200 : 404);
  });
  it("the block of a phone: the blocked person registers anew", async () => {
    const { a, b, words } = await two();
    await k.people.block(b, a);
    const anew = await k.reinstall(a, `again_${a.handle}`);
    await put(anew, {});
    const where = Object.entries(await everywhere(anew, b)).filter(([, { body }]) => body.includes(words)).map(([path]) => path);
    say("SEES AFTER REGISTERING ANEW", where);
  });
  it("without a sign-in, and as a suspended viewer", async () => {
    const { a, b, words } = await two();
    const nobody = await k.people.send("GET", `/v1/profiles/${b.accountId}`);
    await suspend(k.services, "s1", a.accountId, RULES);
    const barred = await k.people.send("GET", `/v1/profiles/${b.accountId}`, a);
    const write = await put(a, { bio: "Written while suspended" });
    say("NO SIGN-IN", [nobody.statusCode, barred.statusCode, write.statusCode, await stored(a)]);
    expect(nobody.body + barred.body).not.toContain(words);
    expect(await stored(a)).toBe("");
  });
});

describe("writes", () => {
  it("no key, null, text, and what is none of them", async () => {
    const { b, words } = await two();
    const seen: unknown[] = [];
    for (const body of [{}, { bio: undefined }, { bio: "" }, { bio: " " }, { bio: 5 }, { bio: ["x"] }, { bio: { a: 1 } }, { bio: "x\u0000y" },
      { bio: "two\nlines" }, { Bio: "wrong case" }, { bio: "x".repeat(5_000) }, { bio: "\u{1f600}".repeat(161) }, { bio: "e\u0301te\u0301" }]) {
      const reply = await put(b, body);
      seen.push([JSON.stringify(body).slice(0, 40), reply.statusCode, await stored(b) === words]);
    }
    say("WRITES", seen);
    expect(seen.every((one) => (one as unknown[])[2])).toBe(true);
    expect((await put(b, { bio: "\u{1f600}".repeat(160) })).statusCode).toBe(200);
    expect((await put(b, { bio: null })).statusCode).toBe(200);
    expect(await stored(b)).toBe("");
  });
  it("a write with the bio and many without it at once: the bio is never lost", async () => {
    const { b } = await two();
    for (let round = 0; round < 15; round++) {
      const words = `Round ${"abcdefghijklmno"[round]}`;
      const replies = await Promise.all([put(b, {}), put(b, { bio: words }), put(b, {}), put(b, {})]);
      expect(replies.map((one) => one.statusCode)).toEqual([200, 200, 200, 200]);
      expect(await stored(b)).toBe(words);
    }
  });
  it("an old bio that today's rules refuse: every reader, a write without the key, and lengths at the bound", async () => {
    const { a, b } = await two();
    for (const old of ["call 0300 1234567", " spaced ", "line\nbreak", "\u202eturned", "x".repeat(320), "\u{1f600}".repeat(200), "\u{1f600}".repeat(320)]) {
      await k.sql("UPDATE accounts SET bio = $2 WHERE id = $1", [b.accountId, old]);
      const replies = [await k.people.send("GET", `/v1/profiles/${b.accountId}`, a), await k.people.send("GET", "/v1/me/profile", b), await put(b, {})];
      const page = await k.people.send("GET", "/v1/discovery?languages=en&limit=50", a);
      say("OLD BIO", [JSON.stringify(old).slice(0, 24), old.length, replies.map((one) => one.statusCode), replies.map((one) => one.json().bio === old), page.statusCode]);
      expect.soft([...replies, page].map((one) => one.statusCode)).toEqual([200, 200, 200, 200]);
      expect.soft(await stored(b)).toBe(old);
      expect.soft((await k.people.send("POST", "/v1/reports", a, { targetAccountId: b.accountId, context: "profile", category: "other" })).statusCode).toBe(204);
      expect.soft((await k.sql("SELECT bio FROM reports WHERE target = $1 ORDER BY created_at DESC, id LIMIT 1", [b.accountId]))[0].bio).toBe(old);
      await k.sql("DELETE FROM reports WHERE target = $1", [b.accountId]);
    }
  });
  it("a thousand changes with the real limit; what else is held then", async () => {
    vi.restoreAllMocks();
    const { a, b } = await two();
    const statuses = new Map<number, number>();
    for (let i = 0; i < 1_000; i++) {
      const { statusCode } = await put(b, { bio: i % 3 ? `Change number ${i}` : null });
      statuses.set(statusCode, (statuses.get(statusCode) ?? 0) + 1);
    }
    const [ttl] = await k.sql("SELECT 1 AS one");
    say("A THOUSAND", { statuses: Object.fromEntries(statuses), without: (await put(b, {})).statusCode, other: (await put(a, { bio: "Another person" })).statusCode, ttl });
    expect(statuses.get(200)).toBe(19);
    expect((await put(b, { interests: ["chess"] })).json().interests).toEqual(["chess"]);
  });
});

it("a bio in a log or an error, also when the database refuses the row", async () => {
  const logged: string[] = [];
  const app = buildApp({ config: k.suite.config, pool: k.suite.pool, redisPrefix: k.suite.redisPrefix, media: idleMedia,
    log: (line) => logged.push(line) });
  await app.ready();
  const spies = (["error", "warn", "log", "info"] as const).map((name) => vi.spyOn(console, name).mockImplementation((...all) => { logged.push(all.join(" ")); }));
  try {
    const people = callPeople(app, k.suite.pool);
    const [a, b] = [await people.person(), await people.person()];
    await people.send("PUT", "/v1/me/profile", a, CARD);
    await people.send("PUT", "/v1/me/profile", b, { ...CARD, bio: "Loggable secretwords" });
    await k.sql("ALTER TABLE accounts ADD CONSTRAINT probe_check CHECK (bio <> 'Refused secretwords') NOT VALID");
    await k.sql("ALTER TABLE reports ADD CONSTRAINT probe_report CHECK (bio IS NULL OR bio <> 'Loggable secretwords') NOT VALID");
    const replies = [await people.send("PUT", "/v1/me/profile", b, { ...CARD, bio: "Refused secretwords" }),
      await people.send("PUT", "/v1/me/profile", b, { ...CARD, bio: "secretwords@example.com" }),
      await people.send("POST", "/v1/reports", a, { targetAccountId: b.accountId, context: "profile", category: "other" })];
    say("LOG", { replies: replies.map((one) => [one.statusCode, one.body]), lines: logged.slice(-4) });
    expect(replies.map((one) => one.body).join() + logged.join("\n")).not.toContain("secretwords");
  } finally {
    await k.sql("ALTER TABLE accounts DROP CONSTRAINT IF EXISTS probe_check");
    await k.sql("ALTER TABLE reports DROP CONSTRAINT IF EXISTS probe_report");
    for (const spy of spies) spy.mockRestore();
    await app.close();
  }
});

describe("the copy with a report", () => {
  const report = (by: Person, of: Person, context = "profile") => k.people.send("POST", "/v1/reports", by,
    { targetAccountId: of.accountId, context, category: "other" });
  const copies = (of: Person) => k.sql("SELECT context, bio, preserved FROM reports WHERE target = $1 ORDER BY created_at, id", [of.accountId]);

  it("a change that is not yet committed: the report waits for nothing and keeps what is shown", async () => {
    const { a, b, words } = await two();
    const holder = await k.suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("UPDATE accounts SET bio = 'Not yet committed' WHERE id = $1", [b.accountId]);
      const started = performance.now();
      const reply = await report(a, b);
      say("REPORT BESIDE A CHANGE", [reply.statusCode, Math.round(performance.now() - started), await copies(b)]);
      expect(await copies(b)).toEqual([{ context: "profile", bio: words, preserved: false }]);
    } finally {
      await holder.query("COMMIT");
      holder.release();
    }
    await report(a, b);
    expect((await copies(b)).map((one) => one.bio)).toEqual([words, "Not yet committed"]);
  });

  it("raced: changes, reports by three people, a deletion; every copy is a bio that was there", async () => {
    const odd: unknown[] = [];
    const answers = new Map<number, number>();
    for (let round = 0; round < 12; round++) {
      const { a, b, words } = await two();
      const more = [a, await k.people.person(), await k.people.person()];
      const others = [`Second ${"abcdefghijkl"[round]}`, `Third ${"abcdefghijkl"[round]}`];
      const replies = await Promise.all([...more.map((by) => report(by, b)), put(b, { bio: others[0] }), report(a, b), put(b, { bio: others[1] }),
        ...round % 2 ? [k.people.send("DELETE", "/v1/account", b)] : [put(b, { bio: null })], ...more.map((by) => report(by, b))]);
      for (const one of replies) answers.set(one.statusCode, (answers.get(one.statusCode) ?? 0) + 1);
      for (const { bio } of await copies(b)) if (bio !== null && ![words, ...others].includes(bio)) odd.push([words, bio]);
      if (round % 2 && (await copies(b)).some((one) => one.bio === null)) odd.push(["empty in a round that empties none", await copies(b)]);
    }
    say("RACED", { odd, answers: Object.fromEntries(answers) });
    expect(odd).toEqual([]);
  }, 180_000);

  it("the bio changed between what the reporter saw and the report", async () => {
    const { a, b, words } = await two();
    const seen = (await k.people.send("GET", `/v1/profiles/${b.accountId}`, a)).json().bio;
    await put(b, { bio: null });
    await report(a, b);
    say("SEEN, THEN EMPTIED, THEN REPORTED", [seen === words, await copies(b)]);
  });

  it("a report on somebody who deleted the account or is blocked; every context; a preserved one", async () => {
    const { a, b, words } = await two();
    await k.people.block(a, b);
    const blocked = await report(a, b);
    await k.friends(a, await k.people.person());
    const contexts = [];
    for (const context of ["profile", "chat", "call"]) contexts.push([context, (await report(a, b, context)).statusCode]);
    const [{ id }] = await k.sql("SELECT id FROM reports WHERE target = $1 ORDER BY created_at LIMIT 1", [b.accountId]);
    await k.sql("UPDATE reports SET preserved = true, preserved_at = now(), retain_until = GREATEST(retain_until, now() + interval '366 days') WHERE id = $1", [id]);
    await put(b, { bio: "Something else now" });
    await k.remove(b);
    const after = await report(a, b);
    say("REPORT ON THE BLOCKED AND THE DELETED", { blocked: blocked.statusCode, contexts, after: after.statusCode, copies: await copies(b), row: await stored(b) });
    expect((await copies(b)).filter((one) => one.context !== "profile").every((one) => one.bio === null)).toBe(true);
    expect((await copies(b)).find((one) => one.preserved)!.bio).toBe(words);
  });

  it("the reports of the staff command read a report that has a bio", async () => {
    const { a, b } = await two();
    await k.empty();
    await report(a, b);
    const printed = await k.stand(["1", "1", "b", "b", "q"]);
    await delay(1);
    say("STAFF", printed.filter((line) => /Unmistakable|could not|did not/.test(line)));
    expect(printed.join("\n")).toContain("Reported person:");
  });
});
