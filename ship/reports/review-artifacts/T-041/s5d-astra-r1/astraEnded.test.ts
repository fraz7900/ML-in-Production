import * as React from "react";

import { callRuntimeFor } from "../src/calls/callScope";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer, type CallLayerProps } from "../src/ui/CallLayer";
import { CALL_B, CALL_ID, FRIEND, FRIENDSHIP, OTHER, OTHER_FRIENDSHIP, FakeClock, ME, callEvent, endedEvent, incoming, ringing, settle } from "../test-support/callFakes";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

type OverlayProps = { model: { title: string; status: string; gen: number; peerId: string | null } };

function setup(initialFriends: CallLayerProps["friends"]) {
  const clock = new FakeClock();
  const block = jest.fn(async () => undefined);
  const listFriends = jest.fn(async () => ({ items: [] }));
  const getProfile = jest.fn(async () => {
    throw new Error("unexpected profile read");
  });
  const scope = new SessionScope({ api: { block, listFriends, getProfile } as never, bus: new EventBus() });
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const options = { selfId: ME, environment: "test" as const, native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true };
  const runtime = callRuntimeFor(scope, options)!;
  const props: CallLayerProps = { scope, api: scope.api, friends: initialFriends, ...options };
  const mount = mountShimmed(CallLayer, props);
  const render = () => mount.render() as React.ReactElement<OverlayProps> | null;
  const setFriends = (next: CallLayerProps["friends"]) => {
    props.friends = next;
  };
  return { scope, runtime, clock, listFriends, getProfile, render, setFriends, bus: scope.bus };
}

const sam = { friend: FRIEND, friendHandle: "sam" };
const ali = { friend: OTHER, friendHandle: "ali" };

describe("peer label on the call screen (T-041 S5d, test 11)", () => {
  test("(a) friend leaves the list during the call: the name stays", () => {
    const t = setup([sam]);
    t.bus.publish(ringing(incoming(t.clock)));
    expect(t.render()!.props.model.title).toBe("sam");
    expect(t.render()!.props.model.status).toBe("sam is calling you");

    t.setFriends([]);
    expect(t.render()!.props.model.title).toBe("sam");
    expect(t.render()!.props.model.status).toBe("sam is calling you");
  });

  test("(b) friend leaves the list after the call ends (gen moves on): the name stays until dismissed", () => {
    const t = setup([sam]);
    t.bus.publish(ringing(incoming(t.clock)));
    const ringingGen = t.render()!.props.model.gen;

    t.bus.publish(endedEvent());
    const ended = t.render()!;
    expect(ended.props.model.gen).toBeGreaterThan(ringingGen);
    expect(ended.props.model.title).toBe("sam");

    t.setFriends([]);
    expect(t.render()!.props.model.title).toBe("sam");
  });

  test("a name that arrives late replaces 'Your friend'", () => {
    const t = setup([]);
    t.bus.publish(ringing(incoming(t.clock)));
    expect(t.render()!.props.model.title).toBe("Your friend");

    t.setFriends([sam]);
    expect(t.render()!.props.model.title).toBe("sam");
    expect(t.render()!.props.model.status).toBe("sam is calling you");
  });

  test("a handle change during the call replaces the old name; leaving the list keeps the newest one", () => {
    const t = setup([sam]);
    t.bus.publish(ringing(incoming(t.clock)));
    expect(t.render()!.props.model.title).toBe("sam");

    t.setFriends([{ friend: FRIEND, friendHandle: "samira" }]);
    expect(t.render()!.props.model.title).toBe("samira");

    t.setFriends([]);
    expect(t.render()!.props.model.title).toBe("samira");
  });

  test("the next call with somebody else shows their name, or 'Your friend', never the old one", () => {
    const t = setup([sam]);
    t.bus.publish(ringing(incoming(t.clock)));
    expect(t.render()!.props.model.title).toBe("sam");

    // Next call with OTHER who is not in the list must never inherit sam's name.
    t.setFriends([]);
    t.bus.publish(endedEvent());
    t.bus.publish(ringing(incoming(t.clock, { id: CALL_B, caller: OTHER, friendshipId: OTHER_FRIENDSHIP })));
    expect(t.render()!.props.model.peerId).toBe(OTHER);
    expect(t.render()!.props.model.title).toBe("Your friend");

    // If OTHER is in the list, OTHER's own name shows.
    t.setFriends([ali]);
    expect(t.render()!.props.model.title).toBe("ali");
  });

  test("once the call screen is gone, the name is forgotten for a later call with the same person", () => {
    const t = setup([sam]);
    t.bus.publish(ringing(incoming(t.clock)));
    expect(t.render()!.props.model.title).toBe("sam");

    t.setFriends([]);
    t.bus.publish(endedEvent());
    expect(t.render()!.props.model.title).toBe("sam");

    t.runtime.controller.dismiss(t.runtime.controller.snapshot().gen);
    expect(t.render()).toBeNull();

    t.bus.publish(ringing(incoming(t.clock, { id: CALL_B, caller: FRIEND, friendshipId: FRIENDSHIP })));
    expect(t.render()!.props.model.peerId).toBe(FRIEND);
    expect(t.render()!.props.model.title).toBe("Your friend");
  });
});

describe("end events cause no friend-list or profile read (T-041 S5d, test 12)", () => {
  test.each([
    ["call.ended", () => endedEvent()],
    ["call.declined", () => callEvent("call.declined")],
    ["call.cancelled", () => callEvent("call.cancelled")],
  ] as const)("%s requests neither listFriends nor getProfile", async (_name, makeEvent) => {
    const t = setup([sam]);
    t.bus.publish(ringing(incoming(t.clock, { id: CALL_ID })));
    expect(t.runtime.controller.snapshot().phase).toBe("incomingRinging");

    t.bus.publish(makeEvent());
    await settle();
    expect(t.runtime.controller.snapshot().phase).toBe("ended");
    expect(t.render()!.props.model.title).toBe("sam");
    await settle();

    expect(t.listFriends).not.toHaveBeenCalled();
    expect(t.getProfile).not.toHaveBeenCalled();
  });
});
