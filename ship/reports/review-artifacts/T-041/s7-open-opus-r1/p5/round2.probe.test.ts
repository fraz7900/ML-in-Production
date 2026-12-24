// Round 2 probes. Each states what the plan or the list "What the runtime (P6) must keep" promises.
import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "@app/src/practice/answerMachine";

const ME = "acct_me", FRIEND = "acct_friend", OTHER = "acct_other";
const request = (id: string, minute: number, over: object = {}): any => ({
  id, kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short", status: "pending",
  createdAt: `2026-12-16T12:0${minute}:00.000Z`, expiresAt: `2026-12-16T12:0${minute + 1}:00.000Z`, ...over,
});
const run = (from: Step, ...inputs: AnswerInput[]): Step => inputs.reduce((step, input) => next(step.state, input), from);
const start = (): Step => ({ state: ANSWER_IDLE(ME as any), effects: [] });
const tapped = () => run(start(), { type: "event", request: request("A", 1), now: 0 }, { type: "yes", requestId: "A", now: 1 });
const accepted: any = { type: "accepted", requestId: "A", view: { call: { id: "call_1", state: "accepted" }, acceptedByThisSession: true }, now: 100 };
const over: AnswerInput = { type: "joinOver", requestId: "A", silent: false, now: 200 };
const overByBlock: AnswerInput = { type: "joinOver", requestId: "A", silent: true, now: 200 };
const blocked: AnswerInput = { type: "blocked", accountId: FRIEND as any, now: 200 };
const text = (step: Step) => step.state.yes.answering?.text ?? null;
const ends = (step: Step) => step.effects.filter((e) => e.type === "end").length;

// CallController (7abd6c25) hears `block.applied` on the same bus and says onOver(true) at once.
describe("a block of the asker while the join is out", () => {
  it("shows no text when the controller's word comes first (section 10, asked person 8; Joining 6)", () => {
    expect(text(run(tapped(), accepted, overByBlock, blocked))).toBeNull();
  });
  it("sends no End after the controller's word (Joining 5), if the runtime keeps that word back and tells only the block", () => {
    expect(ends(run(tapped(), accepted, blocked))).toBe(0);
  });
});

// Point 4 of the list, taken by its words: false gives `joinRefused`, then `callSlot`, at once and in order.
describe("a join that is refused every time while the slot is free", () => {
  it("does not go round without the clock moving", () => {
    let step = run(tapped(), accepted), rounds = 0;
    while (rounds < 1000 && step.effects.some((e) => e.type === "join")) {
      rounds++;
      step = run(step, { type: "joinRefused", requestId: "A", now: 100 }, { type: "callSlot", slot: "free", now: 100 });
    }
    expect(rounds).toBeLessThan(1000);
  });
});

describe("the request is known to be over while the read after a 409 finds no answer", () => {
  it("says that it is no longer open, not that the call could not be set up", () => {
    const step = run(tapped(), { type: "failed", of: "accept", requestId: "A", failure: { kind: "conflict" }, now: 100 },
      { type: "event", request: request("A", 1, { status: "closed" }), now: 150 },
      { type: "timer", timer: "limit", requestId: "A", now: 10_001 });
    expect(text(step)).toBe("no_longer_open");
  });
});

describe("things that hold", () => {
  it("a second yes to the same card starts everything anew", () => {
    const back = run(tapped(), { type: "failed", of: "accept", requestId: "A", failure: { kind: "conflict" }, now: 100 },
      { type: "read", request: request("A", 1), now: 200 });
    expect(card(back.state)).toMatchObject({ request: { id: "A" }, inCall: true });
    const again = run(back, { type: "yes", requestId: "A", now: 300 });
    expect(again.state.yes.answering).toMatchObject({ slotWait: "none", joinSent: false, pauses: 0, repeated: false });
  });
  it("the words in the wrong order, twice, or late change nothing", () => {
    const refused: AnswerInput = { type: "joinRefused", requestId: "A", now: 201 };
    const joined: AnswerInput = { type: "joined", requestId: "A", now: 202 };
    const net: AnswerInput = { type: "timer", timer: "net", requestId: "A", now: 203 };
    const slot: AnswerInput = { type: "timer", timer: "slot", requestId: "A", now: 204 };
    for (const late of [refused, joined, over, net, slot, accepted]) {
      const afterOver = run(tapped(), accepted, over, late);
      expect([text(afterOver), afterOver.effects]).toEqual(["setup_failed", []]);
      const afterJoined = run(tapped(), accepted, joined, late);
      expect([afterJoined.state.yes.answering, afterJoined.effects, afterJoined.state.yes.leaving]).toEqual([null, [], {}]);
    }
    const twice = run(tapped(), accepted, refused, refused);
    expect(twice.effects).toEqual([]);
  });
  it("a block of somebody else touches nothing", () => {
    expect(run(tapped(), accepted, { type: "blocked", accountId: OTHER as any, now: 200 }).state.yes.answering?.step).toBe("joining");
  });
});
