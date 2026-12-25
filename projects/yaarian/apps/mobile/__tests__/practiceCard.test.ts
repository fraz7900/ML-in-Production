// T-041 S7 P9a: the card of the person who is asked, on a stand-in door of the runtime.
import * as React from "react";

import type { AnswerSnapshot } from "../src/practice/AnswerRuntime";
import type { AnswerDoor } from "../src/practice/meeting";
import { PracticeCard } from "../src/ui/PracticeCard";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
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
const B = { ...A, id: `treq_${"U".repeat(22)}` };
const IDLE: AnswerSnapshot = { card: null, name: null, more: 0, inCall: false, answering: null, connecting: false, text: null };
const CARD: AnswerSnapshot = { ...IDLE, card: A, name: "chai_lover" };

interface Element { type: unknown; props: Record<string, unknown> }

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const { type } = node;
  const props = node.props as Record<string, unknown>;
  if (typeof type === "function" && type.name === "CardButton") return elements((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...elements(props.children)];
}

function world(first: AnswerSnapshot = CARD, microphone: () => Promise<boolean> = () => Promise.resolve(true)) {
  const clock = new FakeClock();
  let snapshot = first;
  let listener: (() => void) | null = null;
  const door: AnswerDoor = {
    yes: jest.fn(), notNow: jest.fn(), cancel: jest.fn(), dismiss: jest.fn(), microphone,
    snapshot: () => snapshot,
    subscribe: (next) => {
      listener = next as () => void;
      return () => (listener = null);
    },
  };
  const onReport = jest.fn();
  const spoken: string[] = [];
  let last: string | null = null;
  // What P7a's helper does: a new number is said, also with the same words as before.
  const useSpoken = (text: string | null, number?: number) => {
    const now = number === undefined ? text : String(number);
    if (now !== last && text !== null) spoken.push(text);
    last = now;
  };
  const mount = mountShimmed(PracticeCard, { door, onReport, setTimer: clock.setTimer, useSpoken });
  const tree = () => elements(mount.render());
  const texts = () => tree().flatMap(({ type, props }) => (typeof props.children === "string" && type !== "View" ? [props.children] : []));
  const button = (label: string) =>
    tree().find(({ props }) => props.accessibilityRole === "button" && elements(props.children)[0]?.props.children === label)!;
  const tap = (label: string) => (button(label).props.onPress as () => void)();
  const show = (next: AnswerSnapshot) => {
    snapshot = next;
    listener?.();
    mount.render();
  };
  mount.render();
  return { clock, door, onReport, spoken, tree, texts, button, tap, show, mount, listening: () => listener !== null };
}

describe("the card", () => {
  it("shows who asks, the sentence in the language's name, the two answers and Report or block", () => {
    const t = world();
    expect(t.texts()).toEqual([
      "chai_lover asks for a practice call", "Do you have a few minutes to practise Urdu?", "Report or block",
      "Yes, start the call", "Not now", " ",
    ]);
  });

  it("says Someone without a name, how many more wait, and that no yes is possible in a call", () => {
    const t = world({ ...CARD, name: null, more: 1, inCall: true });
    expect(t.texts()).toEqual(expect.arrayContaining([
      "Someone asks for a practice call", "1 more request", "You can't accept while you are in another call.",
    ]));
  });

  it("is nothing while there is nothing", () => {
    expect(world(IDLE).mount.render()).toBeNull();
  });

  it("covers at most 60 % of the height from the safe area down, scrolls inside, and keeps both answers outside of that", () => {
    const tree = world().tree();
    expect(tree[0]).toMatchObject({ type: "SafeAreaView", props: { edges: ["top"], style: { maxHeight: "60%", position: "absolute" } } });
    const scroll = tree.find(({ props }) => "contentContainerStyle" in props)!;
    const inside = elements(scroll.props.children).map(({ props }) => props.children);
    expect([inside.includes("Report or block"), inside.includes("Yes, start the call"), inside.includes("Not now")])
      .toEqual([true, false, false]);
  });

  it("F-T-041-2482: the scrolling part gives way, the answers stand one below the other, large type stays", () => {
    const t = world();
    const tree = t.tree();
    const scroll = tree.find(({ props }) => "contentContainerStyle" in props)!;
    expect(scroll.props.style).toEqual({ flexGrow: 0, flexShrink: 1 });
    const answers = tree.find(({ props }) => elements(props.children).some(({ props: one }) => one.children === "Not now")
      && !elements(props.children).some(({ props: one }) => one.children === "Report or block"))!;
    expect((answers.props.style as { flexDirection?: string }).flexDirection).toBeUndefined();
    expect(tree.filter(({ props }) => props.allowFontScaling === false || props.maxFontSizeMultiplier !== undefined)).toEqual([]);
    const look = (label: string) => JSON.stringify(t.button(label).props.style);
    expect(look("Yes, start the call")).not.toBe(look("Not now"));
  });

  it("F-T-041-2482: says a card that is already up, and sees one that came before it started to follow", () => {
    expect(world().spoken).toEqual(["chai_lover asks for a practice call."]);
    const clock = new FakeClock();
    let snapshot = IDLE;
    const door = {
      yes: jest.fn(), notNow: jest.fn(), cancel: jest.fn(), dismiss: jest.fn(), snapshot: () => snapshot, microphone: () => Promise.resolve(true),
      subscribe: () => () => undefined,
    };
    const model = createPracticeCard(door, clock.setTimer);
    snapshot = CARD;
    model.start();
    expect(model.get()).toMatchObject({ kind: "card", requestId: A.id });
  });

  it("F-T-041-2482: asks the reader's hook also while there is nothing", () => {
    const useSpoken = jest.fn();
    const door: AnswerDoor = {
      yes: jest.fn(), notNow: jest.fn(), cancel: jest.fn(), dismiss: jest.fn(), snapshot: () => IDLE, microphone: () => Promise.resolve(true),
      subscribe: () => () => undefined,
    };
    mountShimmed(PracticeCard, { door, onReport: jest.fn(), setTimer: new FakeClock().setTimer, useSpoken }).render();
    expect(useSpoken).toHaveBeenCalledWith(null, 0);
  });

  it("has buttons at least 48 high", () => {
    const t = world();
    for (const label of ["Yes, start the call", "Not now", "Report or block"]) {
      expect((t.button(label).props.style as { minHeight?: number }[])[0]!.minHeight).toBeGreaterThanOrEqual(48);
    }
  });
});

describe("taps", () => {
  it.each([["Yes, start the call", "yes"], ["Not now", "notNow"]] as const)("%s does nothing in the first second", async (label, call) => {
    const t = world();
    t.clock.advance(999);
    t.tap(label);
    await settle();
    expect(t.door[call]).not.toHaveBeenCalled();
    t.clock.advance(1);
    t.tap(label);
    await settle();
    expect(t.door[call]).toHaveBeenCalledWith(A.id);
  });

  it("counts the second anew for a card that comes back after a call, and for the next one", () => {
    const t = world();
    t.clock.advance(1_000);
    for (const next of [{ ...CARD }, { ...CARD, card: B }]) {
      t.show(IDLE);
      t.show(next);
      t.tap("Not now");
      t.clock.advance(1_000);
    }
    expect(t.door.notNow).not.toHaveBeenCalled();
    t.show({ ...CARD, card: A });
    t.tap("Not now");
    expect(t.door.notNow).not.toHaveBeenCalled();
  });

  it("keeps the second that has passed when only the count of others changes", async () => {
    const t = world();
    t.clock.advance(1_000);
    t.show({ ...CARD, more: 2 });
    t.tap("Yes, start the call");
    await settle();
    expect(t.door.yes).toHaveBeenCalledWith(A.id);
  });

  it("a tap drawn for a card that has changed does nothing, also a second later", async () => {
    const t = world();
    const drawn = ["Yes, start the call", "Not now", "Report or block"].map((label) => t.button(label).props.onPress as () => void);
    t.show({ ...CARD, card: B });
    t.clock.advance(1_000);
    for (const press of drawn) press();
    await settle();
    expect([t.door.yes, t.door.notNow, t.onReport].map((call) => (call as jest.Mock).mock.calls.length)).toEqual([0, 0, 0]);
  });

  it("Report or block gives the request to the caller, at once", () => {
    const t = world();
    t.tap("Report or block");
    expect(t.onReport).toHaveBeenCalledWith(A);
  });

  it("stops listening and counting when it goes", () => {
    const t = world();
    t.mount.unmount();
    expect([t.listening(), t.clock.pendingTimers()]).toEqual([false, 0]);
  });
});

describe("nothing moves the answers under a finger", () => {
  const order = ["Report or block", "Yes, start the call", "Not now"];

  it("F-T-041-2479: the count of the others stands below the answers, and its line is there also without others", () => {
    const t = world();
    const scroll = () => elements(t.tree().find(({ props }) => "contentContainerStyle" in props)!.props.children);
    const before = scroll().length;
    expect(t.texts()).toEqual(expect.arrayContaining([" "]));
    t.show({ ...CARD, more: 1 });
    expect(t.texts().slice(2)).toEqual([...order, "1 more request"]);
    expect(scroll()).toHaveLength(before);
    // F-T-041-2491: a line that wrapped with very large type would move the answers again.
    expect(t.tree().find(({ props }) => props.children === "1 more request")!.props.numberOfLines).toBe(1);
  });

  it.each([
    ["the sentence that no yes is possible comes", { ...CARD, inCall: true }],
    ["the title gets another name", { ...CARD, name: "a_much_longer_name_than_before" }],
  ])("F-T-041-2479: counts the second anew when %s", (_, next) => {
    const t = world();
    t.clock.advance(1_000);
    t.show(next);
    t.tap("Not now");
    expect(t.door.notNow).not.toHaveBeenCalled();
    t.clock.advance(1_000);
    t.tap("Not now");
    expect(t.door.notNow).toHaveBeenCalledWith(A.id);
  });

  it("F-T-041-2481: every card and every text has buttons of its own, so a press stays on the card it began on", () => {
    const t = world();
    const key = () => (t.mount.render() as { key: string | null }).key;
    const first = key();
    t.show({ ...CARD, card: B });
    const second = key();
    t.show({ ...IDLE, answering: B.id, name: "chai_lover", text: "setup_failed" });
    expect(new Set([first, second, key(), null]).size).toBe(4);
  });
});

describe("what is said aloud", () => {
  const connecting = (id: string): AnswerSnapshot => ({ ...IDLE, answering: id, name: "chai_lover", connecting: true });

  it("F-T-041-2480: Connecting again for the next request of the same person", () => {
    const t = world();
    t.show(connecting(A.id));
    t.show(IDLE);
    t.show({ ...CARD, card: B });
    t.show(connecting(B.id));
    expect(t.spoken.filter((text) => text === "Connecting to chai_lover…")).toHaveLength(2);
  });

  it("F-T-041-2480: why no yes is possible, once, on the card that comes back and on the card that is up", () => {
    const reason = "You can't accept while you are in another call.";
    const t = world();
    t.show(connecting(A.id));
    t.show({ ...CARD, inCall: true });
    t.show(CARD);
    t.show({ ...CARD, inCall: true });
    expect(t.spoken.filter((text) => text.includes(reason))).toEqual([reason]);
  });

  it("F-T-041-2480: the next card with the same words", () => {
    const t = world({ ...CARD, name: null });
    t.show({ ...CARD, name: null, card: B });
    expect(t.spoken).toEqual(["Someone asks for a practice call.", "Someone asks for a practice call."]);
  });
});

describe("a text and Connecting", () => {
  it("shows the text with Close, which names its request", () => {
    const t = world({ ...IDLE, answering: A.id, name: "chai_lover", text: "no_longer_open" });
    expect(t.texts()).toEqual(["This request is no longer open.", "Close"]);
    t.tap("Close");
    expect(t.door.dismiss).toHaveBeenCalledWith(A.id);
  });

  it("shows Connecting over the whole screen with Cancel", () => {
    const t = world({ ...IDLE, answering: A.id, name: "chai_lover", connecting: true });
    expect(t.texts()).toEqual(["Connecting to chai_lover…", "Cancel"]);
    expect(t.tree()[0]).toMatchObject({ props: { style: { position: "absolute", top: 0, bottom: 0 } } });
    t.tap("Cancel");
    expect(t.door.cancel).toHaveBeenCalled();
  });

  it("says each card, text and Connecting once, also when it comes back", () => {
    const t = world();
    t.show({ ...CARD, more: 1 });
    t.show(IDLE);
    t.show(CARD);
    t.show({ ...IDLE, answering: A.id, name: "chai_lover", connecting: true });
    t.show({ ...IDLE, answering: A.id, name: "chai_lover", text: "setup_failed" });
    t.show(IDLE);
    t.show({ ...CARD, card: B });
    expect(t.spoken).toEqual([
      "chai_lover asks for a practice call.", "Connecting to chai_lover…", "The call could not be set up.",
      "chai_lover asks for a practice call.",
    ]);
  });
});

describe("the microphone before the yes (T-041 S7 P10a)", () => {
  const NO_MICROPHONE = "To talk, Yaarian needs your microphone. You can allow it in your phone's settings.";
  const YES = "Yes, start the call";
  /** A card whose second has passed, with a question that is answered by hand. */
  function asked() {
    const answers: ((allowed: boolean) => void)[] = [];
    const microphone = jest.fn(() => new Promise<boolean>((done) => answers.push(done)));
    const t = world(CARD, microphone);
    t.clock.advance(1_000);
    const answer = async (allowed: boolean) => {
      answers.at(-1)!(allowed);
      await settle();
    };
    return { ...t, microphone, answer };
  }

  it("denied: no yes, the card stays and says why, again at every tap", async () => {
    const t = asked();
    t.tap(YES);
    await t.answer(false);
    expect(t.texts()).toEqual(expect.arrayContaining([NO_MICROPHONE, YES, "Not now"]));
    t.clock.advance(1_000);
    t.tap(YES);
    await t.answer(false);
    t.mount.render();
    expect(t.door.yes).not.toHaveBeenCalled();
    expect(t.spoken.filter((text) => text === NO_MICROPHONE)).toHaveLength(2);
    t.clock.advance(1_000);
    t.tap(YES);
    await t.answer(true);
    expect(t.door.yes).toHaveBeenCalledWith(A.id);
  });

  it("the sentence moves the answers, so their second counts anew; the next card has none", async () => {
    const t = asked();
    t.tap(YES);
    await t.answer(false);
    t.tap("Not now");
    expect(t.door.notNow).not.toHaveBeenCalled();
    t.show({ ...CARD, card: B });
    expect(t.texts()).not.toContain(NO_MICROPHONE);
  });

  it("one question for one tap: a second tap while it is up does nothing", async () => {
    const t = asked();
    t.tap(YES);
    t.tap(YES);
    await t.answer(true);
    expect([t.microphone.mock.calls.length, (t.door.yes as jest.Mock).mock.calls.length]).toEqual([1, 1]);
  });

  it.each([
    ["the request ended", [IDLE]],
    ["another request came", [{ ...CARD, card: B }]],
    ["the card went and came back", [IDLE, CARD]],
    ["a call began", [{ ...CARD, inCall: true }]],
  ] as const)("a permission given late sends no yes when %s", async (_, after) => {
    const t = asked();
    t.tap(YES);
    for (const next of after) t.show(next);
    await t.answer(true);
    expect(t.door.yes).not.toHaveBeenCalled();
  });

  it("a permission given late sends no yes after the screens have gone, and a late no says nothing", async () => {
    const t = asked();
    t.tap(YES);
    t.mount.unmount();
    await t.answer(true);
    expect(t.door.yes).not.toHaveBeenCalled();
    const u = asked();
    u.tap(YES);
    u.show({ ...CARD, card: B });
    await u.answer(false);
    expect(u.texts()).not.toContain(NO_MICROPHONE);
  });

  it("F-T-041-2562: the sentence is in the part that scrolls, not with the answers", async () => {
    const t = asked();
    t.tap(YES);
    await t.answer(false);
    const scroll = t.tree().find(({ props }) => "contentContainerStyle" in props)!;
    expect(elements(scroll.props.children).map(({ props }) => props.children)).toContain(NO_MICROPHONE);
    expect(t.texts().filter((text) => text === NO_MICROPHONE)).toHaveLength(1);
  });

  it("F-T-041-2563: a repeated refusal tells the listeners, so that it is said again", async () => {
    const answers: ((allowed: boolean) => void)[] = [];
    const clock = new FakeClock();
    const door = {
      snapshot: () => CARD, subscribe: () => () => undefined, yes: jest.fn(),
      microphone: () => new Promise<boolean>((done) => answers.push(done)),
    } as unknown as AnswerDoor;
    const model = createPracticeCard(door, clock.setTimer);
    model.start();
    const heard = jest.fn();
    model.subscribe(heard);
    for (const times of [1, 2]) {
      clock.advance(1_000);
      model.yes(A.id);
      answers.at(-1)!(false);
      await settle();
      expect(heard).toHaveBeenCalledTimes(times);
    }
  });

  it("F-T-041-2563: the sentence is said again when an earlier refused card comes back", async () => {
    const t = asked();
    const refuseOn = async (of: typeof A) => {
      t.show({ ...CARD, card: of });
      t.clock.advance(1_000);
      t.tap(YES);
      await t.answer(false);
      t.mount.render();
    };
    for (const of of [A, B, A]) await refuseOn(of);
    expect(t.spoken.filter((text) => text.includes(NO_MICROPHONE))).toHaveLength(3);
  });

  it("a question that fails is a no", async () => {
    const t = world(CARD, () => Promise.reject(new Error("x")));
    t.clock.advance(1_000);
    t.tap(YES);
    await settle();
    expect(t.texts()).toContain(NO_MICROPHONE);
    expect(t.door.yes).not.toHaveBeenCalled();
  });
});
