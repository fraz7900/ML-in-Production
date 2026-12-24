// Reviewer's own cases for T-041 S5h (4326f222..80054b21). vitest globals; nothing in src/ is changed.
import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

describe("S5h: every way out around the COMMIT", () => {
  let suite: any, app: any, people: any;
  const lines: string[] = [];
  let close = idleMedia.close as any;
  const media = { ...idleMedia, close: (...args: any[]) => close(...args) } as any;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media, log: (line) => { lines.push(line); } });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => { await app?.close(); await suite?.close(); });
  beforeEach(() => { lines.length = 0; close = idleMedia.close; });

  const stored = async (by: string) => (await suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1", [by])).rowCount;
  const state = async (id: string) => (await suite.pool.query("SELECT state FROM calls WHERE id = $1", [id])).rows[0].state;
  const cleanups = async (id: string) => (await suite.pool.query("SELECT attempts FROM room_cleanup WHERE call_id = $1", [id])).rows;
  const pass = async (id: string) => {
    await suite.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [id]);
    await retryRoomCleanup({ pool: suite.pool, config: suite.config, media, warnRoomCleanup: () => undefined });
  };
  const text = (query: any) => (typeof query === "string" ? query : query.text);
  /** Every client that a request takes from the pool asks `seen` before each statement. */
  const watched = async (seen: (sql: string, run: () => Promise<any>, client: any) => Promise<any>, act: () => Promise<void>,
    onConnect: () => void = () => undefined) => {
    const real = suite.pool.connect.bind(suite.pool);
    const spy = vi.spyOn(suite.pool, "connect").mockImplementation((async (callback?: any) => {
      if (callback) return real(callback);
      onConnect();
      const client = await real();
      const query = client.query.bind(client);
      client.query = (...args: any[]) => typeof args.at(-1) === "function" ? query(...args) : seen(text(args[0]), () => query(...args), client);
      client.once("release", () => undefined);
      const release = client.release;
      client.release = (...args: any[]) => { delete client.query; client.release = release; return release.apply(client, args); };
      return client;
    }) as any);
    try { await act(); } finally { spy.mockRestore(); }
  };

  it("the answer to a COMMIT is lost: never 204, the block stands, the repeat is 204, the room is closed by the next pass", async () => {
    const call = await people.practiceCall();
    let inserted = false, lost = 0;
    await watched(async (sql, run) => {
      const got = await run();
      if (sql.startsWith("INSERT INTO blocks")) inserted = true;
      if (sql === "COMMIT" && inserted && !lost) { lost++; throw Object.assign(new Error("gone"), { code: "08006" }); }
      return got;
    }, async () => {
      const reply = await people.block(call.caller, call.callee);
      console.log("LOST COMMIT ANSWER", reply.statusCode, reply.body);
      expect(reply.statusCode).toBeGreaterThanOrEqual(500);
    });
    expect(lost).toBe(1);
    expect([await stored(call.caller.accountId), await state(call.id), await cleanups(call.id)]).toEqual([1, "ended", [{ attempts: 0 }]]);
    expect(lines.join("")).not.toContain("block_room_close_failed");
    expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
    await pass(call.id);
    expect(await cleanups(call.id)).toEqual([]);
  });

  it.each([["raises", "RAISE 'no'"], ["loses its connection", "PERFORM pg_terminate_backend(pg_backend_pid())"]])(
    "the COMMIT itself %s: not 204, nothing stored, the call goes on", async (_name, act) => {
      const call = await people.practiceCall();
      await suite.pool.query(`CREATE FUNCTION at_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${act}; RETURN NULL; END $$;
        CREATE CONSTRAINT TRIGGER at_commit AFTER INSERT ON blocks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION at_commit()`);
      let reply: any;
      try { reply = await people.block(call.caller, call.callee); }
      finally { await suite.pool.query("DROP TRIGGER at_commit ON blocks; DROP FUNCTION at_commit()"); }
      expect(reply.statusCode).toBeGreaterThanOrEqual(500);
      expect([await stored(call.caller.accountId), await state(call.id), await cleanups(call.id)]).toEqual([0, "accepted", []]);
      expect(lines.join("")).not.toContain("block_room_close_failed");
    });

  it("the pair key is held for longer than a statement may take: not 204, nothing stored", async () => {
    const call = await people.practiceCall();
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [call.caller.accountId]);
      const reply = await people.block(call.caller, call.callee);
      console.log("KEY HELD", reply.statusCode);
      expect(reply.statusCode).toBeGreaterThanOrEqual(500);
    } finally { await holder.query("ROLLBACK"); holder.release(); }
    expect([await stored(call.caller.accountId), await state(call.id)]).toEqual([0, "accepted"]);
  });

  it("the database is away from the COMMIT on: 204, one line for three such blocks, no id, all closed by the next passes", async () => {
    const calls = [await people.practiceCall(), await people.practiceCall(), await people.practiceCall()];
    for (const call of calls) {
      let committed = false;
      await watched(async (sql, run) => {
        const got = await run();
        if (sql === "COMMIT") committed = true;
        return got;
      }, async () => {
        expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
      }, () => { if (committed) throw new Error("timeout exceeded when trying to connect"); });
      expect([await stored(call.caller.accountId), await cleanups(call.id)]).toEqual([1, [{ attempts: 0 }]]);
    }
    console.log("LOG", lines.filter((line) => /blocks|failed/.test(line)).join(""));
    expect(lines.filter((line) => line.includes("block_room_close_failed"))).toEqual(['{"error":"block_room_close_failed"}\n']);
    for (const call of calls) {
      for (const id of [call.id, call.caller.accountId, call.callee.accountId, call.caller.handle]) expect(lines.join("")).not.toContain(id);
      await pass(call.id);
      expect(await cleanups(call.id)).toEqual([]);
    }
  });

  it("the room is tried at once and only after the COMMIT", async () => {
    const call = await people.practiceCall();
    const seen: unknown[] = [];
    close = async (id: string) => { seen.push([id, await stored(call.caller.accountId), await state(id)]); };
    expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
    expect(seen).toEqual([[call.id, 1, "ended"]]);
    expect(await cleanups(call.id)).toEqual([]);
  });

  it("the blocked person gets the same events and reads, whether the room closes, does not, or the first try throws; as after a hang-up", async () => {
    const sent = vi.spyOn(Delivery.prototype, "event");
    const views: string[] = [];
    const statuses: number[] = [];
    for (const way of ["closes", "refuses", "throws", "hangup"]) {
      const call = await people.practiceCall();
      close = way === "refuses" || way === "throws" ? async () => { throw new Error("refused"); } : idleMedia.close;
      if (way === "throws") await suite.pool.query(`CREATE FUNCTION boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'x'; END $$;
        CREATE TRIGGER boom BEFORE UPDATE ON room_cleanup FOR EACH ROW EXECUTE FUNCTION boom()`);
      sent.mockClear();
      try {
        const reply = way === "hangup" ? await people.action(call.caller, call.id, "end") : await people.block(call.caller, call.callee);
        statuses.push(reply.statusCode);
      } finally { if (way === "throws") await suite.pool.query("DROP TRIGGER boom ON room_cleanup; DROP FUNCTION boom()"); }
      await new Promise((done) => setTimeout(done, 100));
      const mine = sent.mock.calls.filter(([accounts]: any) => accounts.includes(call.callee.accountId)).map(([, body]) => body);
      const read = await people.send("GET", `/v1/calls/${call.id}`, call.callee);
      const again = await people.action(call.callee, call.id, "end");
      const body = read.json();
      const plain = JSON.stringify([mine, read.statusCode, body.state, Object.keys(body).sort()]).replaceAll(call.id, "CALL");
      views.push(plain);
      console.log(way, statuses.at(-1), plain, "callee's own end:", again.statusCode);
    }
    sent.mockRestore();
    expect(new Set(views).size).toBe(1);
    expect(statuses).toEqual([204, 204, 204, 200]);
  });

  it("both block each other at once while the room cannot be closed: 204 and 204, one clean-up row", async () => {
    close = async () => { throw new Error("refused"); };
    const call = await people.practiceCall();
    const replies = await Promise.all([people.block(call.caller, call.callee), people.block(call.callee, call.caller)]);
    expect(replies.map((reply: any) => reply.statusCode)).toEqual([204, 204]);
    expect(await cleanups(call.id)).toHaveLength(1);
    expect(lines.join("")).not.toContain("block_room_close_failed");
    console.log("ORDINARY FAILED CLOSE, LOG", lines.filter((line) => line.includes("/v1/blocks") || line.includes("error")).join(""));
  });
});
