/**
 * @jest-environment node
 */
import { createSdkMediaRoom, type SdkRoomLike } from "../src/calls/sdkMediaRoom";
import { createUnavailableNative } from "../src/calls/nativeBridges";

function fakeRoom() {
  const handlers = new Map<string, (() => void)[]>();
  const calls: string[] = [];
  let state = "disconnected";
  const room: SdkRoomLike = {
    remoteParticipants: new Map(),
    get state() {
      return state;
    },
    connect: async (url, token, options) => {
      calls.push(`connect ${url} ${JSON.stringify(options)}`);
      void token;
      state = "connected";
    },
    disconnect: async () => {
      calls.push("disconnect");
      state = "disconnected";
    },
    on: (event, handler) => void handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    off: (event, handler) => void handlers.set(event, (handlers.get(event) ?? []).filter((item) => item !== handler)),
    localParticipant: { publishTrack: async () => ({}), unpublishTrack: async () => undefined, trackPublications: new Map() },
  };
  return { room, calls, fire: (event: string) => (handlers.get(event) ?? []).forEach((handler) => handler()), count: (event: string) => (handlers.get(event) ?? []).length };
}

describe("SDK room wrapper (audio-only Room)", () => {
  test("connected mirrors the SDK connection state", async () => {
    const f = fakeRoom();
    const wrapper = createSdkMediaRoom(f.room);
    expect(wrapper.connected).toBe(false);
    await wrapper.connect("wss://rtc.example.test", "tok", { maxRetries: 0, websocketTimeout: 1000 });
    expect(wrapper.connected).toBe(true);
    await wrapper.disconnect();
    expect(wrapper.connected).toBe(false);
  });

  test("connect passes the options through and enables no microphone, camera or automatic publication", async () => {
    const f = fakeRoom();
    await createSdkMediaRoom(f.room).connect("wss://rtc.example.test", "tok", { maxRetries: 0, websocketTimeout: 1000 });
    expect(f.calls[0]).toBe('connect wss://rtc.example.test {"maxRetries":0,"websocketTimeout":1000,"autoSubscribe":true}');
  });

  test("onDisconnected subscribes to the SDK disconnect event and unsubscribes cleanly", () => {
    const f = fakeRoom();
    const wrapper = createSdkMediaRoom(f.room);
    let calls = 0;
    const off = wrapper.onDisconnected(() => (calls += 1));
    f.fire("disconnected");
    expect(calls).toBe(1);
    off();
    f.fire("disconnected");
    expect(calls).toBe(1);
    expect(f.count("disconnected")).toBe(0);
  });

  test("publishing is unavailable while native capture is off: it rejects with a fixed code and unpublish is a no-op", async () => {
    const wrapper = createSdkMediaRoom(fakeRoom().room);
    await expect(wrapper.publishAudio({} as never)).rejects.toThrow("capture_unavailable");
    await expect(wrapper.unpublish({} as never)).resolves.toBeUndefined();
  });

  test("F-T-039-105 a room without an engine event source refuses to publish and stops the track", async () => {
    const f = fakeRoom();
    const wrapper = createSdkMediaRoom(f.room);
    await wrapper.connect("wss://rtc.example.test", "tok", { maxRetries: 0, websocketTimeout: 1000 });
    let stopped = false;
    const track = {
      id: "no-engine",
      mediaStreamTrack: { kind: "audio", readyState: "live" },
      live: true,
      enabled: true,
      nativeMuted: false,
      stop: () => {
        stopped = true;
      },
      setEnabled: () => undefined,
      onChange: () => () => undefined,
    };
    await expect(wrapper.publishAudio(track as never)).rejects.toThrow("capture_unavailable");
    expect(stopped).toBe(true);
  });

  test("works over the real pinned SDK Room: not connected before connect, subscribe and unsubscribe, disconnect is safe", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lk = require("livekit-client") as typeof import("livekit-client");
    const room = new lk.Room();
    const wrapper = createSdkMediaRoom(room as unknown as SdkRoomLike);
    expect(wrapper.connected).toBe(false);
    const off = wrapper.onDisconnected(() => undefined);
    off();
    await expect(Promise.resolve(wrapper.disconnect())).resolves.toBeUndefined();
  });
});

describe("unavailable native stack (fails closed until the device measurement exists)", () => {
  const native = () =>
    createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });

  test("the audio session cannot start: the queue reports failed, so nothing is believed active", async () => {
    const stack = native();
    const lease = stack.audio.open({ sessionId: "S", callId: "call_A", gen: 1 });
    await expect(stack.audio.start(lease)).resolves.toEqual({ status: "failed" });
  });

  test("the microphone permission is never granted and no track is ever acquired", async () => {
    const stack = native();
    await expect(stack.capture.requestPermission()).resolves.toBe("denied");
    await expect(stack.capture.acquire({ leaseId: 1, signal: new AbortController().signal })).resolves.toBeNull();
  });
});
