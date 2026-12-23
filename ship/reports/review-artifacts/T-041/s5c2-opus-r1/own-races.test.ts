// REVIEW point 4: a block beside several writers at once, with real connections. The start of each is staggered at random, and the
// order in which the block and the holder got to the row is counted, so that both orders are known to have happened.
import type { Pool } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { expireRingingCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const ENDS = ["call.ended", "call.cancelled", "call.declined", "call.expired"];
const BUDGET_MS = 45_000;
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let pool: Pool;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
let services: Services;
const codes: Record<string, number> = {};
const events = vi.spyOn(Delivery.prototype, "event");
const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  suite = await isolatedDatabase();
  pool = createAppPool(suite.config.DATABASE_URL);
  pool.on("connect", (client) => {
    (client as unknown as { connection: NodeJS.EventEmitter }).connection
      .on("errorMessage", (message: { code?: string }) => { codes[message.code ?? "?"] = (codes[message.code ?? "?"] ?? 0) + 1; });
  });
  const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
  const media = { ...idleMedia, close: () => wait(5 + Math.random() * 25) as Promise<void>,
    probe: async (id: string) => { await wait(Math.random() * 10); return { nonce: "n", sid: `RM_${id}` }; } };
  app = buildApp({ config, pool, redisPrefix: suite.redisPrefix, media });
  people = callPeople(app, pool);
  await pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  services = { pool, config, delivery: new Delivery(undefined), media, warnRoomCleanup: () => undefined } as unknown as Services;
});
afterAll(async () => { events.mockRestore(); limit.mockRestore(); await app.close(); await pool.end(); await suite.close(); });

it("mixed rounds", { timeout: 100_000 }, async () => {
  const pass = () => mustEndPasses(services, new AbortController().signal)();
  const tally: Record<string, number> = {};
  const replies: Record<string, number> = {};
  const bad: string[] = [];
  const until = performance.now() + BUDGET_MS;
  let round = 0;
  for (; performance.now() < until; round++) {
    const kind = (["accepted", "practice", "ringing", "rung out"] as const)[round % 4]!;
    const call = kind === "practice" ? await people.practiceCall() : await people.friendCall(kind === "accepted" ? "accepted" : "ringing");
    if (kind === "rung out") await people.ringOut(pool, call.id);
    if (kind !== "rung out") await pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [call.id, kind === "ringing" ? null : `RM_${call.id}`]);
    const [me, other] = round % 8 < 4 ? [call.caller, call.callee] : [call.callee, call.caller];
    const others: Record<string, () => Promise<unknown>> = {
      repair: () => retryRoomCleanup(services), sweep: () => expireRingingCalls(services), loop: pass,
      end: async () => (await people.action(other, call.id, kind === "ringing" ? (other === call.caller ? "cancel" : "decline") : "end")).statusCode,
      token: async () => (await people.send("POST", `/v1/calls/${call.id}/token`, other)).statusCode,
      accept: async () => (await people.action(call.callee, call.id, "accept")).statusCode,
      back: async () => (await people.block(other, me)).statusCode,
    };
    const names = ["repair", ...Object.keys(others).slice(1).filter(() => Math.random() < 0.4)];
    const from = events.mock.calls.length;
    const late = async (work: () => Promise<unknown>) => { await wait(Math.random() * 20); return work(); };
    const [blocked, ...rest] = await Promise.all([late(async () => (await people.block(me, other)).statusCode),
      ...names.map((name) => late(others[name]!).then((value) => { if (typeof value === "number") replies[`${name} ${value}`] = (replies[`${name} ${value}`] ?? 0) + 1; }))]);
    void rest;
    const at = async () => (await pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]!.state;
    const left = ["accepted", "ringing"].includes(await at());
    tally[`${kind}: ${left ? "left to the loop" : "ended in the round"}`] = (tally[`${kind}: ${left ? "left to the loop" : "ended in the round"}`] ?? 0) + 1;
    if (left) await pass();
    await wait(15);
    const told = events.mock.calls.slice(from).filter(([, body]) => "callId" in body && body.callId === call.id && ENDS.includes(body.type)).flatMap(([accounts]) => accounts).sort();
    const stored = (await pool.query("SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2", [me.accountId, other.accountId])).rowCount;
    const friends = (await pool.query("SELECT 1 FROM friendships WHERE id = $1 AND removed_at IS NULL", [call.friendshipId ?? ""])).rowCount;
    if (![204, 503].includes(blocked as number) || stored !== 1 || friends || ["accepted", "ringing"].includes(await at())
      || JSON.stringify(told) !== JSON.stringify([me.accountId, other.accountId].sort())) {
      bad.push(`${kind} ${names.join("+")}: block ${String(blocked)} stored ${stored} friends ${friends} ${await at()} told ${told.length}`);
    }
  }
  process.stdout.write(`RACE ${round} rounds; ${JSON.stringify(tally)}; replies ${JSON.stringify(replies)}; database errors ${JSON.stringify(codes)}; bad ${JSON.stringify(bad)}\n`);
  expect(bad).toEqual([]);
  expect(codes["40P01"] ?? 0).toBe(0);
});
