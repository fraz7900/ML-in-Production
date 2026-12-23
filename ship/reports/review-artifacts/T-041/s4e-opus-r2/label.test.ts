/**
 * The name in the end text comes from the friend list at render time. After a block the server removes the friendship, so a friend
 * list that is loaded again while the overlay still shows turns the name into "Your friend"; after a hang-up it keeps the handle.
 */
import * as React from "react";

import { CallLayer } from "../../projects/yaarian/apps/mobile/src/ui/CallLayer";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { createUnavailableNative } from "../../projects/yaarian/apps/mobile/src/calls/nativeBridges";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { FRIEND, FRIENDSHIP, ME } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { CONNECTED_STATE, FakeClock, FakeHandle, endedEvent, incoming, ringing, settle, view } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { mountShimmed } from "../../projects/yaarian/apps/mobile/test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim") as typeof import("../../projects/yaarian/apps/mobile/test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

test("the same end reads differently once the friendship is gone from the list", async () => {
  const clock = new FakeClock();
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const options = { selfId: ME, environment: "test" as const, native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true };
  const runtime = callRuntimeFor(scope, options)!;
  const deps = (runtime.controller as unknown as { deps: { api: unknown; media: unknown } }).deps;
  const call = incoming(clock);
  const room = new FakeHandle({ ...CONNECTED_STATE, peerPresent: false });
  deps.api = { act: async () => view({ ...call, state: "accepted" }, true), getCall: async () => view(call), fetchRoomToken: async () => ({}) };
  deps.media = { join: async () => room };
  scope.bus.publish(ringing(call));
  runtime.controller.accept(runtime.controller.snapshot().gen, call.id);
  for (let turn = 0; turn < 5; turn += 1) await settle();
  expect(runtime.controller.snapshot().phase).toBe("active");
  clock.advance(31_000);
  scope.bus.publish(endedEvent(call.id));

  const show = (friends: unknown) => {
    const tree = mountShimmed(CallLayer, { scope, api: scope.api, friends, ...options } as never).render() as React.ReactElement;
    const { model } = tree.props as { model: { title: string; status: string } };
    return [model.title, model.status];
  };
  const stillFriends = show([{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "sana" }]);
  const afterBlock = show([]);
  console.log(JSON.stringify({ stillFriends, afterBlock }));
  expect(stillFriends).toEqual(["sana", "sana is not connected. The call ended."]);
  expect(afterBlock).toEqual(["Your friend", "Your friend is not connected. The call ended."]);
});
