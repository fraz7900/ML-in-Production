// Fresh Opus, round 1 of T-052 E2: closings ("skip" and "wait", and through the registration) beside everything else that
// touches the same people, at most 20 at a time, looking for a deadlock (40P01), a 500 and something left open.
import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { closeAccount } from "@src/auth/close-account.js";
import { mustEndPasses } from "@src/calls/must-end.js";
import { expireRingingCalls } from "@src/calls/routes.js";
import { lockAccountForStatus, lockPairKeys, lockTalkKeys, transact } from "@src/db.js";
import { change, Delivery } from "@src/delivery.js";
import { expireRequests } from "@src/friends.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Services } from "@src/services.js";
import { sweepTalkRequests } from "@src/talk/end.js";
import { deleteOldTalkRequests } from "@src/talk/retention.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("T-052 E2 under load", { timeout: 240_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  const states: Record<string, number> = {};
  beforeAll(async () => {
    suite = await isolatedDatabase();
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    vi.spyOn(Delivery.prototype, "event").mockResolvedValue();
    vi.spyOn(Delivery.prototype, "standard").mockReturnValue(undefined as never);
    const query = Client.prototype.query as (...args: unknown[]) => unknown;
    vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
      const result = query.apply(this, args);
      if (result instanceof Promise) result.catch((error: { code?: string }) => { states[String(error.code)] = (states[String(error.code)] ?? 0) + 1; });
      return result as never;
    } as never);
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 2 };
    app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config, delivery: new Delivery(undefined, () => undefined), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
  }, 60_000);
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await suite?.close(); }, 60_000);

  it("closings beside everything", async () => {
    const answers: Record<string, number> = {};
    const count = (name: string) => { answers[name] = (answers[name] ?? 0) + 1; };
    const failures = new Set<string>();
    const talk = (from: Person, to: Person) => transact(suite.pool, async (db) => {
      await lockPairKeys(db, [from.accountId, to.accountId], "shared");
      await lockTalkKeys(db, from.accountId, to.accountId);
      const { rows } = await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) AND status <> 'active'", [[from.accountId, to.accountId]]);
      if (rows.length) return;
      await db.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at)
        VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, now(), now() + interval '1 second') ON CONFLICT DO NOTHING`,
      [`treq_${randomBytes(16).toString("base64url")}`, from.accountId, to.accountId, randomUUID()]);
    });
    const closed = (who: Person, heldCall: "skip" | "wait") => change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, who.accountId);
      return closeAccount({ db, deliver, services }, who.accountId, { onlyIf: "not-closed", between: "nothing", heldCall, mark: "none", erase: "nothing" });
    });
    const pass = mustEndPasses(services, new AbortController().signal);
    let going = true;
    const loop = async (name: string, work: () => Promise<unknown>, pause: number) => {
      while (going) {
        await work().then(() => count(name), (error: Error) => { count(`${name} failed`); failures.add(`${name}: ${error.message}`); });
        await delay(pause);
      }
    };
    const loops = [
      loop("must-end", pass, 20), loop("ring sweep", () => expireRingingCalls(services), 20),
      loop("friend sweep", () => change(suite.pool, (db, deliver) => expireRequests(db, deliver, services.delivery)), 20),
      loop("talk sweep", () => sweepTalkRequests(services), 20), loop("retention", () => deleteOldTalkRequests(suite.pool, 0), 20),
      // A room repair: holds call rows for a while without a key.
      loop("room holder", () => transact(suite.pool, async (db) => {
        await db.query("SELECT id FROM calls WHERE id = (SELECT id FROM calls WHERE state IN ('ringing','accepted') ORDER BY random() LIMIT 1) FOR NO KEY UPDATE");
        await delay(120);
      }), 10),
    ];
    const everyone: string[] = [];
    let ring = 0;
    for (let round = 0; round < 60; round++) {
      // Four people who all know each other: a friend call pair twice, with open requests across.
      const calls = await Promise.all([people.friendCall("ringing"), people.friendCall("accepted")]).catch(() => undefined);
      if (!calls) { count("set-up failed"); continue; }
      const all = calls.flatMap((call) => [call.caller, call.callee]);
      everyone.push(...all.map((one) => one.accountId));
      const [a, b, c, d] = all as [Person, Person, Person, Person];
      const send = async (name: string, work: PromiseLike<{ statusCode: number }>) => { count(`${name} ${(await work).statusCode}`); };
      const closing = (name: string, work: Promise<unknown>) => work.then((value) => count(`${name} ${value ? "closed" : "nothing"}`),
        (error: Error & { status?: number }) => { count(`${name} ${error.status ?? error.message}`); });
      const ask = (from: Person, to: Person) => people.send("POST", "/v1/friend-requests", from, { to: to.accountId, introPromptId: "new_here" });
      const jitter = () => delay(Math.random() * 25);
      const name = () => `load_${[...randomBytes(8)].map((byte) => String.fromCharCode(97 + byte % 26)).join("")}`;
      const replace = [await people.closing(d, name()), await people.closing(b, name())];
      ring++;
      await Promise.all([
        ...[[a, c], [c, b], [d, a], [b, d]].map(async ([from, to]) => { await jitter(); await send("ask", ask(from!, to!)); }),
        ...[[a, d], [c, a], [b, c]].map(async ([from, to]) => { await jitter(); await talk(from!, to!).then(() => count("talk"), (error: Error) => { count("talk failed"); failures.add(`talk: ${error.message}`); }); }),
        (async () => { await jitter(); await send("accept", people.action(b, calls[0].id, "accept")); })(),
        (async () => { await jitter(); await send("hang up", people.action(c, calls[1].id, "end")); })(),
        (async () => { await jitter(); await send("block", people.block(c, a)); })(),
        (async () => { await jitter(); await send("ring", people.send("POST", "/v1/calls", c, { friendshipId: calls[1].friendshipId })); })(),
        (async () => { await jitter(); await closing("wait", closed(a, "wait")); })(),
        (async () => { await jitter(); await closing("skip", closed(ring % 2 ? c : a, "skip")); })(),
        (async () => { await jitter(); await send("replace d", replace[0]!()); })(),
        (async () => { await jitter(); await send("replace b", replace[1]!()); })(),
      ]);
    }
    await delay(300);
    going = false;
    await Promise.all(loops);
    await pass();
    const left = (await suite.pool.query(`SELECT
      (SELECT count(*)::int FROM accounts WHERE status = 'closed' AND id = ANY($1)) AS closed,
      (SELECT count(*)::int FROM friend_requests r JOIN accounts a ON a.id IN (r.sender, r.recipient) WHERE r.status = 'pending' AND a.status = 'closed') AS friend_requests,
      (SELECT count(*)::int FROM talk_requests r JOIN accounts a ON a.id IN (r.requester, r.recipient) WHERE r.status = 'pending' AND a.status = 'closed') AS talk_requests,
      (SELECT count(*)::int FROM calls r JOIN accounts a ON a.id IN (r.caller, r.callee) WHERE r.state IN ('ringing','accepted') AND a.status = 'closed') AS calls,
      (SELECT count(*)::int FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE a.status = 'closed') AS sessions`, [everyone])).rows[0];
    writeFileSync(new URL("stress-results.json", import.meta.url), JSON.stringify({ sqlstates: states, answers, failures: [...failures], leftOnClosed: left }, null, 2));
    expect(states["40P01"] ?? 0).toBe(0);
    expect(left).toMatchObject({ friend_requests: 0, talk_requests: 0, calls: 0, sessions: 0 });
  });
});
