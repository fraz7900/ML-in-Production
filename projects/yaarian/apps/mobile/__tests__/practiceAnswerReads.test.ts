// T-041 S7 P5a2: the reads that find a dead card, and the three tries of "Not now". Nothing is shown yet.
import { TalkRequest } from "@yaarian/shared";

import { ANSWER_IDLE, card, next, type AnswerInput, type AnswerState, type Step } from "../src/practice/answerMachine";
import type { PracticeFailure } from "../src/practice/practiceApi";
import { FRIEND, ME } from "../test-support/fixtures";

const A = `treq_${"A".repeat(22)}`;
const B = `treq_${"B".repeat(22)}`;

function request(id: string, minute: number, over: Partial<TalkRequest> = {}): TalkRequest {
  return TalkRequest.parse({
    id, kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short", status: "pending",
    createdAt: `2026-12-16T12:0${minute}:00.000Z`, expiresAt: `2026-12-16T12:0${minute + 1}:00.000Z`, ...over,
  });
}

const run = (from: Step, ...inputs: AnswerInput[]): Step =>
  inputs.reduce((step, input) => next(step.state, input), from);
const start = (...inputs: AnswerInput[]): Step => run({ state: ANSWER_IDLE(ME), effects: [] }, ...inputs);
const shown = (state: AnswerState) => card(state)?.request.id ?? null;

const event = (now: number, of = request(A, 1)): AnswerInput => ({ type: "event", request: of, now });
const read = (now: number, of = request(A, 1)): AnswerInput => ({ type: "cardRead", request: of, now });
const tick = (now: number, requestId = A): AnswerInput => ({ type: "timer", timer: "card", requestId, now });
const slot = (value: "free" | "ringing" | "talking", now: number): AnswerInput => ({ type: "callSlot", slot: value, now });
const failed = (now: number, kind: "no_answer" | "not_found" = "no_answer", requestId = A): AnswerInput =>
  ({ type: "cardFailed", requestId, failure: { kind }, now });
const list = (startedAt: number, ...requests: TalkRequest[]): AnswerInput =>
  ({ type: "list", requests, startedAt, now: startedAt + 1 });
const timer = (delayMs: number, requestId = A) => ({ type: "setTimer", timer: "card", requestId, delayMs });
const readCard = (requestId = A) => ({ type: "readCard", requestId });

/** The card came at 0 and is 60 s long. */
const OVER = 62_000;
const answered = (step: Step, times: number): Step =>
  Array.from({ length: times }, (_, i) => OVER + i * 10_000).reduce((at, now) => run(at, tick(now), read(now + 1)), step);

describe("rule 2: a card nobody answers for does not stand for ever", () => {
  it("reads 2 s after the length is over, one read at a time, for the front card only", () => {
    const first = start(event(0));
    expect(first.effects).toEqual([timer(OVER)]);
    const due = run(first, tick(OVER));
    expect(due.effects).toEqual([readCard()]);
    expect(run(due, tick(OVER + 5)).effects).toEqual([]);
    expect(run(first, event(1, request(B, 2)), tick(OVER, B)).effects).toEqual([]);
  });

  it("counts the length from the first time it was seen, never anew", () => {
    const again = run(start(event(0)), event(30_000), list(40_000, request(A, 1)), tick(OVER), read(OVER + 1));
    expect(again.effects).toEqual([timer(10_000)]);
  });

  it("waits no longer than the length and 2 s when the clock was set back", () => {
    expect(run(start(event(3_600_000)), tick(10), read(11)).effects).toEqual([timer(OVER)]);
  });

  it("reads every 10 s after that, and the sixth open answer takes the card away", () => {
    const five = answered(start(event(0)), 5);
    expect([shown(five.state), five.effects]).toEqual([A, [timer(10_000)]]);
    const six = answered(start(event(0)), 6);
    expect([shown(six.state), six.effects]).toEqual([null, []]);
  });

  it("counts no read from before the length was over, and counts an unanswered one", () => {
    const early = run(start(event(0)), tick(10), read(11));
    expect(shown(answered(early, 5).state)).toBe(A);
    const silent = [0, 1, 2, 3, 4, 5].reduce((at, i) => run(at, tick(OVER + i * 10_000), failed(OVER + i * 10_000 + 1)), start(event(0)));
    expect(shown(silent.state)).toBeNull();
  });

  it("shows a card that a later list brings back, reads it 2 s later and six times again", () => {
    const back = run(answered(start(event(0)), 6), list(200_000, request(A, 1)));
    expect([shown(back.state), back.effects]).toEqual([A, [timer(2_000)]]);
    const five = answered(back, 5);
    expect(shown(five.state)).toBe(A);
    expect(shown(run(five, tick(300_000), read(300_001)).state)).toBeNull();
  });

  it("takes the card when the read says it has ended or is not there", () => {
    expect(shown(run(start(event(0)), tick(OVER), read(OVER + 1, request(A, 1, { status: "closed" }))).state)).toBeNull();
    const lost = run(start(event(0)), tick(OVER), failed(OVER + 1, "not_found"), event(OVER + 2));
    expect(shown(lost.state)).toBeNull();
  });
});

describe("read before it is shown", () => {
  /** B waits behind A until A goes, long after B's own length. */
  const behind = () => start(event(0), event(1, request(B, 2)), event(90_000, request(A, 1, { status: "closed" })));

  it("never draws a hidden card whose length is over before the server has said it is open", () => {
    const step = behind();
    expect([shown(step.state), step.effects]).toEqual([null, [readCard(B)]]);
    expect(next(step.state, { type: "notNow", requestId: B, now: 90_001 }).effects).toEqual([]);
    const open = run(step, read(90_100, request(B, 2)));
    expect([shown(open.state), open.effects]).toEqual([B, [timer(10_000, B)]]);
    expect(shown(run(step, read(90_100, request(B, 2, { status: "closed" }))).state)).toBeNull();
  });

  it("keeps it hidden while the read gets no answer", () => {
    const step = run(behind(), failed(90_100, "no_answer", B));
    expect([shown(step.state), step.effects]).toEqual([null, [timer(10_000, B)]]);
    expect(run(step, tick(100_100, B)).effects).toEqual([readCard(B)]);
  });

  const back = () => start(event(0), slot("ringing", 5), slot("talking", 6), slot("free", 20));

  it("reads the front card again after a call, and draws it only on a new word", () => {
    expect([shown(back().state), back().effects]).toEqual([null, [readCard()]]);
    expect(run(back(), list(19, request(A, 1))).effects).toEqual([]);
    for (const [word, delay] of [[read(21), 61_979], [list(21, request(A, 1)), 61_978], [event(21), 61_979]] as const) {
      const heard = run(back(), word);
      expect([shown(heard.state), heard.effects]).toEqual([A, [timer(delay)]]);
    }
  });

  it("asks once more at once when the answer is to a read from before the call", () => {
    const out = run(start(event(0)), tick(OVER), slot("talking", OVER + 1), slot("free", OVER + 2));
    expect(out.effects).toEqual([]);
    const old = run(out, read(OVER + 3));
    expect([shown(old.state), old.effects]).toEqual([null, [readCard()]]);
    expect(shown(run(old, read(OVER + 4)).state)).toBe(A);
  });

  it("reads nothing while the phone rings or talks, or a yes is being answered", () => {
    const busy = start(event(0), slot("talking", 5));
    expect(run(busy, tick(OVER)).effects).toEqual([]);
    expect(start(slot("talking", 0), event(1)).effects).toEqual([]);
    expect(run(start(event(0), { type: "yes", requestId: A, now: 5 }), tick(OVER)).effects).toEqual([]);
  });

  it("does not bring back with an older answer what a newer list no longer has", () => {
    const step = run(start(event(0)), tick(OVER), list(OVER + 5), read(OVER + 10));
    expect([shown(step.state), step.effects]).toEqual([null, []]);
  });

  it("ignores an answer to a read it did not send", () => {
    const step = start(event(0));
    expect(run(step, read(5, request(A, 1, { status: "closed" }))).state).toEqual(step.state);
  });
});

describe("not now: three tries", () => {
  const tapped = () => start(event(0), { type: "notNow", requestId: A, now: 10 });
  const lost = (now: number, kind: PracticeFailure["kind"] = "no_answer"): AnswerInput =>
    ({ type: "failed", of: "decline", requestId: A, failure: { kind } as PracticeFailure, now });
  const again = (now: number): AnswerInput => ({ type: "timer", timer: "leave", requestId: A, now });
  const decline = { type: "decline", requestId: A };
  const wait = (delayMs: number) => ({ type: "setTimer", timer: "leave", requestId: A, delayMs });

  it("tries after 1 and 2 s and then gives up", () => {
    const one = run(tapped(), lost(11));
    expect(one.effects).toEqual([wait(1_000)]);
    const two = run(one, again(1_011));
    expect(two.effects).toEqual([decline]);
    expect(run(two, again(1_012)).effects).toEqual([]);
    const three = run(two, lost(1_100, "server"));
    expect(three.effects).toEqual([wait(2_000)]);
    const end = run(three, again(3_100), lost(3_200, "rate_limited"));
    expect(end.effects).toEqual([]);
    expect(run(end, again(9_000)).effects).toEqual([]);
  });

  it("tries at once when online again, beside the list", () => {
    expect(run(tapped(), lost(11), { type: "online", now: 12 }).effects).toEqual([{ type: "readList" }, decline]);
  });

  it.each(["answered", "not_found", "unreadable", "failed"] as const)("is over after %s", (kind) => {
    const word: AnswerInput = kind === "answered" ? { type: "declined", requestId: A, now: 11 } : lost(11, kind);
    expect(run(tapped(), word, { type: "online", now: 12 }).effects).toEqual([{ type: "readList" }]);
  });

  it("reads the request after 409: my own other phone may have accepted it", () => {
    expect(run(tapped(), lost(11, "conflict")).effects).toEqual([{ type: "readAfter", requestId: A }]);
  });
});

describe("F-T-041-2502: what else is held", () => {
  const other = () => event(1, request(B, 2));

  it("after a call every card is read before it is drawn, also the one behind", () => {
    const step = run(start(event(0), other(), slot("talking", 5), slot("free", 20)), read(21, request(A, 1, { status: "closed" })));
    expect([shown(step.state), step.effects]).toEqual([null, [readCard(B)]]);
  });

  it("a card that the read after a 409 finds open is shown past its length, and read again 2 s later", () => {
    const out = start(event(0), { type: "yes", requestId: A, now: 5 });
    const lost = run(out, { type: "failed", of: "accept", requestId: A, failure: { kind: "conflict" }, now: 70_000 });
    const open = run(lost, { type: "read", request: request(A, 1), now: 70_001 });
    expect([shown(open.state), card(open.state)!.inCall]).toEqual([A, true]);
    expect(open.effects).toContainEqual(timer(2_000));
  });

  it("a failed read of a hidden card that still has time is repeated after 10 s", () => {
    const step = run(start(event(0), slot("talking", 5), slot("free", 20)), failed(21));
    expect([shown(step.state), step.effects]).toEqual([null, [timer(10_000)]]);
  });

  it("counts the six reads anew after a call", () => {
    const back = run(answered(start(event(0)), 5), slot("talking", 120_000), slot("free", 120_001), read(120_002));
    // The read after the call is the first of the six.
    expect([shown(back.state), shown(answered2(back, 4).state), shown(answered2(back, 5).state)]).toEqual([A, A, null]);
  });
});

describe("F-T-041-2503: the count after the app was away", () => {
  it("starts anew, as after a call", () => {
    const back = run(answered(start(event(0)), 5), { type: "foreground", now: 120_000 }, read(120_001));
    expect(shown(back.state)).toBe(A);
  });

  it("F-T-041-2576: the list is read too when the card up has passed its length", () => {
    const back = run(start(event(0)), { type: "foreground", now: 120_000 });
    expect(back.effects).toContainEqual({ type: "readList" });
  });
});

/** Further reads that find the card open, after the call. */
function answered2(step: Step, times: number): Step {
  return Array.from({ length: times }, (_, i) => 200_000 + i * 10_000).reduce((at, now) => run(at, tick(now), read(now + 1)), step);
}
