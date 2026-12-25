// T-041 S7 P5e: the open points of the second review of the asked person's machine.
import type { TalkRequest } from "@yaarian/shared";

import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "../src/practice/answerMachine";

const ME = "acct_me";
const FRIEND = "acct_friend";
const request = (over: object = {}) => ({
  id: "A", kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short", status: "pending",
  createdAt: "2026-12-16T12:01:00.000Z", expiresAt: "2026-12-16T12:02:00.000Z", ...over,
}) as unknown as TalkRequest;
const run = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
const event: AnswerInput = { type: "event", request: request(), now: 0 };
const asked = () => run({ state: ANSWER_IDLE(ME), effects: [] }, event);
const tapped = () => run(asked(), { type: "yes", requestId: "A", now: 1 });
const accepted = {
  type: "accepted", requestId: "A", view: { call: { id: "call_1", state: "accepted" }, acceptedByThisSession: true }, now: 100,
} as unknown as AnswerInput;
const talking: AnswerInput = { type: "callSlot", slot: "talking", now: 50 };
const free: AnswerInput = { type: "callSlot", slot: "free", now: 200 };
const refusal: AnswerInput = { type: "joinRefused", requestId: "A", now: 101 };
const tick = (timer: "rejoin" | "limit"): AnswerInput => ({ type: "timer", timer, requestId: "A", now: 1_200 });
const block: AnswerInput = { type: "blocked", accountId: FRIEND, now: 200 };
const cancel: AnswerInput = { type: "cancel", requestId: "A", now: 200 };
const end = { type: "end", requestId: "A", callId: "call_1" };
const text = (step: Step) => step.state.yes.answering?.text ?? null;
const types = (step: Step) => step.effects.map((effect) => effect.type);

describe("2296: no text and no second End when I ended it myself", () => {
  it("is silent when the controller says so", () => {
    const step = run(tapped(), accepted, { type: "joinOver", requestId: "A", silent: true, now: 200 });
    expect([step.state.yes.answering, step.effects, step.state.yes.leaving]).toEqual([null, [], {}]);
  });

  it("sends the End itself when no join is out, also for a block, and on Cancel", () => {
    expect(run(tapped(), talking, accepted, block).effects).toEqual([end]);
    expect(run(tapped(), accepted, refusal, block).effects).toEqual([end]);
    expect(run(tapped(), accepted, cancel).effects).toEqual([end]);
  });
});

describe("2297: a refused join waits 1 s", () => {
  it("does not join on a free slot, only after the pause", () => {
    const refused = run(tapped(), accepted, refusal);
    expect(run(refused, free).effects).toEqual([]);
    expect(types(run(refused, free, tick("rejoin")))).toEqual(["join", "setTimer"]);
  });

  it("waits on for the slot when it is taken after the pause", () => {
    const busy = run(tapped(), accepted, refusal, talking, tick("rejoin"));
    expect(busy.effects).toEqual([]);
    expect(types(run(busy, free))).toEqual(["join", "setTimer"]);
  });
});

describe("2298: the read after a 409 has nothing left to find out", () => {
  const conflict: AnswerInput = { type: "failed", of: "accept", requestId: "A", failure: { kind: "conflict" }, now: 100 };
  const over: AnswerInput = { type: "event", request: request({ status: "closed" }), now: 50 };

  it("says so at once and asks for no read when the final word came first", () => {
    const step = run(tapped(), over, conflict);
    expect([text(step), step.effects, step.state.yes.leaving]).toEqual(["no_longer_open", [], {}]);
  });

  it("counts a list that no longer has the request", () => {
    const step = run(tapped(), conflict, { type: "list", requests: [], startedAt: 110, now: 120 });
    expect(text(step)).toBe("no_longer_open");
  });
});

describe("2299: a block that the server refuses", () => {
  const failed: AnswerInput = { type: "blockFailed", accountId: FRIEND, now: 300 };
  const list: AnswerInput = { type: "list", requests: [request()], startedAt: 310, now: 320 };

  it("counts until the answer, then their cards come back with the next list", () => {
    const held = run(asked(), block, list);
    expect(card(held.state)).toBeNull();
    const step = run(held, failed);
    expect(step.effects).toEqual([{ type: "readList" }]);
    expect(card(run(step, list).state)?.request.id).toBe("A");
  });

  it("leaves another blocked person blocked", () => {
    const other: AnswerInput = { type: "blocked", accountId: "acct_other", now: 210 };
    const step = run(asked(), block, other, { type: "blockFailed", accountId: "acct_other", now: 300 }, list);
    expect(card(step.state)).toBeNull();
  });

  it("lifts both of two blocks of one person", () => {
    expect(card(run(asked(), block, block, failed, list).state)?.request.id).toBe("A");
  });

  it("joins when the event of my own yes is faster than the reply", () => {
    const event: AnswerInput = { type: "event", request: request({ status: "accepted", callId: "call_1" }), now: 90 };
    expect(types(run(tapped(), event, accepted))).toEqual(["join", "setTimer"]);
  });

  it("keeps a request that ended meanwhile gone", () => {
    const step = run(asked(), block, { type: "event", request: request({ status: "cancelled" }), now: 250 }, failed, list);
    expect(card(step.state)).toBeNull();
  });
});

describe("2301: during the read of the clean-up", () => {
  it("is not moved by a failed read of the yes in front", () => {
    const leaving = run(tapped(), tick("limit"),
      { type: "failed", of: "decline", requestId: "A", failure: { kind: "conflict" }, now: 1_300 });
    expect(types(leaving)).toEqual(["readAfter"]);
    const step = run(leaving, { type: "failed", of: "read", requestId: "A", failure: { kind: "no_answer" }, now: 1_400 });
    expect([step.effects, step.state.yes.leaving]).toEqual([[], leaving.state.yes.leaving]);
  });
});
