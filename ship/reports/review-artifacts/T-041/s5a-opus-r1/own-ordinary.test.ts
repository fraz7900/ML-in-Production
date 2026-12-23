// REVIEW T-041 S5a, point 3. Records every ordinary ending (replies, events of both people, pushes, row, rooms) into a file; run once
// with OLD=1 (the two route files as they were at c5b186d6) and once without, then the files are compared.
import { writeFileSync } from "node:fs";

import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { PairLockScenario, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { roomStub } from "../../projects/yaarian/services/backend/src/test-room-media.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { seedPracticeCall } from "../../projects/yaarian/services/backend/src/test-practice-call.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";

const FILE = `${import.meta.dirname}/ordinary-${process.env.OLD === "1" ? "old" : "new"}.json`;
const stub = roomStub();
const log: Array<{ to: string[]; what: unknown }> = [];
let failing = false;
const media = { ...stub.media, close: async (id: string) => { log.push({ to: [], what: { closed: id } }); if (failing) throw new Error("down"); stub.rooms.delete(id); } };
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
const recorded: Record<string, unknown> = {};

beforeAll(async () => {
  suite = await isolatedDatabase();
  s = new PairLockScenario(suite, { CALL_RING_TIMEOUT_SECONDS: 60 }, media);
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  vi.spyOn(Delivery.prototype, "event").mockImplementation(async (accounts, body) => { log.push({ to: accounts, what: body }); });
  vi.spyOn(Delivery.prototype, "standard").mockImplementation((account, payload) => { log.push({ to: [account], what: payload }); });
});
afterAll(async () => { await s.finish(); await suite.close(); vi.restoreAllMocks(); writeFileSync(FILE, JSON.stringify(recorded, null, 1)); });

type State = "ringing" | "accepted" | "practice" | "ring over" | "call over" | "practice over";
async function make(state: State) {
  const [caller, callee] = await s.users(2) as [User, User];
  let callId: string;
  if (state.startsWith("practice")) {
    const past = state === "practice over" ? { createdAt: new Date(Date.now() - 1_800_000), acceptedAt: new Date(Date.now() - 1_799_000), plannedEndAt: new Date(Date.now() - 20) } : {};
    ({ callId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, past));
  } else {
    const friendshipId = await s.callEnabled(caller, callee);
    callId = ((await s.send(s.role("setup"), "POST", "/v1/calls", caller, { friendshipId })).json() as { id: string }).id;
    if (state === "accepted" || state === "call over") await act(callId, callee, "accept");
    if (state === "ring over") await suite.pool.query("UPDATE calls SET created_at = created_at - interval '2 min', ring_expires_at = ring_expires_at - interval '2 min' WHERE id = $1", [callId]);
    if (state === "call over") await suite.pool.query("UPDATE calls SET created_at = created_at - interval '30 h', accepted_at = accepted_at - interval '30 h', ring_expires_at = ring_expires_at - interval '30 h' WHERE id = $1", [callId]);
  }
  await new Promise((resolve) => setTimeout(resolve, 60));
  return { caller, callee, callId };
}
async function act(callId: string, user: User, action: string) {
  const reply = await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, user, { callId, action });
  return { status: reply.statusCode, body: reply.json() as unknown, cache: reply.headers["cache-control"] };
}

async function record(title: string, state: State, steps: Array<["caller" | "callee", string]>, wrap?: (callId: string, run: () => Promise<unknown>) => Promise<unknown>) {
  const { caller, callee, callId } = await make(state);
  log.length = 0;
  const replies: unknown[] = [];
  const run = async () => {
    for (const [who, action] of steps) replies.push([who, action, await act(callId, who === "caller" ? caller : callee, action)]);
  };
  await (wrap ? wrap(callId, run) : run());
  await new Promise((resolve) => setTimeout(resolve, 60));
  const row = (await suite.pool.query("SELECT state, end_kind, ended_at IS NOT NULL AS has_end, accept_session_digest IS NOT NULL AS digest, accepted_at IS NOT NULL AS accepted FROM calls WHERE id = $1", [callId])).rows[0];
  const cleanup = (await suite.pool.query("SELECT count(*)::int AS n FROM room_cleanup WHERE call_id = $1", [callId])).rows[0];
  let text = JSON.stringify({ replies, log, row, cleanup });
  for (const [id, name] of [[callId, "CALL"], [caller.accountId, "CALLER"], [callee.accountId, "CALLEE"]] as const) text = text.replaceAll(id, name);
  recorded[title] = JSON.parse(text.replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replaceAll(/(fshp|treq|evt)_[A-Za-z0-9_-]+/g, "$1"));
}

test("records every ordinary ending", async () => {
  for (const state of ["ringing", "accepted", "practice", "ring over", "call over", "practice over"] as const) {
    for (const who of ["caller", "callee"] as const) {
      for (const action of ["end", "cancel", "decline"]) {
        await record(`${state}: ${who} ${action}, then everything again`, state,
          [[who, action], [who, action], ["caller", "end"], ["callee", "end"], ["caller", "cancel"], ["callee", "decline"], ["callee", "accept"]]);
      }
    }
  }
  failing = true;
  for (const [state, action] of [["accepted", "end"], ["practice", "end"], ["ringing", "cancel"]] as const) {
    await record(`LiveKit down, ${state}: ${action}`, state, [["caller", action], ["caller", action], ["callee", "end"]]);
  }
  failing = false;
  // The ring runs out while the request waits between its look at the clock and its write.
  for (const [who, action] of [["caller", "cancel"], ["callee", "decline"], ["callee", "accept"]] as const) {
    await record(`runs out under the request: ${action}`, "ringing", [[who, action], [who, action]], async (callId, run) => {
      await suite.pool.query("UPDATE calls SET ring_expires_at = clock_timestamp() + interval '700 ms' WHERE id = $1", [callId]);
      const gate = await suite.pool.connect();
      await gate.query("BEGIN");
      await gate.query("LOCK TABLE calls IN SHARE ROW EXCLUSIVE MODE");
      const running = run();
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await gate.query("COMMIT");
      gate.release();
      await running;
    });
  }
  // A pending room record: the hang-up answers 503, as before.
  await record("a room record still pending: end", "accepted", [["caller", "end"], ["callee", "end"]], async (callId, run) => {
    await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'room_x', 'repair', 'ambiguous')", [callId]);
    await run();
  });
  expect(Object.keys(recorded).length).toBe(43);
}, 120_000);
