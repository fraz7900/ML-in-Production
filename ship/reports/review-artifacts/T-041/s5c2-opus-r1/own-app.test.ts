// REVIEW points 1 to 3: the real app with all its timers, the real LiveKit client and a slow fake LiveKit. While the repair of the
// live call's room holds the row one person blocks. SCENE: free | token | join-first; MS: the time of each answer.
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { fakeLiveKit } from "./fake.js";

const MS = Number(process.env.MS ?? 1600);
const SCENE = process.env.SCENE ?? "free";
const say = (line: string) => process.stdout.write(`APP ${SCENE} ${MS} ms: ${line}\n`);

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let livekit: Awaited<ReturnType<typeof fakeLiveKit>>;
let app: ReturnType<typeof buildApp>;
const events = vi.spyOn(Delivery.prototype, "event");
const lines: string[] = [];
beforeAll(async () => {
  suite = await isolatedDatabase();
  livekit = await fakeLiveKit();
  app = buildApp({ config: { ...suite.config, LIVEKIT_URL: livekit.url, CALL_RING_TIMEOUT_SECONDS: 60 }, pool: suite.pool,
    redisPrefix: suite.redisPrefix, maintenance: true, log: (line) => { lines.push(line); } });
  await app.ready();
});
afterAll(async () => { livekit.slow.ms = 0; await app.close(); livekit.close(); await suite.close(); });

it("a block while the app's own repair holds the row", { timeout: 100_000 }, async () => {
  const people = callPeople(app, suite.pool);
  const third = await people.person();
  for (const blocker of ["caller", "callee"] as const) {
    const call = await people.friendCall("accepted");
    const [me, other] = blocker === "caller" ? [call.caller, call.callee] : [call.callee, call.caller];
    const theirs = await people.enabled(me, third);
    const { rows } = await suite.pool.query<{ room_sid: string }>("SELECT room_sid FROM calls WHERE id = $1", [call.id]);
    for (const by of [call.caller, call.callee]) await people.send("POST", `/v1/calls/${call.id}/token`, by);
    livekit.slow.ms = MS;
    const from = livekit.asked.length;
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2)", [call.id, rows[0]!.room_sid]);
    await expect.poll(() => livekit.asked.length, { timeout: 10_000, interval: 5 }).toBeGreaterThan(from);
    let token: Promise<unknown> | undefined;
    if (SCENE === "token") {
      // The other person's app asks for a token, as it does when its room is gone.
      token = Promise.resolve(people.send("POST", `/v1/calls/${call.id}/token`, other)).then((reply) => reply.statusCode);
      await expect.poll(async () => (await suite.pool.query(`SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'
        AND application_name = $1`, [suite.redisPrefix.slice(0, 63)])).rowCount, { timeout: 10_000, interval: 10 }).toBeGreaterThan(0);
    }
    const seen = events.mock.calls.length;
    const at = performance.now();
    const after = () => Math.round(performance.now() - at);
    let [storedMs, toldMs] = [0, 0];
    const watch = setInterval(() => {
      if (!toldMs && events.mock.calls.slice(seen).some(([, body]) => "callId" in body && body.callId === call.id && body.type === "call.ended")) toldMs = after();
      void suite.pool.query("SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2", [me.accountId, other.accountId])
        .then((found) => { if (found.rowCount && !storedMs) storedMs = after(); });
    }, 50);
    const reply = await people.block(me, other);
    const blockMs = after();
    clearInterval(watch);
    say(`stored after about ${storedMs || blockMs} ms, call.ended after ${toldMs || "the reply"} ms`);
    const state = (await people.send("GET", `/v1/calls/${call.id}`, other)).json<{ state: string }>().state;
    const chat = (await people.send("POST", `/v1/friendships/${call.friendshipId!}/messages`, other,
      { friendshipId: call.friendshipId!, text: "are you there" })).statusCode;
    const again = (await people.send("POST", "/v1/calls", other, { friendshipId: call.friendshipId! })).statusCode;
    const next = await people.send("POST", "/v1/calls", me, { friendshipId: theirs });
    const ends = () => events.mock.calls.slice(seen).flatMap(([accounts, body]) =>
      "callId" in body && body.callId === call.id ? accounts.map((id) => `${body.type}${"reason" in body ? `/${String(body.reason)}` : ""}->${id === other.accountId ? "other" : "blocker"}`) : []);
    const row = (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]!.state;
    await expect.poll(() => ends().length, { timeout: 40_000, interval: 20 }).toBeGreaterThan(0);
    const endMs = after();
    say(`${blocker} blocks: ${reply.statusCode} after ${blockMs} ms; then row=${row} GET=${state} chat=${chat} new call to the blocker=${again}; blocker's call to a third=${next.statusCode} ${next.statusCode === 201 ? "" : next.body}; end after ${endMs} ms${token ? `; token ${String(await token)}` : ""}`);
    livekit.slow.ms = 0;
    await expect.poll(async () => (await suite.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [call.id])).rowCount, { timeout: 20_000 }).toBe(0);
    say(`events ${ends().sort().join(", ")}; room left in LiveKit: ${livekit.rooms.has(call.id)}; asked: ${livekit.asked.slice(from).filter((x) => x.room === call.id).map((x) => x.method.replace("Participant", "P").replace("Room", "R")).join(" ")}`);
    expect(ends().filter((x) => x.startsWith("call.ended/hangup")).sort()).toEqual(["call.ended/hangup->blocker", "call.ended/hangup->other"]);
    if (next.statusCode === 201) await people.action(me, next.json<{ id: string }>().id, "cancel");
  }
  say(`log codes: ${JSON.stringify([...new Set(lines.map((line) => (JSON.parse(line) as { code?: string; msg?: string }).code ?? (JSON.parse(line) as { msg?: string }).msg))])}`);
});
