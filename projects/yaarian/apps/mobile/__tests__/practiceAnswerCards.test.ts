// T-041 S7 P5a1: the cards of the person who is asked. Nothing is shown yet.
import { TalkRequest } from "@yaarian/shared";

import { ANSWER_IDLE, card, next, type AnswerInput, type AnswerState } from "../src/practice/answerMachine";
import { FRIEND, ME } from "../test-support/fixtures";

const OTHER = `acct_${"C".repeat(22)}`;
const idOf = (letter: string) => `treq_${letter.repeat(22)}`;
const A = idOf("A");
const B = idOf("B");
const C = idOf("C");

/** `minute` orders the requests: a smaller one is older. */
function request(id: string, minute: number, over: Partial<TalkRequest> = {}): TalkRequest {
  return TalkRequest.parse({
    id, kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short", status: "pending",
    createdAt: `2026-12-16T12:0${minute}:00.000Z`, expiresAt: `2026-12-16T12:0${minute + 1}:00.000Z`, ...over,
  });
}

const event = (of: TalkRequest, now: number): AnswerInput => ({ type: "event", request: of, now });
const list = (startedAt: number, ...requests: TalkRequest[]): AnswerInput =>
  ({ type: "list", requests, startedAt, now: startedAt + 1 });
const slot = (value: "free" | "ringing" | "talking"): AnswerInput => ({ type: "callSlot", slot: value, now: 50 });
const notNow = (requestId: string): AnswerInput => ({ type: "notNow", requestId, now: 50 });

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

/** Every state is frozen: a change in place throws. */
const after = (...inputs: AnswerInput[]): AnswerState =>
  inputs.reduce((state, input) => next(freeze(state), input).state, ANSWER_IDLE(ME));
const shown = (state: AnswerState) => card(state)?.request.id ?? null;

describe("rule 1: which requests are known", () => {
  it("takes an open request to me from an event or a list, and no other", () => {
    expect(shown(after(event(request(A, 1), 10)))).toBe(A);
    expect(shown(after(list(10, request(A, 1))))).toBe(A);
    expect(shown(after(event(request(A, 1, { requester: ME, recipient: FRIEND }), 10)))).toBeNull();
    expect(shown(after(event(request(A, 1, { status: "closed" }), 10)))).toBeNull();
  });

  it("reads the list at start, when online again and in the foreground", () => {
    for (const type of ["start", "online", "foreground"] as const) {
      expect(next(ANSWER_IDLE(ME), { type, now: 1 }).effects).toEqual([{ type: "readList" }]);
    }
  });

  it("does not let a list asked for before an event remove its request; a later one does", () => {
    const heard = event(request(A, 1), 10);
    expect(shown(after(heard, list(9)))).toBe(A);
    expect(shown(after(heard, list(11)))).toBeNull();
    expect(shown(after(heard, list(11, request(A, 1)), list(11)))).toBe(A);
  });

  it("keeps a final word, whatever says pending later", () => {
    const closed = event(request(A, 1, { status: "cancelled" }), 11);
    expect(shown(after(event(request(A, 1), 10), closed))).toBeNull();
    expect(shown(after(closed, event(request(A, 1), 12), list(13, request(A, 1))))).toBeNull();
  });

  it("puts the oldest in front, never replaces it, and counts the others", () => {
    const first = event(request(B, 2), 10);
    const older = event(request(A, 1), 11);
    expect(card(after(first, older, event(request(C, 3), 12)))).toMatchObject({ request: { id: B }, more: 2 });
    const gone = event(request(B, 2, { status: "closed" }), 13);
    expect(card(after(first, event(request(C, 3), 11), older, gone))).toMatchObject({ request: { id: A }, more: 1 });
    expect(shown(after(list(10, request(C, 3), request(A, 1))))).toBe(A);
  });
});

describe("rule 5: not now", () => {
  const two = [event(request(A, 1), 10), event(request(B, 2), 11)];

  it("removes the card at once, sends the decline and never shows it again", () => {
    const step = next(after(...two), notNow(A));
    // The next card's own clock is beside the decline.
    expect(step.effects.filter((effect) => effect.type !== "setTimer")).toEqual([{ type: "decline", requestId: A }]);
    expect(shown(step.state)).toBe(B);
    const again = next(next(step.state, event(request(A, 1), 60)).state, list(61, request(A, 1), request(B, 2)));
    expect(card(again.state)).toMatchObject({ request: { id: B }, more: 0 });
  });

  it("does nothing for a tap drawn for another card", () => {
    const state = after(...two);
    expect(next(state, notNow(B))).toEqual({ state, effects: [] });
  });
});

describe("rule 6: a block", () => {
  const block: AnswerInput = { type: "blocked", accountId: FRIEND, now: 20 };

  it("removes every card of that person at once and leaves the others", () => {
    const state = after(event(request(A, 1), 10), event(request(B, 2), 11), event(request(C, 3, { requester: OTHER }), 12));
    const blocked = next(state, block).state;
    expect(card(blocked)).toMatchObject({ request: { id: C }, more: 0 });
    expect(card(next(blocked, event(request(A, 1), 30)).state)).toMatchObject({ request: { id: C }, more: 0 });
  });

  it("remembers the block for the run: nothing of theirs becomes a card, however late", () => {
    expect(shown(after(block, list(19, request(A, 1))))).toBeNull();
    expect(shown(after(block, list(19, request(C, 3, { requester: OTHER }))))).toBe(C);
    expect(shown(after(block, list(21, request(A, 1))))).toBeNull();
    expect(shown(after(block, event(request(A, 1), 30)))).toBeNull();
  });
});

describe("the call slot", () => {
  it.each(["ringing", "talking"] as const)("draws no card and takes no tap while %s", (busy) => {
    const state = after(slot(busy), event(request(A, 1), 10));
    expect(card(state)).toBeNull();
    expect(next(state, notNow(A))).toEqual({ state, effects: [] });
    const back = next(state, slot("free"));
    expect([shown(back.state), back.effects]).toEqual([null, [{ type: "readCard", requestId: A }]]);
    expect(shown(next(back.state, { type: "cardRead", request: request(A, 1), now: 51 }).state)).toBe(A);
  });
});
