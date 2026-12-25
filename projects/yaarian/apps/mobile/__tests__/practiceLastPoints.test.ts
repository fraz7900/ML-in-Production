// T-041 S7 P13b: the last points of the asked person's side, the screens and the switch. Taken over in part from the
// reviewers' probes (F-T-041-2706, 2707, 2651, 2652, 2653, 2633, 2657, 2658, 2659).
import * as React from "react";

import { ApiError } from "../src/api/errors";
import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "../src/practice/answerMachine";
import type { AnswerSnapshot } from "../src/practice/AnswerRuntime";
import type { AnswerDoor } from "../src/practice/meeting";
import { createOwnState } from "../src/practice/ownState";
import type { OwnReply } from "../src/practice/practiceApi";
import { SettingsHome } from "../src/screens/NotYet";
import { PracticeCard } from "../src/ui/PracticeCard";
import { PracticeRequestsSwitch } from "../src/ui/PracticePart";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import { MICROPHONE_TEXT } from "../src/viewmodel/practiceTexts";
import { req } from "../test-support/askHarness";
import { FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

const A = req({ requester: FRIEND, recipient: ME });
const IDLE: AnswerSnapshot = { card: null, name: null, more: 0, inCall: false, answering: null, connecting: false, text: null };
const CARD: AnswerSnapshot = { ...IDLE, card: A, name: "chai_lover" };

interface Props {
  children?: unknown;
  text?: string | null;
  value?: boolean;
  accessibilityRole?: string;
  onPress: () => void;
  onValueChange: (on: boolean) => void;
  onLayout: (event: { nativeEvent: { layout: { y?: number; height: number } } }) => void;
  ref: { current: unknown };
}
interface Element { type: unknown; props: Props }

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const { type } = node;
  const props = node.props as Props;
  if (typeof type === "function" && type.name === "CardButton") return elements((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...elements(props.children)];
}

/** A door whose snapshot and microphone are set by hand. */
function door(allowed = false) {
  let snapshot = CARD;
  let listener: (() => void) | null = null;
  const stand: AnswerDoor = {
    yes: jest.fn(), notNow: jest.fn(), cancel: jest.fn(), dismiss: jest.fn(), microphone: () => Promise.resolve(allowed),
    snapshot: () => snapshot,
    subscribe: (next) => {
      listener = next as () => void;
      return () => (listener = null);
    },
  };
  const show = (to: AnswerSnapshot) => {
    snapshot = to;
    listener?.();
  };
  return { stand, show };
}

function modelled() {
  const clock = new FakeClock();
  const t = door();
  const model = createPracticeCard(t.stand, clock.setTimer);
  model.start();
  clock.advance(1_000);
  return { ...t, clock, model };
}

describe("F-T-041-2706: Report or block waits out the second when something above it has moved", () => {
  it("after the microphone sentence came", async () => {
    const t = modelled();
    expect(t.model.reported(A.id)).toEqual(A);
    t.model.yes(A.id);
    await settle();
    expect(t.model.reported(A.id)).toBeNull();
    t.clock.advance(1_000);
    expect(t.model.reported(A.id)).toEqual(A);
  });

  it("after the line about another call came", () => {
    const t = modelled();
    t.show({ ...CARD, inCall: true });
    expect(t.model.reported(A.id)).toBeNull();
  });

  it("not for a card that has just come", () => {
    const t = modelled();
    t.show(IDLE);
    t.show(CARD);
    expect(t.model.reported(A.id)).toEqual(A);
  });
});

describe("F-T-041-2707: the sentence is scrolled into sight when it comes", () => {
  async function refused() {
    const clock = new FakeClock();
    const t = door();
    const mount = mountShimmed(PracticeCard, { door: t.stand, onReport: jest.fn(), setTimer: clock.setTimer });
    const tree = () => elements(mount.render());
    mount.render();
    clock.advance(1_000);
    const yes = tree().find(({ props }) => props.accessibilityRole === "button"
      && elements(props.children)[0]?.props.children === "Yes, start the call")!;
    yes.props.onPress();
    await settle();
    const scroll = tree().find(({ props }) => "contentContainerStyle" in props)!;
    const sentence = tree().find(({ props }) => props.children === MICROPHONE_TEXT)!;
    const scrollTo = jest.fn();
    scroll.props.ref.current = { scrollTo };
    const laid = (element: Element, layout: { y?: number; height: number }) =>
      element.props.onLayout({ nativeEvent: { layout } });
    return { scroll, sentence, scrollTo, laid };
  }

  it.each([["the part's size first", true], ["the sentence first", false]])("far below: %s", async (_, partFirst) => {
    const t = await refused();
    const part = () => t.laid(t.scroll, { height: 200 });
    const words = () => t.laid(t.sentence, { y: 466, height: 136 });
    for (const measure of partFirst ? [part, words] : [words, part]) measure();
    expect(t.scrollTo.mock.calls).toEqual([[{ y: 402, animated: true }]]);
  });

  it("a sentence taller than the part is shown from its start", async () => {
    const t = await refused();
    t.laid(t.scroll, { height: 100 });
    t.laid(t.sentence, { y: 466, height: 136 });
    expect(t.scrollTo).toHaveBeenLastCalledWith({ y: 466, animated: true });
  });

  it("in sight already, nothing moves", async () => {
    const t = await refused();
    t.laid(t.scroll, { height: 300 });
    t.laid(t.sentence, { y: 100, height: 100 });
    expect(t.scrollTo).not.toHaveBeenCalled();
  });
});

describe("F-T-041-2651 and 2633: what is said of a card", () => {
  it("a card that I put away and that comes back is said again", () => {
    const t = modelled();
    const before = t.model.get().spokenNumber;
    t.model.notNow(A.id);
    t.show(IDLE);
    t.show(CARD);
    expect(t.model.get().spokenNumber).toBe(before + 1);
    expect(t.model.get().spoken).toContain("chai_lover");
  });

  it("a card that was only covered for a while is not said again", () => {
    const t = modelled();
    const before = t.model.get().spokenNumber;
    t.show(IDLE);
    t.show(CARD);
    expect(t.model.get().spokenNumber).toBe(before);
  });

  it("a card drawn anew after the report panel is not said again", () => {
    const t = modelled();
    const anew = createPracticeCard(t.stand, new FakeClock().setTimer);
    expect(anew.get().spoken).toBeNull();
  });
});

describe("F-T-041-2652 and 2653: a card that my own ask brings back", () => {
  const run = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
  const heard = run({ state: ANSWER_IDLE(ME), effects: [] }, { type: "event", request: A, now: 0 });

  it("does not say that no yes is possible in another call", () => {
    const inCall: Step = { ...heard, state: { ...heard.state, yes: { ...heard.state.yes, inCall: A.id } } };
    const step = run(inCall, { type: "notNow", requestId: A.id, now: 10 }, { type: "askedAgain", request: A, now: 20_000 });
    expect(card(step.state)).toMatchObject({ request: { id: A.id }, inCall: false });
  });

  it("is not drawn once it has ended, whatever an older list says", () => {
    const step = run(heard, { type: "notNow", requestId: A.id, now: 10 },
      { type: "event", request: { ...A, status: "closed" }, now: 15 }, { type: "askedAgain", request: A, now: 20 });
    expect(card(step.state)).toBeNull();
  });
});

const on: OwnReply = { state: "ready", requestsOn: true };

/** The real store; the server's position and what becomes of a change are set by hand. */
function switched() {
  const server = { on: false, next: "saved-500" as "saved-500" | "saved-lost", reads: true };
  const word = (): OwnReply => ({ state: "ready", requestsOn: server.on });
  const own = createOwnState(
    () => (server.reads ? Promise.resolve(word()) : Promise.reject(new ApiError("network", 0))),
    async (value) => {
      server.on = value;
      throw server.next === "saved-500" ? new ApiError("internal", 500) : new ApiError("network", 0);
    },
  );
  const mount = mountShimmed(PracticeRequestsSwitch, { own });
  const tree = () => elements(mount.render());
  const toggle = () => tree().find(({ props }) => "onValueChange" in props)!;
  const notice = () => tree().find(({ props }) => "tone" in props)!.props.text;
  const read = async () => {
    own.read();
    await settle();
  };
  const flip = async () => {
    toggle().props.onValueChange(true);
    await settle();
  };
  return { server, toggle, notice, read, flip };
}

describe("F-T-041-2657 and 2658: the switch after a failure", () => {
  it("after a 5xx the state is read before the switch goes back", async () => {
    const t = switched();
    await t.read();
    await t.flip();
    expect([t.toggle().props.value, t.notice()]).toEqual([true, null]);
  });

  it("the text goes when a later read shows that it was saved, and does not come back", async () => {
    const t = switched();
    await t.read();
    Object.assign(t.server, { next: "saved-lost", reads: false });
    await t.flip();
    expect(t.notice()).not.toBeNull();
    t.server.reads = true;
    await t.read();
    expect([t.toggle().props.value, t.notice()]).toEqual([true, null]);
    t.server.on = false;
    await t.read();
    expect([t.toggle().props.value, t.notice()]).toEqual([false, null]);
  });
});

describe("F-T-041-2659: my own state is read again", () => {
  it("when Settings is opened", () => {
    const own = { get: () => null, requestsOn: () => null, saving: () => false, setRequests: jest.fn(), subscribe: () => () => undefined, refresh: jest.fn() };
    mountShimmed(SettingsHome, { onSignOut: jest.fn(), practiceOwn: own }).render();
    expect(own.refresh).toHaveBeenCalledTimes(1);
  });

  it("one read at a time, and one more after it if it was asked for meanwhile", async () => {
    const answers: ((reply: OwnReply) => void)[] = [];
    const own = createOwnState(() => new Promise((done) => answers.push(done)), jest.fn());
    own.read();
    own.refresh();
    own.refresh();
    expect(answers).toHaveLength(1);
    answers[0]!(on);
    await settle();
    expect(answers).toHaveLength(2);
    answers[1]!({ state: "ready", requestsOn: false });
    await settle();
    expect([answers.length, own.requestsOn()]).toEqual([2, false]);
  });
});
