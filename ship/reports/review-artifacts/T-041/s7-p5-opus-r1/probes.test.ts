// Reproductions of the findings. Each test states what the plan promises, so it is red on 974afbcd.
import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "../src/practice/answerMachine";

const ME = "acct_me", FRIEND = "acct_friend";
const request = (id: string, minute: number, over: object = {}): any => ({
  id, kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short", status: "pending",
  createdAt: `2026-12-16T12:0${minute}:00.000Z`, expiresAt: `2026-12-16T12:0${minute + 1}:00.000Z`, ...over,
});
const run = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
const start = (): Step => ({ state: ANSWER_IDLE(ME as any), effects: [] });
const tapped = () => run(start(), { type: "event", request: request("A", 1), now: 0 }, { type: "yes", requestId: "A", now: 1 });
const accepted = (state = "accepted", mine: boolean | undefined = true): any =>
  ({ type: "accepted", requestId: "A", view: { call: { id: "call_1", state }, acceptedByThisSession: mine }, now: 100 });
const conflict: AnswerInput = { type: "failed", of: "accept", requestId: "A", failure: { kind: "conflict" }, now: 100 };

describe("F-T-041-2211: a join that is refused while the slot is free", () => {
  // P5b1, "What P6 must keep": after false, refresh the calls and report the slot with `callSlot`. Here every 100 ms.
  it("ends within 10 s, as section 10.2 and the table Meeting say", () => {
    let step = run(tapped(), accepted());
    let joins = 1, now = 100, slotTimer = Infinity;
    while (now < 60_000 && step.state.yes.answering?.step === "joining") {
      now += 100;
      step = run(step, { type: "joinRefused", requestId: "A", now } as AnswerInput);
      for (const e of step.effects) if (e.type === "setTimer" && e.timer === "slot") slotTimer = now + e.delayMs;
      if (now >= slotTimer) step = run(step, { type: "timer", timer: "slot", requestId: "A", now } as AnswerInput);
      step = run(step, { type: "callSlot", slot: "free", now });
      joins += step.effects.filter((e) => e.type === "join").length;
    }
    expect({ joins, now, step: step.state.yes.answering?.step }).toMatchObject({ step: "said" });
  });

  it("waits 10 s in all, also when the slot was free for a moment", () => {
    const talking = run(tapped(), { type: "callSlot", slot: "talking", now: 50 }, accepted());
    const again = run(talking, { type: "callSlot", slot: "free", now: 9_000 }, { type: "joinRefused", requestId: "A", now: 9_001 });
    // 9 s of the 10 are used up.
    expect(again.effects).not.toContainEqual({ type: "setTimer", timer: "slot", requestId: "A", delayMs: 10_000 });
  });
});

describe("F-T-041-2212: the server's 200 for a call that has ended carries no marker", () => {
  it("says something: this phone said yes, and no other phone has the call", () => {
    const step = run(tapped(), accepted("ended", undefined));
    expect(step.state.yes.answering?.text ?? null).not.toBeNull();
  });
});

describe("F-T-041-2213: the final word came by event while the read was on its way", () => {
  it("says that the request is no longer open", () => {
    const step = run(tapped(), conflict,
      { type: "event", request: request("A", 1, { status: "closed" }), now: 150 },
      { type: "read", request: request("A", 1), now: 200 });
    expect([card(step.state), step.state.yes.answering?.text ?? null]).toEqual([null, "no_longer_open"]);
  });
});

describe("F-T-041-2201: two lists that answer in the other order", () => {
  it("does not let the older list bring back what the newer one no longer has", () => {
    const step = run(start(), { type: "list", requests: [], startedAt: 20, now: 30 },
      { type: "list", requests: [request("A", 1)], startedAt: 10, now: 40 });
    expect(card(step.state)).toBeNull();
  });
});

describe("F-T-041-2202: a request that was on its way when I blocked the person", () => {
  it("is no card", () => {
    const step = run(start(), { type: "blocked", accountId: FRIEND as any, now: 20 },
      { type: "event", request: request("A", 1), now: 60 });
    expect(card(step.state)).toBeNull();
  });
});

describe("F-T-041-2221: a read of the yes answers the clean-up", () => {
  it("does not take the front's old read for its own, and still ends the call that is mine", () => {
    // Yes, 409, reading; Cancel sends the decline; 409; the clean-up reads. The front's read, asked before, answers now.
    const step = run(tapped(), conflict, { type: "cancel", requestId: "A", now: 200 },
      { type: "failed", of: "decline", requestId: "A", failure: { kind: "conflict" }, now: 300 },
      { type: "read", request: request("A", 1), now: 310 });
    expect(Object.keys(step.state.yes.leaving)).toEqual(["A"]);
  });
});
