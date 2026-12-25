// T-041 S7 P6d: I ask a person whose request I had put away, and it is still open (F-T-041-2417).
import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "../src/practice/answerMachine";
import { ask, failed, listed, req, run as asker } from "../test-support/askHarness";
import { FRIEND, ME } from "../test-support/fixtures";

const A = req({ requester: FRIEND, recipient: ME });
const run = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
const shown = (step: Step) => card(step.state)?.request.id ?? null;
const event: AnswerInput = { type: "event", request: A, now: 0 };
const again = (now: number): AnswerInput => ({ type: "askedAgain", request: A, now });
const list = (startedAt: number): AnswerInput => ({ type: "list", requests: [A], startedAt, now: startedAt + 1 });
const lost: AnswerInput = { type: "failed", of: "decline", requestId: A.id, failure: { kind: "no_answer" }, now: 11 };
/** "Not now", and the decline got no answer. */
const putAway = () => run({ state: ANSWER_IDLE(ME), effects: [] }, event, { type: "notNow", requestId: A.id, now: 10 }, lost);

describe("the asker's side tells which card it was (rule 11)", () => {
  const conflict = [ask, failed("create", "conflict")];

  it("after its 409, their open request in the list", () => {
    expect(asker([...conflict, listed(A)]).effects).toEqual([{ type: "askedTheirs", request: A }]);
  });

  it.each([
    ["their request has ended", [{ ...A, status: "closed" as const }]],
    ["only my own is open", [req()]],
  ])("and nothing when %s", (_, requests) => {
    expect(asker([...conflict, listed(...requests)]).effects).toEqual([]);
  });

  it("and nothing for a list that is read for another reason", () => {
    const done = asker([ask, failed("create", "unreadable"), listed(A)]);
    expect(done.all.map((effect) => effect.type)).toContain("readList");
    expect(done.all.map((effect) => effect.type)).not.toContain("askedTheirs");
  });
});

describe("the card that was put away", () => {
  it("is drawn again, with the usual read at its end", () => {
    const back = run(putAway(), again(20));
    expect([shown(back), back.effects]).toEqual([A.id, [{ type: "setTimer", timer: "card", requestId: A.id, delayMs: 61_980 }]]);
  });

  it("ends the tries of the 'Not now' that was not told", () => {
    const back = run(putAway(), again(20));
    for (const input of [{ type: "timer", timer: "leave", requestId: A.id, now: 1_011 }, { type: "online", now: 1_012 }] as const) {
      expect(run(back, input).effects.map((effect) => effect.type)).not.toContain("decline");
    }
  });

  it("goes when the 'Not now' that was already on its way gets through", () => {
    const sent = run({ state: ANSWER_IDLE(ME), effects: [] }, event, { type: "notNow", requestId: A.id, now: 10 }, again(20));
    expect(shown(run(sent, { type: "declined", requestId: A.id, now: 21 }))).toBeNull();
  });

  it("is brought back by no list and no event", () => {
    expect(shown(run(putAway(), list(30), { type: "event", request: A, now: 40 }, { type: "online", now: 41 }, list(50)))).toBeNull();
  });

  it("stays away while a call of my yes may be in it", () => {
    const cancelled = run(
      { state: ANSWER_IDLE(ME), effects: [] },
      event, { type: "yes", requestId: A.id, now: 5 }, { type: "cancel", requestId: A.id, now: 6 },
    );
    const back = run(cancelled, again(20));
    expect([shown(back), back.state.yes.leaving]).toEqual([null, cancelled.state.yes.leaving]);
  });

  it("stays away when its asker is blocked", () => {
    const blocked = run(putAway(), { type: "blocked", accountId: A.requester, now: 15 });
    const back = run(blocked, again(20));
    expect([shown(back), back.state]).toEqual([null, blocked.state]);
  });
});
