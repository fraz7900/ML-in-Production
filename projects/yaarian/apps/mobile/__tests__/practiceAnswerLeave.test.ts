// T-041 S7 P5b2: "Cancel" after yes, a block, and the clean-up. Nothing is shown yet.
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

/** The clock and the read of the next card are not what these cases are about (`practiceAnswerReads`, `practiceOpenPoints`). */
const run = (from: Step, ...inputs: AnswerInput[]): Step =>
  inputs.reduce((step, input) => {
    const { state, effects } = next(step.state, input);
    const others = effects.filter((effect) => effect.type !== "readCard" && !(effect.type === "setTimer" && effect.timer === "card"));
    return { state, effects: others };
  }, from);
const tapped = () => run({ state: ANSWER_IDLE(ME), effects: [] },
  { type: "event", request: request(A), now: 0 },
  { type: "event", request: request(B, { requester: OTHER }), now: 0 },
  { type: "yes", requestId: A, now: 1 });

const view = (mine: boolean, state = "accepted") => ({ call: { id: CALL_ID, state }, acceptedByThisSession: mine }) as PracticeCallView;
const accepted = (mine = true): AnswerInput => ({ type: "accepted", requestId: A, view: view(mine), now: 2 });
const failed = (of: "accept" | "decline" | "readAfter" | "readCall" | "end",kind: PracticeFailure["kind"] = "no_answer"): AnswerInput =>
  ({ type: "failed", of, requestId: A, failure: { kind } as PracticeFailure, now: 3 });
const cancel: AnswerInput = { type: "cancel", requestId: A, now: 2 };
const declined: AnswerInput = { type: "declined", requestId: A, now: 4 };
const ended: AnswerInput = { type: "ended", requestId: A, now: 4 };
const tick = (timer: "limit" | "leave"): AnswerInput => ({ type: "timer", timer, requestId: A, now: 5 });
const read: AnswerInput = { type: "readAfter", request: request(A, { status: "accepted", callId: CALL_ID }), now: 6 };
const callRead = (mine: boolean, state?: string): AnswerInput => ({ type: "callRead", requestId: A, view: view(mine, state), now: 7 });
const online: AnswerInput = { type: "online", now: 8 };

const decline = { type: "decline", requestId: A };
const readCall = { type: "readCall", requestId: A, callId: CALL_ID };
const end = { type: "end", requestId: A, callId: CALL_ID };
const wait = (delayMs: number) => ({ type: "setTimer", timer: "leave", requestId: A, delayMs });
const open = (step: Step) => Object.keys(step.state.yes.leaving);
const conflicted = () => run(tapped(), cancel, failed("accept"), failed("decline", "conflict"));

describe("rule 4: cancel after yes", () => {
  it("closes at once, shows the next card, and never brings this one back", () => {
    const step = run(tapped(), cancel);
    expect([step.effects, step.state.yes.answering, card(step.state)?.request.id]).toEqual([[], null, B]);
    const listed = run(step, { type: "list", requests: [request(A)], startedAt: 9, now: 10 });
    expect(card(listed.state)).toBeNull();
    expect(run(step, { type: "yes", requestId: B, now: 3 }).effects[0]).toEqual({ type: "accept", requestId: B });
  });

  it("waits for the reply, then ends the call that is mine, once", () => {
    const step = run(tapped(), cancel, accepted());
    expect(step.effects).toEqual([end]);
    expect(run(step, accepted()).effects).toEqual([]);
    expect(open(run(step, ended))).toEqual([]);
  });

  it("ends nothing that another phone took", () => {
    const step = run(tapped(), cancel, accepted(false));
    expect([step.effects, open(step)]).toEqual([[], []]);
  });

  it.each(["conflict", "not_found"] as const)("is done after a clear refusal (%s)", (kind) => {
    const step = run(tapped(), cancel, failed("accept", kind));
    expect([step.effects, open(step)]).toEqual([[], []]);
  });

  it("declines when the reply is not clear, when 10 s pass, and between two repeats", () => {
    for (const kind of ["no_answer", "server", "unreadable"] as const) {
      expect(run(tapped(), cancel, failed("accept", kind)).effects).toEqual([decline]);
    }
    expect(run(tapped(), cancel, tick("limit")).effects).toEqual([decline]);
    expect(run(tapped(), failed("accept"), cancel).effects).toEqual([decline]);
    expect(open(run(tapped(), cancel, failed("accept"), declined))).toEqual([]);
  });

  it("ends a call taken here and not yet joined", () => {
    expect(run(tapped(), accepted(), cancel).effects).toEqual([end]);
  });

  it("reads request and call after 409 on the decline, and ends only what this session accepted", () => {
    expect(conflicted().effects).toEqual([{ type: "readAfter", requestId: A }]);
    const reading = run(conflicted(), read);
    expect(reading.effects).toEqual([readCall]);
    expect(run(reading, callRead(true)).effects).toEqual([end]);
    for (const not of [callRead(false), callRead(true, "ended")]) {
      const step = run(reading, not);
      expect([step.effects, open(step)]).toEqual([[], []]);
    }
  });
});

describe("rule 4: the clean-up gives up after three tries", () => {
  it.each(["decline", "readRequest", "readCall", "end"] as const)("%s", (stage) => {
    const at = {
      decline: () => run(tapped(), cancel, failed("accept")),
      readRequest: conflicted,
      readCall: () => run(conflicted(), read),
      end: () => run(tapped(), accepted(), cancel),
    }[stage]();
    const of = stage === "readRequest" ? "readAfter" : stage;
    const one = run(at, failed(of));
    expect(one.effects).toEqual([wait(1_000)]);
    const two = run(one, tick("leave"));
    expect(two.effects).toEqual(at.effects);
    expect(run(two, tick("leave")).effects).toEqual([]);
    const three = run(two, failed(of, "server"));
    expect(three.effects).toEqual([wait(2_000)]);
    const over = run(three, tick("leave"), failed(of, "rate_limited"));
    expect([over.effects, open(over)]).toEqual([[], []]);
  });

  it("tries at once when online again, beside the list", () => {
    const step = run(tapped(), cancel, failed("accept"), failed("decline"), online);
    expect(step.effects).toEqual([{ type: "readList" }, decline]);
    expect(run(step, online).effects).toEqual([{ type: "readList" }]);
  });
});

describe("giving up a yes cleans up", () => {
  it.each([
    ["10 s", [tick("limit")]],
    ["429", [failed("accept", "rate_limited")]],
    ["400", [failed("accept", "failed")]],
    ["two unreadable replies", [failed("accept", "unreadable"), failed("accept", "unreadable")]],
  ] as const)("declines after %s, and ends a call that turns out mine", (_, inputs) => {
    const step = run(tapped(), ...inputs);
    expect(step.effects).toEqual([decline]);
    expect(run(step, accepted()).effects).toEqual([end]);
  });

  it("repeats the end of a call that could not be joined", () => {
    const stuck = run(tapped(), { type: "callSlot", slot: "talking", now: 2 }, accepted(),
      { type: "timer", timer: "slot", requestId: A, now: 3 });
    expect(stuck.effects).toEqual([end]);
    expect(run(stuck, failed("end"), tick("leave")).effects).toEqual([end]);
  });
});

describe("rule 6: a block of the asker while a yes runs", () => {
  const block = (accountId: string): AnswerInput => ({ type: "blocked", accountId, now: 3 });

  it("walks away without a text: no join, and the call that turns out mine is ended", () => {
    const step = run(tapped(), block(FRIEND));
    expect([step.state.yes.answering, open(step)]).toEqual([null, [A]]);
    expect(run(step, accepted()).effects).toEqual([end]);
    // With the join out, the call controller hears of the block and sends the "End".
    expect(run(tapped(), accepted(), block(FRIEND)).effects).toEqual([]);
  });

  it("leaves a yes to somebody else alone", () => {
    expect(run(tapped(), block(OTHER), accepted()).effects[0]).toMatchObject({ type: "join" });
  });
});
