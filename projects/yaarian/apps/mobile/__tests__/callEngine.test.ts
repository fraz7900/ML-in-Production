import type { ServerEvent } from "@yaarian/shared";

import type { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { useCalls, type CallController } from "../src/hooks/useCalls";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../test-support/fixtures";
import { fake, resetFake } from "../test-support/livekitFakes";
import { act, mount } from "../test-support/render";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("react-native", () => require("../test-support/native").native);
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("livekit-client", () => require("../test-support/livekitFakes").liveKitClientModule);
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("@livekit/react-native", () => require("../test-support/livekitFakes").reactNativeModule);

const ROOM = { token: "aaaa.bbbb.cccc", serverUrl: "wss://lk.example.com", expiresAt: "2026-12-16T12:10:00.000Z" };
const evt = (event: Record<string, unknown>) => ({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event }) as unknown as ServerEvent;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type FakeApi = Partial<Record<keyof ApiClient, jest.Mock>>;

async function harness(overrides: FakeApi) {
  // Leaving a call always tells the server, so every harness has a hang-up endpoint unless a test overrides it.
  const api: FakeApi = { actOnCall: jest.fn(async () => makeCall({ state: "ended" })), ...overrides };
  let current!: CallController;
  const bus = new EventBus();
  function Probe() {
    current = useCalls(api as unknown as ApiClient, ME, bus, "connecting");
    return null;
  }
  const view = await mount(<Probe />);
  return {
    get: () => current,
    publish: (event: Record<string, unknown>) => act(async () => bus.publish(evt(event))),
    unmount: view.unmount,
  };
}

/** A hook with an outgoing call that the friend has accepted, so the media join begins. */
async function activeCall(api: FakeApi) {
  const h = await harness({ startCall: jest.fn(async () => makeCall()), ...api });
  await act(async () => h.get().start(FRIENDSHIP));
  expect(h.get().phase.kind).toBe("outgoing");
  await h.publish({ type: "call.accepted", callId: CALL_ID });
  return h;
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

beforeEach(() => resetFake());

describe("microphone teardown (B2)", () => {
  it("ending locally disconnects the room even when the REST hang-up fails", async () => {
    const h = await activeCall({
      requestRoomToken: jest.fn(async () => ROOM),
      actOnCall: jest.fn(async () => {
        throw new ApiError("network", 0);
      }),
    });
    await settle();
    expect(h.get().active.status).toBe("connected");
    await act(async () => h.get().leave());
    await settle();
    expect(fake.disconnects).toBe(1);
    expect(fake.audio.stopped).toBe(1);
    expect(h.get().phase.kind).toBe("ended");
    await h.unmount();
  });

  it("never enables the microphone when the screen unmounts while the token is still pending", async () => {
    const token = deferred<typeof ROOM>();
    const h = await activeCall({ requestRoomToken: jest.fn(() => token.promise), actOnCall: jest.fn(async () => makeCall({ state: "ended" })) });
    await h.unmount();
    await act(async () => token.resolve(ROOM));
    await settle();
    expect(fake.micCalls).toEqual([]);
    expect(fake.connects).toEqual([]);
  });

  it("a microphone failure after connecting tears everything down and is shown as failed, never 'connected'", async () => {
    fake.denyMicrophone = true;
    const h = await activeCall({ requestRoomToken: jest.fn(async () => ROOM) });
    await settle();
    expect(h.get().active.status).toBe("failed");
    expect(h.get().active.error).not.toBeNull();
    expect(fake.disconnects).toBeGreaterThanOrEqual(1);
    expect(fake.audio.stopped).toBe(1);
    await h.unmount();
  });
});

describe("token gating and server URL", () => {
  it("asks for a room token only after the call is accepted, and joins with exactly what the server returned", async () => {
    const requestRoomToken = jest.fn(async () => ROOM);
    const h = await harness({ startCall: jest.fn(async () => makeCall()), requestRoomToken });
    await act(async () => h.get().start(FRIENDSHIP));
    await settle();
    expect(requestRoomToken).not.toHaveBeenCalled();
    expect(fake.connects).toEqual([]);
    await h.publish({ type: "call.accepted", callId: CALL_ID });
    await settle();
    expect(requestRoomToken).toHaveBeenCalledTimes(1);
    expect(requestRoomToken).toHaveBeenCalledWith({ callId: CALL_ID });
    expect(fake.connects).toEqual([{ url: ROOM.serverUrl, token: ROOM.token }]);
    await h.unmount();
  });

  it("a declined call never gets a token", async () => {
    const requestRoomToken = jest.fn(async () => ROOM);
    const h = await harness({ startCall: jest.fn(async () => makeCall()), requestRoomToken });
    await act(async () => h.get().start(FRIENDSHIP));
    await h.publish({ type: "call.declined", callId: CALL_ID });
    await settle();
    expect(requestRoomToken).not.toHaveBeenCalled();
    await h.unmount();
  });
});

describe("call-state races (M4)", () => {
  it("a delayed accept response cannot resurrect a call that ended meanwhile", async () => {
    const accept = deferred<ReturnType<typeof makeCall>>();
    const h = await harness({ actOnCall: jest.fn(() => accept.promise) });
    await h.publish({ type: "call.ringing", call: makeCall({ caller: FRIEND, callee: ME, createdAt: new Date(Date.now() - 1000).toISOString(), ringExpiresAt: new Date(Date.now() + 60_000).toISOString() }) });
    expect(h.get().phase.kind).toBe("incoming");
    await act(async () => h.get().accept());
    await h.publish({ type: "call.ended", callId: CALL_ID, reason: "ended" });
    expect(h.get().phase.kind).toBe("ended");
    await act(async () => accept.resolve(makeCall({ caller: FRIEND, callee: ME, state: "accepted" })));
    expect(h.get().phase.kind).toBe("ended");
    expect(fake.connects).toEqual([]);
    await h.unmount();
  });

  it("an accepted event that arrives before the start response is not lost", async () => {
    const start = deferred<ReturnType<typeof makeCall>>();
    const h = await harness({ startCall: jest.fn(() => start.promise), requestRoomToken: jest.fn(async () => ROOM) });
    await act(async () => h.get().start(FRIENDSHIP));
    expect(h.get().phase.kind).toBe("starting");
    await h.publish({ type: "call.accepted", callId: CALL_ID });
    await act(async () => start.resolve(makeCall()));
    expect(h.get().phase.kind).toBe("active");
    await h.unmount();
  });

  it("reconciles with GET /v1/calls/:id after an ambiguous accept failure", async () => {
    const getCall = jest.fn(async () => makeCall({ caller: FRIEND, callee: ME, state: "accepted" }));
    const h = await harness({ actOnCall: jest.fn(async () => { throw new ApiError("network", 0); }), getCall, requestRoomToken: jest.fn(async () => ROOM) });
    await h.publish({ type: "call.ringing", call: makeCall({ caller: FRIEND, callee: ME, createdAt: new Date(Date.now() - 1000).toISOString(), ringExpiresAt: new Date(Date.now() + 60_000).toISOString() }) });
    await act(async () => h.get().accept());
    await settle();
    expect(getCall).toHaveBeenCalledWith(CALL_ID);
    expect(h.get().phase.kind).toBe("active");
    await h.unmount();
  });
});

describe("call errors and controls (M5)", () => {
  it("surfaces a refused call start as friendly text and returns to idle", async () => {
    const h = await harness({
      startCall: jest.fn(async () => {
        throw new ApiError("no_mutual_consent", 409);
      }),
    });
    await act(async () => h.get().start(FRIENDSHIP));
    await settle();
    expect(h.get().phase.kind).toBe("idle");
    expect(h.get().error).toBe("This friend isn't taking calls right now");
    await h.unmount();
  });

  it("keeps mute and speaker disabled until the room is connected", async () => {
    const gate = deferred<void>();
    fake.connectGate = gate.promise;
    const h = await activeCall({ requestRoomToken: jest.fn(async () => ROOM) });
    await settle();
    expect(h.get().active.status).toBe("connecting");
    await act(async () => h.get().toggleMute());
    expect(fake.micCalls).toEqual([]);
    await act(async () => gate.resolve());
    await settle();
    expect(h.get().active.status).toBe("connected");
    await h.unmount();
  });

  it("flips mute and speaker only after they succeed, and survives a failure", async () => {
    const h = await activeCall({ requestRoomToken: jest.fn(async () => ROOM) });
    await settle();
    expect(h.get().active.speakerOn).toBe(false);
    await act(async () => h.get().toggleSpeaker());
    await settle();
    expect(h.get().active.speakerOn).toBe(true);
    fake.audio.selectFails = true;
    await act(async () => h.get().toggleSpeaker());
    await settle();
    expect(h.get().active.speakerOn).toBe(true);
    expect(h.get().active.error).toMatch(/try again/i);
    expect(h.get().active.controlsBusy).toBe(false);
    await act(async () => h.get().toggleMute());
    await settle();
    expect(h.get().active.muted).toBe(true);
    await h.unmount();
  });

  it("shows a dropped room as disconnected, not connected", async () => {
    const h = await activeCall({ requestRoomToken: jest.fn(async () => ROOM), getCall: jest.fn(async () => makeCall({ state: "accepted" })) });
    await settle();
    await act(async () => fake.listeners.get("disconnected")?.());
    expect(h.get().active.status).toBe("disconnected");
    await h.unmount();
  });
});
