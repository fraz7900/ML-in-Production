// T-041 S7 P5b: "Yes, start the call". Nothing is shown yet.
import { TalkRequest } from "@yaarian/shared";

import type { PracticeCallView } from "../src/calls/callApi";
import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "../src/practice/answerMachine";
import type { PracticeFailure } from "../src/practice/practiceApi";
import { CALL_ID, FRIEND, ME } from "../test-support/fixtures";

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
const card0: AnswerInput[] = [
  { type: "event", request: request(A, 1), now: 0 },
  { type: "event", request: request(B, 2), now: 0 },
];
const asked = () => run({ state: ANSWER_IDLE(ME), effects: [] }, ...card0);
const tapped = () => run(asked(), { type: "yes", requestId: A, now: 1 });

const view = (mine: boolean | undefined) => ({ call: { id: CALL_ID }, acceptedByThisSession: mine }) as PracticeCallView;
const answeredWith = (mine: boolean | undefined): AnswerInput => ({ type: "accepted", requestId: A, view: view(mine), now: 2 });
const accepted = () => answeredWith(true);
const failed = (failure: PracticeFailure, of: "accept" | "read" = "accept"): AnswerInput =>
  ({ type: "failed", of, requestId: A, failure, now: 2 });
const tick = (timer: "limit" | "retry" | "slot" | "rejoin"): AnswerInput =>({ type: "timer", timer, requestId: A, now: 3 });
const read = (status: "pending" | "closed"): AnswerInput => ({ type: "read", request: request(A, 1, { status }), now: 4 });
const slot = (value: "free" | "talking"): AnswerInput => ({ type: "callSlot", slot: value, now: 5 });
const close: AnswerInput = { type: "close", requestId: A, now: 6 };

const accept = { type: "accept", requestId: A };
const wait = (timer: string, delayMs: number) => ({ type: "setTimer", timer, requestId: A, delayMs });
/** A join goes out with its safety net. */
const join = [{ type: "join", requestId: A, callId: CALL_ID, from: FRIEND }, wait("net", 25_000)];
const told = (step: Step) => step.state.yes.answering?.text ?? null;
const drawn = (step: Step) => card(step.state)?.request.id ?? null;
/** The card of A never comes back, whatever a list says. */
const gone = (step: Step) =>
  drawn(run(step, close, { type: "list", requests: [request(A, 1), request(B, 2)], startedAt: 9, now: 10 })) === B;

describe("rule 3: the yes", () => {
  it("sends one accept with a limit of 10 s, only for the card that is drawn", () => {
    expect(tapped().effects).toEqual([accept, wait("limit", 10_000)]);
    expect(drawn(tapped())).toBeNull();
    expect(run(tapped(), { type: "yes", requestId: B, now: 2 }).effects).toEqual([]);
    expect(run(asked(), { type: "yes", requestId: B, now: 2 }).effects).toEqual([]);
  });

  it.each(["no_answer", "server"] as const)("repeats after 1, 2 and 4 s on %s, then one join", (kind) => {
    let step = tapped();
    for (const pause of [1_000, 2_000, 4_000]) {
      step = run(step, failed({ kind }));
      expect(step.effects).toEqual([wait("retry", pause)]);
      expect(run(step, accepted()).effects).toEqual([]);
      step = run(step, tick("retry"));
      expect(step.effects).toEqual([accept]);
      expect(run(step, tick("retry")).effects).toEqual([]);
    }
    expect(run(step, failed({ kind })).effects).toEqual([]);
    const joined = run(step, accepted());
    expect(joined.effects).toEqual(join);
    expect(run(joined, accepted()).effects).toEqual([]);
  });

  it("says that the call could not be set up when 10 s brought nothing", () => {
    const step = run(tapped(), tick("limit"));
    expect([told(step), gone(step)]).toEqual(["setup_failed", true]);
    // A late yes reply joins nothing: the call it took is ended.
    expect(run(step, accepted()).effects).toEqual([{ type: "end", requestId: A, callId: CALL_ID }]);
  });

  it("sends the same yes once more after a reply it could not read, and only once", () => {
    const again = run(tapped(), failed({ kind: "unreadable" }));
    expect([again.effects, told(again)]).toEqual([[accept], null]);
    expect(run(again, accepted()).effects).toEqual(join);
    expect(told(run(again, failed({ kind: "unreadable" })))).toBe("setup_failed");
  });

  it.each([
    ["not_available", { kind: "refused", word: "not_available" }, "no_call"],
    ["practice_off", { kind: "refused", word: "practice_off" }, "practice_off"],
    ["email_not_confirmed", { kind: "refused", word: "email_not_confirmed" }, "email_not_confirmed"],
    ["404", { kind: "not_found" }, "no_longer_open"],
    ["429", { kind: "rate_limited" }, "setup_failed"],
    ["400", { kind: "failed" }, "setup_failed"],
  ] as const)("answers %s with its text, and no repeat", (_, failure, text) => {
    const step = run(tapped(), failed(failure));
    // No second yes. Where nothing clear was said, the clean-up declines.
    const cleanUp = text === "setup_failed" ? [{ type: "decline", requestId: A }] : [];
    expect([told(step), step.effects, gone(step)]).toEqual([text, cleanUp, true]);
  });

  it("says that the call could not be set up for a 200 without the marker, and never joins or ends it", () => {
    for (const mine of [false, undefined]) {
      const step = run(tapped(), answeredWith(mine));
      expect([step.effects, told(step), gone(step)]).toEqual([[], "setup_failed", true]);
    }
  });

  it("keeps the next card back until the text is closed", () => {
    const step = run(tapped(), failed({ kind: "not_found" }));
    expect(drawn(step)).toBeNull();
    expect(drawn(run(step, close))).toBe(B);
    expect(drawn(run(step, { ...close, requestId: B }))).toBeNull();
  });
});

describe("rule 3: 409 conflict reads the request", () => {
  const conflict = () => run(tapped(), failed({ kind: "conflict" }));

  it("says that the request is no longer open when it is over or not there", () => {
    expect(conflict().effects).toEqual([{ type: "readOne", requestId: A }]);
    for (const word of [read("closed"), failed({ kind: "not_found" }, "read")]) {
      const step = run(conflict(), word);
      expect([told(step), gone(step)]).toEqual(["no_longer_open", true]);
    }
  });

  it("brings the card back when it is still open, with the word about the other call", () => {
    const step = run(conflict(), read("pending"));
    expect(card(step.state)).toMatchObject({ request: { id: A }, inCall: true });
    expect(run(step, { type: "yes", requestId: A, now: 7 }).state.yes.inCall).toBeNull();
  });

  it("repeats the read inside the same 10 s", () => {
    const silent = run(conflict(), failed({ kind: "no_answer" }, "read"));
    expect(silent.effects).toEqual([wait("retry", 1_000)]);
    expect(run(silent, tick("retry")).effects).toEqual([{ type: "readOne", requestId: A }]);
    expect(told(run(silent, tick("limit")))).toBe("setup_failed");
  });
});

describe("rule 3: joining once, and only beside no other call", () => {
  const waiting = () => run(tapped(), slot("talking"), accepted());

  it("waits up to 10 s for the slot to be free", () => {
    expect(waiting().effects).toEqual([wait("slot", 10_000)]);
    const freed = run(waiting(), slot("free"));
    expect(freed.effects).toEqual(join);
    expect(run(freed, slot("free")).effects).toEqual([]);
    expect(run(freed, tick("slot")).effects).toEqual([]);
  });

  it("ends the call it took, once, when the slot stays taken", () => {
    const step = run(waiting(), tick("slot"));
    expect([step.effects, told(step)]).toEqual([[{ type: "end", requestId: A, callId: CALL_ID }], "setup_failed"]);
    expect(run(step, tick("slot"), slot("free")).effects).toEqual([]);
  });

  it("tries again when the join was refused; a slot that turns busy with a join out changes nothing", () => {
    const refused = run(tapped(), accepted(), { type: "joinRefused", requestId: A, now: 4 });
    expect(refused.effects).toEqual([wait("slot", 10_000), wait("rejoin", 1_000)]);
    expect(run(refused, slot("free")).effects).toEqual([]);
    expect(run(refused, tick("rejoin")).effects).toEqual(join);
    const busy = run(tapped(), accepted(), slot("talking"));
    expect(busy.effects).toEqual([]);
    expect(run(busy, slot("free")).effects).toEqual([]);
  });

  it("waits 10 s once: a refusal after them ends the call", () => {
    const out = run(waiting(), slot("free"), tick("slot"));
    expect(out.effects).toEqual([]);
    const step = run(out, { type: "joinRefused", requestId: A, now: 4 });
    expect([step.effects, told(step)]).toEqual([[{ type: "end", requestId: A, callId: CALL_ID }], "setup_failed"]);
  });

  it("says so, and sends no end, when the call was over before it connected", () => {
    for (const before of [[accepted()], [slot("talking"), accepted()]]) {
      const step = run(tapped(), ...before, { type: "joinOver", requestId: A, silent: false, now: 4 });
      expect([step.effects, told(step), step.state.yes.leaving]).toEqual([[], "setup_failed", {}]);
    }
  });

  it("gives up 25 s after a join that brought neither word, and ends the call once", () => {
    const net: AnswerInput = { type: "timer", timer: "net", requestId: A, now: 30 };
    const step = run(tapped(), accepted(), net);
    expect([step.effects, told(step)]).toEqual([[{ type: "end", requestId: A, callId: CALL_ID }], "setup_failed"]);
    expect(run(step, net).effects).toEqual([]);
    expect(run(tapped(), accepted(), { type: "joined", requestId: A, now: 5 }, net).effects).toEqual([]);
    expect(run(waiting(), net).effects).toEqual([]);
  });

  it("is done once joined", () => {
    const step = run(tapped(), accepted(), { type: "joined", requestId: A, now: 5 });
    expect([step.state.yes.answering, drawn(step)]).toEqual([null, B]);
  });
});
