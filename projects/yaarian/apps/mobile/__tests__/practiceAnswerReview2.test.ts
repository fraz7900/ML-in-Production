// T-041 S7 P5, review round 2: the reviewer's probes (F-T-041-2296, 2297, 2298).
import type { TalkRequest } from "@yaarian/shared";

import { ANSWER_IDLE, next, type AnswerInput, type Step } from "../src/practice/answerMachine";

const ME = "acct_me";
const FRIEND = "acct_friend";
const request = (over: object = {}) => ({
  id: "A", kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short", status: "pending",
  createdAt: "2026-12-16T12:01:00.000Z", expiresAt: "2026-12-16T12:02:00.000Z", ...over,
}) as unknown as TalkRequest;
const run = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
const tapped = () => run({ state: ANSWER_IDLE(ME), effects: [] }, { type: "event", request: request(), now: 0 },
  { type: "yes", requestId: "A", now: 1 });
const accepted = {
  type: "accepted", requestId: "A", view: { call: { id: "call_1", state: "accepted" }, acceptedByThisSession: true }, now: 100,
} as unknown as AnswerInput;
const blocked: AnswerInput = { type: "blocked", accountId: FRIEND, now: 200 };
const text = (step: Step) => step.state.yes.answering?.text ?? null;

describe("F-T-041-2296: a block of the asker while the join is out", () => {
  it("shows no text when the controller's word comes first", () => {
    const over = { type: "joinOver", requestId: "A", silent: true, now: 200 } as AnswerInput;
    expect(text(run(tapped(), accepted, over, blocked))).toBeNull();
  });

  it("sends no End, which is the controller's to send", () => {
    expect(run(tapped(), accepted, blocked).effects.filter((effect) => effect.type === "end")).toEqual([]);
  });
});

describe("F-T-041-2297: a join that is refused every time while the slot is free", () => {
  it("does not go round without the clock moving", () => {
    let step = run(tapped(), accepted);
    let rounds = 0;
    while (rounds < 1000 && step.effects.some((effect) => effect.type === "join")) {
      rounds++;
      step = run(step, { type: "joinRefused", requestId: "A", now: 100 }, { type: "callSlot", slot: "free", now: 100 });
    }
    expect(rounds).toBeLessThan(1000);
  });
});

describe("F-T-041-2298: the request is known to be over while the read after a 409 finds no answer", () => {
  it("says that it is no longer open", () => {
    const step = run(tapped(), { type: "failed", of: "accept", requestId: "A", failure: { kind: "conflict" }, now: 100 },
      { type: "event", request: request({ status: "closed" }), now: 150 },
      { type: "timer", timer: "limit", requestId: "A", now: 10_001 });
    expect(text(step)).toBe("no_longer_open");
  });
});
