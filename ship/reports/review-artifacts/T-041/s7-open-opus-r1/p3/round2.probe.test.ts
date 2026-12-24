// Round 2 probes, T-041 S7 P3d and P3e. Each states what the plan or a decision promises; a red one is a finding.
import { ask, CALL, event, failed, failedCreate, ID, KEY2, listed, of, read, replied, req, run, slot, timer, yes, type Given } from "@app/test-support/askHarness";
import { FRIEND } from "@app/test-support/fixtures";

const cancel: Given = { type: "cancel" };
const online: Given = { type: "online" };
const again = (key: string, at?: number): Given => ({ ...ask, key, ...(at === undefined ? {} : { at }) }) as Given;
const retry = (at: number): Given => ({ type: "retry", key: KEY2, at }) as Given;
const ended: Given = { type: "ended", callId: CALL };
const blocked: Given = { type: "blocked", accountId: FRIEND } as Given;
// The other phone's request, same three choices; this phone hears of it by event (the server tells every device of the asker).
const theirs = yes;

describe("G. every POST of this phone was answered 'no', so nothing it finds can be its own (rule 10)", () => {
  const refused429 = [ask, failed("create", "rate_limited")];
  it("429, the other phone's call heard by event, Try again after 60 s: the other phone's call is not joined", () => {
    expect(of(run([...refused429, event(theirs), retry(61), listed(theirs)]).all, "join")).toEqual([]);
  });
  it("429, the other phone's request met by event, Try again at once, that POST lost, Cancel: no End", () => {
    expect(of(run([...refused429, event(theirs), retry(5), failedCreate("no_answer"), cancel, listed(theirs)]).all, "endCall")).toEqual([]);
  });
  const notSent = [ask, failedCreate("server"), timer("retry", 2), failedCreate("server")];
  it("503 twice, 'not sent', the other phone's call heard by event, Close: that call is not ended", () => {
    expect(of(run([...notSent, event(theirs), cancel, listed(theirs)]).all, "endCall")).toEqual([]);
  });
  it("503 twice, 'not sent', the other phone's call heard by event, Try again after 60 s: not joined", () => {
    expect(of(run([...notSent, event(theirs), retry(61), listed(theirs)]).all, "join")).toEqual([]);
  });
});

describe("H. End", () => {
  const joining = run([ask, replied(req()), event(yes)]);
  it("a block during a join that was sent: the machine sends no End beside the controller's (plan 10, Joining 5)", () => {
    expect(of(run([blocked, { type: "joinOver", callId: CALL, silent: false }], joining.state).all, "endCall")).toEqual([]);
  });
  it("Cancel during a join that was sent", () => {
    expect(of(run([cancel, { type: "joinOver", callId: CALL, silent: false }], joining.state).all, "endCall")).toEqual([]);
  });
  it("control: Cancel while the yes waits for a busy phone does end the call, once", () => {
    const held = run([ask, replied(req()), slot("ringing"), event(yes), cancel, timer("slot", 10), timer("join", 25), ended]);
    expect(of(held.all, "endCall")).toHaveLength(1);
    expect(held.state).toMatchObject({ phase: "none", leaving: null });
  });
  it("control: timer, then every late word: one End, no second join", () => {
    const over = run([timer("join", 25), { type: "joined", callId: CALL }, { type: "joinOver", callId: CALL, silent: false }, event(yes), read(yes), slot("free"), online, timer("join", 50), cancel, ended], joining.state);
    expect(of(over.all, "endCall")).toHaveLength(1);
    expect(of(over.all, "join")).toEqual([]);
    expect(over.state).toMatchObject({ phase: "none", leaving: null });
  });
  it("control: the timer under a ring and in a call", () => {
    expect(run([slot("ringing"), timer("join", 25)], joining.state).state).toMatchObject({ phase: "noCall", underRing: true });
    expect(run([slot("talking"), timer("join", 25)], joining.state).state.phase).toBe("none");
  });
  it("without `ended` a new tap waits for ever: the only wait without a net of its own", () => {
    const stuck = run([timer("join", 25), again(KEY2, 30), timer("retry", 60), timer("leave", 90), online, timer("list", 300), { type: "foreground", at: 600 } as Given], joining.state);
    expect(of(stuck.all, "post")).toHaveLength(1);
  });
});

describe("I. a quick new tap after joinOver", () => {
  it("does not go out while the controller's End has no answer (2162, the other way in)", () => {
    const over = run([ask, replied(req()), event(yes), { type: "joinOver", callId: CALL, silent: false }]);
    expect(of(run([again(KEY2, 5)], over.state).effects, "post")).toEqual([]);
  });
});

describe("J. small ones", () => {
  it("online while a read of the old request and its cancel are both under way: one cancel at a time", () => {
    const done = run([ask, replied(req()), timer("read", 5), cancel, { ...read(req()), asked: 1 } as Given, timer("leave", 6)]);
    expect(of(done.all, "cancelRequest")).toHaveLength(1);
  });
  it("an old list's late answer does not decide about the new tap", () => {
    // Conflict -> list 1 under way -> Cancel -> new tap, stored but unreadable -> list 2 -> list 1 answers first, empty.
    const done = run([ask, failed("create", "conflict"), cancel, again(KEY2, 1), failedCreate("unreadable", 2), { ...listed(), asked: 1 } as Given, listed(req({ id: `treq_${"V".repeat(22)}` }))]);
    expect(done.state.phase).toBe("waiting");
  });
  it("control ID", () => { expect(ID).not.toBe(CALL); });
});
