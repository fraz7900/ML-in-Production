// Reviewer's reproductions, T-041 S7 P3a, P3b, P3c. Each test states what the plan promises; a red one is a finding.
import { ask, CALL, event, failed, failedCreate, ID, KEY2, listed, of, replied, req, run, slot, timer, yes, type Given } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { FRIEND } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";

const cancel: Given = { type: "cancel" };
const again = (key: string, at?: number): Given => ({ ...ask, key, ...(at === undefined ? {} : { at }) }) as Given;

describe("A. an id this run has met before the tap is never this tap's (plan 10.3, rule 10)", () => {
  // Phone 2 of A has the request ID open; this phone meets it in the list after a 409 and shows "already open".
  const metInList = [ask, failed("create", "conflict"), listed(req()), cancel, again(KEY2, 5), failedCreate("no_answer", 15)];

  it("cancel: the other phone's request, met in the list, is not cancelled", () => {
    expect(of(run([...metInList, cancel, listed(req())]).all, "cancelRequest")).toEqual([]);
  });
  it("end: the other phone's running call is not ended", () => {
    expect(of(run([...metInList, cancel, listed(yes)]).all, "endCall")).toEqual([]);
  });
  it("join: the other phone's call is not joined", () => {
    expect(of(run([...metInList, timer("keyOld", 65), listed(yes)]).all, "join")).toEqual([]);
  });
  it("one End: a call that this run has ended is not ended again by the next tap", () => {
    const done = run([ask, cancel, replied(yes), again(KEY2, 2), failedCreate("no_answer"), cancel, listed(yes)]);
    expect(of(done.all, "endCall")).toHaveLength(1);
  });
  it("control: met by event before the tap, it is left alone", () => {
    const done = run([event(req()), again(KEY2, 5), failedCreate("no_answer"), cancel, listed(req())]);
    expect(of(done.all, "cancelRequest")).toEqual([]);
  });
});

describe("B. a new tap waits until the old request is settled (rule 9)", () => {
  it("does not go out in the same step as the End of the old call", () => {
    const waiting = run([ask, replied(req()), cancel, again(KEY2, 1)]);
    const said = run([event(yes)], waiting.state);
    expect(of(said.effects, "endCall")).toHaveLength(1);
    expect(of(said.effects, "post")).toEqual([]);
  });
  it("what the asker then reads: the server still has the call, so the create gets 409", () => {
    const done = run([ask, replied(req()), cancel, again(KEY2, 1), event(yes), failed("create", "conflict"), listed(yes)]);
    expect(done.state.refusal).not.toBe("conflict");
  });
});

describe("C. joining", () => {
  const joining = run([ask, replied(req()), event(yes)]);
  it("has a timer, or an answer for a join that gets neither connected nor 403", () => {
    expect(of(joining.effects, "setTimer")).not.toEqual([]);
  });
  it("without joined or joinRefused nothing leads out, and a new tap is swallowed", () => {
    const later = run([timer("read", 600), timer("slot"), timer("list"), timer("retry"), timer("keyOld"), timer("leave"), { type: "online" },
      { type: "foreground" }, event(yes), again(KEY2)], joining.state);
    expect(later.state.phase).not.toBe("joining");
  });
  it("one join for each request", () => {
    expect(of(run([slot("ringing"), slot("free")], joining.state).all, "join")).toEqual([]);
  });
});

describe("D. after a POST without an answer", () => {
  it("a 429 does not leave the earlier request behind: Close looks for it", () => {
    const done = run([ask, failedCreate("no_answer"), timer("retry", 2), failed("create", "rate_limited"), cancel]);
    expect(of(done.all, "readList")).toHaveLength(1);
  });
  it("two 503 do not say 'not sent' without a look at the list", () => {
    const done = run([ask, failedCreate("no_answer"), timer("retry", 2), failedCreate("server"), timer("retry", 4), failedCreate("server")]);
    expect(done.state.phase).not.toBe("notSent");
  });
  it("a request known by event to have ended is not called 'not sent'", () => {
    const done = run([ask, failedCreate("no_answer"), event(req({ status: "closed" })), timer("keyOld", 60), listed()]);
    expect(done.state.phase).toBe("noCall");
  });
});

describe("E. small ones", () => {
  it("a failure of the old cancel does not read a request without an id", () => {
    const done = run([ask, replied(req()), cancel, event(req({ status: "closed" })), again(KEY2, 1), cancel, failed("cancel", "conflict")]);
    expect(of(done.all, "readOne").every((e) => typeof e.requestId === "string")).toBe(true);
  });
  it("a tap that waits for the old request says that there is no connection", () => {
    const done = run([ask, replied(req()), cancel, failed("cancel", "no_answer"), again(KEY2, 1)]);
    expect(done.state.offline).toBe(true);
  });
  it.each(["online", "foreground"] as const)("%s while a read hangs: the next read comes at once when that one fails", (type) => {
    const done = run([ask, replied(req()), timer("read", 5), { type, at: 8 }, { type: "failed", of: "read", failure: { kind: "no_answer" }, at: 15 }]);
    expect(of(done.effects, "setTimer").map((e) => e.delayMs).concat(0)[0]).toBeLessThanOrEqual(2_000);
  });
  it("leaving, POST lost once and then 429: the list is read", () => {
    const done = run([ask, failedCreate("no_answer"), timer("retry", 2), cancel, failed("create", "rate_limited")]);
    expect(of(done.all, "readList")).toHaveLength(1);
  });
  it("control", () => {
    expect([ID, CALL, FRIEND].every((x) => x.length > 0)).toBe(true);
  });
});
