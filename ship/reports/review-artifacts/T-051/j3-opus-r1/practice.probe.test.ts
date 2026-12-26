// Question 4 (F-T-051-384): practice off, then on, for calls in each state of their room.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";

import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { buildApp } from "@src/app.js";
import { mustEndPasses } from "@src/calls/must-end.js";
import { prepareRoom, reconcileAcceptedCalls } from "@src/calls/routes.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Services } from "@src/services.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

const OUT = new URL("../logs/practice.txt", import.meta.url).pathname;
const say = (line: string) => appendFileSync(OUT, `[${process.env.OLD || process.env.FAULT || "new"}] ${line}\n`);
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
let services: Services;
const asked: string[] = [];
let probed: { nonce: string; sid: string } | undefined;
beforeAll(async () => {
  suite = await isolatedDatabase();
  const media = new Proxy(idleMedia as object, { get(target, name) {
    const real = Reflect.get(target, name);
    if (typeof real !== "function") return real;
    return async (...args: unknown[]) => {
      asked.push(String(name));
      if (name === "probe") return probed;
      if (name === "open") return `RM_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
      return Reflect.apply(real, target, args);
    };
  } });
  app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: media as never });
  people = callPeople(app, suite.pool);
  services = { pool: suite.pool, config: suite.config, media, warnRoomCleanup: () => undefined, delivery: { event: async () => undefined,
    standard: () => undefined, warnEventRefused: () => undefined } } as unknown as Services;
});
afterEach(async () => { asked.length = 0; probed = undefined; });
afterAll(async () => { await app?.close(); await suite?.close(); });
const flip = (enabled: boolean) => suite.pool.query("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", [enabled]);
const row = async (id: string) => (await suite.pool.query("SELECT state, room_ready_at IS NOT NULL AS room, room_nonce, end_kind FROM calls WHERE id = $1", [id])).rows[0];
const seed = async (options = {}) => {
  const [a, b] = [await people.person(), await people.person()];
  return (await seedPracticeCall(suite.pool, a.accountId, b.accountId, options)).callId;
};

it("no room while off; the same call gets one when it is on again", async () => {
  const id = await seed();
  await flip(false);
  await prepareRoom(services, id);
  await reconcileAcceptedCalls(services);
  const off = [await row(id), [...asked]];
  await flip(true);
  await reconcileAcceptedCalls(services);
  const on = [await row(id), [...asked]];
  say(`off ${JSON.stringify(off)}; on again ${JSON.stringify(on)}`);
  if (!process.env.OLD && !process.env.FAULT) expect([off[0].room, off[1], on[0].room]).toEqual([false, [], true]);
});

it("a switch row that is missing counts as off", async () => {
  const id = await seed();
  const kept = (await suite.pool.query("DELETE FROM call_kind_switches WHERE kind = 'practice' RETURNING *")).rows[0];
  await prepareRoom(services, id);
  const got = await row(id);
  await suite.pool.query("INSERT INTO call_kind_switches SELECT * FROM jsonb_populate_record(NULL::call_kind_switches, $1)", [JSON.stringify(kept)]);
  expect(got.room).toBe(false);
});

it("a running call with its room is left alone by prepareRoom, and ended by the loop only", async () => {
  await flip(true);
  const id = await seed({ roomReadyAt: new Date(), roomNonce: `room_${randomUUID()}`, roomSid: "RM_x" });
  await flip(false);
  const before = await row(id);
  await prepareRoom(services, id);
  expect(await row(id)).toEqual(before);
  expect(asked).toEqual([]);
  await mustEndPasses(services, new AbortController().signal)();
  say(`running call after the loop's pass while off: ${JSON.stringify(await row(id))}, clean-ups ${(await suite.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [id])).rowCount}`);
  expect((await row(id)).state).toBe("ended");
});

it("an attempt whose answer was lost: nothing is asked while off, and it is settled when on again", async () => {
  await flip(true);
  const id = await seed();
  const nonce = `room_${randomUUID()}`;
  const columns = (await suite.pool.query("SELECT column_name, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'room_provisioning' AND table_schema = current_schema()")).rows;
  say(`room_provisioning: ${columns.map((one) => `${one.column_name}${one.is_nullable === "NO" && !one.column_default ? "*" : ""}`).join()}`);
  await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, $2, 'accept', 'ambiguous')", [id, nonce]);
  probed = { nonce, sid: "RM_late" };
  await flip(false);
  await reconcileAcceptedCalls(services);
  const off = [await row(id), [...asked]];
  await flip(true);
  await reconcileAcceptedCalls(services);
  const on = [await row(id), [...asked]];
  say(`lost answer: off ${JSON.stringify(off)}; on ${JSON.stringify(on)}`);
  if (!process.env.OLD && !process.env.FAULT) expect([off[0].room, off[1], on[0].room, on[0].room_nonce]).toEqual([false, [], true, nonce]);
});

it("more than ten waiting practice calls while off do not keep a friend call from its room for good", async () => {
  await flip(true);
  for (let index = 0; index < 12; index += 1) await seed();
  const friend = await people.friendCall("accepted");
  await suite.pool.query("UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL, room_retry_at = clock_timestamp() - interval '1 second' WHERE id = $1", [friend.id]);
  await suite.pool.query("UPDATE calls SET room_retry_at = clock_timestamp() - interval '1 minute' WHERE kind = 'practice' AND state = 'accepted' AND room_ready_at IS NULL");
  await flip(false);
  for (let index = 0; index < 5; index += 1) await reconcileAcceptedCalls(services);
  say(`friend call behind 12 practice calls, five passes without the must-end loop: ${JSON.stringify(await row(friend.id))}`);
  await mustEndPasses(services, new AbortController().signal)();
  await reconcileAcceptedCalls(services);
  say(`and after one pass of the loop: ${JSON.stringify(await row(friend.id))}`);
  expect((await row(friend.id)).room).toBe(true);
});
