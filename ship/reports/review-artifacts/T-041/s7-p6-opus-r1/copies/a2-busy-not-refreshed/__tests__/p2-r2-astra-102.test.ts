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

test.each(["ok", "failed"])("723 late Block A (%s) cannot clear Block B failure or retry", async outcome => {
  const t = setup();
  const a = t.render().safety!.props.blockPeer(FRIEND);
  t.runtime.controller.dismiss(t.runtime.controller.snapshot().gen);
  t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B, caller: OTHER, friendshipId: OTHER_FRIENDSHIP })));
  const b = t.render().safety!.props.blockPeer(OTHER);
  t.blocks[1]!.reject(new Error("offline"));
  expect(await b).toBe("failed");
  expect(t.render().model.note).toBe(BLOCK_FAILED_TEXT);
  if (outcome === "ok") t.blocks[0]!.resolve();
  else t.blocks[0]!.reject(new Error("offline"));
  expect(await a).toBe(outcome);
  const after = t.render();
  expect([after.model.note, !!after.safety]).toEqual([BLOCK_FAILED_TEXT, true]);
});
