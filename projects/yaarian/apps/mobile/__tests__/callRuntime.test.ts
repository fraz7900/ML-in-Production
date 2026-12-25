import { EventBus } from "../src/events/bus";
import { createAudioQueue } from "../src/calls/audioQueue";
import { CALL_ACCEPT_ENABLED } from "../src/calls/rollout";
import { createCallRuntime, type CallRuntimeDeps } from "../src/calls/callRuntime";
import { createUnavailableNative, type NativeCallDeps } from "../src/calls/nativeBridges";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_ID, FRIEND, FakeApi, FakeClock, ME, callEvent, endedEvent, incoming, ringing, settle, view } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush, type Log } from "../test-support/mediaFakes";

function setup(options: { acceptEnabled?: boolean; native?: "fake" | "unavailable" } = {}) {
  const log: Log = [];
  const clock = new FakeClock();
  const api = new FakeApi(log, { mode: "auto", now: clock.now });
  const bus = new EventBus();
  const room = new FakeRoom(log);
  const capture = new FakeCapture(log);
  const bridge = new FakeAudioBridge(log);
  const blocks: string[] = [];
  const fake: NativeCallDeps = {
    audio: createAudioQueue(bridge),
    capture,
    createRoom: () => room,
    sdk: { setLogLevel: (level) => log.push(`sdk:log:${level}`) },
    guard: { isInstalled: () => true, protect: () => log.push("guard:protect") },
  };
  const deps: CallRuntimeDeps = {
    api,
    bus,
    selfId: ME,
    environment: "production",
    blockPeer: async (peerId) => void blocks.push(peerId),
    native: options.native === "unavailable" ? createUnavailableNative({ guard: fake.guard, sdk: fake.sdk, createRoom: () => room }) : fake,
    now: clock.now,
    setTimer: clock.setTimer,
    ...(options.acceptEnabled === undefined ? {} : { acceptEnabled: options.acceptEnabled }),
  };
  const runtime = createCallRuntime(deps);
  return { log, clock, api, bus, room, capture, bridge, blocks, deps, runtime, controller: runtime.controller };
}

async function ringAndAccept(t: ReturnType<typeof setup>) {
  const call = incoming(t.clock);
  t.bus.publish(ringing(call));
  const ring = t.controller.snapshot();
  t.controller.accept(ring.gen, call.id);
  await settle();
  t.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
  await flush();
  return call;
}

describe("call runtime: composition owned by the session scope", () => {
  test("the shipped rollout keeps callee Accept OFF (D-112): a ring shows but Accept sends nothing", async () => {
    expect(CALL_ACCEPT_ENABLED).toBe(false);
    const t = setup();
    t.bus.publish(ringing(incoming(t.clock)));
    expect(t.controller.snapshot().phase).toBe("incomingRinging");
    t.controller.accept(t.controller.snapshot().gen, CALL_ID);
    await settle();
    expect(t.api.of("accept")).toHaveLength(0);
  });

  test("the microphone question of the practice screens is the capture's (T-041 S7 P10a)", async () => {
    const t = setup();
    await expect(t.runtime.requestMicrophone()).resolves.toBe("granted");
    t.capture.permission = "denied";
    await expect(t.runtime.requestMicrophone()).resolves.toBe("denied");
    expect(t.capture.permissionRequests).toBe(2);
    await expect(setup({ native: "unavailable" }).runtime.requestMicrophone()).resolves.toBe("denied");
  });

  test("routes every bus event to the controller", async () => {
    const t = setup();
    t.bus.publish(ringing(incoming(t.clock)));
    expect(t.controller.snapshot()).toMatchObject({ phase: "incomingRinging", callId: CALL_ID, peerId: FRIEND });
    t.bus.publish(endedEvent());
    expect(t.controller.snapshot().phase).toBe("ended");
  });

  test("an accepted call joins through the real room adapter: audio, credentials, connect, then active (capture off)", async () => {
    const t = setup({ acceptEnabled: true });
    await ringAndAccept(t);
    expect(t.controller.snapshot()).toMatchObject({ phase: "active", callId: CALL_ID, connected: false });
    expect(t.log.filter((line) => ["audio:start:true", "api:token", "sdk:log:silent", "guard:protect", "room:connect"].includes(line))).toEqual([
      "audio:start:true",
      "api:token",
      "sdk:log:silent",
      "guard:protect",
      "room:connect",
    ]);
    expect(t.capture.permissionRequests).toBe(0); // NATIVE_CAPTURE_ENABLED ships false
  });

  test("close() stops everything at once: media released, no later send, later events ignored, idempotent", async () => {
    const t = setup({ acceptEnabled: true });
    await ringAndAccept(t);
    t.log.length = 0;
    t.runtime.close();
    t.runtime.close();
    await flush();
    expect(t.room.disconnects).toBe(1);
    expect(t.log).toContain("audio:stop");
    t.bus.publish(ringing(incoming(t.clock, { id: "call_BBBBBBBBBBBBBBBBBBBBBB" })));
    t.bus.publish(callEvent("call.accepted"));
    expect(t.controller.snapshot().phase).toBe("idle");
    expect(t.api.of("end")).toHaveLength(0);
  });

  test("close() unsubscribes from the bus exactly once, even when called twice", () => {
    const t = setup();
    let subscribed = 0;
    let unsubscribed = 0;
    const counting = { subscribe: () => { subscribed += 1; return () => void (unsubscribed += 1); } };
    const runtime = createCallRuntime({ ...t.deps, bus: counting });
    runtime.close();
    runtime.close();
    expect([subscribed, unsubscribed]).toEqual([1, 1]);
  });

  test("close() during joining aborts the join: no connect, audio stopped", async () => {
    const t = setup({ acceptEnabled: true });
    t.room.holdConnect = true;
    const call = incoming(t.clock);
    t.bus.publish(ringing(call));
    t.controller.accept(t.controller.snapshot().gen, call.id);
    await settle();
    t.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await flush();
    expect(t.controller.snapshot().phase).toBe("joining");
    t.runtime.close();
    t.room.pendingConnect?.resolve();
    await flush();
    expect(t.log.filter((line) => line === "audio:stop")).toHaveLength(1);
    expect(t.controller.snapshot().phase).toBe("idle");
  });

  test("finish() (sign-out drain) resolves and leaves the runtime closed", async () => {
    const t = setup({ acceptEnabled: true });
    const call = await ringAndAccept(t);
    const finishing = t.runtime.finish();
    expect(t.api.of("end")).toHaveLength(1); // the live call is hung up (one REST end) before the runtime closes
    expect(t.room.disconnects).toBe(1);
    t.api.last("end").resolve(view({ ...call, state: "ended" }));
    await finishing;
    t.bus.publish(ringing(incoming(t.clock, { id: "call_BBBBBBBBBBBBBBBBBBBBBB" })));
    expect(t.controller.snapshot().phase).toBe("idle");
  });

  test("Block goes through the controller with the injected request, same peer first", async () => {
    const t = setup({ acceptEnabled: true });
    await ringAndAccept(t);
    const result = await t.controller.blockPeer(FRIEND);
    expect(result).toBe("ok");
    expect(t.blocks).toEqual([FRIEND]);
    expect(t.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "blocked" });
  });

  test("native stack unavailable: the join fails closed (connection_error, one end) and nothing is connected", async () => {
    const t = setup({ acceptEnabled: true, native: "unavailable" });
    await ringAndAccept(t);
    expect(t.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
    expect(t.api.of("end")).toHaveLength(1);
    expect(t.room.connectCalls).toHaveLength(0);
  });
});

describe("call runtime inside the session scope (401 and sign-out fences)", () => {
  function scoped() {
    const t = setup({ acceptEnabled: true });
    const scope = new SessionScope({ api: t.api as never, bus: t.bus });
    const owned = scope.owned("calls", () => t.runtime);
    return { ...t, scope, owned };
  }

  test("the scope owns the one runtime per key", () => {
    const t = scoped();
    expect(t.owned).toBe(t.runtime);
    expect(t.scope.owned("calls", () => { throw new Error("no second runtime"); })).toBe(t.runtime);
  });

  test("closing the scope (a 401 closes it synchronously) destroys the call before anything else can be sent", async () => {
    const t = scoped();
    await ringAndAccept(t);
    t.scope.close();
    expect(t.room.disconnects).toBe(1);
    expect(t.controller.snapshot().phase).toBe("idle");
    await flush();
    expect(t.api.of("end")).toHaveLength(0);
    expect(t.scope.owned("calls", () => t.runtime)).toBeNull();
  });

  test("the sign-out drain tears the call down and closes the scope", async () => {
    const t = scoped();
    const call = await ringAndAccept(t);
    const draining = t.scope.drain();
    expect(t.room.disconnects).toBe(1);
    t.api.last("end").resolve(view({ ...call, state: "ended" }));
    await draining;
    expect(t.scope.state).toBe("closed");
    expect(t.controller.snapshot().phase).toBe("idle");
  });

  test("a session replacement gets its own runtime: the old one cannot touch the new call", async () => {
    const a = scoped();
    await ringAndAccept(a);
    a.scope.close();
    const b = setup({ acceptEnabled: true });
    await ringAndAccept(b);
    a.bus.publish(endedEvent());
    expect(b.controller.snapshot().phase).toBe("active");
    expect(b.room.disconnects).toBe(0);
  });
});
