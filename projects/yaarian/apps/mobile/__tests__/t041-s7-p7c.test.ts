// T-041 S7 P7c: what a screen reader is told on the practice side (F-T-041-2534, 2535) and a tap that fails (2548).
import * as React from "react";
import { AccessibilityInfo, BackHandler, Platform } from "react-native";

import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { PracticeCard } from "../src/ui/PracticeCard";
import { PracticeLayer, type PracticeLayerProps } from "../src/ui/PracticeLayer";
import { PracticePart } from "../src/ui/PracticePart";
import { PracticeWait } from "../src/ui/PracticeWait";
import { CoveredContext, Underneath } from "../src/ui/Underneath";
import * as texts from "../src/viewmodel/practiceTexts";
import { req } from "../test-support/askHarness";
import { FakeClock, ME, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

/** The shim runs an effect once; while `follow` is on it runs again when one of its values changes, as in React. */
const mockEffects: { follow: boolean; at: number; deps: unknown[][] } = { follow: false, at: 0, deps: [] };
jest.mock("react", () => {
  const shim = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react"));
  return {
    ...shim,
    useEffect: (effect: () => unknown, deps: unknown[] = []) => {
      if (!mockEffects.follow) return (shim as { useEffect: (run: () => unknown) => void }).useEffect(effect);
      const at = mockEffects.at++;
      const before = mockEffects.deps[at];
      mockEffects.deps[at] = deps;
      if (before === undefined || deps.some((value, index) => value !== before[index])) effect();
    },
  };
});
const mockSwitch = { on: true };
jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => mockSwitch.on }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
const mockSocket: { status: (status: string) => void } = { status: () => undefined };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onStatus: (status: string) => void }) => {
    mockSocket.status = options.onStatus;
    return () => undefined;
  },
}));
jest.mock("../src/practice/microphone", () => ({ createMicrophone: () => () => Promise.resolve(true) }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: { items: [], handle: "me", interests: [], languages: ["ur"] }, loading: false, error: null, errorCode: null, reload: jest.fn(), set: jest.fn() }),
  messageFor: () => "failed",
}));

interface Element { type: unknown; props: Record<string, unknown> }

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  return [{ type: node.type, props }, ...elements(props.children)];
}

const REQUEST = req({ requester: FRIEND, recipient: ME });
const CARD_SAID = `${texts.SOMEONE} asks for a practice call.`;
const CONNECTING_SAID = `Connecting to ${texts.SOMEONE}…`;
const GONE_SAID = "This request is no longer open.";

const os = Platform.OS;
const opening: SessionScope[] = [];
let said: string[] = [];
beforeEach(() => {
  said = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void said.push(text));
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
});
afterEach(() => {
  Platform.OS = os;
  for (const scope of opening.splice(0)) scope.close();
  mockEffects.follow = false;
  mockEffects.deps = [];
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const turns = async (ms: number) => {
  await jest.advanceTimersByTimeAsync(ms);
  await settle();
};

/** The app with a request waiting for me; `card` is the layer's card, mounted once and drawn as React would. */
async function asked(platform: "ios" | "android", answer: "none" | "gone" = "none", items = [REQUEST]) {
  Platform.OS = platform;
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  const send = jest.fn((spec: { method: string; path: string }): Promise<unknown> => {
    if (spec.path === "/v1/me/practice") return Promise.resolve({ state: "ready" });
    if (spec.method === "GET" && spec.path === "/v1/talk-requests") return Promise.resolve({ items });
    if (answer === "gone" && spec.method === "POST") return Promise.reject(new ApiError("not_found", 404));
    return new Promise(() => undefined);
  });
  const api = { send, forSession: () => api };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  opening.push(scope);
  const app = mountShimmed(SignedInApp, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" } as never);
  const layerProps = () => elements(app.render()).find(({ type }) => type === PracticeLayer)!.props as unknown as PracticeLayerProps;
  layerProps();
  await turns(2_000);
  const call = { overlay: false };
  const calls = { snapshot: () => ({ overlay: call.overlay, phase: call.overlay ? "active" : "idle" }) as never, subscribe: () => () => undefined };
  const cardProps = () =>
    elements(mountShimmed(PracticeLayer, { ...layerProps(), calls }).render()).find(({ type }) => type === PracticeCard)!.props;
  const props = { ...cardProps() };
  const card = mountShimmed(PracticeCard as (props: object) => unknown, props);
  const draw = () => {
    Object.assign(props, cardProps());
    mockEffects.follow = true;
    mockEffects.at = 0;
    const tree = elements(card.render());
    mockEffects.follow = false;
    return tree;
  };
  draw();
  draw();
  const yes = async () => {
    await turns(1_100);
    const button = draw().find(({ props: own }) => own.label === texts.YES_BUTTON)!;
    (button.props.onPress as () => void)();
    await turns(0);
    draw();
  };
  return { call, draw, yes };
}

it("the next request with the same words is spoken too", async () => {
  const t = await asked("android", "none", [REQUEST, { ...REQUEST, id: `treq_${"N".repeat(22)}`, createdAt: "2026-12-16T12:00:01.000Z" }]);
  await turns(1_100);
  (t.draw().find(({ props }) => props.label === texts.NOT_NOW_BUTTON)!.props.onPress as () => void)();
  await turns(2_000);
  t.draw();
  t.draw();
  expect(said.filter((words) => words.startsWith(CARD_SAID))).toHaveLength(2);
});

describe.each(["android", "ios"] as const)("the asked person's side is spoken once (%s, F-T-041-2534)", (platform) => {
  it("a card", async () => {
    const t = await asked(platform);
    t.draw();
    expect(said).toEqual([CARD_SAID]);
  });

  it("Connecting after the yes", async () => {
    const t = await asked(platform);
    await t.yes();
    t.draw();
    expect(said).toEqual([CARD_SAID, CONNECTING_SAID]);
  });

  it("a yes that came too late", async () => {
    const t = await asked(platform, "gone");
    await t.yes();
    t.draw();
    expect(said.filter((words) => words === GONE_SAID)).toHaveLength(1);
  });
});

it("under a call nothing is spoken; a new text is said when seen, an old one not again (F-T-041-2535)", async () => {
  const t = await asked("ios", "gone");
  t.call.overlay = true;
  t.draw();
  await t.yes();
  expect(said).toEqual([CARD_SAID]);
  t.call.overlay = false;
  t.draw();
  t.draw();
  expect(said.filter((words) => words === GONE_SAID)).toHaveLength(1);
  const heard = said.length;
  t.call.overlay = true;
  t.draw();
  t.call.overlay = false;
  t.draw();
  expect(said).toHaveLength(heard);
});

/** A practice part with one language and its stand-in door; `press` taps what has this label, `ask` the button. */
function part(door: { ask: jest.Mock; microphone: () => Promise<boolean> }) {
  const own = { subscribe: () => () => undefined, get: () => "ready" as const };
  const mounted = mountShimmed(PracticePart, { door: { ...door, own }, profile: { accountId: FRIEND, handle: "sana", languages: ["ur"] }, own: { languages: ["ur"] } });
  const tree = () => elements(mounted.render());
  const press = (found: Element) => (found.props.onPress as () => void)();
  const choose = () => press(tree().find(({ props }) => props.label === "Do you have a few minutes to practise Urdu?")!);
  const ask = () => press(tree().find(({ props }) => props.disabled === false)!);
  return { tree, choose, ask, unmount: mounted.unmount };
}

const groups = (tree: Element[]) =>
  tree.filter(({ props }) => props.accessibilityRole === "radiogroup").map(({ props }) => props.accessibilityLabel);

it("the groups have names, the sentences come with a language, and a choice is 48 high (F-T-041-2550)", () => {
  const own = { subscribe: () => () => undefined, get: () => "ready" as const };
  const door = { ask: jest.fn(), microphone: () => Promise.resolve(true), own };
  const two = { languages: ["ur", "en"] };
  const mounted = mountShimmed(PracticePart, { door, profile: { accountId: FRIEND, handle: "sana", ...two }, own: two });
  const tree = elements(mounted.render());
  expect(groups(tree)).toEqual(["Language"]);
  const choice = tree.find(({ props }) => props.label === "Urdu")!;
  const drawn = (choice.type as (props: object) => React.ReactElement<{ style: ({ minHeight?: number } | false)[] }>)(choice.props);
  expect(drawn.props.style[0]).toMatchObject({ minHeight: 48 });
  (choice.props.onPress as () => void)();
  expect(groups(elements(mounted.render()))).toEqual(["Language", "Sentence"]);
});

it("asks again after a first try, and nothing once the profile was left (F-T-041-2549)", async () => {
  let allow: (yes: boolean) => void = () => undefined;
  const door = { ask: jest.fn(() => false), microphone: () => new Promise<boolean>((done) => (allow = done)) };
  const p = part(door);
  p.choose();
  for (const tries of [1, 2]) {
    p.ask();
    allow(true);
    await settle();
    expect(door.ask).toHaveBeenCalledTimes(tries);
  }
  p.ask();
  p.unmount();
  allow(true);
  await settle();
  expect(door.ask).toHaveBeenCalledTimes(2);
});

it("under a call's screen a failed tap is not spoken", async () => {
  const context = CoveredContext as unknown as { _currentValue: () => boolean };
  const before = context._currentValue;
  context._currentValue = () => true;
  const p = part({ ask: jest.fn(() => false), microphone: () => Promise.resolve(true) });
  p.choose();
  p.ask();
  await settle();
  context._currentValue = before;
  expect(said).toEqual([]);
});

it("Android's back button follows the screen on top: the waiting, then Connecting (F-T-041-2536)", () => {
  const handlers: (() => unknown)[] = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_name, handler) => {
    handlers.push(handler as () => unknown);
    return { remove: () => undefined } as never;
  });
  let connecting = false;
  const never = () => () => undefined;
  const answer = { cancel: jest.fn(), subscribe: never, snapshot: () => ({ connecting }) };
  const practice = { answer, cancel: jest.fn(), subscribe: never, snapshot: () => ({ phase: "waiting", name: "sam", offline: false }) };
  const mounted = mountShimmed(PracticeLayer, { practice: practice as never, calls: null });
  mockEffects.follow = true;
  for (connecting of [false, true]) {
    mockEffects.at = 0;
    mounted.render();
  }
  handlers.at(-1)!();
  expect([handlers.length, answer.cancel.mock.calls.length, practice.cancel.mock.calls.length]).toEqual([2, 1, 0]);
});

it("a friend's call that is connecting is still spoken on iOS (F-T-041-2536)", () => {
  Platform.OS = "ios";
  jest.useFakeTimers();
  const scope = new SessionScope({ api: { send: () => new Promise(() => undefined) } as never, bus: new EventBus() });
  opening.push(scope);
  const clock = new FakeClock();
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const controller = callRuntimeFor(scope, options)!.controller;
  controller.handleEvent(ringing(incoming(clock)));
  jest.spyOn(controller, "snapshot").mockReturnValue({ ...controller.snapshot(), phase: "joining" });
  mountShimmed(CallLayer, { scope, api: {} as never, friends: [], appState: { addEventListener: () => ({ remove: () => undefined }) }, ...options } as never).render();
  expect(said).toEqual(["Connecting…"]);
});

it("the update notice is out of reach with the rest: it lies inside Underneath (F-T-041-2527)", () => {
  jest.useFakeTimers();
  const api = { send: () => new Promise(() => undefined), forSession: () => api };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  opening.push(scope);
  const app = mountShimmed(SignedInApp, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" } as never);
  app.render();
  mockSocket.status("update_required");
  const under = elements(app.render()).find(({ type }) => type === Underneath)!;
  expect(elements(under.props.children).map(({ props }) => props.text)).toContain("Please update Yaarian to keep receiving live updates.");
});

it("the waiting screen is spoken on Android too, and has no live region that would say it twice", () => {
  Platform.OS = "android";
  const mounted = mountShimmed(PracticeWait, { model: { text: "Sending your request…", actions: [] }, onAction: () => undefined, covered: false });
  const tree = elements(mounted.render());
  expect(said).toEqual(["Sending your request…"]);
  expect(tree.filter(({ props }) => props.accessibilityLiveRegion !== undefined)).toEqual([]);
});

it("a tap on Ask that cannot be carried out says so on the profile (F-T-041-2548)", async () => {
  const door = { ask: jest.fn(() => false), microphone: () => Promise.resolve(true), own: { subscribe: () => () => undefined, get: () => "ready" as const } };
  const mounted = mountShimmed(PracticePart, { door, profile: { accountId: FRIEND, handle: "sana", languages: ["ur"] }, own: { languages: ["ur"] } });
  const tree = () => elements(mounted.render());
  const choice = () => tree().find(({ props }) => props.label === "Do you have a few minutes to practise Urdu?")!;
  (choice().props.onPress as () => void)();
  const button = tree().find(({ props }) => props.accessibilityState !== undefined && props.disabled === false)!;
  (button.props.onPress as () => void)();
  await settle();
  const sentence = "Something went wrong. Please try again.";
  expect(tree().some(({ props }) => props.children === sentence)).toBe(true);
  expect(said).toEqual([sentence]);
});
