// T-041 S7 P13c: promises the code keeps and no test held (F-T-041-2654, 2660, 2631, 2708).
import * as React from "react";
import { AccessibilityInfo } from "react-native";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { ANSWER_IDLE, card, next, type AnswerEffect, type AnswerInput, type AnswerState } from "../src/practice/answerMachine";
import { createOwnState } from "../src/practice/ownState";
import { createPracticeApi, PRACTICE_ANSWER_LIMIT_MS, type OwnReply } from "../src/practice/practiceApi";
import { PracticeRequestsSwitch } from "../src/ui/PracticePart";
import { PracticeWait } from "../src/ui/PracticeWait";
import { colours } from "../src/ui/theme";
import { req } from "../test-support/askHarness";
import { settle } from "../test-support/callFakes";
import { FRIEND, ME, TOKEN } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

interface Props {
  children?: unknown;
  style?: { minHeight?: number; backgroundColor?: string };
  accessibilityElementsHidden?: boolean;
  importantForAccessibility?: string;
  onValueChange?: (on: boolean) => void;
}
interface Element { type: unknown; props: Props }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}

const A = req({ requester: FRIEND, recipient: ME });
const other = (letter: string, second: number) => ({
  ...A, id: `treq_${letter.repeat(22)}`, requester: `acct_${letter.repeat(22)}`, createdAt: `2026-12-16T12:00:0${second}.000Z`,
  expiresAt: `2026-12-16T12:01:0${second}.000Z`,
}) as typeof A;
const B = other("C", 1);
const C = other("V", 2);

function drive(inputs: readonly AnswerInput[]): { state: AnswerState; last: readonly AnswerEffect[] } {
  return inputs.reduce<{ state: AnswerState; last: readonly AnswerEffect[] }>((all, input) => {
    const step = next(all.state, input);
    return { state: step.state, last: step.effects };
  }, { state: ANSWER_IDLE(ME), last: [] });
}
const shown = (state: AnswerState) => card(state)?.request.id ?? null;
const heard = (request: typeof A, now: number): AnswerInput => ({ type: "event", request, now });

describe("F-T-041-2654: a card that comes back waits behind the one that is up", () => {
  it("does not take its place", () => {
    const end = drive([
      heard(A, 0), { type: "notNow", requestId: A.id, now: 10 }, heard(B, 20), { type: "askedAgain", request: A, now: 30 },
    ]);
    expect([shown(end.state), card(end.state)?.more]).toEqual([B.id, 1]);
  });
});

describe("F-T-041-2708: after a taken yes that led to no call", () => {
  const view = { call: { id: `call_${"C".repeat(22)}`, state: "accepted" }, acceptedByThisSession: true } as never;
  const yes: AnswerInput[] = [
    { type: "yes", requestId: A.id, now: 1_500 }, { type: "accepted", requestId: A.id, view, now: 2_000 },
    { type: "joinOver", requestId: A.id, silent: true, now: 12_000 },
  ];

  it("with three, the third is read too before it is drawn", () => {
    const end = drive([heard(A, 0), heard(B, 10), heard(C, 20), ...yes,
      { type: "cardRead", request: { ...B, status: "closed" }, now: 12_100 }]);
    expect([shown(end.state), end.last]).toEqual([null, [{ type: "readCard", requestId: C.id }]]);
  });

  it("a read that left before the word about the yes is not enough", () => {
    const end = drive([heard(B, 10), { type: "timer", timer: "card", requestId: B.id, now: 1_000 },
      heard({ ...A, status: "accepted" }, 1_200), { type: "cardRead", request: B, now: 1_300 }]);
    expect([shown(end.state), end.last]).toEqual([null, [{ type: "readCard", requestId: B.id }]]);
  });
});

const on: OwnReply = { state: "ready", requestsOn: true };

function store() {
  const reads: ReturnType<typeof deferred<OwnReply>>[] = [];
  const saves: ReturnType<typeof deferred<OwnReply>>[] = [];
  const own = createOwnState(
    () => (reads.push(deferred<OwnReply>()), reads.at(-1)!.promise),
    () => (saves.push(deferred<OwnReply>()), saves.at(-1)!.promise),
  );
  const known = async () => {
    own.read();
    reads.at(-1)!.resolve(on);
    await settle();
  };
  return { own, reads, saves, known };
}

describe("F-T-041-2660: the switch", () => {
  it("tells its listeners when a change starts and when it is over", async () => {
    const t = store();
    await t.known();
    const seen: unknown[] = [];
    t.own.subscribe(() => seen.push([t.own.requestsOn(), t.own.saving()]));
    void t.own.setRequests(false);
    expect(seen).toEqual([[false, true]]);
    t.saves[0]!.reject(new ApiError("rate_limited", 429));
    await settle();
    expect(seen).toEqual([[false, true], [true, false]]);
  });

  it("reads after a success reply that cannot be used", async () => {
    const t = store();
    await t.known();
    void t.own.setRequests(false);
    t.saves[0]!.reject(new ApiError("invalid_response", 200));
    await settle();
    expect(t.reads).toHaveLength(2);
  });

  it("gives up on a change that gets no answer after the limit", async () => {
    jest.useFakeTimers();
    const fetchImpl = (() => new Promise(() => undefined)) as unknown as typeof fetch;
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
    let failure: unknown = null;
    void createPracticeApi(client).setRequests(false).catch((error: unknown) => (failure = error));
    await jest.advanceTimersByTimeAsync(PRACTICE_ANSWER_LIMIT_MS);
    jest.useRealTimers();
    expect(failure).toMatchObject({ status: 0 });
  });

  it("has a row at least 48 high", async () => {
    const t = store();
    await t.known();
    const tree = elements(mountShimmed(PracticeRequestsSwitch, { own: t.own }).render());
    const row = tree.find(({ props }) => elements(props.children).some((one) => one.props.onValueChange !== undefined)
      && props.style?.minHeight !== undefined);
    expect(row!.props.style!.minHeight).toBeGreaterThanOrEqual(48);
  });
});

describe("F-T-041-2631: the waiting screen", () => {
  const model = { text: "Sending your request…", actions: [] };
  const drawn = (covered: boolean) =>
    elements(mountShimmed(PracticeWait, { model, onAction: () => undefined, covered }).render())[0]!.props;
  let announce: jest.SpyInstance;

  beforeEach(() => {
    announce = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  });
  afterEach(() => announce.mockRestore());

  it.each([[true, true, "no-hide-descendants"], [false, false, "auto"]] as const)(
    "covered %s: in reach of a screen reader on iOS and Android only when nothing lies over it", (covered, hidden, android) => {
      expect(drawn(covered)).toMatchObject({ accessibilityElementsHidden: hidden, importantForAccessibility: android });
    });

  it("hides what lies under it", () => {
    expect(drawn(false).style!.backgroundColor).toBe(colours.light.page);
  });

  it("queues its words, so that a card's words do not cut off those before them", () => {
    drawn(false);
    expect(announce.mock.calls).toEqual([[model.text, { queue: true }]]);
  });
});
