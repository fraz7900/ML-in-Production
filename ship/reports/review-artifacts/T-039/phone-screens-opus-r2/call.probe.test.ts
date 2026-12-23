/** Review probes, T-039 S4.2a (F-T-039-1121 and following). A test that is RED shows the fault on head ca5c53a4. */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";

import { createCallPanel } from "../../projects/yaarian/apps/mobile/dev/callPanel";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { createAndroidAudioBridge } from "../../projects/yaarian/apps/mobile/src/calls/androidAudioBridge";
import { createAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { callOverlayModel } from "../../projects/yaarian/apps/mobile/src/viewmodel/callUi";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../../projects/yaarian/apps/mobile/test-support/mediaFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** A phone's AudioManager: the device list fills `slowMs` after start, as the main thread gets to it. */
function androidAudio(slowMs: () => number) {
  let filledAt: number | null = null;
  return createAndroidAudioBridge({
    now: Date.now,
    session: {
      configureAudio: async () => undefined,
      startAudioSession: async () => void (filledAt = Date.now() + slowMs()),
      stopAudioSession: async () => void (filledAt = null),
      getAudioOutputs: async () => (filledAt !== null && Date.now() >= filledAt ? ["earpiece", "speaker"] : []),
      selectAudioOutput: async () => undefined,
    },
  });
}

interface Options {
  slowMs?: () => number;
  permission?: "granted" | "denied";
}

async function world({ slowMs, permission = "granted" }: Options = {}) {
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
    const mic = new FakeCapture(log);
    mic.permission = me === B ? permission : "granted";
    const bus = new EventBus();
    buses.set(me, bus);
    const api = {
      send: send(me),
      block: async () => {
        throw new ApiError("network", 0);
      },
      getCallConsent: async () => ({ friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true }),
    };
    const scope = new SessionScope({ api: api as never, bus });
    const native = {
      audio: createAudioQueue(slowMs === undefined ? new FakeAudioBridge(log) : androidAudio(slowMs)),
      capture: mic,
      createRoom: () => (rooms.push(new FakeRoom(log)), rooms.at(-1)!),
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
    };
    const runtime = callRuntimeFor(scope, { selfId: me, environment: "test", native, acceptEnabled: true, captureEnabled: true })!;
    const friendship = { id: FRIENDSHIP, friend: me === A ? B : A, friendHandle: "x", since: "" } as never;
    const panel = createCallPanel({ api: api as never, runtime, friendship });
    panel.start();
    const { controller } = runtime;
    return {
      panel, controller, rooms, mic,
      view: () => panel.getSnapshot(),
      state: () => controller.snapshot(),
      screen: () => callOverlayModel(controller.snapshot(), { peerLabel: "Your friend", acceptEnabled: true }),
      accept: () => controller.accept(controller.snapshot().gen, controller.snapshot().callId!),
      close: () => controller.dismiss(controller.snapshot().gen),
    };
  };
  const phones = { a: phone(A), b: phone(B) };
  await settle();
  return phones;
}

test("1121: after a call nobody answered, a phone can call again", async () => {
  const { a, b } = await world();
  a.panel.call();
  await settle();
  expect(b.state().phase).toBe("incomingRinging");
  await wait(70);
  // What each person has in front of them: no call screen (so no Close), and under it the panel.
  expect([a.screen(), b.screen()]).toEqual([null, null]);
  await wait(600);
  expect({ a: a.view().canCall, b: b.view().canCall }).toEqual({ a: true, b: true });
});

test("1122: the clock and the hear button wait for the other phone to be in the room", async () => {
  const { a, b } = await world();
  a.panel.call();
  await settle();
  b.accept();
  await wait(5);
  expect(a.rooms[0]!.hasPeer).toBe(false);
  expect(a.screen()!.status).toMatch(/^Waiting for/);
  expect(a.view().seconds).toBeNull();
});

test("1123: one slow first start of the sound does not refuse every later call", async () => {
  let first = true;
  const { a, b } = await world({ slowMs: () => (first ? 2_600 : 50) });
  a.panel.call();
  await settle();
  b.accept();
  await wait(5);
  first = false;
  const said = a.screen()?.status;
  a.close();
  b.close();
  await wait(5);
  a.panel.call();
  await settle();
  b.accept();
  await wait(5);
  expect({ said, second: a.state().phase, reason: a.state().endedReason }).toMatchObject({ second: "active" });
});

test("control: with a quick start of the sound the same two calls connect", async () => {
  const { a, b } = await world({ slowMs: () => 50 });
  for (let round = 0; round < 2; round += 1) {
    a.panel.call();
    await settle();
    b.accept();
    await wait(5);
    expect([a.state().connected, b.state().connected]).toEqual([true, true]);
    a.controller.hangUp(a.state().gen, a.state().callId);
    await wait(3);
    a.close();
    b.close();
    await wait(1);
  }
});

test("what the two phones say when the called one has no microphone permission (reading, not a claim)", async () => {
  const { a, b } = await world({ permission: "denied" });
  a.panel.call();
  await settle();
  b.accept();
  await wait(5);
  expect([a.screen()!.status, b.screen()!.status]).toEqual(["The call ended.", "The call lost its connection."]);
});
