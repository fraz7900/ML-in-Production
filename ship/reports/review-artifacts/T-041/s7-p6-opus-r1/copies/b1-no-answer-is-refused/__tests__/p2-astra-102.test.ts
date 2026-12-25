import * as React from "react";
import { CallLayer } from "../src/ui/CallLayer";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { FakeClock, incoming, ringing, CALL_B, FRIEND, ME } from "../test-support/callFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";
import { startCallHandler } from "../src/calls/callScope";
import { FRIENDSHIP } from "../test-support/callFakes";


jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

function setup() {
  const clock = new FakeClock();
  const pending = deferred<void>();
  const block = jest.fn(() => pending.promise);
  const scope = new SessionScope({ api: { block } as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const runtime = callRuntimeFor(scope, options)!;
  const mount = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
  const render = () => (mount.render() as React.ReactElement<{
    model: { note: string | null; status: string };
    safety: React.ReactElement<{ blockPeer(id: string): Promise<string> }> | null;
  }>).props;
  scope.bus.publish(ringing(incoming(clock)));
  const action = render().safety!.props.blockPeer;
  return { scope, pending, block, render, action, clock, runtime };
}

test("710 Block failure must reach the overlay after the safety panel unmounts", async () => {
  const t = setup();
  const result = t.action(FRIEND);
  expect(t.render().safety).toBeNull();
  t.pending.reject(new Error("offline"));
  expect(await result).toBe("failed");
  const after = t.render();
  expect(JSON.stringify(after)).toMatch(/couldn.t block|failed to block|try again/i);
});

test("711 A stale Block press from A cannot retire a new call from the same peer", () => {
  const t = setup();
  const a = t.runtime.controller.snapshot();
  t.runtime.controller.hangUp(a.gen, a.callId);
  t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B })));
  const b = t.runtime.controller.snapshot();
  expect(b.phase).toBe("incomingRinging");
  void t.action(FRIEND);
  expect(t.runtime.controller.snapshot()).toEqual(b);
  expect(t.block).not.toHaveBeenCalled();
});

test("712 Rollout alone cannot start a call without confirmed mutual eligibility", () => {
  const t = setup();
  t.clock.advance(60000);
  t.runtime.controller.dismiss(t.runtime.controller.snapshot().gen);
  expect(t.runtime.controller.snapshot().phase).toBe("idle");
  const start = jest.spyOn(t.runtime.controller, "start").mockImplementation(() => undefined);
  startCallHandler(t.runtime, { id: FRIENDSHIP, friend: FRIEND } as never, true)?.();
  expect(start).not.toHaveBeenCalled();
});
