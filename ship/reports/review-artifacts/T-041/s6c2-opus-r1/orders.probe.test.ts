// Questions 2, 3 and 5 of the brief: the new points beside each other, orders that accept-beside.test.ts does not force,
// and the two behaviours the builder names. The kit is the one of the review before.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { RateLimiter } from "@src/limits.js";
import { isolatedDatabase } from "@src/test-db.js";

import { act, ask, callsOf, persons, server, sleep, statusOf, stored, transaction, waits, type Server, type Suite } from "./kit.js";

describe("orders beside a yes", () => {
  let suite: Suite;
  let yes: Server;
  let on: Server;
  let slow: Server;
  let roomThrows = false;
  const lines: string[] = [];
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    // The server `slow` stops before it writes a request, until the test lets go of the key.
    await run(`CREATE FUNCTION probe_park() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') = 'probe_slow' THEN
        PERFORM pg_advisory_xact_lock(778, hashtext(current_schema())); END IF;
      RETURN NEW; END $$;
      CREATE TRIGGER probe_park BEFORE INSERT OR UPDATE ON talk_requests FOR EACH ROW EXECUTE FUNCTION probe_park();
      CREATE FUNCTION probe_room() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF current_setting('application_name') = 'probe_roomless' THEN RAISE 'no_room'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER probe_room BEFORE INSERT ON room_provisioning FOR EACH ROW EXECUTE FUNCTION probe_room()`);
    yes = server(suite, "yes", (line) => { lines.push(line); });
    on = server(suite, "on");
    slow = server(suite, "slow");
  }, 90_000);
  afterAll(async () => {
    for (const one of [yes, on, slow]) await one?.close();
    await suite?.close();
    vi.restoreAllMocks();
  }, 30_000);
  const print = (name: string, value: unknown) => console.log(`ORDER ${name} ${JSON.stringify(value)}`);
  const key = () => transaction(suite.pool, (db) => db.query("SELECT pg_advisory_xact_lock(778, hashtext(current_schema()))"));
  const said = (reply: { statusCode: number; json(): { error?: string } }) =>
    reply.statusCode < 300 ? `${reply.statusCode}` : `${reply.statusCode} ${reply.json().error}`;

  // Section 9: "beside a create of either person: at most the row of A's old request". The create first.
  it("a late yes behind a create of the asker that ends the same run-out request", async () => {
    const [a, b, c] = await persons(suite, on, 3);
    const id = await stored(suite, a!, b!, { age: "2 minutes" });
    const end = await key();
    const creating = ask(slow, a!, c!);
    const create = Promise.resolve(creating);
    await waits(suite, slow);
    const saying = Promise.resolve(act(yes, b!, id, "accept"));
    const kind = await waits(suite, yes);
    await end("ROLLBACK");
    const got = { waits: kind, create: said(await create), yes: said(await saying), status: await statusOf(suite, id), calls: await callsOf(suite, id) };
    print("late yes behind the asker's create", got);
    expect(got).toEqual({ waits: ["transactionid"], create: "201", yes: "409 conflict", status: "expired", calls: [] });
  });

  it("a late yes behind the asked person's own create to the asker", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!, { age: "2 minutes" });
    const end = await key();
    const create = Promise.resolve(ask(slow, b!, a!));
    await waits(suite, slow);
    const saying = Promise.resolve(act(yes, b!, id, "accept"));
    const kind = await waits(suite, yes);
    await end("ROLLBACK");
    const got = { waits: kind, create: said(await create), yes: said(await saying), status: await statusOf(suite, id) };
    print("late yes behind B's create to A", got);
    expect(got).toEqual({ waits: ["transactionid"], create: "201", yes: "409 conflict", status: "expired" });
  });

  it("the asked person's create to the asker behind a yes", async () => {
    const [a, b, c] = await persons(suite, on, 3);
    const id = await stored(suite, a!, b!);
    const end = await key();
    const saying = Promise.resolve(act(slow, b!, id, "accept"));
    await waits(suite, slow);
    const crossed = said(await ask(on, b!, a!));
    const asker = said(await ask(on, a!, c!));
    await end("ROLLBACK");
    const got = { crossed, asker, yes: said(await saying) };
    // Question 5: what the asker's own second create reads, now that the call runs.
    const after = said(await ask(on, a!, c!));
    print("creates while a yes is being stored", { ...got, after });
    expect(got).toEqual({ crossed: "409 conflict", asker: "409 conflict", yes: "200" });
    expect(after).toBe("409 conflict");
  });

  // Question 2: the new points together.
  it("a run-out request that the contract refuses, said yes to by somebody who signed out while waiting", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!, { age: "2 minutes", kind: "open" });
    const end = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]));
    const saying = Promise.resolve(act(yes, b!, id, "accept"));
    await waits(suite, yes);
    await run("DELETE FROM sessions WHERE account_id = $1", b!.accountId);
    await end("ROLLBACK");
    const got = { yes: said(await saying), status: await statusOf(suite, id) };
    print("2074 with 2087", got);
    expect(got).toEqual({ yes: "401 unauthorized", status: "pending" });
  });

  it("a repeat after a sign-out whose call is over time leaves the call to the loop", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    expect((await act(yes, b!, id, "accept")).statusCode).toBe(200);
    const end = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM calls WHERE talk_request_id = $1 FOR UPDATE", [id]));
    const saying = Promise.resolve(act(yes, b!, id, "accept"));
    await waits(suite, yes);
    await run("DELETE FROM sessions WHERE account_id = $1", b!.accountId);
    await end("ROLLBACK");
    const got = { yes: said(await saying), calls: (await callsOf(suite, id)).map((call) => call.state) };
    print("2087", got);
    expect(got).toEqual({ yes: "401 unauthorized", calls: ["accepted"] });
  });

  it("the room throws while another open request of the two is one that the contract refuses", async () => {
    const roomless = server(suite, "roomless", (line) => { lines.push(line); });
    roomThrows = true;
    try {
      const [a, b, c, d] = await persons(suite, on, 4);
      const id = await stored(suite, a!, b!);
      const odd = await stored(suite, c!, a!, { kind: "open" });
      const plain = await stored(suite, d!, b!);
      const got = { yes: said(await act(roomless, b!, id, "accept")), odd: await statusOf(suite, odd), plain: await statusOf(suite, plain) };
      const again = said(await act(yes, b!, id, "accept"));
      await sleep(100);
      print("2088 with 2074", { ...got, again, logged: lines.filter((line) => line.includes("talk_event_failed")).length, roomThrows });
      expect(got).toEqual({ yes: "500 internal", odd: "withdrawn_call", plain: "withdrawn_call" });
      expect(again).toBe("200");
    } finally { await roomless.close(); }
  });

  // Question 5: the closed person's own yes, behind the closing and afterwards.
  it("the closed person's own yes: behind the closing, and a moment later", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    const close = await on.people.closing(b!);
    const slowClose = await slow.people.closing(b!);
    void close;
    const end = await key();
    const closing = Promise.resolve(slowClose());
    await waits(suite, slow);
    const saying = Promise.resolve(act(yes, b!, id, "accept"));
    const kind = await waits(suite, yes);
    await end("ROLLBACK");
    const got = { waits: kind, closing: said(await closing), yes: said(await saying), later: said(await act(yes, b!, id, "accept")) };
    print("own yes behind the own closing", got);
    expect([got.closing, got.yes, got.later]).toEqual(["201", "409 conflict", "401 unauthorized"]);
  });

  it("no deadlock was seen", () => {
    void randomUUID;
    expect([yes.count.deadlocks, on.count.deadlocks, slow.count.deadlocks]).toEqual([0, 0, 0]);
  });
});
