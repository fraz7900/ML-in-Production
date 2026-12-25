import * as React from "react";
import type { CallConsentState } from "@yaarian/shared";

import { callRuntimeFor, startCallHandler } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_B, FRIEND, FRIENDSHIP, FakeClock, ME, incoming, ringing } from "../test-support/callFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";
import { CallLayer } from "../src/ui/CallLayer";
import { BLOCK_FAILED_TEXT } from "../src/viewmodel/block";
import { callOverlayModel } from "../src/viewmodel/callUi";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

/** T-015 phase 2 fix pass, slice 2e.2 (F-T-015-710, 711, 712): behaviour beyond the reviewer's reproductions. */

type Props = {
  model: { note: string | null; status: string; gen: number; callId: string | null };
  safety: React.ReactElement<{ blockPeer(id: string): Promise<"ok" | "failed"> }> | null;
};

function setup() {
  const clock = new FakeClock();
  const blocks: ReturnType<typeof deferred<void>>[] = [];
  const block = jest.fn(() => {
    const wait = deferred<void>();
    blocks.push(wait);
    return wait.promise;
  });
  const scope = new SessionScope({ api: { block } as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const runtime = callRuntimeFor(scope, options)!;
  const mount = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
  const render = () => (mount.render() as React.ReactElement<Props>).props;
  scope.bus.publish(ringing(incoming(clock)));
  return { scope, runtime, clock, block, blocks, render };
}

describe("710 a failed Block keeps its notice on a surviving overlay", () => {
  test("the notice is the shared failure text, and Block is offered again so 'try again' is real", async () => {
    const t = setup();
    const result = t.render().safety!.props.blockPeer(FRIEND);
    expect(t.render().safety).toBeNull();
    t.blocks[0]!.reject(new Error("offline"));
    await expect(result).resolves.toBe("failed");
    const after = t.render();
    expect(after.model.note).toBe(BLOCK_FAILED_TEXT);
    expect(after.safety).not.toBeNull();
  });

  test("a retry that succeeds clears the notice and removes the safety controls", async () => {
    const t = setup();
    const first = t.render().safety!.props.blockPeer(FRIEND);
    t.blocks[0]!.reject(new Error("offline"));
    await first;
    const retry = t.render().safety!.props.blockPeer(FRIEND);
    t.blocks[1]!.resolve();
    await expect(retry).resolves.toBe("ok");
    const after = t.render();
    expect(after.model.note).toBeNull();
    expect(after.safety).toBeNull();
  });

  test("the notice does not follow the user to a later call from the same peer", async () => {
    const t = setup();
    const result = t.render().safety!.props.blockPeer(FRIEND);
    t.blocks[0]!.reject(new Error("offline"));
    await result;
    const ended = t.runtime.controller.snapshot();
    t.runtime.controller.dismiss(ended.gen);
    t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B })));
    expect(t.render().model.note).not.toBe(BLOCK_FAILED_TEXT);
  });

  test("the notice does not show on a later call from the same peer that has ended too", async () => {
    const t = setup();
    const result = t.render().safety!.props.blockPeer(FRIEND);
    t.blocks[0]!.reject(new Error("offline"));
    await result;
    t.runtime.controller.dismiss(t.runtime.controller.snapshot().gen);
    t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B })));
    const b = t.runtime.controller.snapshot();
    t.runtime.controller.hangUp(b.gen, b.callId);
    const after = t.render();
    expect(t.runtime.controller.snapshot().phase).toBe("ended");
    expect(after.model.note).not.toBe(BLOCK_FAILED_TEXT);
  });

  test("a Block that succeeds shows no failure notice", async () => {
    const t = setup();
    const result = t.render().safety!.props.blockPeer(FRIEND);
    t.blocks[0]!.resolve();
    await expect(result).resolves.toBe("ok");
    expect(t.render().model.note).toBeNull();
  });
});

describe("711 a stale Block control touches nothing", () => {
  test("a stale press reports failed, sends no request and leaves no notice on the newer call", async () => {
    const t = setup();
    const staleBlock = t.render().safety!.props.blockPeer;
    const a = t.runtime.controller.snapshot();
    t.runtime.controller.hangUp(a.gen, a.callId);
    t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B })));
    const before = t.runtime.controller.snapshot();
    await expect(staleBlock(FRIEND)).resolves.toBe("failed");
    expect(t.block).not.toHaveBeenCalled();
    expect(t.runtime.controller.snapshot()).toEqual(before);
    expect(t.render().model.note).not.toBe(BLOCK_FAILED_TEXT);
  });

  test("the current view's Block still works after other transitions", async () => {
    const t = setup();
    const current = t.render().safety!.props.blockPeer;
    const result = current(FRIEND);
    t.blocks[0]!.resolve();
    await expect(result).resolves.toBe("ok");
    expect(t.block).toHaveBeenCalledTimes(1);
  });
});

describe("712 the enabled chat Call handler requires confirmed mutual eligibility", () => {
  const friendship = { id: FRIENDSHIP, friend: FRIEND } as never;
  const consent = (overrides: Partial<CallConsentState> = {}): CallConsentState => ({ friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true, ...overrides }) as CallConsentState;

  function runtimeWithSpy() {
    const t = setup();
    const start = jest.spyOn(t.runtime.controller, "start").mockImplementation(() => undefined);
    return { runtime: t.runtime, start };
  }

  test.each([
    ["no consent state yet", null],
    ["not warmed up", consent({ warmedUp: false, mine: false, mutual: false })],
    ["only my side on", consent({ mutual: false })],
    ["both sides off", consent({ mine: false, mutual: false })],
    ["another friendship's state", consent({ friendshipId: "fshp_ZZZZZZZZZZZZZZZZZZZZZZ" as never })],
  ])("offers no handler for %s", (_name, state) => {
    const { runtime, start } = runtimeWithSpy();
    const handler = startCallHandler(runtime, friendship, true, state as CallConsentState | null);
    expect(handler).toBeUndefined();
    expect(start).not.toHaveBeenCalled();
  });

  test("offers a handler that starts THIS friendship once warmed up and mutual", () => {
    const { runtime, start } = runtimeWithSpy();
    startCallHandler(runtime, friendship, true, consent())!();
    expect(start).toHaveBeenCalledWith(FRIENDSHIP, FRIEND);
  });

  test("the start switch off still wins over a mutual state", () => {
    const { runtime } = runtimeWithSpy();
    expect(startCallHandler(runtime, friendship, false, consent())).toBeUndefined();
  });
});

describe("overlay model for a failed Block", () => {
  const ended = { phase: "ended", gen: 5, callId: "c", role: "callee", peerId: FRIEND, friendshipId: FRIENDSHIP, endedReason: "blocked", overlay: true, ringExpiresAtMs: null, connected: false } as never;

  test("a blocked end hides the safety controls unless the block failed", () => {
    expect(callOverlayModel(ended, { peerLabel: "x", acceptEnabled: false })).toMatchObject({ showSafety: false, note: null });
    expect(callOverlayModel(ended, { peerLabel: "x", acceptEnabled: false, blockFailed: true })).toMatchObject({ showSafety: true, note: BLOCK_FAILED_TEXT });
  });
});
