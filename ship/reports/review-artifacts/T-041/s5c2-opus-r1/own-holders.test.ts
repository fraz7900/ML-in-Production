// REVIEW points 1 to 3: every holder of the row in a forced order, what the other person gets in between, the 4 seconds.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { expireRingingCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { liveKitMedia, retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople, type Person, type TestCall } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { fakeLiveKit } from "./fake.js";

const say = (line: string) => process.stdout.write(`HOLD ${line}\n`);

describe("holders", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  let livekit: Awaited<ReturnType<typeof fakeLiveKit>>;
  const events = vi.spyOn(Delivery.prototype, "event");
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  beforeAll(async () => {
    suite = await isolatedDatabase();
    livekit = await fakeLiveKit();
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60, LIVEKIT_URL: livekit.url };
    const media = liveKitMedia(config);
    app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media });
    people = callPeople(app, suite.pool);
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    services = { pool: suite.pool, config, delivery: new Delivery(undefined), media, warnRoomCleanup: () => undefined } as unknown as Services;
  });
  afterAll(async () => { events.mockRestore(); limit.mockRestore(); await app.close(); livekit.close(); await suite.close(); });

  const pass = () => mustEndPasses(services, new AbortController().signal)();
  const row = async (id: string) => (await suite.pool.query<{ state: string; end_kind: string | null }>("SELECT state, end_kind FROM calls WHERE id = $1", [id])).rows[0]!;
  const got = (who: Person, from: number) => events.mock.calls.slice(from).filter(([accounts]) => accounts.includes(who.accountId))
    .map(([, body]) => `${body.type}${"reason" in body ? `/${String(body.reason)}` : ""}${"request" in body ? `=${(body.request as { status: string }).status}` : ""}`);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
  const blocks = async (by: Person, other: Person) => (await suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2", [by.accountId, other.accountId])).rowCount;

  // The holder's transaction is open while the block comes; `finish` says how it ends.
  const held = async (call: TestCall, by: Person, other: Person, sql: string, finish: "COMMIT" | "ROLLBACK", args: unknown[] = [call.id]) => {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(sql, args);
      const at = performance.now();
      const reply = await people.block(by, other);
      say(`   block ${reply.statusCode} in ${Math.round(performance.now() - at)} ms, stored ${await blocks(by, other)}`);
      expect([reply.statusCode, await blocks(by, other)]).toEqual([204, 1]);
      await holder.query(finish);
    } finally { await holder.query("ROLLBACK"); holder.release(); }
  };

  it.each([
    ["ring sweep that rolls back", "UPDATE calls SET state = 'expired' WHERE id = $1", "ROLLBACK", "expired"],
    ["ring sweep that commits", "UPDATE calls SET state = 'expired' WHERE id = $1", "COMMIT", "expired"],
  ] as const)("%s", async (name, sql, finish, end) => {
    const call = await people.friendCall("ringing");
    await settle();
    await people.ringOut(suite.pool, call.id);
    const from = events.mock.calls.length;
    await held(call, call.callee, call.caller, sql, finish);
    await pass();
    await expireRingingCalls(services);
    await settle();
    say(`${name}: ${(await row(call.id)).state}; caller got ${got(call.caller, from).join(", ")}`);
    expect((await row(call.id)).state).toBe(end);
  });

  it("the clean-up of a ringing call, with the real client: hold and end", async () => {
    const call = await people.friendCall("ringing");
    await settle();
    await suite.pool.query("DELETE FROM room_cleanup"); // only this one is due
    await suite.pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [call.id]);
    livekit.slow.ms = 1_900;
    livekit.rooms.set(call.id, { name: call.id, sid: "RM_ring", metadata: "x" });
    const at = performance.now();
    const asked = livekit.asked.length;
    const cleaning = retryRoomCleanup(services).then(() => Math.round(performance.now() - at));
    await expect.poll(() => livekit.asked.length, { interval: 5 }).toBeGreaterThan(asked);
    const from = events.mock.calls.length;
    const reply = await people.block(call.caller, call.callee);
    expect(reply.statusCode).toBe(204);
    await pass();
    expect((await row(call.id)).state).toBe("ringing");
    const hold = await cleaning;
    livekit.slow.ms = 0;
    await pass();
    await settle();
    say(`clean-up of a ring held ${hold} ms (${livekit.asked.slice(asked).map((x) => x.method).join(" ")}); then ${(await row(call.id)).state}; callee got ${got(call.callee, from).join(", ")}`);
    expect(got(call.callee, from)).toEqual(["call.cancelled"]);
  });

  it.each([[1_900, true], [1_990, true], [1_900, false], [1_300, false], [900, false]] as const)("the longest hold: answers of %i ms, pending record %s", async (ms, pending) => {
    const call = await people.practiceCall();
    const { room_sid: sid } = (await suite.pool.query<{ room_sid: string }>("SELECT room_sid FROM calls WHERE id = $1", [call.id])).rows[0]!;
    await suite.pool.query("DELETE FROM room_cleanup");
    livekit.rooms.set(call.id, { name: call.id, sid, metadata: "nonce_p" });
    if (pending) await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,'nonce_p','repair','sending')", [call.id]);
    for (const [who, tag] of [[call.caller, "a"], [call.callee, "b"]] as const) {
      await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3)", [call.id, who.accountId, `cp_${tag}${call.id}`]);
    }
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2)", [call.id, sid]);
    livekit.slow.ms = ms;
    const asked = livekit.asked.length;
    const at = performance.now();
    const repairing = retryRoomCleanup(services).then(() => performance.now() - at);
    await expect.poll(() => livekit.asked.length, { interval: 5 }).toBeGreaterThan(asked);
    const hangUp = Promise.resolve(people.action(call.callee, call.id, "end")).then((reply) => [reply.statusCode, performance.now() - at] as const);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const block = Promise.resolve(people.block(call.caller, call.callee)).then((reply) => [reply.statusCode, performance.now() - at] as const);
    const hold = await repairing;
    livekit.slow.ms = 0;
    const [h, b] = [await hangUp, await block];
    const first = livekit.asked.slice(asked).filter((x) => x.at - at < hold);
    const record = (await suite.pool.query("SELECT attempts FROM room_cleanup WHERE call_id = $1", [call.id])).rows[0] as unknown;
    say(`answers ${ms} pending=${pending}: held ${Math.round(hold)} ms (${first.map((x) => `${x.method}@${Math.round(x.at - at)}`).join(" ")}); hang-up ${h[0]} at ${Math.round(h[1])}; block ${b[0]} at ${Math.round(b[1])}; ${JSON.stringify(await row(call.id))}; record ${JSON.stringify(record)}`);
    expect(hold).toBeLessThan(6_300);
    expect(b[0]).toBe(204);
  });

  it.each(["the blocker asked", "the other asked"])("in between, practice call with an open friend request (%s): what the other person gets, and when", async (who) => {
    const call = await people.practiceCall();
    const [asker, asked] = who === "the blocker asked" ? [call.caller, call.callee] : [call.callee, call.caller];
    await people.askFriend(asker, asked);
    await settle();
    const from = events.mock.calls.length;
    await held(call, call.caller, call.callee, "SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", "ROLLBACK");
    await settle();
    const before = got(call.callee, from);
    const get = (await people.send("GET", `/v1/calls/${call.id}`, call.callee)).json<{ state: string }>().state;
    const report = (await people.send("POST", "/v1/reports", call.callee, { targetAccountId: call.caller.accountId, context: "call", category: "other", text: "x", callId: call.id })).statusCode;
    await pass();
    await settle();
    say(`${who}: before the end the other got [${before.join(", ")}] while GET says ${get}, report ${report}; at the end [${got(call.callee, from).slice(before.length).join(", ")}]`);
    expect(before, "PR text: no event goes to the other person before the loop's end").toEqual([]);
  });

  it("both block each other while the row is held: one end, the caller counts", async () => {
    const call = await people.friendCall("ringing");
    await settle();
    const from = events.mock.calls.length;
    const holder = await suite.pool.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
    expect((await people.block(call.callee, call.caller)).statusCode).toBe(204);
    expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
    await holder.query("ROLLBACK");
    holder.release();
    await pass(); await pass();
    await settle();
    say(`both blocked, callee first: ${(await row(call.id)).state}; caller got ${got(call.caller, from).join(", ")}; callee got ${got(call.callee, from).join(", ")}`);
  });

  it("the other person acts in between: hang-up, decline, accept", async () => {
    for (const [state, action] of [["accepted", "end"], ["ringing", "decline"], ["ringing", "accept"]] as const) {
      const call = await people.friendCall(state);
      await settle();
      const from = events.mock.calls.length;
      await held(call, call.caller, call.callee, "SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", "ROLLBACK");
      const reply = await people.action(call.callee, call.id, action);
      await pass();
      await settle();
      say(`${state}, other person's ${action}: ${reply.statusCode} ${reply.statusCode === 200 ? "" : reply.body}; ${(await row(call.id)).state}; got ${got(call.callee, from).join(", ")}`);
      expect(got(call.callee, from).filter((x) => x.startsWith("call."))).toHaveLength(1);
    }
  });
});
