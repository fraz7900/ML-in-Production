// T-052 S7: fixed stories for states that the seeded run of s7-model.test.ts does not reach (round 1 of review). The
// model watches every commit of each, as there; what is asserted here is the sentence of the design that the story is for.
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import type { Person } from "../../test-call-ends.js";
import { skipDbTests } from "../../test-db.js";
import { written } from "./test-s7-journal.js";
import { database, H } from "./test-s7-model.js";
import { world } from "./test-s7-world.js";

type World = Awaited<ReturnType<typeof world>>;

async function story(what: (w: World) => Promise<void>) {
  const w = await world(0);
  let first: unknown;
  try { await what(w); } catch (error) { first = error; throw error; } finally { await w.close(first); }
}
const one = async (w: World, sql: string, who: Person | string) =>
  (await w.eyes.query(sql, [typeof who === "string" ? who : who.accountId])).rows[0];
const SHELL = `SELECT bio, interests, languages, quiet_hours, used, profile_erased_at IS NOT NULL AS profile,
  erased_at IS NOT NULL AS done FROM accounts WHERE id = $1`;
const MESSAGES = "SELECT count(*)::int AS n FROM messages WHERE friendship_id = $1";

describe.skipIf(skipDbTests)("T-052 S7: fixed stories beside the model run", () => {
  // §2: "A suspension or ban alone erases nothing": not the chat after 48 h, not the profile after 28 days.
  // F-T-052-2181 and -2315: a chat with one suspended person, and a chat with two.
  it.each(["AE", "ABE"])("erases nothing of somebody who is only suspended, for 29 days: %s", (barred) => story(async (w) => {
    const [A, B, E] = w.everyone as [Person, Person, Person];
    const ab = await w.friends(A, B);
    for (const who of [A, E]) {
      await w.profile(who);
      expect(await one(w, SHELL, who), `${w.say()} there to be kept`).toMatchObject({ bio: "I like chess",
        interests: ["chess"], languages: ["en"] });
    }
    for (const who of barred === "AE" ? [A, E] : [A, B, E]) expect(await w.suspended(who), w.say()).toBe("done");
    // `used` is not of the profile: §5 raises it for A when A's accepted request is erased at hour 384.
    const profiles = async () => [await one(w, SHELL, A), await one(w, SHELL, E)].map((row) => ({ ...row, used: "not compared" }));
    const saved = await profiles();
    await w.advance(w.m.v + 80);
    expect(await one(w, MESSAGES, ab), w.say()).toEqual({ n: 10 });
    await w.advance(w.m.v + H.accountLate - 80);
    expect(await one(w, MESSAGES, ab), w.say()).toEqual({ n: 10 });
    expect(await profiles(), `${w.say()} a profile changed`).toEqual(saved);
  }), 60_000);

  // §5: due from the EARLIER of the request to delete and the closing. Deleted while suspended, lifted (and so closed)
  // five days later: the days count from the deletion.
  it("counts from the deletion when a suspension is lifted five days after it", () => story(async (w) => {
    const [A, B] = w.everyone as [Person, Person];
    await w.friends(A, B);
    expect(await w.suspended(A), w.say()).toBe("done");
    await w.remove(A);
    await w.advance(w.m.v + 120);
    const state = "SELECT closed_at IS NOT NULL AS closed FROM accounts WHERE id = $1";
    expect(await one(w, state, A), w.say()).toEqual({ closed: false });
    expect(await w.lifted(A), w.say()).toBe("done");
    expect(await one(w, state, A), w.say()).toEqual({ closed: true });
    await w.runOut();
    expect(await one(w, SHELL, A), w.say()).toMatchObject({ profile: true, done: true });
  }), 60_000);

  // §2: the EARLIEST of the times ends a chat for good. A block, and 40 hours later the other one deletes.
  it("does not put the chat off for a deletion 40 hours after the block", () => story(async (w) => {
    const [A, B] = w.everyone as [Person, Person];
    const ab = await w.friends(A, B);
    await w.block(A, B);
    const end = w.m.v;
    await w.advance(end + 40);
    expect(await one(w, MESSAGES, ab), w.say()).toEqual({ n: 10 });
    await w.remove(B);
    await w.advance(end + H.erase + 0.5);
    await w.advance(end + H.erase + 24.5);
    expect(await one(w, MESSAGES, ab), w.say()).toEqual({ n: 0 });
  }), 60_000);

  // Line 433: after the end a confirm is 404, with a receipt that is really good at that moment (they live for 60 s).
  it.each(["v2", "v3"])("confirms nothing after the end with a fresh receipt of %s", (version) => story(async (w) => {
    const [A, B] = w.everyone as [Person, Person];
    const ab = await w.friends(A, B);
    const path = `/${version}/friendships/${ab}/call-consent`;
    const got = (await w.send("GET", path, A, undefined,
      version === "v3" ? { "consent-writer": randomUUID() } : {})).json<{ receipt?: string; offer?: { receipt: string } }>();
    const receipt = version === "v3" ? got.offer?.receipt : got.receipt;
    expect(receipt, `${w.say()} no receipt`).toMatch(/^cr1_/);
    await w.block(B, A);
    await w.quiet();
    const mark = await w.writes.mark();
    const reply = await w.send("POST", `${path}/confirm`, A, { receipt });
    await w.quiet();
    expect([reply.statusCode, written(await w.writes.since(mark))], w.say()).toEqual([404, []]);
  }), 60_000);

  // README, "Used": a closed account that only declined reached nobody.
  it("keeps the mark no for a closed account that only declined", () => story(async (w) => {
    const [A, B] = w.everyone as [Person, Person];
    const asked = await w.request(A, B, "decline");
    expect((await one(w, "SELECT status FROM friend_requests WHERE id = $1", asked?.id ?? ""))?.status,
      `${w.say()} a request made and declined`).toBe("declined");
    await w.remove(B);
    await w.runOut();
    expect(await one(w, SHELL, B), w.say()).toMatchObject({ used: "no", done: true });
  }), 60_000);

  // §5: the profile goes 672 hours after the deletion: not half an hour before, and it has gone half an hour after.
  it("empties a profile at hour 672, not earlier", () => story(async (w) => {
    const [A] = w.everyone as [Person];
    await w.profile(A);
    await w.remove(A);
    const at = w.m.v;
    await w.advance(at + H.profile - 0.5);
    expect(await one(w, SHELL, A), `${w.say()} gone too early`).toMatchObject({ bio: "I like chess", profile: false });
    await w.advance(at + H.profile + 0.5);
    expect(await one(w, SHELL, A), `${w.say()} still there`).toMatchObject({ bio: "", profile: true });
  }), 60_000);

  // §2, §5 and §6: deleted while suspended is due and stays barred; a full profile is emptied; `used` is set by the
  // profile step (§5.1) for somebody with a saved profile and no request.
  it("finishes a suspended account and empties a full profile", () => story(async (w) => {
    const [A, B, C, D, E] = w.everyone as [Person, Person, Person, Person, Person];
    await w.friends(A, B);
    for (const who of [C, D]) await w.profile(who);
    await w.eyes.query(`UPDATE accounts SET quiet_hours = '{"startUtcMinute":60,"endUtcMinute":120}' WHERE id = $1`,
      [C.accountId]);
    await w.request(C, E, "decline");
    expect(await w.suspended(A), w.say()).toBe("done");
    expect(await one(w, SHELL, C), `${w.say()} there to be emptied`).toMatchObject({ bio: "I like chess",
      interests: ["chess"], languages: ["en"], quiet_hours: { startUtcMinute: 60 } });
    expect((await one(w, SHELL, D)).used, w.say()).toBe("no");
    for (const who of [A, C, D]) await w.remove(who);
    await w.runOut();
    expect(await one(w, `SELECT status, status_reason, install_hash IS NOT NULL AS phone, erased_at IS NOT NULL AS done
      FROM accounts WHERE id = $1`, A), w.say()).toEqual({ status: "suspended", status_reason: "rules", phone: true,
      done: true });
    expect(await one(w, SHELL, C), w.say()).toMatchObject({ bio: "", interests: [], languages: [], quiet_hours: null,
      done: true });
    expect(await one(w, SHELL, D), w.say()).toMatchObject({ used: "reached", done: true });
  }), 60_000);

  // §4.2: the opener goes with the chat, between two living people too. An hour before its time a chat or a request is
  // there; half an hour after it, with the job running, it is gone (so that a job one hour late shows); exactly on the
  // hour both answers are right.
  it("empties the opener with the chat at hour 48 and takes a request at hour 384, not earlier", () => story(async (w) => {
    const [A, B, C] = w.everyone as [Person, Person, Person];
    const ab = await w.friends(A, B, "ask_song");
    const asked = (await w.request(A, C))!.id;
    const made = w.m.v;
    const request = "SELECT count(*)::int AS n FROM friend_requests WHERE id = $1";
    const opener = "SELECT opener_asked_by AS by, chat_erased_at IS NOT NULL AS erased FROM friendships WHERE id = $1";
    expect(await one(w, opener, ab), `${w.say()} there to be emptied`).toEqual({ by: A.accountId, erased: false });
    await w.block(A, B);
    const end = w.m.v;
    await w.advance(end + H.erase - 1);
    expect([await one(w, opener, ab), await one(w, MESSAGES, ab)], `${w.say()} gone too early`)
      .toEqual([{ by: A.accountId, erased: false }, { n: 10 }]);
    await w.advance(end + H.erase);
    await w.advance(end + H.erase + 0.5);
    expect([await one(w, opener, ab), await one(w, MESSAGES, ab)], `${w.say()} still there`)
      .toEqual([{ by: null, erased: true }, { n: 0 }]);
    await w.advance(made + H.request - 1);
    expect(await one(w, request, asked), `${w.say()} gone too early`).toEqual({ n: 1 });
    await w.advance(made + H.request + 0.5);
    expect(await one(w, request, asked), `${w.say()} still there`).toEqual({ n: 0 });
  }), 60_000);

  // §5: a room that settles after day 30: the call goes then, the bare row follows, and the account is finished.
  it("finishes an account when its held room settles after day 30", () => story(async (w) => {
    const [A, B] = w.everyone as [Person, Person];
    const ab = await w.friends(A, B);
    const id = (await w.call(ab, A, B, "stuck"))!;
    await w.remove(A);
    await w.advance(w.m.v + H.day30 + 1);
    expect((await one(w, SHELL, A)).done, w.say()).toBe(false);
    await w.settle(id);
    await w.advance(w.m.v + 1);
    expect((await one(w, SHELL, A)).done, w.say()).toBe(true);
    const left = await w.round();
    expect([left.get("calls")!.has(id), left.get("friendships")!.has(ab)], w.say()).toEqual([false, false]);
  }), 60_000);

  // F-T-052-2225: the watcher's busy mark, held by calls of its own on a stand-in connection that the test ends at will.
  it.each(["first ends while the second waits", "second ends first"])(
    "keeps a connection busy until its last call ends: %s", (order) => story(async (w) => {
      const queries: (() => void)[] = [], alarms: (() => void)[] = [];
      const real = { connection: new EventEmitter(), getTransactionStatus: () => "T", release: () => {},
        query: () => new Promise((done) => queries.push(() => done({}))) };
      const job = (await database(w.eyes)).watched({ connect: async () => real } as unknown as Pool,
        () => new Promise<void>((done) => alarms.push(done)));
      const client = await job.connect();
      const call = () => client.query("x");
      const sent = () => new Promise((resolve) => setImmediate(resolve));
      const one = call(), two = call();
      expect(alarms).toHaveLength(1);
      if (order === "second ends first") {
        alarms[0]!();
        await sent();
        queries[1]!();
        await two;
      } else {
        queries[0]!();
        await one;
      }
      const three = call();
      expect(alarms, "a third overlapping call").toHaveLength(2);
      alarms.forEach((heard) => heard());
      await sent();
      queries.forEach((answer) => answer());
      await Promise.all([one, two, three]);
      const lone = call();
      expect(alarms, "a later lone call").toHaveLength(2);
      queries.at(-1)!();
      await lone;
    }), 60_000);
});
