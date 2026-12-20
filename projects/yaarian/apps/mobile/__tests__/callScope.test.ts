import { EventBus } from "../src/events/bus";
import { CALL_START_ENABLED } from "../src/calls/rollout";
import { callRuntimeFor, startCallHandler } from "../src/calls/callScope";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { SessionScope } from "../src/sync/sessionScope";
import { FRIEND, FRIENDSHIP, ME } from "../test-support/fixtures";
import { endedEvent, incoming, ringing, FakeClock } from "../test-support/callFakes";

const noGuard = { isInstalled: () => true, protect: () => undefined };
const native = () => createUnavailableNative({ guard: noGuard, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });

function scoped() {
  const clock = new FakeClock();
  const block = jest.fn(async () => undefined);
  const api = { block } as never;
  const scope = new SessionScope({ api, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, native: native(), now: clock.now, setTimer: clock.setTimer };
  return { scope, block, clock, options };
}

describe("call runtime owned by the session scope", () => {
  test("the shipped rollout keeps the start button and callee Accept OFF", () => {
    expect(CALL_START_ENABLED).toBe(false);
    const { scope, options } = scoped();
    expect(callRuntimeFor(scope, options)?.acceptEnabled).toBe(false);
  });

  test("one runtime per scope, created lazily", () => {
    const { scope, options } = scoped();
    const first = callRuntimeFor(scope, options);
    expect(first).not.toBeNull();
    expect(callRuntimeFor(scope, options)).toBe(first);
  });

  test("it listens to THIS scope's bus", () => {
    const { scope, options, clock } = scoped();
    const runtime = callRuntimeFor(scope, options)!;
    scope.bus.publish(ringing(incoming(clock)));
    expect(runtime.controller.snapshot().phase).toBe("incomingRinging");
    scope.bus.publish(endedEvent());
    expect(runtime.controller.snapshot().phase).toBe("ended");
  });

  test("a closed or draining scope hands out nothing, and closing the scope destroys the call", () => {
    const { scope, options, clock } = scoped();
    const runtime = callRuntimeFor(scope, options)!;
    scope.bus.publish(ringing(incoming(clock)));
    scope.close();
    expect(runtime.controller.snapshot().phase).toBe("idle");
    expect(callRuntimeFor(scope, options)).toBeNull();
  });

  test("Block through the runtime sends the one block request on the scope's pinned client", async () => {
    const { scope, options, block } = scoped();
    const runtime = callRuntimeFor(scope, options)!;
    await expect(runtime.controller.blockPeer(FRIEND)).resolves.toBe("ok");
    expect(block).toHaveBeenCalledTimes(1);
    expect(block).toHaveBeenCalledWith({ accountId: FRIEND });
  });

  test("a failed block request reports failed", async () => {
    const { scope, options, block } = scoped();
    block.mockRejectedValueOnce(new Error("x"));
    await expect(callRuntimeFor(scope, options)!.controller.blockPeer(FRIEND)).resolves.toBe("failed");
  });
});

describe("the chat Call button handler", () => {
  const friendship = { id: FRIENDSHIP, friend: FRIEND } as never;

  test("there is no handler (so no button) while the start switch is off or without a runtime", () => {
    const { scope, options } = scoped();
    const runtime = callRuntimeFor(scope, options);
    expect(startCallHandler(runtime, friendship, false)).toBeUndefined();
    expect(startCallHandler(null, friendship, true)).toBeUndefined();
  });

  test("with the switch on, pressing it starts a call to THIS friendship and friend", () => {
    const { scope, options } = scoped();
    const runtime = callRuntimeFor(scope, options)!;
    const start = jest.spyOn(runtime.controller, "start").mockImplementation(() => undefined);
    startCallHandler(runtime, friendship, true, { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true } as never)!(); // F-T-015-712: needs confirmed mutual consent
    expect(start).toHaveBeenCalledWith(FRIENDSHIP, FRIEND);
  });
});
