// T-041 S7 P5d: faults of review round 1 that left every test green (F-T-041-2203, 2214, 2223).
import { TalkRequest } from "@yaarian/shared";

import type { PracticeCallView } from "../src/calls/callApi";
import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "../src/practice/answerMachine";
import type { PracticeFailure } from "../src/practice/practiceApi";
import { CALL_ID, FRIEND, ME } from "../test-support/fixtures";

const A = `treq_${"A".repeat(22)}`;
const B = `treq_${"B".repeat(22)}`;
const OTHER = `acct_${"C".repeat(22)}`;

function request(id: string, over: Partial<TalkRequest> = {}): TalkRequest {
  return TalkRequest.parse({
    id, kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short", status: "pending",
    createdAt: "2026-12-16T12:01:00.000Z", expiresAt: "2026-12-16T12:02:00.000Z", ...over,
  });
}

const run = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
const idle = (): Step => ({ state: ANSWER_IDLE(ME), effects: [] });
const event = (of: TalkRequest, now = 0): AnswerInput => ({ type: "event", request: of, now });
const list = (startedAt: number, ...requests: TalkRequest[]): AnswerInput => ({ type: "list", requests, startedAt, now: startedAt });
const yes = (requestId = A): AnswerInput => ({ type: "yes", requestId, now: 1 });
const tapped = () => run(idle(), event(request(A)), yes());

const view = (mine: boolean) => ({ call: { id: CALL_ID, state: "accepted" }, acceptedByThisSession: mine }) as PracticeCallView;
const accepted = (mine = true, requestId = A): AnswerInput => ({ type: "accepted", requestId, view: view(mine), now: 2 });
const failed = (of: "accept" | "decline" | "read" | "readAfter" | "end", kind: PracticeFailure["kind"], requestId = A): AnswerInput =>
  ({ type: "failed", of, requestId, failure: { kind } as PracticeFailure, now: 3 });
const tick = (timer: "limit" | "retry" | "slot"): AnswerInput => ({ type: "timer", timer, requestId: A, now: 4 });
const cancel: AnswerInput = { type: "cancel", requestId: A, now: 5 };
const close: AnswerInput = { type: "close", requestId: A, now: 6 };
const slot = (value: "ringing" | "talking"): AnswerInput => ({ type: "callSlot", slot: value, now: 1 });
const block = (accountId: string): AnswerInput => ({ type: "blocked", accountId, now: 5 });

const told = (step: Step) => step.state.yes.answering?.text ?? null;
const at = (step: Step) => step.state.yes.answering?.step ?? null;
const cleaning = (step: Step) => Object.values(step.state.yes.leaving).map((leaving) => leaving.step);

describe("F-T-041-2203: the cards", () => {
  it("remembers a first block after a second one", () => {
    const step = run(idle(), block(FRIEND), block(OTHER), event(request(A)));
    expect(card(step.state)).toBeNull();
  });

  it("keeps the time of an event when an older list also has the request", () => {
    const step = run(idle(), event(request(A), 10), list(5, request(A)), list(8));
    expect(card(step.state)?.request.id).toBe(A);
  });
});

describe("F-T-041-2214: the yes", () => {
  it("joins nothing while a friend rings", () => {
    expect(run(tapped(), slot("ringing"), accepted()).effects.map((effect) => effect.type)).toEqual(["setTimer"]);
  });

  it("lets the 10 s of the yes touch neither a call that is taken nor a text", () => {
    const waiting = run(tapped(), slot("talking"), accepted());
    expect([at(run(waiting, tick("limit"))), run(waiting, tick("limit")).effects]).toEqual(["joining", []]);
    expect(told(run(tapped(), failed("accept", "not_found"), tick("limit")))).toBe("no_longer_open");
  });

  it.each(["accepted", "cancelled"] as const)("takes a read that says %s as no longer open", (status) => {
    const over = request(A, status === "accepted" ? { status, callId: CALL_ID } : { status });
    const step = run(tapped(), failed("accept", "conflict"), { type: "read", request: over, now: 4 });
    expect(told(step)).toBe("no_longer_open");
  });

  it("closes only a text", () => {
    const reading = run(tapped(), failed("accept", "conflict"));
    expect(at(run(reading, close))).toBe("reading");
    expect(at(run(tapped(), accepted(), close))).toBe("joining");
  });

  it.each(["rate_limited", "failed", "unreadable"] as const)("reads again after %s, counting the pauses anew", (kind) => {
    const step = run(tapped(), failed("accept", "server"), tick("retry"), failed("accept", "server"), tick("retry"),
      failed("accept", "conflict"), failed("read", kind));
    expect([at(step), step.effects]).toEqual(["reading", [{ type: "setTimer", timer: "retry", requestId: A, delayMs: 1_000 }]]);
  });
});

describe("F-T-041-2223: the clean-up", () => {
  const declining = () => run(tapped(), cancel, failed("accept", "no_answer"));
  const reading = () => run(declining(), failed("decline", "conflict"));
  const end = [{ type: "end", requestId: A, callId: CALL_ID }];

  it("ends a call that a late accept shows to be mine, also while it reads", () => {
    expect(run(reading(), accepted()).effects).toEqual(end);
    const call = run(reading(), { type: "readAfter", request: request(A, { status: "accepted", callId: CALL_ID }), now: 6 });
    expect(run(call, accepted()).effects).toEqual(end);
  });

  it.each(["closed", "cancelled"] as const)("is done when the read says %s", (status) => {
    expect(cleaning(run(reading(), { type: "readAfter", request: request(A, { status }), now: 6 }))).toEqual([]);
  });

  it("sends every waiting clean-up when online again", () => {
    const two = run(declining(), failed("decline", "no_answer"), event(request(B)), yes(B),
      { type: "cancel", requestId: B, now: 5 }, failed("accept", "no_answer", B), failed("decline", "no_answer", B),
      { type: "online", now: 8 });
    expect(two.effects.filter((effect) => effect.type === "decline")).toHaveLength(2);
  });

  it("goes on declining after a late reply about another phone's call", () => {
    expect(cleaning(run(declining(), accepted(false)))).toEqual(["decline"]);
  });

  it.each(["not_available", "practice_off", "email_not_confirmed"] as const)("declines nothing after %s", (word) => {
    const refused: AnswerInput = { type: "failed", of: "accept", requestId: A, failure: { kind: "refused", word }, now: 6 };
    const step = run(tapped(), cancel, refused);
    expect([step.effects, cleaning(step)]).toEqual([[], []]);
  });

  it("repeats an unreadable read, and takes an unreadable decline or end as done", () => {
    expect(cleaning(run(reading(), failed("readAfter", "unreadable")))).toEqual(["readRequest"]);
    expect(cleaning(run(declining(), failed("decline", "unreadable")))).toEqual([]);
    expect(cleaning(run(tapped(), accepted(), cancel, failed("end", "unreadable")))).toEqual([]);
  });

  it("waits for no accept when Cancel comes while the request is read", () => {
    const step = run(tapped(), failed("accept", "conflict"), cancel);
    expect([step.effects, cleaning(step)]).toEqual([[{ type: "decline", requestId: A }], ["decline"]]);
  });

  it("lets neither a late Cancel nor a block close a text that stands there", () => {
    const text = run(tapped(), failed("accept", "not_found"));
    expect(told(run(text, cancel))).toBe("no_longer_open");
    expect(told(run(text, block(FRIEND)))).toBe("no_longer_open");
  });
});
