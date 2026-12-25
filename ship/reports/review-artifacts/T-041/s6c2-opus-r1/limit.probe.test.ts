// Question 1 of the brief: what the 3 s limit of the yes leaves behind at each step, and what the app's repeat then does.
// Production pool (createAppPool), real routes. Results are printed; the expectations are the ones that matter.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

import { act, callsOf, persons, server, sleep, statusOf, stored, timedStatus, transaction, waits, type Server, type Suite } from "./kit.js";

describe("the limit of the yes", () => {
  let suite: Suite;
  let yes: Server;
  let on: Server;
  let events: string[] = [];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      events.push(`${body.type}${"request" in body ? `:${body.request.status}` : ""}`);
      return send.call(this, accounts, body, ...rest);
    });
    suite = await isolatedDatabase();
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    yes = server(suite, "yes");
    on = server(suite, "on");
  }, 90_000);
  afterAll(async () => { await yes?.close(); await on?.close(); await suite?.close(); vi.restoreAllMocks(); }, 30_000);
  const print = (name: string, value: unknown) => console.log(`LIMIT ${name} ${JSON.stringify(value)}`);
  const storedNow = async (id: string) => ({ status: await statusOf(suite, id), calls: (await callsOf(suite, id)).map((c) => c.state) });

  it("before the INSERT, at the pair key", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    const end = await transaction(suite.pool, (db) => db.query(`SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq))
      FROM accounts WHERE id = ANY($1)`, [[a!.accountId, b!.accountId]]));
    const first = await timedStatus(() => act(yes, b!, id, "accept"));
    const left = await storedNow(id);
    await end("ROLLBACK");
    const again = await act(yes, b!, id, "accept");
    print("pair key", { first, left, again: again.statusCode });
    expect([first.statusCode, left, again.statusCode]).toEqual([503, { status: "pending", calls: [] }, 200]);
  });

  it("before the INSERT, at the row", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    const end = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]));
    const first = await timedStatus(() => act(yes, b!, id, "accept"));
    const left = await storedNow(id);
    await end("ROLLBACK");
    const again = await act(yes, b!, id, "accept");
    print("row", { first, left, again: again.statusCode });
    expect([first.statusCode, left, again.statusCode]).toEqual([503, { status: "pending", calls: [] }, 200]);
  });

  it("at the key first and then at the INSERT: one limit for both", async () => {
    const [a, b, x] = await persons(suite, on, 3);
    const id = await stored(suite, a!, b!);
    const key = await transaction(suite.pool, (db) => db.query(`SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq))
      FROM accounts WHERE id = ANY($1)`, [[a!.accountId, b!.accountId]]));
    const other = await transaction(suite.pool, (db) => seedPracticeCall(db as never, b!.accountId, x!.accountId));
    const saying = timedStatus(() => act(yes, b!, id, "accept"));
    await sleep(2_000);
    await key("ROLLBACK");
    const first = await saying;
    const left = await storedNow(id);
    await other("ROLLBACK");
    print("key then insert", { first, left });
    expect([first.statusCode, left]).toEqual([503, { status: "pending", calls: [] }]);
    expect(first.ms).toBeLessThan(3_700);
  });

  // A deferred trigger runs inside the COMMIT. `stubborn` goes on sleeping after the server's own timeout, so that the
  // server commits after the client has given up, as a commit does that waits for a slow disk.
  const atCommit = async (stubborn: boolean, work: () => Promise<void>) => {
    await suite.pool.query(`CREATE FUNCTION probe_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      BEGIN PERFORM pg_sleep(8); EXCEPTION WHEN query_canceled THEN
        IF ${stubborn} THEN PERFORM pg_sleep(1.5); ELSE RAISE; END IF; END;
      RETURN NULL; END $$;
      CREATE CONSTRAINT TRIGGER probe_commit AFTER INSERT ON calls DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION probe_commit()`);
    try { await work(); } finally {
      await suite.pool.query("DROP TRIGGER IF EXISTS probe_commit ON calls; DROP FUNCTION IF EXISTS probe_commit()");
    }
  };
  it("at the COMMIT, which the server gives up", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    await atCommit(false, async () => {
      const first = await timedStatus(() => act(yes, b!, id, "accept"));
      print("commit given up", { first, left: await storedNow(id) });
      expect([first.statusCode, await storedNow(id)]).toEqual([503, { status: "pending", calls: [] }]);
    });
    expect((await act(yes, b!, id, "accept")).statusCode).toBe(200);
  });

  it("at the COMMIT, which the server finishes after the client has given up", async () => {
    const [a, b, c] = await persons(suite, on, 3);
    const id = await stored(suite, a!, b!);
    const theirs = await stored(suite, c!, a!);
    await atCommit(true, async () => {
      events = [];
      const first = await timedStatus(() => act(yes, b!, id, "accept"));
      const atOnce = await storedNow(id);
      const from = performance.now();
      while (performance.now() - from < 12_000 && await statusOf(suite, id) === "pending") {
        const busy = await suite.pool.query(`SELECT state, wait_event, left(query, 40) AS query FROM pg_stat_activity
          WHERE application_name = 'probe_yes' AND state <> 'idle'`);
        print("commit running", { at: Math.round(performance.now() - from), rows: busy.rows });
        await sleep(400);
      }
      print("commit stored", { errors: yes.count.errors, first, atOnce, later: await storedNow(id), events, theirs: await statusOf(suite, theirs) });
      expect(first.statusCode).toBe(503);
      expect(await storedNow(id)).toEqual({ status: "accepted", calls: ["accepted"] });
    });
    const again = await act(yes, b!, id, "accept");
    await sleep(200);
    const asker = await on.people.send("GET", `/v1/talk-requests/${id}`, a!);
    print("commit stored, repeat", { again: again.statusCode, sameCall: again.json().id === (await callsOf(suite, id))[0]!.id,
      events, theirs: await statusOf(suite, theirs), asker: asker.json().status, askerHasCall: Boolean(asker.json().callId) });
    expect([again.statusCode, await callsOf(suite, id).then((rows) => rows.length)]).toEqual([200, 1]);
  });

  it("a repeated yes at a held call row, with a block and a closing behind it", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    expect((await act(yes, b!, id, "accept")).statusCode).toBe(200);
    const end = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM calls WHERE talk_request_id = $1 FOR UPDATE", [id]));
    const repeat = timedStatus(() => act(yes, b!, id, "accept"));
    await waits(suite, yes);
    const block = timedStatus(() => on.people.block(a!, b!));
    const all = { repeat: await repeat, block: await block };
    await end("ROLLBACK");
    print("repeat", { ...all, blockStored: (await suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1", [a!.accountId])).rowCount });
  });

  // Each closing is asked once (no `againOn503`), so a 503 is seen.
  it("block and three closings behind a yes that never gets through", async () => {
    const [a, b, x, c] = await persons(suite, on, 4);
    const id = await stored(suite, a!, b!);
    const end = await transaction(suite.pool, (db) => seedPracticeCall(db as never, x!.accountId, b!.accountId));
    const closes = [await on.people.closing(a!), await on.people.closing(b!), await on.people.closing(c!)];
    const saying = timedStatus(() => act(yes, b!, id, "accept"));
    await waits(suite, yes);
    const first = timedStatus(closes[0]!);
    await sleep(200);
    const rest = closes.slice(1).map((close) => timedStatus(close));
    const all = { saying: await saying, closings: [await first, ...await Promise.all(rest)], left: await storedNow(id) };
    await end("ROLLBACK");
    print("three closings", all);
    expect(all.left).toEqual({ status: "withdrawn_closed", calls: [] });
  });
});
