// T-041 S7 P3f: the reproductions of review round 2 (data/reviews/t041-s7-p3d-opus-r2.json, -p3e-), from its probes.
import { ask, CALL, event, failed, failedCreate, KEY2, listed, of, read, replied, req, run, slot, timer, yes, type Given } from "../test-support/askHarness";

const cancel: Given = { type: "cancel" };
const again = (at?: number): Given => ({ ...ask, key: KEY2, ...(at === undefined ? {} : { at }) }) as Given;
const retry = (at: number): Given => ({ type: "retry", key: KEY2, at }) as Given;
const over = (silent = false): Given => ({ type: "joinOver", callId: CALL, silent }) as Given;
const joining = [ask, replied(req()), event(yes)];

describe("F-T-041-2251: with every POST clearly refused, nothing in the list is this tap's", () => {
  // `yes` is the other phone's request with the same three choices; the server tells every device of the asker.
  const refused = [ask, failed("create", "rate_limited"), event(yes)];

  it("Try again after 60 s does not join it", () => {
    expect(of(run([...refused, retry(61), listed(yes)]).all, "join")).toEqual([]);
  });
  it("Try again at once, that POST lost, Cancel: no End", () => {
    expect(of(run([...refused, retry(5), failedCreate("no_answer"), cancel, listed(yes)]).all, "endCall")).toEqual([]);
  });
  it("after a 503, a 429 is not believed about the first POST: the list is read", () => {
    const done = run([ask, failedCreate("server"), timer("retry", 2), failed("create", "rate_limited")]);
    expect(done.state.phase).toBe("unsure");
  });
});

describe("F-T-041-2252: a 409 soon after joinOver", () => {
  const tapped = run([...joining, over(), again(), failed("create", "conflict")]);

  it("is met by the same POST again after 2 s, before any text", () => {
    expect(tapped.state.phase).toBe("sending");
    expect(tapped.effects).toEqual([{ type: "setTimer", timer: "retry", delayMs: 2_000 }]);
    const second = run([timer("retry", 2)], tapped.state);
    expect(of(second.all, "post")[0]?.body.idempotencyKey).toBe(KEY2);
    expect(of(run([failed("create", "conflict")], second.state).effects, "readList")).toHaveLength(1);
  });
  it("leaves nothing to look for at Cancel: every POST was refused", () => {
    expect(run([cancel], tapped.state).effects).toEqual([]);
  });
  it("is not repeated once the 10 s are over", () => {
    const done = run([...joining, over(), timer("over", 10), again(11), failed("create", "conflict")]);
    expect(of(done.effects, "readList")).toHaveLength(1);
  });
});

describe("F-T-041-2253: a question from before answers nothing that comes after", () => {
  it("a list from before the tap does not decide about the new tap", () => {
    const stale = { ...listed(), asked: 1 } as Given;
    const own = req({ id: `treq_${"V".repeat(22)}` });
    const done = run([ask, failed("create", "conflict"), cancel, again(1), failedCreate("unreadable", 2), stale, listed(own)]);
    expect(done.state.phase).toBe("waiting");
  });
  it("a read from before Cancel does not send a second cancel", () => {
    const stale = { ...read(req()), asked: 1 } as Given;
    const done = run([ask, replied(req()), timer("read", 5), cancel, stale, timer("leave", 6)]);
    expect(of(done.all, "cancelRequest")).toHaveLength(1);
  });
});

describe("joinOver carries silent", () => {
  it("shows no text after a block or the person's own End", () => {
    expect(run([...joining, over(true)]).state.phase).toBe("none");
    expect(run([...joining, over(false)]).state.phase).toBe("noCall");
  });
});

describe("F-T-041-2255: the six faults", () => {
  const other = req({ id: `treq_${"W".repeat(22)}`, status: "closed", recipient: `acct_${"U".repeat(22)}` });

  it("the late join timer of an earlier join does not end the call of the next request", () => {
    const next = req({ id: `treq_${"V".repeat(22)}` });
    const nextYes = req({ id: next.id, status: "accepted", callId: `call_${"V".repeat(22)}` });
    const done = run([...joining, over(), again(2), replied(next), slot("ringing"), event(nextYes), timer("join", 25)]);
    expect(of(done.all, "endCall")).toEqual([]);
    expect(done.state.phase).toBe("joining");
  });
  it("only a final word of a request this tap can have made turns 'not sent' into the usual ending", () => {
    const lost = [failedCreate("no_answer"), timer("keyOld", 60), listed()];
    expect(run([event(req({ status: "closed" })), ask, ...lost]).state.phase).toBe("notSent");
    expect(run([ask, event(other), ...lost]).state.phase).toBe("notSent");
  });
  it("one online is used once: with the network still away, a pause follows", () => {
    const hung = [ask, replied(req()), timer("read", 5), { type: "online", at: 8 } as Given, failed("read", "no_answer")];
    const second = run([...hung, failed("read", "no_answer")]);
    expect(of(second.effects, "readOne")).toEqual([]);
    expect(of(second.effects, "setTimer")).toHaveLength(1);
  });
  it("an ordinary tap does not keep 'No connection' from an earlier one", () => {
    const done = run([ask, replied(req()), timer("read", 5), failed("read", "no_answer"), event(req({ status: "closed" })), again(6)]);
    expect(done.state.offline).toBe(false);
  });
});

describe("F-T-041-2327: what P3f added is held", () => {
  const joined: Given = { type: "joined", callId: CALL } as Given;

  it("a new key starts without the old key's doubt", () => {
    const done = run([ask, failedCreate("server"), timer("retry", 2), failedCreate("server"), listed(), retry(61), listed()]);
    expect(done.state.attempt).toMatchObject({ key: KEY2, unclear: false });
  });
  it("an id named by an answer that comes too late is remembered", () => {
    const done = run([ask, { ...listed(yes), asked: 99 } as Given]);
    expect(Object.keys(done.state.seenAt)).toContain(yes.id);
  });
  it("a final word says nothing about 'not sent' when every POST was refused", () => {
    const done = run([...joining, over(), again(), failed("create", "conflict"), timer("keyOld", 61), listed(req({ id: `treq_${"Q".repeat(22)}`, status: "closed" }))]);
    expect(done.state.phase).toBe("notSent");
  });
  it("a 409 after a lost reply leaves the doubt: that POST may still be on its way", () => {
    const done = run([ask, failedCreate("no_answer"), timer("retry", 2), failed("create", "conflict")]);
    expect(done.state.attempt!.unclear).toBe(true);
  });
  it("a silent `joinOver` starts the 10 s of the repeated 409, `joined` does not", () => {
    const conflict = (word: Given) => run([...joining, word, again(), failed("create", "conflict")]).state.phase;
    expect([conflict(over(true)), conflict(joined)]).toEqual(["sending", "unsure"]);
  });
});
