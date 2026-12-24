// P3f, my probes. Those named OPEN print what happens; the others state a promise.
import { ask, CALL, event, failed, failedCreate, KEY2, listed, of, read, replied, req, run, slot, timer, yes, type Given } from "@app/test-support/askHarness";
import { FRIEND } from "@app/test-support/fixtures";

const cancel: Given = { type: "cancel" };
const again = (at: number): Given => ({ ...ask, key: KEY2, at }) as Given;
const over = (silent = false): Given => ({ type: "joinOver", callId: CALL, silent }) as Given;
const theirs = req({ id: `treq_${"P".repeat(22)}`, status: "accepted", callId: `call_${"P".repeat(22)}` });
const show = (name: string, done: ReturnType<typeof run>) =>
  process.stdout.write(`${name}: phase ${done.state.phase}/${done.state.refusal}; ${done.all.filter((e) => e.type !== "setTimer").map((e) => e.type).join(",")}\n`);

describe("2251: where can the other phone's request still be taken", () => {
  it("OPEN: one 503, then Cancel in the 2 s pause", () => show("one 503 + Cancel", run([ask, failedCreate("server"), event(theirs), cancel, listed(theirs)])));
  it("OPEN: 503, then 429", () => show("503 + 429", run([ask, failedCreate("server"), event(theirs), timer("retry", 2), failed("create", "rate_limited"), listed(theirs)])));
  it("OPEN: 503, then a 409 (this key is not stored: the server looks for the key first), just after a joinOver, then Cancel", () =>
    show("503 + 409 + Cancel within the repeat", run([ask, replied(req()), event(yes), over(), again(1), failedCreate("server"), event(theirs), timer("retry", 3), failed("create", "conflict"), cancel, listed(theirs)])));
  it.each(["rate_limited", "conflict", "failed", "not_found"] as const)("only %s: never, whichever way back", (kind) => {
    for (const rest of [[cancel], [{ type: "retry", key: KEY2, at: 5 } as Given, failedCreate(kind as never), cancel], [{ type: "retry", key: KEY2, at: 61 } as Given]]) {
      const done = run([ask, failed("create", kind), event(theirs), ...rest, listed(theirs), listed(theirs)]);
      expect([...of(done.all, "endCall"), ...of(done.all, "join"), ...of(done.all, "cancelRequest")]).toEqual([]);
    }
  });
});

describe("what is my own is still found", () => {
  const stored = req({ id: `treq_${"V".repeat(22)}` });
  it("a 429, Try again, the POST stored but its answer lost: Cancel cancels it", () => {
    const done = run([ask, failed("create", "rate_limited"), { type: "retry", key: KEY2, at: 5 } as Given, failedCreate("no_answer"), cancel, listed(stored)]);
    expect(of(done.all, "cancelRequest")).toHaveLength(1);
  });
  it("a hidden success told by event before the 503 comes: the list gives it back", () => {
    const done = run([ask, event(stored), failedCreate("server"), timer("retry", 2), failedCreate("server"), { type: "retry", key: KEY2, at: 61 } as Given, listed(stored)]);
    expect(done.state).toMatchObject({ phase: "waiting", request: { id: stored.id } });
  });
  it("409 repeated after joinOver, the second one stored and lost: Cancel cancels it", () => {
    const done = run([ask, replied(req()), event(yes), over(), again(1), failed("create", "conflict"), timer("retry", 3), failedCreate("no_answer"), cancel, listed(stored)]);
    expect(of(done.all, "cancelRequest")).toHaveLength(1);
  });
  it("posting at Cancel, then 503: the list is read and mine is cancelled", () => {
    const done = run([ask, cancel, failedCreate("server"), listed(stored)]);
    expect(of(done.all, "cancelRequest")).toHaveLength(1);
  });
});

describe("asked", () => {
  it("a read under way when the request closes, then a new tap: the old answer neither blocks nor decides", () => {
    const own = req({ id: `treq_${"V".repeat(22)}` });
    const done = run([ask, replied(req()), timer("read", 5), event(req({ status: "closed" })), again(6), replied(own), { ...failed("read", "no_answer"), asked: 1 } as Given, timer("read", 11)]);
    expect(done.effects).toEqual([{ type: "readOne", requestId: own.id, asked: 2 }]);
    expect(run([read(own)], done.state).state.phase).toBe("waiting");
  });
  it("Cancel while leaving waits for its own list: that list still counts", () => {
    const done = run([ask, failedCreate("no_answer"), cancel, again(2), cancel, listed(req())]);
    expect(of(done.all, "cancelRequest")).toHaveLength(1);
  });
});

describe("the seam with the controller", () => {
  const joining = run([ask, replied(req()), event(yes)]).state;
  it("Cancel, then the take-back's word in the same step, then its answer: nothing shown, then a new tap goes out", () => {
    const done = run([cancel, over(true), again(1)], joining);
    expect(of(done.all, "post")).toHaveLength(0);
    expect(of(run([{ type: "ended", callId: CALL }], done.state).all, "post")).toHaveLength(1);
  });
  it("Block pressed on the call screen: over(true) first, then `blocked`: no text, no End from the machine", () => {
    const done = run([over(true), { type: "blocked", accountId: FRIEND } as Given], joining);
    expect(done.state.phase).toBe("none");
    expect(of(done.all, "endCall")).toEqual([]);
  });
  it("a silent over under a ring and in a call: nothing is shown", () => {
    for (const value of ["ringing", "talking"] as const) expect(run([slot(value), over(true)], joining).state.phase).toBe("none");
  });
});
