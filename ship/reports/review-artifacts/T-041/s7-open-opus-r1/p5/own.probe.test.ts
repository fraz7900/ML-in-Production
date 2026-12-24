// Round 3 of P5 (P5e), the reviewer: a refused block in every order, and the pause after a refused join.
import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "@app/src/practice/answerMachine";

const ME = "acct_me", FRIEND = "acct_friend", OTHER = "acct_other";
const request = (id: string, minute: number, over: object = {}): any => ({
  id, kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short", status: "pending",
  createdAt: `2026-12-16T12:0${minute}:00.000Z`, expiresAt: `2026-12-16T12:0${minute + 1}:00.000Z`, ...over,
});
const run = (from: Step, ...inputs: any[]): Step => inputs.reduce((step, input) => next(step.state, input as AnswerInput), from);
const event = (id: string, minute: number, now: number, over: object = {}) => ({ type: "event", request: request(id, minute, over), now });
const asked = () => run({ state: ANSWER_IDLE(ME as any), effects: [] }, event("A", 1, 0), event("B", 2, 0));
const tapped = () => run(asked(), { type: "yes", requestId: "A", now: 1 });
const accepted = { type: "accepted", requestId: "A", view: { call: { id: "call_1", state: "accepted" }, acceptedByThisSession: true }, now: 100 };
const block = { type: "blocked", accountId: FRIEND, now: 200 };
const failed = { type: "blockFailed", accountId: FRIEND, now: 300 };
const list = (startedAt: number, ...requests: any[]) => ({ type: "list", requests, startedAt, now: startedAt + 10 });
const shown = (step: Step) => card(step.state)?.request.id ?? null;
const end = { type: "end", requestId: "A", callId: "call_1" };

describe("a refused block", () => {
  it("brings back what is still open, not the yes walked away from", () => {
    const step = run(tapped(), block, failed);
    expect([shown(step), step.effects]).toEqual([null, [{ type: "readList" }]]);
    expect(shown(run(step, list(310, request("A", 1), request("B", 2))))).toBe("B");
  });
  it("still ends the call when the yes comes through after the refusal, whichever is first", () => {
    expect(run(tapped(), block, failed, accepted).effects).toEqual([end]);
    expect(run(tapped(), block, accepted).effects).toEqual([end]);
  });
  it("a request that came during the block comes with the list, one after the refusal at once", () => {
    const held = run(asked(), block, event("C", 3, 250));
    expect(shown(held)).toBeNull();
    expect(shown(run(held, failed, event("D", 4, 305)))).toBe("D");
    expect(shown(run(held, failed, list(310, request("C", 3))))).toBe("C");
  });
  it("a second block after the refusal counts again, for lists asked before and after it", () => {
    const again = run(asked(), block, failed, { ...block, now: 400 });
    for (const at of [310, 410]) expect(shown(run(again, list(at, request("A", 1), request("B", 2))))).toBeNull();
  });
  it("leaves another blocked person blocked, and a stray one does no harm", () => {
    const both = run(asked(), block, { ...block, accountId: OTHER }, event("C", 3, 250, { requester: OTHER }), failed);
    expect(shown(run(both, list(310, request("C", 3, { requester: OTHER }))))).toBeNull();
    expect(shown(run(asked(), failed))).toBe("A");
  });
  it("two blocks of one person under way: the refusal of the first lets a card through while the second has no answer (OPEN)", () => {
    const step = run(asked(), block, { ...block, now: 250 }, failed, list(310, request("B", 2)));
    expect(shown(step)).toBeNull();
  });
  it("a text that is up stays, and the next card waits for Close", () => {
    const said = run(tapped(), { type: "failed", of: "accept", requestId: "A", failure: { kind: "not_found" }, now: 100 }, block, failed, list(310, request("B", 2)));
    expect([said.state.yes.answering?.text, shown(said)]).toEqual(["no_longer_open", null]);
    expect(shown(run(said, { type: "close", requestId: "A", now: 400 }))).toBe("B");
  });
});

describe("a refused join", () => {
  const refusal = { type: "joinRefused", requestId: "A", now: 101 };
  const tick = (timer: string) => ({ type: "timer", timer, requestId: "A", now: 1_200 });
  it("the 10 s run out inside the pause: one End, and the late pause does nothing", () => {
    const step = run(tapped(), accepted, refusal, tick("slot"));
    expect(step.effects.filter((e) => e.type === "end")).toEqual([end]);
    expect(run(step, tick("rejoin")).effects).toEqual([]);
  });
  it("Cancel inside the pause: End, and no join after it", () => {
    const step = run(tapped(), accepted, refusal, { type: "cancel", requestId: "A", now: 150 });
    expect(step.effects).toEqual([end]);
    expect(run(step, tick("rejoin"), { type: "callSlot", slot: "free", now: 1_300 }).effects).toEqual([]);
  });
  it("refused after the 10 s are over: ended at once, no pause", () => {
    const step = run(tapped(), accepted, tick("slot"), refusal);
    expect(step.effects).toEqual([end]);
  });
});
