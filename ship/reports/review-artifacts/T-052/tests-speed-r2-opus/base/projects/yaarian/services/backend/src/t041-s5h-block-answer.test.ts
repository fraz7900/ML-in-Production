// T-041 S5h (D-472): a stored block answers 204, whatever becomes of the call's room.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { Delivery } from "./delivery.js";
import { idleMedia } from "./pair-lock-harness.js";
import { liveKitMedia, retryRoomCleanup, type Media } from "./rooms/media.js";
import { callPeople } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("T-041 S5h a stored block answers 204 (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const lines: string[] = [];
  // How a room is closed: each test sets it.
  let close: Media["close"] = idleMedia.close;
  const media: Media = { ...idleMedia, close: (...args) => close(...args) };
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: { ...suite.config, ROOM_CLEANUP_ALERT_ATTEMPTS: 2 }, pool: suite.pool,
      redisPrefix: suite.redisPrefix, media, log: (line) => { lines.push(line); } });
    people = callPeople(app, suite.pool);
  }, 20_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 20_000);

  const cleanups = async (id: string) =>
    (await suite.pool.query<{ attempts: number }>("SELECT attempts FROM room_cleanup WHERE call_id = $1", [id])).rows;
  const callState = async (id: string) =>
    (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [id])).rows[0]!.state;
  const blocks = async (by: string) => (await suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1", [by])).rowCount;
  const failing = async (event: "INSERT" | "UPDATE", act: () => Promise<void>) => {
    await suite.pool.query(`CREATE FUNCTION s5h_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 's5h'; END $$;
      CREATE TRIGGER s5h BEFORE ${event} ON room_cleanup FOR EACH ROW EXECUTE FUNCTION s5h_fail()`);
    try {
      await act();
    } finally {
      await suite.pool.query("DROP TRIGGER s5h ON room_cleanup; DROP FUNCTION s5h_fail()");
    }
  };

  // null: LiveKit never answers. 2.5 s is longer than one request to it may take.
  it.each([["refuses", 0, 500], ["is slow", 2_500, 200], ["is silent", null, 0]] as const)(
    "LiveKit %s: 204, the block stands, and the recorded clean-up is done later", async (_name, ms, status) => {
      const server = createServer((request, response) => {
        request.resume();
        if (ms !== null) setTimeout(() => { response.statusCode = status; response.end("{}"); }, ms);
      });
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
      close = liveKitMedia({ ...suite.config, LIVEKIT_URL: url }).close;
      const call = await people.practiceCall();
      let warned = 0;
      const pass = async () => {
        await suite.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
        await retryRoomCleanup({ pool: suite.pool, config: { ...suite.config, ROOM_CLEANUP_ALERT_ATTEMPTS: 2 }, media,
          warnRoomCleanup: () => { warned++; } });
      };
      try {
        expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
        expect([await blocks(call.caller.accountId), await callState(call.id)]).toEqual([1, "ended"]);
        expect(await cleanups(call.id)).toEqual([{ attempts: 1 }]);
        expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
        expect(await cleanups(call.id)).toEqual([{ attempts: 1 }]);
        await pass();
        expect([warned, await cleanups(call.id)]).toEqual([1, [{ attempts: 2 }]]);
        close = idleMedia.close;
        await pass();
        expect(await cleanups(call.id)).toEqual([]);
      } finally {
        server.closeAllConnections();
        server.close();
      }
    });

  it("waits for the first try to close the room, with block.applied already sent", async () => {
    const sent = vi.spyOn(Delivery.prototype, "event");
    let release = () => {};
    let tried = false;
    close = () => new Promise<void>((done) => { tried = true; release = done; });
    const call = await people.practiceCall();
    let answered = false;
    const reply = people.block(call.caller, call.callee).then((got) => { answered = true; return got.statusCode; });
    try {
      await expect.poll(() => tried).toBe(true);
      await expect.poll(() => sent.mock.calls.some(([, body]) => body.type === "block.applied")).toBe(true);
      expect(answered).toBe(false);
    } finally {
      release();
      sent.mockRestore();
    }
    expect(await reply).toBe(204);
  });

  // The write that postpones the clean-up fails, so the first try throws after the block's COMMIT.
  it("answers 204 and logs one fixed line when the first try itself fails", async () => {
    close = async () => { throw new Error("refused"); };
    const call = await people.practiceCall();
    await failing("UPDATE", async () => {
      expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
    });
    expect([await blocks(call.caller.accountId), await cleanups(call.id)]).toEqual([1, [{ attempts: 0 }]]);
    expect(lines.filter((line) => line.includes("block_room_close_failed")))
      .toEqual(['{"error":"block_room_close_failed"}\n']);
  });

  it("a block that could not be stored answers as before and leaves the call", async () => {
    const call = await people.practiceCall();
    await failing("INSERT", async () => {
      const reply = await people.block(call.caller, call.callee);
      expect([reply.statusCode, reply.json()]).toEqual([500, { error: "internal" }]);
    });
    expect([await blocks(call.caller.accountId), await callState(call.id)]).toEqual([0, "accepted"]);
  });

  // "Stored" is what the COMMIT said, not that it was tried (F-T-041-1961).
  it.each([["raises", "RAISE 's5h'"], ["loses its connection", "PERFORM pg_terminate_backend(pg_backend_pid())"]])(
    "does not answer 204 when the COMMIT itself %s: nothing is stored and the call goes on", async (_, act) => {
      const call = await people.practiceCall();
      lines.length = 0;
      await suite.pool.query(`CREATE FUNCTION s5h_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${act}; RETURN NULL; END $$;
        CREATE CONSTRAINT TRIGGER s5h_commit AFTER INSERT ON blocks DEFERRABLE INITIALLY DEFERRED
          FOR EACH ROW EXECUTE FUNCTION s5h_commit()`);
      try {
        expect((await people.block(call.caller, call.callee)).statusCode).toBeGreaterThanOrEqual(500);
      } finally {
        await suite.pool.query("DROP TRIGGER s5h_commit ON blocks; DROP FUNCTION s5h_commit()");
      }
      expect([await blocks(call.caller.accountId), await callState(call.id), await cleanups(call.id)])
        .toEqual([0, "accepted", []]);
      expect(lines.join("")).not.toContain("block_room_close_failed");
    });

  it("does not answer 204 when the answer to the COMMIT is lost: the block stands, and the repeat is 204", async () => {
    const call = await people.practiceCall();
    const connect = suite.pool.connect.bind(suite.pool);
    let lost = 0;
    const spy = vi.spyOn(suite.pool, "connect").mockImplementation((async (callback?: Parameters<typeof connect>[0]) => {
      if (callback) return connect(callback);
      const client = await connect();
      const { query, release } = client;
      let inserted = false;
      client.query = (async (...args: unknown[]) => {
        const got = await (query as (...all: unknown[]) => Promise<unknown>).apply(client, args);
        const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
        inserted ||= text.includes("INSERT INTO blocks");
        if (text === "COMMIT" && inserted && lost++ === 0) throw Object.assign(new Error("gone"), { code: "08006" });
        return got;
      }) as typeof client.query;
      client.release = (error) => { Object.assign(client, { query, release }); release.call(client, error); };
      return client;
    }) as typeof suite.pool.connect);
    try {
      expect((await people.block(call.caller, call.callee)).statusCode).toBeGreaterThanOrEqual(500);
    } finally {
      spy.mockRestore();
    }
    expect([lost, await blocks(call.caller.accountId), await callState(call.id), await cleanups(call.id)])
      .toEqual([1, 1, "ended", [{ attempts: 0 }]]);
    expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
  });
});
