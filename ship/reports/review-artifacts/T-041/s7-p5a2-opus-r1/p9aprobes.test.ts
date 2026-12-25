// Review of T-041 S7 P9a: single cases on the real view model and component.
// A name that begins with OPEN is a case that the code at a4797c88 does not hold.
import * as React from "react";
import Pressability from "react-native/Libraries/Pressability/Pressability";
import { StyleSheet } from "react-native";

import type { AnswerSnapshot } from "../src/practice/AnswerRuntime";
import type { AnswerDoor } from "../src/practice/meeting";
import { PracticeCard } from "../src/ui/PracticeCard";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import * as texts from "../src/viewmodel/practiceTexts";
import { req } from "../test-support/askHarness";
import { FakeClock } from "../test-support/callFakes";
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

function door(first: AnswerSnapshot) {
  let snapshot = first;
  let listener: () => void = () => undefined;
  const made: AnswerDoor = {
    yes: jest.fn(), notNow: jest.fn(), cancel: jest.fn(), dismiss: jest.fn(), snapshot: () => snapshot,
    subscribe: (next) => ((listener = next as () => void), () => undefined),
  };
  return { made, show: (next: AnswerSnapshot) => { snapshot = next; listener(); } };
}

/** The column that the card is: each child with its height for one line of 14-point type (17 high), as Yoga lays it out. */
interface Box { label: string; top: number; bottom: number; press: () => void }
const LINE = 17;
type Node = { type: unknown; props: Record<string, never> & { children?: unknown; style?: unknown; contentContainerStyle?: unknown; label?: string; onPress?: () => void } };
const kids = (node: unknown): Node[] =>
  (Array.isArray(node) ? node : [node]).flatMap((one) => (React.isValidElement(one)
    ? ((one as unknown as Node).type === React.Fragment ? kids((one as unknown as Node).props.children) : [one as unknown as Node]) : []));
function buttonsOf(tree: unknown): Box[] {
  const [scroll, answers] = kids((tree as Node).props.children) as [Node, Node];
  const heightOf = (node: Node): number => (node.props.label !== undefined ? 48 : LINE); // Text is a function too under jest-expo
  const body = StyleSheet.flatten(scroll.props.contentContainerStyle as never) as { padding: number; gap: number };
  const lines = kids(scroll.props.children);
  let y = 2 * body.padding + lines.reduce((sum, line) => sum + heightOf(line), 0) + body.gap * (lines.length - 1);
  const { gap } = StyleSheet.flatten(answers.props.style as never) as { gap: number };
  return kids(answers.props.children).map((button) => {
    const box = { label: button.props.label!, top: y, bottom: y + 48, press: button.props.onPress! };
    y += 48 + gap;
    return box;
  });
}

it("OPEN: a finger on its way to Not now, and a second request comes: the tap is no yes", () => {
  const clock = new FakeClock();
  const d = door(CARD);
  const mount = mountShimmed(PracticeCard, { door: d.made, onReport: jest.fn(), setTimer: clock.setTimer });
  mount.render();
  clock.advance(5_000);
  const aim = buttonsOf(mount.render()).find(({ label }) => label === texts.NOT_NOW_BUTTON)!;
  const finger = aim.top + 12; // the upper quarter of Not now
  d.show({ ...CARD, more: 1 });
  const after = buttonsOf(mount.render());
  const hit = after.find(({ top, bottom }) => finger >= top && finger < bottom);
  process.stdout.write(`${JSON.stringify({ aim: [aim.top, aim.bottom], finger, after: after.map(({ label, top, bottom }) => [label, top, bottom]) })}\n`);
  hit?.press();
  expect((d.made.yes as jest.Mock).mock.calls).toEqual([]);
});

/** What P7a's helper does with an effect on its text: a text equal to the one before is not said. */
function heard(show: (say: (snapshot: AnswerSnapshot) => void) => void, first: AnswerSnapshot): string[] {
  const d = door(first);
  const model = createPracticeCard(d.made, new FakeClock().setTimer);
  const said: string[] = [];
  let last = -1;
  // P9c's words for the helper: says the text each time the number changes and the text is not null.
  const look = () => {
    const { spoken, spokenNumber } = model.get();
    if (spokenNumber !== last && spoken !== null) said.push(spoken);
    last = spokenNumber;
  };
  look();
  model.start();
  show((next) => { d.show(next); look(); });
  return said;
}

const connecting = (id: string): AnswerSnapshot => ({ ...IDLE, answering: id, name: "chai_lover", connecting: true });

it("OPEN: the same person asks a second time: Connecting is said again", () => {
  const said = heard((show) => {
    show(connecting(A.id));
    show(IDLE);
    show({ ...CARD, card: B as never });
    show(connecting(B.id));
  }, CARD);
  expect(said.filter((text) => text.startsWith("Connecting"))).toHaveLength(2);
});

it("OPEN: the card comes back because I am in another call: the reason is said", () => {
  const said = heard((show) => {
    show(connecting(A.id));
    show({ ...CARD, inCall: true });
  }, CARD);
  expect(said.join(" ")).toContain(texts.IN_A_CALL_TEXT);
});

it("OPEN: after Not now the next card of another person without a name comes at once: it is said", () => {
  const said = heard((show) => show({ ...CARD, name: "Someone", card: B as never }), { ...CARD, name: "Someone" });
  expect(said).toHaveLength(2);
});

it("React Native's press: a finger down on one card and up on the next calls the next card's answer", () => {
  jest.useFakeTimers();
  const pressed: string[] = [];
  const press = new Pressability({ onPress: () => pressed.push("A") });
  const handlers = press.getEventHandlers();
  const event = { nativeEvent: { pageX: 1, pageY: 1, touches: [], changedTouches: [], timestamp: 1 }, persist: () => undefined, currentTarget: { measure: () => undefined }, target: 1, stopPropagation: () => undefined } as never;
  handlers.onStartShouldSetResponder();
  handlers.onResponderGrant(event);
  jest.advanceTimersByTime(1_200);
  press.configure({ onPress: () => pressed.push("B") });
  handlers.onResponderRelease(event);
  jest.runAllTimers();
  jest.useRealTimers();
  process.stdout.write(`pressed: ${JSON.stringify(pressed)}\n`);
  expect(pressed).toHaveLength(1);
});

it("the plan's texts, word for word", () => {
  const n = "chai_lover";
  expect([
    texts.PART_TITLE, texts.PART_HINT, texts.ASK_BUTTON, texts.MICROPHONE_TEXT, texts.SENDING_TEXT, texts.waitingText(n),
    texts.NO_CONNECTION_TEXT, texts.NOT_SENT_TEXT, texts.noCallText(n), texts.notAvailableText(n), texts.DAY_LIMIT_TEXT,
    texts.personLimitText(n), texts.PRACTICE_OFF_TEXT, texts.EMAIL_NOT_CONFIRMED_TEXT, texts.cardTitle(n), texts.YES_BUTTON,
    texts.NOT_NOW_BUTTON, texts.REPORT_OR_BLOCK, texts.moreText(1), texts.saidText("no_longer_open"), texts.saidText("no_call"),
    texts.saidText("setup_failed"), texts.IN_A_CALL_TEXT, texts.connectingToText(n), texts.OPEN_REQUEST_TEXT, texts.CANCEL_IT,
    texts.CONFLICT_TEXT, texts.lengthText(30), texts.TWO_MINUTES_TEXT, texts.TIME_OVER_TEXT, texts.CALL_ENDED_TEXT, texts.CONNECTING_TEXT,
    texts.CANCEL, texts.CLOSE, texts.TRY_AGAIN, texts.END_CALL,
  ]).toEqual([
    "Practice call", "They get this sentence and your handle.", "Ask for a practice call",
    "To talk, Yaarian needs your microphone. You can allow it in your phone's settings.", "Sending your request…",
    "Waiting for chai_lover. They may not see this right now. You can cancel at any time.", "No connection. Trying again.",
    "We couldn't send your request just now. Please try again.", "No practice call this time. chai_lover may be busy.",
    "A practice call with chai_lover isn't possible right now.", "You have asked often in the last 24 hours. Please try again later.",
    "You have already asked chai_lover in the last 24 hours. Please try again later.", "Practice calls are not available to you right now.",
    "Confirm your email to ask for practice calls and to be asked.", "chai_lover asks for a practice call", "Yes, start the call",
    "Not now", "Report or block", "1 more request", "This request is no longer open.", "No practice call this time.",
    "The call could not be set up.", "You can't accept while you are in another call.", "Connecting to chai_lover…",
    "You already have an open request.", "Cancel it", "This isn't possible right now. You may be in a call on another device.",
    "This call ends by itself after 30 minutes.", "About two minutes left.", "The time for this call is over.", "The call ended.",
    "Connecting…", "Cancel", "Close", "Try again", "End call",
  ]);
});

// A language with a "$" would be read as a pattern by `replace`; the contract lets only two or three small letters through.
it("strange signs in a name stay as they are, and a language like a built-in word is no name", () => {
  expect([texts.waitingText("$& {language}"), texts.languageName("__proto__")]).toEqual([
    "Waiting for $& {language}. They may not see this right now. You can cancel at any time.", "__proto__",
  ]);
});
