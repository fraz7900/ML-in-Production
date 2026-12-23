/** T-039 S4.2a: two test phones with the app's real call runtime and fake native parts, against a small fake server. */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { createCallPanel } from "../dev/callPanel";
import { ApiError } from "../src/api/errors";
import { createAudioQueue } from "../src/calls/audioQueue";
import { callRuntimeFor } from "../src/calls/callScope";
import { NATIVE_CAPTURE_ENABLED } from "../src/calls/captureConfig";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../test-support/mediaFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function world(capture: { captureEnabled?: boolean } = { captureEnabled: true }) {
  const buses = new Map<AccountId, EventBus>();
  let friends = true;
  let call: Call | null = null;
  let calls = 0;
  const publish = (to: AccountId[], event: object) => queueMicrotask(() => to.forEach((id) => buses.get(id)!.publish({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as ServerEvent)));
  const end = (state: Call["state"], type: string) => {
    call = { ...call!, state };
    publish([A, B], { type, callId: call.id, reason: "hangup" });
  };

  const send = (me: AccountId) => async (spec: { method: string; path: string; body?: unknown }) => {
    if (spec.path === "/v1/calls") {
      if (!friends) throw new ApiError("not_found", 404);
      calls += 1;
      const id = `${CALL_ID.slice(0, -1)}${calls}`;
      call = makeCall({ id, caller: me, callee: me === A ? B : A, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never);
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
    const mic = new FakeCapture(log);
    const bus = new EventBus();
    buses.set(me, bus);
    const api = {
      send: send(me),
      block: async () => {
        friends = false;
        if (call !== null && (call.state === "ringing" || call.state === "accepted")) end("ended", "call.ended");
      },
      getCallConsent: async () => {
        if (!friends) throw new ApiError("not_found", 404);
        return { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true };
      },
    };
    const scope = new SessionScope({ api: api as never, bus });
    const native = {
      audio: createAudioQueue(new FakeAudioBridge(log)),
      capture: mic,
      createRoom: () => (rooms.push(new FakeRoom(log)), rooms.at(-1)!),
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
    };
    const runtime = callRuntimeFor(scope, { selfId: me, environment: "test", native, acceptEnabled: true, ...capture })!;
    const friendship = { id: FRIENDSHIP, friend: me === A ? B : A, friendHandle: "x", since: "" } as never;
    const panel = createCallPanel({ api: api as never, runtime, friendship });
    const stop = panel.start();
    const { controller } = runtime;
    return {
      api, friendship, panel, controller, rooms, mic, scope, runtime, stop,
      view: () => panel.getSnapshot(),
      state: () => controller.snapshot(),
      accept: () => controller.accept(controller.snapshot().gen, controller.snapshot().callId!),
      end: () => controller.hangUp(controller.snapshot().gen, controller.snapshot().callId!),
      close: () => controller.dismiss(controller.snapshot().gen),
    };
  };
  const phones = { a: phone(A), b: phone(B) };
  await settle();
  return phones;
}

async function connect({ a, b }: Awaited<ReturnType<typeof world>>) {
  a.panel.call();
  await settle();
  b.accept();
  await wait(1);
  for (const phone of [a, b]) phone.rooms.at(-1)!.setPeer(true); // each is now in the other's room
  await settle();
}

test("from Call to End on both sides, then Call again with everything of the first call let go", async () => {
  const w = await world();
  const { a, b } = w;
  expect([a.view().canCall, a.view().calledBefore]).toEqual([true, false]);
  await connect(w);
  expect([a.state().connected, b.state().connected]).toEqual([true, true]);
  await wait(64);
  a.panel.heard();
  expect(a.view()).toMatchObject({ seconds: expect.any(Number), heard: true, canCall: false });
  expect(a.view().seconds).toBeGreaterThanOrEqual(64);
  expect([a.mic.tracks[0]!.live, b.mic.tracks[0]!.live]).toEqual([true, true]);
  a.end();
  await wait(1);
  expect([a.state().phase, b.state().phase]).toEqual(["ended", "ended"]);
  expect([a.view().seconds, b.view().seconds]).toEqual([null, null]);
  for (const phone of [a, b]) {
    expect(phone.mic.tracks.map((track) => track.live)).toEqual([false]);
    expect(phone.rooms[0]!.disconnects).toBeGreaterThan(0);
    phone.close();
  }
  await wait(1);
  expect([a.view().canCall, a.view().calledBefore]).toEqual([true, true]);
  await connect(w);
  expect([a.rooms.length, a.view().heard, a.view().seconds! < 2]).toEqual([2, false, true]);
});

test.each([
  ["the other refuses", async (w: Awaited<ReturnType<typeof world>>) => void w.b.controller.hangUp(w.b.state().gen, w.b.state().callId!)],
  ["nobody answers", async () => wait(70)],
  ["the caller ends while it is still ringing", async (w: Awaited<ReturnType<typeof world>>) => void w.a.end()],
])("%s: the call ends and nothing was recorded", async (_name, act) => {
  const w = await world();
  w.a.panel.call();
  await settle();
  await act(w);
  await wait(1);
  expect(w.a.state().phase).toBe("ended");
  expect([w.a.mic.acquires.length, w.b.mic.acquires.length]).toEqual([0, 0]);
});

test("a lost connection ends the clock and the call", async () => {
  const w = await world();
  await connect(w);
  w.a.rooms[0]!.emitDisconnected();
  await wait(1);
  expect([w.a.state().phase, w.a.view().seconds]).toEqual(["ended", null]);
});

test("after a block neither phone is offered Call, and the panel says it is refused", async () => {
  const w = await world();
  await connect(w);
  void w.a.controller.blockPeer(B);
  expect(w.a.mic.tracks[0]!.live).toBe(false); // at once, before the server has answered
  await wait(4);
  expect(w.b.mic.tracks[0]!.live).toBe(false);
  w.a.close();
  w.b.close();
  await wait(4);
  expect([w.a.view().refused, w.a.view().canCall, w.b.view().refused, w.b.view().canCall]).toEqual([true, false, true, false]);
});

test("F-T-039-1141: after Block and Close at once, Call is not offered again", async () => {
  const w = await world();
  await connect(w);
  await w.a.controller.blockPeer(B);
  await settle();
  w.a.close();
  w.b.close();
  expect([w.a.view().canCall, w.b.view().canCall]).toEqual([false, false]);
});

test("F-T-039-1141: a yes that was asked for before the block does not override the refusal", async () => {
  const { a } = await world();
  const yes = await a.api.getCallConsent();
  let complete!: () => void;
  jest.spyOn(a.api, "getCallConsent").mockImplementationOnce(() => new Promise((resolve) => (complete = () => resolve(yes))));
  await wait(3);
  await a.controller.blockPeer(B);
  await wait(3);
  expect(a.view()).toMatchObject({ refused: true, canCall: false });
  complete();
  await settle();
  expect(a.view()).toMatchObject({ refused: true, canCall: false });
});

test("F-T-039-1142, 1144: while it is not known it says checking, then that it lasts; never two reads at once", async () => {
  const { a } = await world();
  a.stop();
  const read = jest.spyOn(a.api, "getCallConsent").mockImplementation(() => new Promise(() => undefined));
  const panel = createCallPanel({ api: a.api as never, runtime: a.runtime, friendship: a.friendship });
  const stop = panel.start();
  expect(panel.getSnapshot()).toMatchObject({ checking: "yes", canCall: false, refused: false });
  await wait(2);
  expect(read).toHaveBeenCalledTimes(1);
  await wait(9);
  expect(panel.getSnapshot().checking).toBe("long");
  expect(read.mock.calls.length).toBeLessThanOrEqual(4); // one for each 3 s, not more
  read.mockRestore();
  await wait(4); // the hanging read is given up, and the next one answers
  expect(panel.getSnapshot()).toMatchObject({ checking: null, canCall: true });
  stop();
});

test("F-T-039-1121: after a ring nobody answered, both phones offer Call again, and it rings", async () => {
  const { a, b } = await world();
  a.panel.call();
  await settle();
  await wait(70);
  expect([a.state().phase, a.state().overlay, b.state().overlay]).toEqual(["ended", false, false]);
  expect([a.view().canCall, a.view().calledBefore, b.view().canCall]).toEqual([true, true, true]);
  a.panel.call();
  await settle();
  expect(b.state().phase).toBe("incomingRinging");
});

test("F-T-039-1122: no clock while the other phone is not in the room", async () => {
  const { a, b } = await world();
  a.panel.call();
  await settle();
  b.accept();
  await wait(5);
  expect([a.state().connected, a.view().seconds]).toEqual([true, null]);
  a.rooms[0]!.setPeer(true);
  await wait(2);
  expect(a.view().seconds).toBeGreaterThanOrEqual(2);
  a.rooms[0]!.setPeer(false);
  await wait(3); // the app's own screen waits 2 s before it calls the other person gone
  expect(a.view().seconds).toBeNull();
});

test("F-T-039-1123: a lost connection is remembered until the next call", async () => {
  const w = await world();
  await connect(w);
  w.a.rooms[0]!.emitDisconnected();
  await wait(1);
  w.a.close();
  w.b.close();
  await wait(1);
  expect(w.a.view()).toMatchObject({ lost: true, canCall: true });
  await connect(w);
  expect(w.a.view().lost).toBe(false);
});

test("without the option the microphone is never touched, and only the test screen passes it", async () => {
  const w = await world({});
  await connect(w);
  expect([NATIVE_CAPTURE_ENABLED, w.a.mic.permissionRequests, w.a.mic.acquires.length]).toEqual([false, 0, 0]);

  const app = path.resolve(__dirname, "..");
  const forwarding = ["src/calls/callScope.ts", "src/calls/callRuntime.ts", "src/calls/liveKitMedia.ts"];
  const files = (readdirSync(path.join(app, "src"), { recursive: true }) as string[]).filter((file) => /\.tsx?$/.test(file)).map((file) => `src/${file}`);
  const naming = [...files, "App.tsx"].filter((file) => /captureEnabled/.test(readFileSync(path.join(app, file), "utf8")));
  expect(naming.sort()).toEqual([...forwarding].sort());
});
