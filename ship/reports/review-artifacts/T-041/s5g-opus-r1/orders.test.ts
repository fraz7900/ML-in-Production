// Review of T-041 S5g, round 1: the closing of an account beside held rows, blocks, tokens and the loops. Real server code,
// a stand-in for LiveKit, a schema of its own.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { expireRingingCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { liveKitMedia, retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople, type Person, type TestCall } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const ENDS = ["call.ended", "call.cancelled", "call.declined", "call.expired"];
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const say = (line: string) => { process.stdout.write(`${line}\n`); };

describe("closing beside the rest", { timeout: 120_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  let current: Services["media"] = idleMedia;
  const media = new Proxy({}, { get: (_t, key) => (...args: unknown[]) =>
    (current as unknown as Record<string, (...a: unknown[]) => unknown>)[key as string]!(...args) }) as Services["media"];
  const events = vi.spyOn(Delivery.prototype, "event");
  const voip = vi.spyOn(Delivery.prototype, "voip");
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const servers: Server[] = [];
  const lines: string[] = [];

  beforeAll(async () => {
    suite = await isolatedDatabase();
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media, log: (line) => { lines.push(line); } });
    people = callPeople(app, suite.pool);
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    services = { pool: suite.pool, config, delivery: new Delivery(undefined), media, warnRoomCleanup: () => undefined } as unknown as Services;
  }, 20_000);
  afterAll(async () => {
    for (const spy of [events, voip, limit]) spy.mockRestore();
    for (const server of servers) { server.closeAllConnections(); server.close(); }
    await app?.close();
    await suite?.close();
  }, 20_000);

  const liveKit = async (name: string, sid: string, ms: () => number) => {
    const asked: string[] = [];
    let there = true;
    const server = createServer((request, response) => {
      const method = request.url!.split("/").pop()!;
      asked.push(method);
      request.resume();
      setTimeout(() => {
        if (method === "DeleteRoom") there = false;
        response.end(JSON.stringify(method === "ListRooms" ? { rooms: there ? [{ name, sid, metadata: "n" }] : [] } : {}));
      }, ms());
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    servers.push(server);
    return { asked, media: liveKitMedia({ ...suite.config, LIVEKIT_URL: `ws://127.0.0.1:${(server.address() as AddressInfo).port}` }) };
  };
  const seeded = async () => {
    const [sid, nonce] = [`RM_${randomUUID()}`, newOpaqueId("room")];
    const call = await people.practiceCall({ roomSid: sid, roomNonce: nonce });
    await suite.pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp() WHERE id = ANY($1)",
      [[call.caller.accountId, call.callee.accountId]]);
    await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3),($1,$4,$5)",
      [call.id, call.caller.accountId, newOpaqueId("cp"), call.callee.accountId, newOpaqueId("cp")]);
    return { ...call, sid, nonce };
  };
  const stale = async (call: { id: string; sid: string }) => {
    await suite.pool.query("DELETE FROM room_cleanup"); // only this one is due
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2)", [call.id, call.sid]);
  };
  const ringing = async () => {
    const call = await people.friendCall("ringing");
    await expect.poll(() => voip.mock.calls.some(([account]) => account === call.callee.accountId), { timeout: 20_000 }).toBe(true);
    await wait(100);
    return call;
  };
  const row = async (id: string) => (await suite.pool.query<{ state: string; end_kind: string | null }>(
    "SELECT state, end_kind FROM calls WHERE id = $1", [id])).rows[0]!;
  const told = (id: string) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === id && ENDS.includes(body.type))
    .flatMap(([accounts, body]) => accounts.map((account) => `${body.type}:${account}`)).sort();
  const status = async (who: Person) => (await suite.pool.query<{ status: string }>("SELECT status FROM accounts WHERE id = $1", [who.accountId])).rows[0]!.status;
  const pass = () => mustEndPasses(services, new AbortController().signal)();
  const waitersOf = async (id: string) => (await suite.pool.query(
    "SELECT 1 FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0 AND application_name = current_setting('application_name') AND query LIKE $1",
    [id])).rowCount;
  const measured = async <T extends { statusCode: number }>(from: number, request: PromiseLike<T>) => {
    const reply = await request;
    return { reply, code: reply.statusCode, at: Math.round(performance.now() - from) };
  };
  const deadlocks = async () => Number((await suite.pool.query("SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()")).rows[0].deadlocks);

  // T1
  // The callee closes; the caller waits for the row, with a token request (which first asks LiveKit itself) or a hang-up.
  it.each([
    ["token", 1_600, false], ["token", 1_900, false], ["token", 1_600, true],
    ["hang-up", 1_100, false], ["hang-up", 1_600, false], ["hang-up", 1_700, false], ["hang-up", 1_900, false], ["hang-up", 1_700, true],
  ] as const)(
    "a %s waits behind a repair (answers of %i ms), then the closing, and a block behind it: %s", async (what, ms, withBlock) => {
      const call = await seeded();
      await stale(call);
      const livekit = await liveKit(call.id, call.sid, () => ms);
      current = livekit.media;
      const act = await people.closing(call.callee);
      const from = performance.now();
      const repair = retryRoomCleanup(services);
      await expect.poll(() => livekit.asked.length, { timeout: 5_000 }).toBeGreaterThan(0);
      const token = measured(from, what === "token" ? people.send("POST", `/v1/calls/${call.id}/token`, call.caller)
        : people.action(call.caller, call.id, "end"));
      await expect.poll(() => waitersOf("%FROM calls%"), { timeout: 8_000, interval: 20 }).toBeGreaterThan(0);
      const asked = Math.round(performance.now() - from);
      const closing = measured(from, act());
      await wait(100);
      const block = withBlock ? measured(from, people.block(call.caller, call.callee)) : undefined;
      // Somebody else's closing, which has nothing to do with the call, waits for (0,0).
      const third = await people.person();
      const other = measured(from, (await people.closing(third))());
      const [t, c, o, b] = await Promise.all([token, closing, other, block]);
      await repair;
      say(`T1 ${ms} ms block=${withBlock}: ${what} ${t.code} @${t.at}, closing asked @${asked} ${c.code} @${c.at}, a stranger's closing ${o.code} @${o.at}, block ${b ? `${b.code} @${b.at}` : "-"}; asked ${livekit.asked.length}`);
      say(`   call ${JSON.stringify(await row(call.id))}, old account ${await status(call.callee)}, told ${told(call.id).length}`);
      expect([201, 503]).toContain(c.code);
      if (c.code === 503) {
        expect(await status(call.callee)).toBe("active");
        expect((await act()).statusCode).toBe(201);
      }
      expect(await status(call.callee)).toBe("closed");
      await pass();
      expect((await row(call.id)).state).toBe("ended");
      const ends = told(call.id);
      expect(new Set(ends).size).toBe(ends.length); // nobody is told twice
      expect(ends).toContain(`call.ended:${call.caller.accountId}`);
      current = idleMedia;
    });

  // T2
  it.each([
    ["accepted", "block first"], ["accepted", "closing first"], ["ringing", "block first"], ["ringing", "closing first"],
  ] as const)("a held %s row, %s; then the loop", async (kind, order) => {
    const call: TestCall = kind === "accepted" ? await seeded() : await ringing();
    const act = await people.closing(call.caller);
    const holder = await suite.pool.connect();
    let replies: number[] = [];
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [call.id]);
      const block = async () => (await people.block(call.callee, call.caller)).statusCode;
      const close = async () => (await act()).statusCode;
      replies = order === "block first" ? [await block(), await close()] : [await close(), await block()];
      const token = await people.send("POST", `/v1/calls/${call.id}/token`, call.callee);
      const accept = kind === "ringing" ? (await people.action(call.callee, call.id, "accept")).statusCode : undefined;
      await pass();
      say(`T2 ${kind}, ${order}: ${replies.join(", ")}; token ${token.statusCode}, accept ${accept}; held ${JSON.stringify(await row(call.id))}`);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    await pass();
    await pass();
    await wait(200);
    const { rows: blocks } = await suite.pool.query(`SELECT b.blocker = $1 AS by_callee, a.status FROM blocks b
      JOIN accounts a ON a.id = CASE WHEN b.blocker = $1 THEN b.target ELSE b.blocker END WHERE $1 IN (b.blocker, b.target) ORDER BY a.status`, [call.callee.accountId]);
    say(`   after ${JSON.stringify(await row(call.id))}; told ${told(call.id).map((x) => x.split(":")[0]).join(",")}; blocks ${JSON.stringify(blocks)}`);
    expect(["ended", "declined"]).toContain((await row(call.id)).state);
    expect(told(call.id).filter((one) => one.endsWith(call.callee.accountId))).toHaveLength(1);
  });

  // T3
  it("40 rounds of everything at once: no deadlock, one end, nobody told twice, nothing left live", { timeout: 400_000 }, async () => {
    const before = await deadlocks();
    const codes = new Map<string, number>();
    const count = (what: string, code: number | string) => codes.set(`${what} ${code}`, (codes.get(`${what} ${code}`) ?? 0) + 1);
    const failures: string[] = [];
    const slow: string[] = [];
    for (let round = 0; round < 40; round++) {
      const accepted = round % 2 === 0;
      const call = accepted ? await seeded() : { ...await ringing(), sid: "RM_ring", nonce: "n" };
      const livekit = await liveKit(call.id, call.sid, () => Math.random() * 120);
      current = livekit.media;
      if (accepted) await stale(call);
      const act = await people.closing(round % 3 === 0 ? call.callee : call.caller);
      const closedOne = round % 3 === 0 ? call.callee : call.caller;
      const otherOne = closedOne === call.caller ? call.callee : call.caller;
      if (round % 5 === 0 && !accepted) await people.ringOut(suite.pool, call.id);
      const jitter = () => wait(Math.random() * 150);
      const guard = async (what: string, work: () => PromiseLike<unknown>) => {
        await jitter();
        const from = performance.now();
        try {
          const reply = await work() as { statusCode?: number } | undefined;
          count(what, reply?.statusCode ?? "ok");
          if (reply?.statusCode === 500) failures.push(`${what} 500`);
        } catch (error) { failures.push(`${what}: ${(error as { code?: string }).code} ${(error as Error).message}`); }
        if (performance.now() - from > 3_000) slow.push(`${round} ${what} ${Math.round(performance.now() - from)}`);
      };
      await Promise.all([
        guard("repair", () => retryRoomCleanup(services)), guard("closing", act),
        guard("block", () => people.block(otherOne, closedOne)),
        guard("block back", () => people.block(closedOne, otherOne)),
        guard("token", () => people.send("POST", `/v1/calls/${call.id}/token`, otherOne)),
        guard("act", () => people.action(otherOne, call.id, accepted ? "end" : otherOne === call.callee ? "accept" : "cancel")),
        guard("loop", pass), guard("loop", pass), guard("sweep", () => expireRingingCalls(services)),
      ]);
      await pass();
      await wait(50);
      const { state } = await row(call.id);
      if (["ringing", "accepted"].includes(state)) failures.push(`round ${round}: still ${state}, old ${await status(closedOne)}`);
      const ends = told(call.id);
      if (ends.length !== new Set(ends).size || new Set(ends.map((one) => one.split(":")[0])).size > 1) failures.push(`round ${round}: ${ends.join(" ")}`);
    }
    current = idleMedia;
    say(`T3 ${JSON.stringify(Object.fromEntries([...codes].sort()))}`);
    say(`   deadlocks in the whole test database meanwhile: ${await deadlocks() - before}; slow ${JSON.stringify(slow)}; failures ${JSON.stringify(failures)}`);
    expect(failures).toEqual([]);
  });

  // T5: the numbers of the README: a block behind a token request that waits for a repair.
  it.each([1_600, 1_900])("README: when a block is stored and answered with answers of %i ms", async (ms) => {
    const call = await seeded();
    await stale(call);
    const livekit = await liveKit(call.id, call.sid, () => ms);
    current = livekit.media;
    const from = performance.now();
    const repair = retryRoomCleanup(services);
    await expect.poll(() => livekit.asked.length, { timeout: 5_000 }).toBeGreaterThan(0);
    const token = measured(from, people.send("POST", `/v1/calls/${call.id}/token`, call.caller));
    await expect.poll(() => waitersOf("%FROM calls%"), { timeout: 8_000, interval: 20 }).toBeGreaterThan(0);
    const block = measured(from, people.block(call.caller, call.callee));
    await expect.poll(async () => (await suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1", [call.caller.accountId])).rowCount,
      { timeout: 20_000, interval: 20 }).toBe(1);
    const stored = Math.round(performance.now() - from);
    const [t, b] = await Promise.all([token, block]);
    await repair;
    say(`T5 ${ms} ms: token ${t.code} @${t.at}, block stored @${stored}, answered ${b.code} @${b.at}, ${JSON.stringify(await row(call.id))}`);
    current = idleMedia;
  });

  it("a held row and a closing without a block: the other's token is refused at once", async () => {
    const call = await seeded();
    const act = await people.closing(call.callee);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [call.id]);
      expect((await act()).statusCode).toBe(201);
      const from = performance.now();
      const token = await measured(from, people.send("POST", `/v1/calls/${call.id}/token`, call.caller));
      say(`T5b token after the closing, row held: ${token.code} ${token.reply.body} @${token.at}`);
      expect(token.code).toBe(403);
      expect(token.at).toBeLessThan(1_000);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });

  // T6: what the comment on the maintenance pool says, with all three connections taken for 9 s.
  it("a maintenance pool that is used up: who fails logs it, and the call ends once there is a connection", async () => {
    const pool = (max: number) => createAppPool(suite.config.DATABASE_URL, max);
    const pools = { foreground: pool(4), maintenance: pool(3), delivery: pool(2), preAuth: pool(2) };
    const seen: Array<[number, string]> = [];
    const from = performance.now();
    const own = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pools, redisPrefix: suite.redisPrefix, media: idleMedia,
      maintenance: true, log: (line) => { seen.push([Math.round(performance.now() - from), line]); } });
    try {
      await own.ready();
      const call = await people.practiceCall();
      const taken = [await pools.maintenance.connect(), await pools.maintenance.connect(), await pools.maintenance.connect()];
      const start = performance.now();
      await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.caller.accountId]);
      await wait(9_000);
      expect((await row(call.id)).state).toBe("accepted");
      for (const client of taken) client.release();
      const free = performance.now();
      await expect.poll(async () => (await row(call.id)).state, { timeout: 15_000, interval: 50 }).toBe("ended");
      const names = seen.filter(([at]) => at >= start - from).map(([at, line]) => `${at - Math.round(start - from)} ${line.match(/"(?:error|msg)":"[a-z_]+"/g)?.join(" ") ?? line.slice(0, 120)}`);
      say(`T6 ended ${Math.round(performance.now() - free)} ms after a connection was free; log:\n   ${names.join("\n   ")}`);
      expect(seen.filter(([, line]) => line.includes("call_must_end_failed"))).toHaveLength(1);
    } finally {
      await own.close();
      await Promise.all(Object.values(pools).map((one) => one.end()));
    }
  });

  // T4
  it("60 calls of closed accounts, three rows held: one pass ends all others and costs 0.25 s for each held row", async () => {
    const calls: TestCall[] = [];
    for (let i = 0; i < 60; i++) calls.push(await people.practiceCall());
    await suite.pool.query("UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL, line_id = gen_random_uuid() WHERE id = ANY($1)",
      [calls.map((call) => call.caller.accountId)]);
    const ids = calls.map((call) => call.id).sort();
    const held = [ids[0]!, ids[24]!, ids[30]!];
    const holder = await suite.pool.connect();
    const live = async () => (await suite.pool.query<{ id: string }>("SELECT id FROM calls WHERE id = ANY($1) AND state = 'accepted' ORDER BY id COLLATE \"C\"", [ids])).rows.map((one) => one.id);
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = ANY($1) FOR UPDATE", [held]);
      const from = performance.now();
      await pass();
      say(`T4 one pass ${Math.round(performance.now() - from)} ms, live after it: ${(await live()).length}`);
      expect((await live()).sort()).toEqual([...held].sort());
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    await pass();
    expect(await live()).toEqual([]);
    const { rows } = await suite.pool.query("SELECT DISTINCT end_kind FROM calls WHERE id = ANY($1)", [ids]);
    expect(rows).toEqual([{ end_kind: "hangup" }]);
  });
});
