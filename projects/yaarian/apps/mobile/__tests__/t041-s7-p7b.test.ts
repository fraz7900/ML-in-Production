// T-041 S7 P7b: the asker's full screen and the practice layer, on a stand-in for the session's practice object.
import * as React from "react";
import { AccessibilityInfo, BackHandler, Keyboard, Platform, StyleSheet } from "react-native";

import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import type { PracticeSession } from "../src/practice/meeting";
import * as practiceScope from "../src/practice/practiceScope";
import type { AskSnapshot } from "../src/practice/PracticeRuntime";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { Button } from "../src/ui/kit";
import { PracticeCard } from "../src/ui/PracticeCard";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { PracticeWait } from "../src/ui/PracticeWait";
import { Underneath } from "../src/ui/Underneath";
import { runWaitAction, waitModel, type WaitModel } from "../src/viewmodel/practiceWait";
import { FakeClock, ME, incoming, ringing } from "../test-support/callFakes";
import { CALL_ID, FRIEND } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

/** The shim runs an effect once; here a followed saying runs again when it changes, as in React. */
const mockEffects: { follow: boolean; at: number; deps: unknown[] } = { follow: false, at: 0, deps: [] };
jest.mock("react", () => {
  const shim = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react"));
  return {
    ...shim,
    useEffect: (effect: () => unknown, deps?: unknown[]) => {
      if (!mockEffects.follow) return (shim as { useEffect: (run: () => unknown) => void }).useEffect(effect);
      const at = mockEffects.at++;
      if (!(at in mockEffects.deps) || mockEffects.deps[at] !== deps![0]) effect();
      mockEffects.deps[at] = deps![0];
    },
  };
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: { items: [], handle: "me", interests: [], languages: [] }, loading: false, error: null, errorCode: null, reload: jest.fn(), set: jest.fn() }),
  messageFor: () => "failed",
}));

afterEach(() => {
  jest.restoreAllMocks();
  mockEffects.follow = false;
  mockEffects.deps = [];
});

const NONE: AskSnapshot = { phase: "none", to: null, name: null, refusal: null, offline: false, canRetry: false };
const snap = (changes: Partial<AskSnapshot>): AskSnapshot => ({ ...NONE, to: FRIEND, name: "sam", ...changes });
const WAITING = "Waiting for sam. They may not see this right now. You can cancel at any time.";

function practiceOf(ask: AskSnapshot = NONE, connecting = false) {
  const answer = { yes: jest.fn(), notNow: jest.fn(), dismiss: jest.fn(), cancel: jest.fn(), subscribe: () => () => undefined,
    snapshot: () => ({ card: null, name: null, more: 0, inCall: false, answering: connecting ? "treq_x" : null, connecting, text: null }) };
  return {
    answer, snapshot: () => ask, subscribe: () => () => undefined,
    cancel: jest.fn(), dismiss: jest.fn(), retry: jest.fn(), cancelOpen: jest.fn(),
  } as unknown as PracticeSession & Record<"cancel" | "dismiss" | "retry" | "cancelOpen", jest.Mock>;
}

const calls = (overlay: boolean) => ({ snapshot: () => ({ overlay, phase: overlay ? "active" : "idle" }) as never, subscribe: () => () => undefined });

type Element = React.ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
const styleOf = (element: Element) => StyleSheet.flatten(element.props.style as never) as Record<string, unknown>;

describe("what the screen says in each phase", () => {
  it.each<[string, Partial<AskSnapshot>, string, string[]]>([
    ["sending", { phase: "sending" }, "Sending your request…", ["Cancel"]],
    ["reading the list", { phase: "unsure" }, "Sending your request…", ["Cancel"]],
    ["no network", { phase: "unsure", offline: true }, "No connection. Trying again.", ["Cancel"]],
    ["waiting", { phase: "waiting" }, WAITING, ["Cancel"]],
    ["waiting without network", { phase: "waiting", offline: true }, "No connection. Trying again.", ["Cancel"]],
    ["connecting", { phase: "joining" }, "Connecting…", ["Cancel"]],
    ["not sent", { phase: "notSent", canRetry: true }, "We couldn't send your request just now. Please try again.", ["Try again", "Close"]],
    ["the ending", { phase: "noCall" }, "No practice call this time. sam may be busy.", ["Close"]],
    ["not available", { phase: "refused", refusal: "not_available" }, "A practice call with sam isn't possible right now.", ["Close"]],
    ["the day's limit", { phase: "refused", refusal: "day_limit" }, "You have asked often in the last 24 hours. Please try again later.", ["Close"]],
    ["too many tries", { phase: "refused", refusal: "rate_limited", canRetry: true }, "Too many tries. Please wait a moment.", ["Try again", "Close"]],
    ["an open request", { phase: "refused", refusal: "open_request" }, "You already have an open request.", ["Cancel it", "Close"]],
  ])("%s", (_name, changes, text, labels) => {
    const model = waitModel(snap(changes))!;
    expect([model.text, model.actions.map((action) => action.label)]).toEqual([text, labels]);
  });

  it("nothing without a phase, and Someone without a name", () => {
    expect(waitModel(NONE)).toBeNull();
    expect(waitModel(snap({ phase: "noCall", name: null }))!.text).toBe("No practice call this time. Someone may be busy.");
  });

  it("each button does its own thing", () => {
    const practice = practiceOf();
    for (const key of ["cancel", "close", "retry", "cancelOpen"] as const) runWaitAction(practice, key);
    expect([practice.cancel, practice.dismiss, practice.retry, practice.cancelOpen].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1, 1]);
  });

  it("announces its words, with no live region, and draws its buttons outside the scrolling part", () => {
    const os = Platform.OS;
    Platform.OS = "android";
    const spoken = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    spoken.mockClear();
    const model = waitModel(snap({ phase: "notSent" }))!;
    const onAction = jest.fn();
    const tree = elements(mountShimmed(PracticeWait, { model, onAction, covered: false }).render());
    Platform.OS = os;
    expect(spoken.mock.calls.map((said) => said[0])).toEqual([model.text]);
    expect(tree.filter((element) => element.props.accessibilityLiveRegion !== undefined)).toEqual([]);
    const scroll = tree.find((element) => "contentContainerStyle" in element.props)!;
    expect(elements(scroll).some((element) => element.props.children === model.text)).toBe(true);
    expect(elements(scroll).filter((element) => element.type === Button)).toHaveLength(0);
    const buttons = tree.filter((element) => element.type === Button);
    (buttons[0]!.props.onPress as () => void)();
    expect(onAction).toHaveBeenCalledWith("retry");
    expect(buttons).toHaveLength(2);
  });
});

it("is said once for the same words, nothing while covered, and again when seen again (iOS)", () => {
  const os = Platform.OS;
  Platform.OS = "ios";
  mockEffects.follow = true;
  const spoken = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  spoken.mockClear();
  const props: { model: WaitModel; onAction: () => void; covered: boolean } = { model: waitModel(snap({ phase: "waiting" }))!, onAction: () => undefined, covered: false };
  const mounted = mountShimmed(PracticeWait, props);
  const draw = (covered: boolean) => {
    mockEffects.at = 0;
    Object.assign(props, { covered, model: waitModel(snap({ phase: "waiting" }))! });
    mounted.render();
    return spoken.mock.calls.map((said) => said[0]);
  };
  draw(false);
  draw(false);
  expect(draw(false)).toEqual([WAITING]);
  expect(draw(true)).toEqual([WAITING]);
  expect(draw(false)).toEqual([WAITING, WAITING]);
  Platform.OS = os;
});

describe("the layer", () => {
  const draw = (practice: PracticeSession | null, overlay = false) => mountShimmed(PracticeLayer, { practice, calls: calls(overlay) }).render() as Element | null;
  const parts = (tree: Element) => elements(tree).map((element) => element.type).filter((type) => type === PracticeWait || type === PracticeCard);

  it("draws nothing while practice calls are switched off", () => {
    const back = jest.spyOn(BackHandler, "addEventListener");
    expect(draw(null)).toBeNull();
    expect(back).not.toHaveBeenCalled();
  });

  it("holds the waiting below the card, takes the whole place, and lets touches through without a screen", () => {
    const waiting = draw(practiceOf(snap({ phase: "waiting" })))!;
    expect(parts(waiting)).toEqual([PracticeWait, PracticeCard]);
    expect(styleOf(waiting)).toEqual({ flex: 1 });
    const idle = draw(practiceOf())!;
    expect(parts(idle)).toEqual([PracticeCard]);
    expect([styleOf(idle).position, idle.props.pointerEvents]).toEqual(["absolute", "box-none"]);
    expect(styleOf(draw(practiceOf(NONE, true))!)).toEqual({ flex: 1 });
  });

  it("is out of a screen reader's reach under a call's screen, and silent under it or under Connecting", () => {
    const covered = (tree: Element) => elements(tree).find((element) => element.type === PracticeWait)!.props.covered;
    const free = draw(practiceOf(snap({ phase: "waiting" })))!;
    expect([free.props.importantForAccessibility, covered(free)]).toEqual(["auto", false]);
    const call = draw(practiceOf(snap({ phase: "waiting" })), true)!;
    expect([call.props.importantForAccessibility, call.props.accessibilityElementsHidden, covered(call)]).toEqual(["no-hide-descendants", true, true]);
    expect(covered(draw(practiceOf(snap({ phase: "waiting" }), true))!)).toBe(true);
  });

  function back(practice: PracticeSession, overlay = false) {
    const remove = jest.fn();
    const handlers: (() => unknown)[] = [];
    jest.spyOn(BackHandler, "addEventListener").mockImplementation((_name, handler) => {
      handlers.push(handler as () => unknown);
      return { remove } as never;
    });
    const mounted = mountShimmed(PracticeLayer, { practice, calls: calls(overlay) });
    mounted.render();
    return { handlers, remove, unmount: mounted.unmount };
  }

  it.each<[string, Partial<AskSnapshot>, number[]]>([
    ["sending", { phase: "sending" }, [0, 1, 0]],
    ["the ending", { phase: "noCall" }, [1, 0, 0]],
    ["an open request", { phase: "refused", refusal: "open_request" }, [1, 0, 0]],
  ])("Android's back button is Cancel or Close at %s, never Cancel it", (_name, changes, calls) => {
    const practice = practiceOf(snap(changes));
    const t = back(practice);
    expect(t.handlers).toHaveLength(1);
    expect(t.handlers[0]!()).toBe(true);
    // "Close", not "Cancel": a late yes since the drawing must not have its call ended.
    expect([practice.dismiss, practice.cancel, practice.cancelOpen].map((fn) => fn.mock.calls.length)).toEqual(calls);
    t.unmount();
    expect(t.remove).toHaveBeenCalledTimes(1);
  });

  it("the back button cancels the yes under Connecting, not the waiting beneath", () => {
    const practice = practiceOf(snap({ phase: "waiting" }), true);
    back(practice).handlers[0]!();
    expect([(practice.answer.cancel as jest.Mock).mock.calls.length, practice.cancel.mock.calls.length]).toEqual([1, 0]);
  });

  it("leaves the back button alone under a call's screen and without a full screen", () => {
    expect(back(practiceOf(snap({ phase: "waiting" })), true).handlers).toHaveLength(0);
    expect(back(practiceOf()).handlers).toHaveLength(0);
  });
});

describe("what lies under a practice screen", () => {
  const under = (practice: PracticeSession) => {
    const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
    dismiss.mockClear();
    const tree = mountShimmed(Underneath, { calls: calls(false), practice, children: "app" }).render() as unknown as Element;
    const view = elements(tree).find((element) => "importantForAccessibility" in element.props)!;
    return { view, dismiss, covered: (tree.props.value as () => boolean)() };
  };

  it.each([
    ["the waiting", practiceOf(snap({ phase: "waiting" }))],
    ["Connecting", practiceOf(NONE, true)],
  ])("%s: not drawn but kept, out of reach, and the keyboard closes", (_name, practice) => {
    const t = under(practice);
    expect(styleOf(t.view)).toEqual({ display: "none" });
    expect([t.view.props.importantForAccessibility, t.view.props.accessibilityElementsHidden, t.view.props.children, t.covered]).toEqual(["no-hide-descendants", true, "app", true]);
    expect(t.dismiss).toHaveBeenCalledTimes(1);
  });

  it("stays in use with no full screen, also beside the card", () => {
    const t = under(practiceOf());
    expect([styleOf(t.view), t.view.props.importantForAccessibility, t.covered]).toEqual([{ flex: 1 }, "auto", false]);
    expect(t.dismiss).not.toHaveBeenCalled();
  });
});

const scoped = () => {
  const api = { forSession: () => api };
  return new SessionScope({ api: api as never, bus: new EventBus() });
};

it("the app puts the practice screens between what lies under and the call's screen, on the tabs and in a chat", () => {
  const practice = { ...practiceOf(), online: jest.fn(), foreground: jest.fn() };
  jest.spyOn(practiceScope, "practiceRuntimeFor").mockReturnValue(practice as never);
  const app = mountShimmed(SignedInApp, { api: {}, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope: scoped() } as never);
  const check = () => {
    const tree = app.render() as unknown as Element;
    const children = React.Children.toArray(tree.props.children as React.ReactNode) as Element[];
    const at = children.findIndex((child) => child.type === PracticeLayer);
    expect(children.map((child) => child.type).slice(at - 1, at + 2)).toEqual([Underneath, PracticeLayer, CallLayer]);
    expect([children[at]!.props.practice, children[at - 1]!.props.practice]).toEqual([practice, practice]);
    return children;
  };
  const friends = elements(check()).find((element) => typeof element.props.onOpen === "function")!;
  (friends.props.onOpen as (friendship: unknown) => void)({ id: "f", friend: FRIEND, friendHandle: "sam" });
  check();
});

it("the call's screen does not say a practice call's Connecting… again, but a friend call's status it says", () => {
  const os = Platform.OS;
  Platform.OS = "ios";
  const spoken = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  const layer = (start: (controller: NonNullable<ReturnType<typeof callRuntimeFor>>["controller"], clock: FakeClock) => unknown) => {
    spoken.mockClear();
    const clock = new FakeClock();
    const scope = scoped();
    const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
    start(callRuntimeFor(scope, options)!.controller, clock);
    const tree = mountShimmed(CallLayer, { scope, api: {} as never, friends: [], appState: { addEventListener: () => ({ remove: () => undefined }) }, ...options } as never).render() as unknown as Element;
    return { status: (tree.props.model as { status: string }).status, said: spoken.mock.calls.map((call) => call[0]) };
  };
  const requestId = `treq_${"T".repeat(22)}`;
  const call = { id: CALL_ID, kind: "practice", requestId, caller: FRIEND, callee: ME, language: "ur", state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z" };
  const practice = layer((controller) => controller.joinPractice({ call: call as never, request: { id: requestId as never, requester: FRIEND, recipient: ME }, peerName: "sam", onConnected: jest.fn(), onOver: jest.fn() }));
  expect(practice).toEqual({ status: "Connecting…", said: [] });
  const friend = layer((controller, clock) => controller.handleEvent(ringing(incoming(clock))));
  expect(friend.said).toEqual([friend.status]);
  Platform.OS = os;
});
