/**
 * Review probes, round 2: the lines of the phone screen with the app's REAL CallController (the slice's own test uses a
 * hand-made controller whose `gen` stays the same for a whole call; the real one raises it at every transition).
 * A test that is RED shows a fault on head 34b097c3.
 */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";

import { createLineWriter } from "../../projects/yaarian/apps/mobile/dev/harnessLine";
import { createReport, type Sample } from "../../projects/yaarian/apps/mobile/dev/harnessReport";
import { readSample } from "../../projects/yaarian/apps/mobile/dev/harnessStats";
import { createAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../../projects/yaarian/apps/mobile/test-support/mediaFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);
const SAMPLE: Sample = { up: { proto: "tcp", port: 17_881 }, down: { proto: "tcp", port: 17_881 }, bytesUp: 1, bytesDown: 1, energy: 0.1, mic: true };

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

type Line = { k: string; p?: string; b?: string; c: number | null; why?: string | null; s?: number };

async function world() {
  const buses = new Map<AccountId, EventBus>();
  let call: Call | null = null;
  let calls = 0;
  const publish = (to: AccountId[], event: object) =>
    queueMicrotask(() => to.forEach((id) => buses.get(id)!.publish({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as ServerEvent)));
  const end = (state: Call["state"], type: string) => {
    call = { ...call!, state };
    publish([A, B], { type, callId: call.id, reason: "hangup" });
  };
  const send = (me: AccountId) => async (spec: { path: string; body?: unknown }) => {
    if (spec.path === "/v1/calls") {
      calls += 1;
      call = makeCall({ id: `${CALL_ID.slice(0, -1)}${calls}`, caller: me, callee: me === A ? B : A, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never);
      publish([call.callee as AccountId], { type: "call.ringing", call });
    } else if (spec.path.endsWith("/token")) {
      return { token: "jwt", serverUrl: "ws://127.0.0.1:17880", expiresAt: new Date(Date.now() + 30_000).toISOString() };
    } else if (spec.path.endsWith("/actions")) {
      const { action } = spec.body as { action: string };
      if (action === "accept") {
        call = { ...call!, state: "accepted" };
        publish([A, B], { type: "call.accepted", callId: call.id });
        return { call, acceptedByThisSession: true };
      }
      if (action === "decline") end("declined", "call.declined");
      else if (action === "cancel") end("cancelled", "call.cancelled");
      else end("ended", "call.ended");
    }
    return { call: call!, acceptedByThisSession: undefined };
  };
  const phone = (me: AccountId) => {
    const log: string[] = [];
    const rooms: FakeRoom[] = [];
    const bus = new EventBus();
    buses.set(me, bus);
    const api = { send: send(me), block: async () => end("ended", "call.ended") };
    const native = {
      audio: createAudioQueue(new FakeAudioBridge(log)),
      capture: new FakeCapture(log),
      createRoom: () => (rooms.push(new FakeRoom(log)), rooms.at(-1)!),
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
    };
    const scope = new SessionScope({ api: api as never, bus });
    const { controller } = callRuntimeFor(scope, { selfId: me, environment: "test", native, acceptEnabled: true, captureEnabled: true })!;
    const lines: Line[] = [];
    createReport(createLineWriter((line) => lines.push(JSON.parse(line.slice(10)) as Line), Date.now), Date.now).watch(controller, async () => SAMPLE);
    const at = () => [controller.snapshot().gen, controller.snapshot().callId] as const;
    return {
      controller, rooms, lines,
      start: () => controller.start(FRIENDSHIP, me === A ? B : A),
      accept: () => controller.accept(...at()),
      end: () => controller.hangUp(...at()),
      block: () => controller.blockPeer(me === A ? B : A),
      close: () => controller.dismiss(controller.snapshot().gen),
      said: () => lines.map((line) => `${line.k === "phase" ? line.p : line.k === "tap" ? `tap ${line.b}` : `reading ${line.s}`} c=${line.c}${line.why ? ` ${line.why}` : ""}`),
    };
  };
  const phones = { a: phone(A), b: phone(B) };
  await settle();
  return phones;
}

async function connect({ a, b }: Awaited<ReturnType<typeof world>>) {
  a.start();
  await settle();
  b.accept();
  await settle();
  for (const phone of [a, b]) phone.rooms.at(-1)!.setPeer(true);
  await settle();
}

test("lines: one call has ONE number from its first line to its last, on both phones, and the second call the next one", async () => {
  const w = await world();
  await connect(w);
  await wait(11);
  w.a.end();
  await wait(1);
  w.a.close();
  w.b.close();
  await connect(w);
  await wait(1);
  void w.b.block();
  await wait(1);
  console.info(`caller:\n  ${w.a.said().join("\n  ")}\ncallee:\n  ${w.b.said().join("\n  ")}`);
  expect([...new Set(w.a.lines.map((line) => line.c))]).toEqual([1, 2]);
  expect([...new Set(w.b.lines.map((line) => line.c))]).toEqual([1, 2]);
});

test("lines: the phone whose person tapped End says 'ended, local'", async () => {
  const w = await world();
  await connect(w);
  w.a.end();
  await wait(1);
  expect(w.a.lines.filter((line) => line.p === "ended").map((line) => line.why)).toEqual(["local"]);
});

test("lines: there is one reading at the end of a call", async () => {
  const w = await world();
  await connect(w);
  await wait(7);
  w.a.end();
  await wait(1);
  expect(w.a.lines.filter((line) => line.k === "reading").map((line) => line.s)).toEqual([5, 7]);
});

test("lines (D-435): the other person drops out for a moment: no new phase, and the readings go on", async () => {
  const w = await world();
  await connect(w);
  await wait(6);
  const before = w.a.lines.length;
  w.a.rooms[0]!.setPeer(false);
  await wait(10);
  w.a.rooms[0]!.setPeer(true);
  await wait(1);
  const after = w.a.said().slice(before);
  console.info(after.join("\n"));
  expect(after.filter((line) => !line.startsWith("reading"))).toEqual([]);
  expect(after.filter((line) => line.startsWith("reading"))).toHaveLength(2);
});

test("stats: an entry of the report that is not an object gives nulls, not a rejection nobody handles", async () => {
  const room = { engine: { pcManager: { publisher: { getStats: async () => new Map([["x", null]]) } } } };
  await expect(readSample({ room: room as never, track: null })).resolves.toMatchObject({ bytesUp: null });
});

test("stats: a reader that throws at once is null too", async () => {
  const room = { engine: { pcManager: { publisher: { getStats: () => { throw new Error("closed"); } } } } };
  await expect(readSample({ room: room as never, track: null })).resolves.toMatchObject({ bytesUp: null });
});
