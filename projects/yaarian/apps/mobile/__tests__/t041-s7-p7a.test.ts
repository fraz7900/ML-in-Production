// T-041 S7 P7a: under a full screen nothing is reached, the call's screen speaks on iOS too, and buttons are 48 high.
import * as React from "react";
import { AccessibilityInfo, Platform, StyleSheet } from "react-native";

import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { Button } from "../src/ui/kit";
import { Underneath } from "../src/ui/Underneath";
import { useSpoken } from "../src/ui/useSpoken";
import { FRIEND, FRIENDSHIP, FakeClock, ME, endedEvent, incoming, ringing } from "../test-support/callFakes";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

/** The shim runs an effect once; here one with a list of dependencies runs again when they change, as in React. */
const mockEffects: { at: number; deps: unknown[][] } = { at: 0, deps: [] };
jest.mock("react", () => {
  const actual = jest.requireActual("react");
  const shim = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(actual);
  return {
    ...shim,
    useEffect: (effect: () => unknown, deps?: unknown[]) => {
      if (deps?.length !== 1 || (deps[0] !== null && !["string", "number"].includes(typeof deps[0]))) return; // only a saying is followed
      const at = mockEffects.at++;
      const before = mockEffects.deps[at];
      mockEffects.deps[at] = deps;
      if (before === undefined || before[0] !== deps[0]) effect();
    },
  };
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: { items: [], handle: "me", interests: [], languages: [] }, loading: false, error: null, errorCode: null, reload: jest.fn(), set: jest.fn() }),
  messageFor: () => "failed",
}));

const sam = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam", createdAt: "2026-12-01T00:00:00.000Z" };

/** Every element of a tree, not looking into components. */
function elements(node: unknown): React.ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as React.ReactElement<Record<string, unknown>>;
  return [element, ...elements(element.props.children)];
}

const scoped = () => {
  const api = { forSession: () => api };
  return new SessionScope({ api: api as never, bus: new EventBus() });
};

describe("the tabs lie under a call's screen (F-T-033-704)", () => {
  const app = () =>
    mountShimmed(SignedInApp, { api: {}, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope: scoped(), notice: "not saved" } as never);
  const outsideAndInside = (tree: unknown) => {
    const all = elements(tree);
    const inside = elements(all.find((element) => element.type === Underneath)!.props.children);
    const labels = (list: typeof all) => list.filter((element) => element.type === Button || typeof element.props.selected === "boolean").map((element) => element.props.label);
    const texts = (list: typeof all) => list.map((element) => element.props.text).filter((text) => text !== undefined);
    return { inside: [...labels(inside), ...texts(inside)], outside: [...labels(all), ...texts(all)].length - labels(inside).length - texts(inside).length };
  };

  it("on the tabs: the four tabs and the banner are inside", () => {
    expect(outsideAndInside(app().render())).toEqual({ inside: ["Friends", "Find friends", "Requests", "Settings", "not saved"], outside: 0 });
  });

  it("in a chat: the banner is inside", () => {
    const mounted = app();
    const friends = elements(mounted.render()).find((element) => element.type === FriendsScreen)!;
    (friends.props.onOpen as (friendship: typeof sam) => void)(sam);
    expect(outsideAndInside(mounted.render())).toEqual({ inside: ["not saved"], outside: 0 });
  });
});

describe("the call's screen says its status on iOS (F-T-041-784)", () => {
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
    jest.restoreAllMocks();
    mockEffects.deps = [];
  });

  function call(platform: "ios" | "android") {
    Platform.OS = platform as typeof Platform.OS;
    const spoken = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    spoken.mockClear(); // the preset's own mock: restoring keeps its calls
    const clock = new FakeClock();
    const scope = scoped();
    const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
    const controller = callRuntimeFor(scope, options)!.controller;
    const layer = mountShimmed(CallLayer, { scope, api: {}, friends: [sam], appState: { addEventListener: () => ({ remove: () => undefined }) }, ...options } as never);
    const draw = () => {
      mockEffects.at = 0;
      return layer.render() as React.ReactElement<{ model: { status: string } }> | null;
    };
    const ring = (id?: string) => controller.handleEvent(ringing(incoming(clock, id === undefined ? {} : { id: id as never })));
    return { spoken, controller, draw, ring };
  }

  it("says each new status once, not at each drawing, and again for the next call", () => {
    const t = call("ios");
    t.draw();
    expect(t.spoken).not.toHaveBeenCalled();
    t.ring();
    const first = t.draw()!.props.model.status;
    t.draw();
    expect(t.spoken.mock.calls).toEqual([[first, { queue: true }]]);
    t.controller.handleEvent(endedEvent());
    const second = t.draw()!.props.model.status;
    t.draw();
    expect(second).not.toBe(first);
    expect(t.spoken.mock.calls.map((said) => said[0])).toEqual([first, second]);
    t.controller.dismiss(t.controller.snapshot().gen);
    t.draw();
    t.ring("call_BBBBBBBBBBBBBBBBBBBBBB");
    t.draw();
    expect(t.spoken.mock.calls.map((said) => said[0])).toEqual([first, second, first]);
  });

  it("with a number, says each new number also with the same words, and nothing for no words", () => {
    const t = call("ios");
    const Says = ({ text, number }: { text: string | null; number: number }) => useSpoken(text, number);
    const props: { text: string | null; number: number } = { text: "Waiting.", number: 1 };
    const mounted = mountShimmed(Says, props);
    const draw = (changes: Partial<typeof props>) => {
      mockEffects.at = 0;
      Object.assign(props, changes);
      mounted.render();
      return t.spoken.mock.calls.map((said) => said[0]);
    };
    expect(draw({})).toEqual(["Waiting."]);
    expect(draw({})).toEqual(["Waiting."]);
    expect(draw({ text: "Other words." })).toEqual(["Waiting."]); // the same number is the same saying
    expect(draw({ text: "Waiting.", number: 2 })).toEqual(["Waiting.", "Waiting."]);
    expect(draw({ text: null, number: 3 })).toEqual(["Waiting.", "Waiting."]);
  });

  it("says nothing by itself on Android, where the live region reads it", () => {
    const t = call("android");
    t.ring();
    t.draw();
    expect(t.spoken).not.toHaveBeenCalled();
  });
});

it("a button is at least 48 high", () => {
  const drawn = Button({ label: "Back", kind: "link", onPress: jest.fn() }) as React.ReactElement<{ style: unknown }>;
  expect(StyleSheet.flatten(drawn.props.style as never)).toMatchObject({ minHeight: 48 });
});
