// Reviewer O, T-027: my own probes against the route as built. Each prints what it saw as one line that begins with PROBE.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newOpaqueId } from "@yaarian/shared";

import { expireRingingCalls } from "#src/calls/routes.js";
import { eraseConsentStep } from "#src/safety/erase/consent-step.js";
import { endedForGoodAtSql } from "#src/safety/erase/ended.js";
import type { Person } from "#src/test-call-ends.js";
import { unfriendWorld, type UnfriendWorld } from "#src/safety/test-unfriend.js";

const say = (what: string, seen: unknown) => process.stdout.write(`PROBE ${what}: ${JSON.stringify(seen)}\n`);
const median = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]!;

describe("T-027 probes of reviewer O", { timeout: 180_000 }, () => {
  let w: UnfriendWorld;
  beforeAll(async () => { w = await unfriendWorld({ CONSENT_V3_ENABLED: true, CONSENT_ERA: 1 }); }, 60_000);
  afterAll(async () => { await w?.close(); }, 30_000);

  it("P1 a request with a body", async () => {
    const { x, id } = await w.friends();
    const reply = await w.people.send("DELETE", `/v1/friendships/${id}`, x, { friendshipId: newOpaqueId("fshp"), email: "a@b.c" });
    const beside = await w.people.send("DELETE", "/v1/session", x, { any: 1 });
    say("P1 body on the removal / on DELETE /v1/session", [reply.statusCode, await w.stored(id), beside.statusCode]);
  });

  it("P2 the answer to the COMMIT is lost, then the connection dies before the COMMIT", async () => {
    const call = await w.call("accepted");
    const connect = w.suite.pool.connect.bind(w.suite.pool);
    let lost = 0;
    const spy = vi.spyOn(w.suite.pool, "connect").mockImplementation((async (callback?: Parameters<typeof connect>[0]) => {
      if (callback) return connect(callback);
      const client = await connect();
      const { query, release } = client;
      let marked = false;
      client.query = (async (...args: unknown[]) => {
        const got = await (query as (...all: unknown[]) => Promise<unknown>).apply(client, args);
        const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
        marked ||= text.includes("UPDATE friendships SET removed_at");
        if (text === "COMMIT" && marked && lost++ === 0) throw Object.assign(new Error("gone"), { code: "08006" });
        return got;
      }) as typeof client.query;
      client.release = (error) => { Object.assign(client, { query, release }); release.call(client, error); };
      return client;
    }) as typeof w.suite.pool.connect);
    let first;
    try {
      first = await w.remove(call.caller, call.friendshipId);
    } finally {
      spy.mockRestore();
    }
    const again = await w.remove(call.caller, call.friendshipId);
    say("P2 lost answer: first, stored, call, clean-up, repeat", [first.statusCode, await w.stored(call.friendshipId),
      await w.callState(call.id), await w.cleanups(call.id), again.statusCode]);
    expect([lost, first.statusCode >= 500, again.statusCode]).toEqual([1, true, 204]);

    const other = await w.call("accepted");
    await w.sql(`CREATE FUNCTION o_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_terminate_backend(pg_backend_pid());
      RETURN NULL; END $$`);
    await w.sql(`CREATE CONSTRAINT TRIGGER o_commit AFTER UPDATE ON friendships DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION o_commit()`);
    let died;
    try {
      died = await w.remove(other.caller, other.friendshipId);
    } finally {
      await w.sql("DROP FUNCTION o_commit() CASCADE");
    }
    say("P2 died in COMMIT: answer, stored, call, clean-up", [died.statusCode, await w.stored(other.friendshipId),
      await w.callState(other.id), await w.cleanups(other.id)]);
    expect(died.statusCode).toBeGreaterThanOrEqual(500);
    expect(await w.stored(other.friendshipId)).toEqual({ removed: false, consents: 2 });
    expect(await w.callState(other.id)).toBe("accepted");
  });

  it("P3 an id of two other people: at once although every key of theirs is held, and nothing written", async () => {
    const { caller: x, callee: y, friendshipId: id } = await w.call("accepted");
    const stranger = await w.people.person();
    const holder = await w.suite.pool.connect();
    const all = () => w.sql(`SELECT (SELECT string_agg(f::text, '') FROM friendships f WHERE id = $1) AS f, (SELECT string_agg(c::text, '' ORDER BY account_id)
      FROM consents c WHERE friendship_id = $1) AS c, (SELECT string_agg(k::text, '') FROM calls k WHERE friendship_id = $1) AS k`, [id]);
    const before = await all();
    let took = 0;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = ANY($1)", [[x.accountId, y.accountId, stranger.accountId]]);
      await holder.query("SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)", [[x.accountId, y.accountId]]);
      const began = performance.now();
      const reply = await w.remove(stranger, id);
      took = performance.now() - began;
      expect([reply.statusCode, reply.body]).toEqual([204, ""]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect(await all()).toEqual(before);
    say("P3 ms while every key was held", Math.round(took));
    expect(took).toBeLessThan(1_000);
  });

  it("P4 a call past its deadline ends as it would have, not as a hang-up; and the clean-up is one", async () => {
    const ringing = await w.call("ringing");
    await w.people.ringOut(w.suite.pool, ringing.id);
    const from = w.events.mock.calls.length;
    const reply = await w.remove(ringing.callee, ringing.friendshipId);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const words = w.events.mock.calls.slice(from).filter(([, b]) => /^call\./.test(b.type)).map(([to, b]) => [to.length, b.type]);
    say("P4 ring run out: answer, state, events", [reply.statusCode, await w.callState(ringing.id), words]);
    expect(await w.callState(ringing.id)).toBe("expired");
  });

  it("P5 what the caller who kept an id can time", async () => {
    const times: Record<string, number[]> = { blocked: [], closed: [], suspended: [], live: [], repeat: [], unknown: [] };
    for (let i = 0; i < 15; i++) {
      for (const kind of ["blocked", "closed", "suspended", "live"] as const) {
        const { x, y, id } = await w.friends();
        if (kind === "blocked") await w.people.block(y, x);
        if (kind === "closed") await w.people.send("DELETE", "/v1/account", y);
        if (kind === "suspended") await w.sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [y.accountId]);
        const time = async (into: number[], of: string) => {
          const began = performance.now();
          expect((await w.remove(x, of)).statusCode).toBe(204);
          into.push(performance.now() - began);
        };
        await time(times[kind]!, id);
        if (kind === "closed") await time(times.repeat!, id);
        if (kind === "blocked") await time(times.unknown!, newOpaqueId("fshp"));
      }
    }
    say("P5 median ms", Object.fromEntries(Object.entries(times).map(([k, v]) => [k, Number(median(v).toFixed(1))])));
    say("P5 min and max ms", Object.fromEntries(Object.entries(times).map(([k, v]) => [k, [Math.min(...v).toFixed(1), Math.max(...v).toFixed(1)]])));
  });

  it("P6 what U5 does not ask: the friend's other answers and the v3 socket", async () => {
    const seen: unknown[] = [];
    for (const how of ["block", "removal"] as const) {
      const { x, y, id } = await w.friends();
      for (const who of [x, y]) await w.people.send("PUT", "/v1/me/profile", who, { interests: ["chess"], languages: ["en"] });
      const frames: string[] = [];
      const socket = await w.app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v3, ${y.sessionToken}` } });
      socket.on("message", (data: Buffer) => frames.push((JSON.parse(data.toString()) as { type: string }).type));
      await (how === "block" ? w.people.block(x, y) : w.remove(x, id));
      const get = async (url: string) => (await w.people.send("GET", url, y)).statusCode;
      const found = (await w.people.send("GET", "/v1/discovery?languages=en&interests=chess", y)).body.includes(x.accountId);
      await new Promise((resolve) => setTimeout(resolve, 300));
      seen.push({ how, profile: await get(`/v1/profiles/${x.accountId}`), discovery: found, frames,
        request: (await w.people.send("POST", "/v1/friend-requests", y, { to: x.accountId, introPromptId: "new_here" })).statusCode });
      socket.terminate();
    }
    say("P6", seen);
  });

  it("P7 storm: everything at once on one pair, forty times", async () => {
    const codes: Record<string, Record<string, number>> = {};
    const bad: unknown[] = [];
    w.lines.length = 0;
    const deadlocks = async () => (await w.sql<{ n: number }>("SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()"))[0]!.n;
    const before = await deadlocks();
    for (let round = 0; round < 40; round++) {
      const { caller: x, callee: y, friendshipId: id, id: callId } = await w.call(round % 2 ? "accepted" : "ringing");
      if (round % 5 === 0) await w.people.ringOut(w.suite.pool, callId).catch(() => undefined);
      const consent = (by: Person, enabled: boolean) => w.people.send("PUT", `/v1/friendships/${id}/call-consent`, by, { friendshipId: id, enabled });
      const acts: [string, () => PromiseLike<unknown>][] = [
        ["remove x", () => w.remove(x, id)], ["remove y", () => w.remove(y, id)],
        ["consent off", () => consent(y, false)], ["consent on", () => consent(x, true)],
        ["hang-up", () => w.people.action(y, callId, round % 2 ? "end" : "decline")],
        ["accept", () => w.people.action(y, callId, "accept")],
        ["message", () => w.people.send("POST", `/v1/friendships/${id}/messages`, y, { friendshipId: id, text: "late" })],
        ["new call", () => w.people.send("POST", "/v1/calls", x, { friendshipId: id })],
        ["token", () => w.people.send("POST", `/v1/calls/${callId}/token`, x)],
        ["settings off", () => w.people.send("PUT", "/v1/me/call-settings", y, { receiveCalls: false, quietHours: null })],
        ["ring sweep", () => expireRingingCalls({ pool: w.suite.pool, config: w.config, delivery: { event() {}, standard() {}, voip() {} } } as never)],
        ["erase step", () => eraseConsentStep(w.suite.pool, id, 1)],
        ...(round % 3 === 0 ? [["block", () => w.people.block(y, x)] as [string, () => PromiseLike<unknown>]] : []),
        ...(round % 4 === 0 ? [["close y", () => w.people.send("DELETE", "/v1/account", y)] as [string, () => PromiseLike<unknown>]] : []),
      ];
      await Promise.all(acts.map((one) => ({ one, at: Math.random() })).sort((a, b) => a.at - b.at).map(async ({ one: [name, act] }) => {
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 25));
        let word: string;
        try {
          const got = await act() as { statusCode?: number; status?: string } | undefined;
          word = String(got?.statusCode ?? got?.status ?? "done");
        } catch (error) {
          word = `threw ${(error as { code?: string }).code ?? (error as Error).message}`;
        }
        (codes[name] ??= {})[word] = (codes[name]![word] ?? 0) + 1;
      }));
      const [state] = await w.sql<Record<string, unknown>>(`SELECT (SELECT removed_at IS NOT NULL FROM friendships WHERE id = $1) AS removed,
        (SELECT count(*)::int FROM consents WHERE friendship_id = $1) AS consents,
        (SELECT count(*)::int FROM calls WHERE friendship_id = $1 AND state IN ('ringing','accepted')) AS live`, [id]);
      if (JSON.stringify(state) !== JSON.stringify({ removed: true, consents: 0, live: 0 })) bad.push({ round, ...state });
    }
    say("P7 answers", codes);
    say("P7 bad ends, new deadlocks, lines", [bad, await deadlocks() - before, [...new Set(w.lines.map((l) => /"error":"[^"]*"/.exec(l)?.[0]))]]);
    expect(bad).toEqual([]);
  });

  it("P8 the closing of the friend's account waits for a removal under way and the other way round", async () => {
    for (const first of ["removal", "closing"] as const) {
      const { caller: x, callee: y, friendshipId: id, id: callId } = await w.call("accepted");
      const both = first === "removal"
        ? [w.remove(x, id), w.people.send("DELETE", "/v1/account", y)] : [w.people.send("DELETE", "/v1/account", y), w.remove(x, id)];
      const codes = (await Promise.all(both)).map((reply) => reply.statusCode);
      const [row] = await w.sql(`SELECT f.removed_at IS NOT NULL AS removed, a.status, f.removed_at > a.closed_at AS removed_later,
        ${endedForGoodAtSql("f")} = LEAST(a.closed_at, f.removed_at) AS end_is_the_first
        FROM friendships f JOIN accounts a ON a.id = $2 WHERE f.id = $1`, [id, y.accountId]);
      say(`P8 ${first} first`, [codes, row, await w.callState(callId)]);
      expect(await w.callState(callId)).toBe("ended");
    }
  });

  it("P9 the friend's later look at the ended call is the one after a hang-up", async () => {
    const look = async (end: "removal" | "hang-up") => {
      const { caller: x, callee: y, friendshipId, id } = await w.call("accepted");
      await (end === "removal" ? w.remove(x, friendshipId) : w.people.action(x, id, "end"));
      const texts = [];
      for (const reply of [await w.people.send("GET", `/v1/calls/${id}`, y), await w.people.action(y, id, "end"), await w.people.action(x, id, "end")]) {
        texts.push(`${reply.statusCode} ${reply.body.replace(/(call|acct|fshp)_[\w-]+/g, "$1").replace(/\d{4}-[\dT:.-]+Z/g, "time")}`);
      }
      return texts;
    };
    const [a, b] = [await look("removal"), await look("hang-up")];
    say("P9 same", JSON.stringify(a) === JSON.stringify(b));
    expect(a).toEqual(b);
  });

  it("P10 storm: a talk request accepted beside the removal, twenty times", async () => {
    const codes: Record<string, number> = {};
    for (let round = 0; round < 20; round++) {
      const { x, y, id } = await w.friends();
      await w.sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
        [[x.accountId, y.accountId]]);
      for (const who of [x, y]) await w.people.send("PUT", "/v1/me/practice", who, { requestsOn: true });
      const asked = await w.people.send("POST", "/v1/talk-requests", x,
        { to: y.accountId, kind: "practice", language: "en", promptId: "practice_short", idempotencyKey: randomUUID() });
      const request = asked.json<{ id?: string }>().id ?? "none";
      const accept = () => w.people.send("POST", `/v1/talk-requests/${request}/actions`, y, { requestId: request, action: "accept" });
      const [yes, gone] = await Promise.all(round % 2 ? [accept(), w.remove(x, id)] : [w.remove(x, id).then(async (r) => r), accept()].reverse());
      const [{ live }] = await w.sql<{ live: number }>(`SELECT count(*)::int AS live FROM calls WHERE state = 'accepted'
        AND caller IN ($1, $2)`, [x.accountId, y.accountId]) as [{ live: number }];
      const word = `asked ${asked.statusCode} accept ${yes!.statusCode} removal ${gone!.statusCode} live ${live}`;
      codes[word] = (codes[word] ?? 0) + 1;
    }
    // The control: the same accept with no removal beside it.
    const { x, y } = await w.friends();
    await w.sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      [[x.accountId, y.accountId]]);
    for (const who of [x, y]) await w.people.send("PUT", "/v1/me/practice", who, { requestsOn: true });
    const asked = await w.people.send("POST", "/v1/talk-requests", x,
      { to: y.accountId, kind: "practice", language: "en", promptId: "practice_short", idempotencyKey: randomUUID() });
    const { id } = asked.json<{ id: string }>();
    const alone = await w.people.send("POST", `/v1/talk-requests/${id}/actions`, y, { requestId: id, action: "accept" });
    say("P10 control: accept with no removal", alone.statusCode);
    say("P10", codes);
  });
});
