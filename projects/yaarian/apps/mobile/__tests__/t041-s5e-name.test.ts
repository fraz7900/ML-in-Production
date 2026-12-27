/**
 * T-041 S5e, F-T-041-1041: the name of the person on the call is kept with the call's runtime, not in the component, so
 * a call screen that the phone builds anew still shows it. It goes away with the call.
 */
import type * as React from "react";

import { callRuntimeFor } from "../src/calls/callScope";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { FakeClock, OTHER, callEvent, incoming, ringing } from "../test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const SAM = [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam" }];

function world() {
  const clock = new FakeClock();
  const scope = new SessionScope({ api: { block: jest.fn(async () => undefined) } as never, bus: new EventBus() });
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const options = { selfId: ME, environment: "test" as const, native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true };
  const runtime = callRuntimeFor(scope, options)!;
  /** One new mount is a call screen that the phone has just built. */
  const screen = (friends: unknown[]) => {
    const mounted = mountShimmed(CallLayer, { scope, api: scope.api, friends, ...options } as never);
    return () => (mounted.render() as React.ReactElement<{ model: { title: string } }> | null)?.props.model.title ?? null;
  };
  const ring = () => scope.bus.publish(ringing(incoming(clock)));
  return { clock, scope, runtime, screen, ring };
}

describe("T-041 S5e: the name survives a rebuilt call screen", () => {
  test.each([
    ["the other person hangs up", callEvent("call.cancelled")],
    ["a block ends the call", { v: 1, type: "block.applied", accountId: FRIEND }],
  ])("%s and the friendship is gone: still sam on a new screen", (_name, end) => {
    const t = world();
    const first = t.screen(SAM);
    t.ring();
    expect(first()).toBe("sam");
    t.scope.bus.publish(end as never);
    expect(t.screen([])()).toBe("sam");
  });

  test("the name goes away with the call: the next call of a removed friend has none", () => {
    const t = world();
    const first = t.screen(SAM);
    t.ring();
    expect(first()).toBe("sam");
    t.scope.bus.publish(callEvent("call.cancelled") as never);
    const { gen } = t.runtime.controller.snapshot();
    t.runtime.controller.dismiss(gen); // closed while no screen draws it
    t.scope.bus.publish(ringing(incoming(t.clock, { id: "call_BBBBBBBBBBBBBBBBBBBBBB" })));
    expect(t.screen([])()).toBe("Your friend");
  });

  test("another person never gets the name", () => {
    const t = world();
    const first = t.screen(SAM);
    t.ring();
    expect(first()).toBe("sam");
    t.scope.bus.publish(callEvent("call.cancelled") as never);
    const call = incoming(t.clock, { id: "call_BBBBBBBBBBBBBBBBBBBBBB", caller: OTHER });
    t.scope.bus.publish(ringing(call));
    expect(t.screen([])()).toBe("Your friend");
  });

  test("the kept name answers only for the person it was found for", () => {
    const t = world();
    t.ring();
    const shown = t.runtime.controller.snapshot();
    expect(t.runtime.peerName(shown, "sam")).toBe("sam");
    expect(t.runtime.peerName(shown, undefined)).toBe("sam");
    expect(t.runtime.peerName({ ...shown, peerId: OTHER }, undefined)).toBeNull();
  });

  test("a closed runtime forgets the name (F-T-041-1943)", () => {
    const t = world();
    t.ring();
    const shown = t.runtime.controller.snapshot();
    t.runtime.peerName(shown, "sam");
    t.scope.close();
    expect(t.runtime.peerName(shown, undefined)).toBeNull();
  });

  test("another sign-in never gets the name", () => {
    const one = world();
    const first = one.screen(SAM);
    one.ring();
    expect(first()).toBe("sam");
    const two = world();
    two.ring();
    expect(two.screen([])()).toBe("Your friend");
  });
});
