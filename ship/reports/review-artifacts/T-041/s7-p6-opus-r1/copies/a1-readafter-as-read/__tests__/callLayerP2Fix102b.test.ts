import * as React from "react";

import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_B, FRIEND, OTHER, OTHER_FRIENDSHIP, FakeClock, ME, incoming, ringing } from "../test-support/callFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";
import { CallLayer } from "../src/ui/CallLayer";
import { BLOCK_FAILED_TEXT } from "../src/viewmodel/block";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

/** T-015 phase 2 round-2 fix pass, slice 2e.2 (F-T-015-723): behaviour beyond the reviewer's reproduction. */

type Props = {
  model: { note: string | null };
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
  return { scope, runtime, clock, blocks, render };
}

const ringB = (t: ReturnType<typeof setup>) => t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B, caller: OTHER, friendshipId: OTHER_FRIENDSHIP })));

describe("723 a late Block result only touches the state of the view that issued it", () => {
  test("a late failure of A after A was dismissed records nothing, and a later ended call shows no notice", async () => {
    const t = setup();
    const a = t.render().safety!.props.blockPeer(FRIEND);
    t.runtime.controller.dismiss(t.runtime.controller.snapshot().gen);
    t.blocks[0]!.reject(new Error("offline"));
    await expect(a).resolves.toBe("failed");
    ringB(t);
    const b = t.runtime.controller.snapshot();
    t.runtime.controller.hangUp(b.gen, b.callId);
    expect(t.render().model.note).not.toBe(BLOCK_FAILED_TEXT);
  });

  test("B's successful retry clears B's failure and a still-later A failure does not bring it back", async () => {
    const t = setup();
    const a = t.render().safety!.props.blockPeer(FRIEND);
    t.runtime.controller.dismiss(t.runtime.controller.snapshot().gen);
    ringB(t);
    const first = t.render().safety!.props.blockPeer(OTHER);
    t.blocks[1]!.reject(new Error("offline"));
    await first;
    const retry = t.render().safety!.props.blockPeer(OTHER);
    t.blocks[2]!.resolve();
    await expect(retry).resolves.toBe("ok");
    t.blocks[0]!.reject(new Error("offline"));
    await a;
    const after = t.render();
    expect([after.model.note === BLOCK_FAILED_TEXT, after.safety === null]).toEqual([false, true]);
  });

  test("a late success of A while A's own failure is still shown does clear it only when A is the owner", async () => {
    const t = setup();
    const first = t.render().safety!.props.blockPeer(FRIEND);
    t.blocks[0]!.reject(new Error("offline"));
    await first;
    expect(t.render().model.note).toBe(BLOCK_FAILED_TEXT);
    const retry = t.render().safety!.props.blockPeer(FRIEND);
    t.blocks[1]!.resolve();
    await expect(retry).resolves.toBe("ok");
    expect(t.render().model.note).not.toBe(BLOCK_FAILED_TEXT);
  });
});
