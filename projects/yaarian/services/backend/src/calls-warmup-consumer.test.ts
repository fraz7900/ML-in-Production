// T-029 S3b, F-T-029-1423 (D-209): every warm-up reader in calls/** goes through the S2b-1 projection (friendship_warmed), not
// `friendships.warmed_up_at`. A pair that is warm only by the age rule (edge not persisted) rings, accepts and mints like main, and
// a cold pair is refused `not_warmed_up` on every calls/** path. The trigger below un-persists the edge after every call insert, which
// no real flow does (POST writes it in its own transaction); it makes the ring path's read observable.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { EVENT_PROTOCOL } from "./delivery.js";
import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { capturedLog } from "./test-log-lines.js";

const rooms = new Map<string, { nonce: string; sid: string }>();
const media: Media = {
  probe: async (id) => rooms.get(id) ?? null,
  open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
  occupied: async () => true, close: async (id) => { rooms.delete(id); },
  rooms: async () => [], participants: async () => [], remove: async () => undefined,
};

describe.skipIf(skipDbTests)("F-T-029-1423 single warm-up consumer (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  const logged = capturedLog();
  beforeEach(() => { s = new PairLockScenario(suite, {}, media, logged.log); });
  afterEach(async () => { await s.finish(); });

  const post = (user: User, friendshipId: string) => s.send(s.role("setup"), "POST", "/v1/calls", user, { friendshipId });
  const act = (user: User, callId: string, action: string) =>
    s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, user, { callId, action });
  const makeCold = (id: string) => suite.pool.query(
    "UPDATE friendships SET since = clock_timestamp(), warmed_up_at = NULL WHERE id = $1", [id]);

  it("an age-warm pair whose edge is not persisted rings the callee, accepts and mints like main", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [id]);
    await suite.pool.query(`
      CREATE OR REPLACE FUNCTION t1423_unpersist() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN UPDATE friendships SET warmed_up_at = NULL WHERE id = NEW.friendship_id; RETURN NEW; END $$`);
    await suite.pool.query("CREATE TRIGGER t1423 AFTER INSERT ON calls FOR EACH ROW EXECUTE FUNCTION t1423_unpersist()");
    const ring = s.role("ring");
    await ring.app.ready();
    const frames: string[] = [];
    const ws = await ring.app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `${EVENT_PROTOCOL}, ${f!.sessionToken}` } });
    ws.on("message", (data: Buffer) => frames.push(data.toString()));
    try {
      const created = await s.send(ring, "POST", "/v1/calls", v, { friendshipId: id });
      expect(created.statusCode).toBe(201);
      const callId = created.json<{ id: string }>().id;
      await s.until("the ring reaches the callee", async () => frames.some((frame) => frame.includes("call.ringing")), 4_000);
      expect((await act(f!, callId, "accept")).statusCode).toBe(200);
      expect((await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/token`, f)).statusCode).toBe(200);
    } finally {
      ws.terminate();
      await suite.pool.query("DROP TRIGGER IF EXISTS t1423 ON calls");
      await suite.pool.query("DROP FUNCTION IF EXISTS t1423_unpersist()");
    }
  });

  it("a cold pair is refused not_warmed_up by POST", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    await makeCold(id);
    const reply = await post(v!, id);
    expect(reply.statusCode).toBe(409);
    expect(reply.json()).toMatchObject({ error: "not_warmed_up" });
  });

  it("a cold pair is refused not_warmed_up by accept of a ringing call", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const callId = (await post(v!, id)).json<{ id: string }>().id;
    await makeCold(id);
    logged.skip();
    const reply = await act(f!, callId, "accept");
    expect(reply.statusCode).toBe(409);
    // The accept names no reason (D-345); the request's log line does.
    expect(reply.json()).toEqual({ error: "not_accepted" });
    expect(await logged.refusals()).toEqual(["not_warmed_up"]);
  });

  // The single-consumer rule, statically: calls/** reads no `warmed_up_at` and writes warm-up only in POST /v1/calls.
  it("calls/** has no warmed_up_at read and calls warmUp (the edge writer) only in POST", () => {
    const dir = fileURLToPath(new URL("./calls/", import.meta.url));
    const sources = readdirSync(dir).filter((file) => file.endsWith(".ts"))
      .map((file) => readFileSync(`${dir}${file}`, "utf8").split("\n").filter((line) => !/^\s*(\/\/|\*)/.test(line)).join("\n"));
    expect(sources.filter((text) => /warmed_up_at/.test(text))).toEqual([]);
    expect(sources.join("\n").match(/\bwarmUp\(/g) ?? []).toHaveLength(1);
  });
});
