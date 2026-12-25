// T-041 S7 P4e: random orders of one person's taps and yeses with the real factory and controller, a good network and a
// stand-in server. No accepted request is lost. Fixed seeds; after the P4 review's simulation.
import { PATHS } from "../src/api/endpoints";
import { createPracticeCallApi, type CallApi } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import type { CallRuntime } from "../src/calls/callRuntime";
import type { MediaPort } from "../src/calls/callTypes";
import { EventBus } from "../src/events/bus";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { SessionScope } from "../src/sync/sessionScope";
import { req } from "../test-support/askHarness";
import { callAt, CONNECTED_STATE, FakeApi, FakeClock, FakeHandle, ringing } from "../test-support/callFakes";
import { CHOICE, flush } from "../test-support/askWorld";
import { FRIEND, ME } from "../test-support/fixtures";

jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
let mockKeys = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `11111111-1111-4111-8111-${String((mockKeys += 1)).padStart(12, "0")}` }));
jest.mock("expo-secure-store", () => ({}));

function random(seed: number) {
  let a = seed * 2_654_435_761;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return { chance: (p: number) => next() < p, between: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo)) };
}

interface Row {
  request: ReturnType<typeof req>;
  over: boolean;
  connected: boolean;
  left: boolean;
  /** The join is made to fail, as a room sometimes does. */
  noRoom: boolean;
  ends: number;
}

/** `rings`: a friend calls once while a request is under way, and I decline within 9 s: none is given up for that. */
async function one(seed: number, rings = false) {
  const rnd = random(seed);
  const clock = new FakeClock();
  const bus = new EventBus();
  const rows: Row[] = [];
  const byCall = (id: string) => rows.find((row) => row.request.callId === id)!;
  const later = <T>(value: () => T): Promise<T> =>
    new Promise((resolve) => void clock.setTimer(() => resolve(value()), rnd.between(30, 600)));
  const view = (row: Row) => ({
    call: { id: row.request.callId, kind: "practice", requestId: row.request.id, caller: ME, callee: FRIEND, language: "ur",
      state: row.over ? "ended" : "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z" },
  });
  const change = (row: Row, status: "accepted" | "closed" | "cancelled") => {
    if (row.request.status !== "pending") return;
    const callId = status === "accepted" ? { callId: `call_${String(rows.indexOf(row)).padStart(22, "0")}` } : {};
    row.request = { ...row.request, status, ...callId };
    const request = row.request;
    clock.setTimer(() => bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request } as never), rnd.between(20, 900));
  };
  const send = (sent: { method: string; path: string }): Promise<unknown> => {
    const { method, path } = sent;
    if (method === "POST" && path === PATHS.talkRequests) {
      const row: Row = { request: req({ id: `treq_${String(rows.length).padStart(22, "0")}` }), over: false, connected: false,
        left: false, noRoom: rnd.chance(0.3), ends: 0 };
      rows.push(row);
      clock.setTimer(() => change(row, rnd.chance(0.8) ? "accepted" : "closed"), rnd.between(300, 20_000));
      return later(() => row.request);
    }
    if (path.startsWith("/v1/calls/")) {
      const row = byCall(path.split("/")[3]!);
      if (method === "POST") row.ends += 1;
      return later(() => {
        if (method === "POST") row.over = true;
        return view(row);
      });
    }
    const row = rows.find((item) => path.includes(item.request.id));
    if (row === undefined) return new Promise(() => undefined); // the own state and lists: not asked for here
    if (method === "POST") change(row, "cancelled");
    return later(() => row.request);
  };
  const media: MediaPort = {
    join: async ({ callId, signal }) => {
      await new Promise<void>((resolve) => void clock.setTimer(resolve, rnd.between(200, 3_000)));
      if (signal.aborted || byCall(callId).noRoom) throw new Error("no room");
      return new FakeHandle(CONNECTED_STATE);
    },
  };
  const scope = new SessionScope({ api: { send } as never, bus, schedule: clock.setTimer });
  const controller = new CallController({
    api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: createPracticeCallApi(scope.api),
    selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  bus.subscribe((event) => controller.handleEvent(event));
  const runtime = practiceRuntimeFor(scope, { selfId: ME, calls: { controller } as CallRuntime, now: clock.now, setTimer: clock.setTimer })!;
  controller.subscribe((shot) => {
    if (shot.phase === "active") byCall(shot.callId!).connected = true;
  });
  let declineAt = 0;
  let rang = 0; // the number of the request that had its ring
  for (let step = 0; step < 1_500; step += 1) {
    clock.advance(100);
    await flush();
    const shot = controller.snapshot();
    const { phase } = runtime.snapshot();
    const quiet = step < 900;
    if (shot.phase === "ended") controller.dismiss(shot.gen);
    if (rings && shot.phase === "idle" && (phase === "joining" || phase === "waiting") && rang < rows.length &&
      rnd.chance(phase === "joining" ? 0.5 : 0.01)) {
      const id = `call_${"R".repeat(16)}${String((rang = rows.length)).padStart(6, "0")}`;
      controller.handleEvent(ringing(callAt(clock, { id, caller: FRIEND, callee: ME })) as never);
      declineAt = step + rnd.between(60, 90);
    }
    if (shot.phase === "incomingRinging" && step >= declineAt) controller.hangUp(shot.gen, shot.callId);
    if (shot.phase === "active" && rnd.chance(0.02)) controller.hangUp(shot.gen, shot.callId);
    if (!quiet) continue;
    if (phase === "none" && shot.phase === "idle" && rnd.chance(0.2)) runtime.ask(CHOICE);
    else if ((phase === "noCall" || phase === "refused") && rnd.chance(0.2)) {
      if (rnd.chance(0.5)) runtime.dismiss();
      else runtime.ask(CHOICE);
    } else if ((phase === "waiting" || phase === "joining") && rnd.chance(0.005)) {
      rows.at(-1)!.left = true;
      runtime.cancel();
    }
  }
  const lost = rows.filter((row) => row.request.status === "accepted" && !row.left && !row.noRoom && !row.connected).length;
  const twice = rows.filter((row) => row.ends > 1).length;
  const { phase } = runtime.snapshot();
  scope.close();
  return { lost, twice, stuck: ["none", "noCall", "refused"].includes(phase) ? 0 : 1, asked: rows.length };
}

it("loses no accepted request, ends none twice and never stays stuck", async () => {
  const bad: Record<number, unknown> = {};
  let asked = 0;
  for (let seed = 1; seed <= 150; seed += 1) {
    const { asked: made, ...found } = await one(seed);
    asked += made;
    if (Object.values(found).some((count) => count > 0)) bad[seed] = found;
  }
  expect(bad).toEqual({});
  expect(asked).toBeGreaterThan(300); // the runs do ask
}, 60_000);

it("the same with a friend's rings in between (F-T-041-2619)", async () => {
  const bad: Record<number, unknown> = {};
  for (let seed = 1; seed <= 150; seed += 1) {
    const { lost, twice, stuck } = await one(seed, true);
    if (lost + twice + stuck > 0) bad[seed] = { lost, twice, stuck };
  }
  expect(bad).toEqual({});
}, 60_000);
