// Question 1: a yes in forced orders, each in both directions. A statement of the test's own connection holds one side.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { mustEndPasses } from "@src/calls/must-end.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import type { Services } from "@src/services.js";
import { sweepTalkRequests } from "@src/talk/end.js";
import { isolatedDatabase } from "@src/test-db.js";

import { act, callsOf, persons, secondSession, server, sleep, statusOf, stored, transaction, waits, type Server, type Suite } from "./kit.js";

const KEY = "SELECT pg_advisory_xact_lock(778, hashtext(current_schema()))";

describe("orders of a yes", () => {
  let suite: Suite;
  let on: Server; // everybody
  let slow: Server; // its INSERT into calls waits for KEY
  let lines: string[] = [];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    await suite.pool.query(`CREATE FUNCTION park_call() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') = 'probe_slow' THEN PERFORM pg_advisory_xact_lock(778, hashtext(current_schema())); END IF;
      RETURN NEW; END $$; CREATE TRIGGER park_call BEFORE INSERT ON calls FOR EACH ROW EXECUTE FUNCTION park_call()`);
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    on = server(suite, "on", (line) => { lines.push(line); });
    slow = server(suite, "slow");
  });
  beforeEach(() => { lines = []; });
  afterEach(() => { expect([on.count.deadlocks, slow.count.deadlocks]).toEqual([0, 0]); });
  afterAll(async () => { await slow?.close(); await on?.close(); await suite?.close(); vi.restoreAllMocks(); });
  const services = () => ({ pool: on.pool, delivery: new Delivery(undefined), config: suite.config }) as unknown as Services;
  const loop = () => mustEndPasses(services(), new AbortController().signal)();
  const live = async (who: string) => (await suite.pool.query(
    "SELECT id FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee)", [who])).rows.length;

  it("two yeses at once, one session and two sessions", async () => {
    for (const other of [false, true]) {
      const [a, b] = await persons(suite, on, 2);
      const b2 = other ? await secondSession(suite, b!) : b!;
      const id = await stored(suite, a!, b!);
      const release = await transaction(suite.pool, (db) => db.query(KEY));
      const first = act(slow, b!, id, "accept").then((r) => r);
      await waits(suite, slow);
      const second = act(on, b2, id, "accept").then((r) => r);
      await waits(suite, on);
      await release("ROLLBACK");
      const [x, y] = [await first, await second];
      console.log(other ? "two sessions" : "one session", x.statusCode, y.statusCode, y.body.slice(0, 60));
      expect(await callsOf(suite, id)).toHaveLength(1);
      expect([x.statusCode, y.statusCode]).toEqual(other ? [200, 409] : [200, y.statusCode]);
    }
  });

  it.each(["cancel", "decline"])("a yes beside a %s, the yes first and last", async (action) => {
    const [a, b] = await persons(suite, on, 2);
    const who = action === "cancel" ? a! : b!;
    const id = await stored(suite, a!, b!);
    const release = await transaction(suite.pool, (db) => db.query(KEY));
    const saying = act(slow, b!, id, "accept").then((r) => r.statusCode);
    await waits(suite, slow);
    const ending = act(on, who, id, action).then((r) => r.statusCode);
    await waits(suite, on);
    await release("ROLLBACK");
    expect([await saying, await ending, await statusOf(suite, id)]).toEqual([200, 409, "accepted"]);

    const [c, d] = await persons(suite, on, 2);
    const next = await stored(suite, c!, d!);
    const hold = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [next]));
    const one = act(on, action === "cancel" ? c! : d!, next, action).then((r) => r.statusCode);
    await waits(suite, on);
    const two = act(slow, d!, next, "accept").then((r) => r.statusCode);
    await waits(suite, slow);
    await hold("ROLLBACK");
    expect([await one, await two]).toEqual([200, 409]);
    expect(await callsOf(suite, next)).toEqual([]);
  });

  it("a yes beside a block, both ways round", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    const release = await transaction(suite.pool, (db) => db.query(KEY));
    const saying = act(slow, b!, id, "accept").then((r) => r.statusCode);
    await waits(suite, slow);
    const blocking = on.people.block(a!, b!).then((r) => r.statusCode);
    expect(await waits(suite, on)).toEqual(["advisory"]);
    await release("ROLLBACK");
    console.log("yes, then block:", await saying, await blocking, await statusOf(suite, id), await callsOf(suite, id));
    await loop();
    expect(await live(a!.accountId)).toBe(0);

    const [c, d] = await persons(suite, on, 2);
    const next = await stored(suite, c!, d!);
    const hold = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [next]));
    const block = on.people.block(d!, c!).then((r) => r.statusCode);
    await waits(suite, on);
    const late = act(slow, d!, next, "accept").then((r) => [r.statusCode, r.body]);
    await waits(suite, slow);
    await hold("ROLLBACK");
    expect([await block, await late]).toEqual([204, [409, '{"error":"conflict"}']]);
    expect(await callsOf(suite, next)).toEqual([]);
  });

  it("a yes beside a sweep: the sweep passes the row; a sweep that has the row first", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    const release = await transaction(suite.pool, (db) => db.query(KEY));
    const saying = act(slow, b!, id, "accept").then((r) => r.statusCode);
    await waits(suite, slow);
    const from = performance.now();
    await sweepTalkRequests(services());
    expect(performance.now() - from).toBeLessThan(500);
    await release("ROLLBACK");
    expect([await saying, await statusOf(suite, id)]).toEqual([200, "accepted"]);
    const [c, d] = await persons(suite, on, 2);
    const next = await stored(suite, c!, d!, { age: "59 seconds" });
    await sleep(1100);
    const hold = await transaction(suite.pool, (db) => db.query(
      "UPDATE talk_requests SET status = 'expired', closed_at = clock_timestamp() WHERE id = $1", [next]));
    const late = act(slow, d!, next, "accept").then((r) => r.statusCode);
    await waits(suite, slow);
    await hold("COMMIT");
    expect(await late).toBe(409);
  });

  // A friend's ring for B at the same moment, and another yes that shares a person.
  it("a yes beside a friend's ring, both ways round", async () => {
    for (const yesFirst of [true, false]) {
      const [a, b, f] = await persons(suite, on, 3);
      const friendshipId = await on.people.enabled(f!, b!);
      const id = await stored(suite, a!, b!);
      const release = await transaction(suite.pool, (db) => db.query(KEY));
      const [first, second] = yesFirst
        ? [() => act(slow, b!, id, "accept"), () => on.people.send("POST", "/v1/calls", f!, { friendshipId })]
        : [() => slow.people.send("POST", "/v1/calls", f!, { friendshipId }), () => act(on, b!, id, "accept")];
      const one = first().then((r) => [r.statusCode, r.body.slice(0, 40)]);
      await waits(suite, slow);
      const two = second().then((r) => [r.statusCode, r.body.slice(0, 40)]);
      await sleep(200);
      await release("ROLLBACK");
      const done = [await one, await two];
      console.log(yesFirst ? "yes parked first" : "ring parked first", JSON.stringify(done), await statusOf(suite, id));
      expect(done.map(([code]) => code)).not.toContain(500);
      expect(await live(b!.accountId)).toBe(1);
      const status = await statusOf(suite, id);
      expect((await callsOf(suite, id)).length).toBe(status === "accepted" ? 1 : 0);
    }
  });

  it("two yeses that share a person: A says yes to C while B says yes to A, both ways round", async () => {
    for (const swap of [false, true]) {
      const [a, b, c] = await persons(suite, on, 3);
      const ab = await stored(suite, a!, b!);
      const ca = await stored(suite, c!, a!);
      const release = await transaction(suite.pool, (db) => db.query(KEY));
      const [one, two] = swap ? [[a!, ca], [b!, ab]] as const : [[b!, ab], [a!, ca]] as const;
      const first = act(slow, one[0], one[1], "accept").then((r) => [r.statusCode, r.body.slice(0, 40)]);
      await waits(suite, slow);
      const second = act(on, two[0], two[1], "accept").then((r) => [r.statusCode, r.body.slice(0, 40)]);
      await sleep(200);
      await release("ROLLBACK");
      console.log("shared person", JSON.stringify([await first, await second]), await statusOf(suite, ab), await statusOf(suite, ca));
      expect(await live(a!.accountId)).toBe(1);
      expect((await callsOf(suite, ab)).length + (await callsOf(suite, ca)).length).toBe(1);
    }
  });

  it("a sign-out while the yes waits for the row: no call", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    const hold = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]));
    const saying = act(on, b!, id, "accept").then((r) => r.statusCode);
    await waits(suite, on);
    await suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [b!.accountId]);
    await hold("ROLLBACK");
    expect([await saying, await callsOf(suite, id)]).toEqual([401, []]);
  });

  it("CANDIDATE 1: a repeat whose sign-in is deleted while it waits for the call row", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    expect((await act(on, b!, id, "accept")).statusCode).toBe(200);
    const [call] = await callsOf(suite, id);
    const hold = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call!.id]));
    const saying = act(on, b!, id, "accept").then((r) => [r.statusCode, r.body.slice(0, 80)]);
    await waits(suite, on);
    await suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [b!.accountId]);
    await hold("ROLLBACK");
    console.log("CANDIDATE 1 repeat after sign-out:", JSON.stringify(await saying));
  });

  it("a repeat after a block, a bar, a suspension, the time, and by the asker", async () => {
    const seen: Record<string, unknown> = {};
    const ways: Record<string, (a: string, b: string, id: string) => Promise<unknown>> = {
      "A blocked B": (a, b) => suite.pool.query("INSERT INTO blocks VALUES ($1, $2)", [a, b]),
      "A barred": (a) => suite.pool.query("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", [a]),
      "A suspended": (a) => suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [a]),
      "time up": (_a, _b, id) => suite.pool.query(`UPDATE calls SET created_at = created_at - interval '1 hour',
        accepted_at = accepted_at - interval '1 hour', planned_end_at = planned_end_at - interval '1 hour' WHERE talk_request_id = $1`, [id]),
    };
    for (const [name, way] of Object.entries(ways)) {
      const [a, b] = await persons(suite, on, 2);
      const id = await stored(suite, a!, b!);
      await act(on, b!, id, "accept");
      await way(a!.accountId, b!.accountId, id).catch((error: Error) => { seen[`${name} setup`] = error.message; });
      lines = [];
      const reply = await act(on, b!, id, "accept");
      seen[name] = [reply.statusCode, reply.body, (await callsOf(suite, id))[0]!.state, lines.filter((line) => line.includes("reason") || line.includes("code")).map((line) => line.slice(0, 200))];
      expect([reply.statusCode, reply.body]).toEqual([409, '{"error":"conflict"}']);
    }
    console.log("REPEATS", JSON.stringify(seen, null, 1));
  });

  it("log lines of refused yeses carry no ids", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    await suite.pool.query("INSERT INTO blocks VALUES ($1, $2)", [a!.accountId, b!.accountId]);
    lines = [];
    expect((await act(on, b!, id, "accept")).body).toBe('{"error":"not_available"}');
    await sleep(100);
    console.log("LOG", lines.join(""));
    for (const line of lines) for (const secret of [id, a!.accountId, b!.accountId]) expect(line).not.toContain(secret);
  });

  it("CANDIDATE 3: a room step that throws skips the sweep of the two", async () => {
    const [a, b, c] = await persons(suite, on, 3);
    const id = await stored(suite, a!, b!);
    const other = await stored(suite, c!, a!);
    await suite.pool.query(`CREATE FUNCTION no_room() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no_room'; END $$;
      CREATE TRIGGER no_room BEFORE INSERT ON room_provisioning FOR EACH ROW EXECUTE FUNCTION no_room()`);
    const reply = await act(on, b!, id, "accept");
    await suite.pool.query("DROP TRIGGER no_room ON room_provisioning; DROP FUNCTION no_room()");
    console.log("CANDIDATE 3:", reply.statusCode, reply.body, "request", await statusOf(suite, id), "other", await statusOf(suite, other),
      "next yes", (await act(on, b!, id, "accept")).statusCode);
  });

  it("CANDIDATE 4: a row that the contract refuses, run out, and a yes or a cancel", async () => {
    const [a, b] = await persons(suite, on, 2);
    for (const age of ["2 minutes", "1 second"]) {
      const id = await stored(suite, a!, b!, { kind: "open", age });
      const yes = await act(on, b!, id, "accept");
      const cancel = await act(on, a!, id, "cancel");
      console.log("CANDIDATE 4", age, yes.statusCode, yes.body, cancel.statusCode, await statusOf(suite, id));
      await suite.pool.query("UPDATE talk_requests SET status = 'expired', closed_at = clock_timestamp() WHERE id = $1 AND status = 'pending'", [id]);
    }
  });
});
