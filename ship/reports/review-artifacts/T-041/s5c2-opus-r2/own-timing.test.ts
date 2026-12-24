// REVIEW T-041 S5c2 round 2: random timings against the 4 seconds, and where a cut-off can land. PART picks a third of the rounds.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { RoomServiceClient } from "livekit-server-sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { liveKitMedia, retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const PART = Number(process.env.PART ?? 0);
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
// A small generator with a fixed start, so that a red round can be run again.
let seed = 1_000 + PART;
const random = () => { seed = (seed * 48_271) % 2_147_483_647; return seed / 2_147_483_647; };
const between = (low: number, high: number) => Math.round(low + random() * (high - low));

describe("the four seconds", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  const servers: Server[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    services = { pool: suite.pool, config: suite.config, delivery: new Delivery(undefined), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
  }, 30_000);
  afterAll(async () => {
    for (const server of servers) { server.closeAllConnections(); server.close(); }
    await app?.close();
    await suite?.close();
  }, 30_000);

  // `status` may answer another status for a method; `ms` is asked for each request.
  const liveKit = async (name: string, sid: string, ms: () => number, status: (method: string) => number = () => 200) => {
    const asked: string[] = [];
    let there = true;
    const server = createServer((request, response) => {
      const method = request.url!.split("/").pop()!;
      asked.push(method);
      request.resume();
      setTimeout(() => {
        if (method === "DeleteRoom") there = false;
        response.statusCode = status(method);
        response.end(JSON.stringify(response.statusCode === 404 ? { code: "not_found" } : response.statusCode !== 200 ? { code: "internal" }
          : method === "ListRooms" ? { rooms: there ? [{ name, sid, metadata: "n" }] : [] } : {}));
      }, ms());
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    servers.push(server);
    return { asked, media: liveKitMedia({ ...suite.config, LIVEKIT_URL: `ws://127.0.0.1:${(server.address() as AddressInfo).port}` }) };
  };
  const seeded = async (kind: string) => {
    const [sid, nonce] = [`RM_${randomUUID()}`, newOpaqueId("room")];
    const call = await people.practiceCall({ roomSid: sid, roomNonce: nonce });
    await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3),($1,$4,$5)",
      [call.id, call.caller.accountId, newOpaqueId("cp"), call.callee.accountId, newOpaqueId("cp")]);
    await suite.pool.query("DELETE FROM room_cleanup");
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2)", [call.id, kind.includes("stale") ? sid : null]);
    if (kind.includes("pending")) {
      await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,$2,'repair','released')", [call.id, newOpaqueId("room")]);
    }
    return { id: call.id, sid };
  };
  const record = async (id: string) => (await suite.pool.query(`SELECT attempts, retry_at > clock_timestamp() + interval '3 seconds' AS paused
    FROM room_cleanup WHERE call_id = $1`, [id])).rows[0] as { attempts: number; paused: boolean } | undefined;
  const KINDS = ["stale", "whole", "pending stale", "pending whole"];

  it("random timings: no request begins 4 s after the row was taken, each is asked in the same turn, and a cut pauses", async () => {
    const lines: string[] = [];
    let cut = 0;
    for (let round = 0; round < 10; round++) {
      const kind = KINDS[(round + PART) % KINDS.length]!;
      const call = await seeded(kind);
      const [low, high] = random() < 0.5 ? [500, 1_100] : [900, 1_300];
      const lk = await liveKit(call.id, call.sid, () => between(low, high));
      const reply = between(0, 480);
      let taken = 0;
      let done = 0;
      const pool = { query: suite.pool.query.bind(suite.pool), connect: async () => {
        const client = await suite.pool.connect();
        return { release: (error?: Error) => { done = performance.now(); client.release(error); }, query: async (text: string, values?: unknown[]) => {
          const result = await client.query(text, values);
          if (text.includes("FOR NO KEY UPDATE")) { taken = performance.now(); await sleep(reply); }
          return result;
        } };
      } } as unknown as Services["pool"];
      // `turn` is true only until the first microtask after a look at the clock.
      let turn = false;
      const now = performance.now.bind(performance);
      const starts: Array<{ method: string; at: number; asked: boolean }> = [];
      const clock = vi.spyOn(performance, "now").mockImplementation(() => { turn = true; queueMicrotask(() => { turn = false; }); return now(); });
      const real = globalThis.fetch;
      const fetched = vi.spyOn(globalThis, "fetch").mockImplementation((url, options) => {
        starts.push({ method: String(url).split("/").pop()!, asked: turn, at: Math.round(now() - taken) });
        return real(url as string, options);
      });
      const sign = RoomServiceClient.prototype.authHeader;
      const signed = vi.spyOn(RoomServiceClient.prototype, "authHeader").mockImplementation(async function (this: RoomServiceClient, ...args) {
        if (random() < 0.3) await sleep(between(50, 600));
        return sign.apply(this, args);
      });
      try { await retryRoomCleanup({ ...services, media: lk.media, pool }); } finally { signed.mockRestore(); fetched.mockRestore(); clock.mockRestore(); }
      const after = await record(call.id);
      lines.push(`${kind} reply+${reply} last=${starts.at(-1)?.at} held=${Math.round(done - taken)} n=${starts.length} ${JSON.stringify(after ?? "done")}`);
      if (after) cut++;
      expect(starts.length).toBeGreaterThan(0);
      expect(starts.filter((start) => start.at >= 4_000 || !start.asked)).toEqual([]);
      expect([undefined, 0]).toContain(after?.attempts);
      if (after) expect(after.paused).toBe(true);
      expect(done - taken).toBeLessThan(6_200);
    }
    console.log(`${lines.join("\n")}\ncut ${cut} of ${lines.length}`);
  });

  it.each(KINDS)("%s: DeleteRoom answers 404 and the confirming look is late: a pause, no attempt, the record stays", async (kind) => {
    const call = await seeded(kind);
    const lk = await liveKit(call.id, call.sid, () => 0, (method) => method === "DeleteRoom" ? 404 : 200);
    const clock = vi.spyOn(performance, "now").mockImplementation(() => lk.asked.includes("DeleteRoom") ? 3_600 : 0);
    try { await retryRoomCleanup({ ...services, media: lk.media }); } finally { clock.mockRestore(); }
    expect(lk.asked.at(-1)).toBe("DeleteRoom");
    expect(await record(call.id)).toEqual({ attempts: 0, paused: true });
  });

  it.each(KINDS)("%s: LiveKit itself fails in time: one attempt, no pause", async (kind) => {
    const call = await seeded(kind);
    const lk = await liveKit(call.id, call.sid, () => 0, () => 500);
    await retryRoomCleanup({ ...services, media: lk.media });
    expect(await record(call.id)).toEqual({ attempts: 1, paused: false });
  });

  it("the submitted 'signing' case without any delay: DeleteRoom does not go out either (F-T-041-1641)", async () => {
    const call = await seeded("stale");
    const lk = await liveKit(call.id, call.sid, () => 1_200);
    await retryRoomCleanup({ ...services, media: lk.media });
    console.log("no delay at 1.2 s:", lk.asked, await record(call.id));
    // Red: a control that never delays anything should reach DeleteRoom, or the delayed case proves nothing.
    expect(lk.asked).toContain("DeleteRoom");
  });
});
