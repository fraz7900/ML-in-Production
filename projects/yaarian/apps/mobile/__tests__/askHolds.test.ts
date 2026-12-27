// T-041 S7 P3e: what holds the asker's machine (F-T-041-2143, 2154, 2165). Each case fails with one fault of the reviewer.
import { ASK_IDLE, type AskState } from "../src/practice/askMachine";
import { ask, closed, event, failed, failedCreate, ID, KEY2, listed, of, read, replied, req, run, slot, timer, yes, type Given } from "../test-support/askHarness";

const OTHER = `treq_${"U".repeat(22)}`;
const cancel: Given = { type: "cancel" };
const online: Given = { type: "online" };
const retry: Given = { type: "retry", key: KEY2 };
const again = { ...ask, key: KEY2 } as Given;
const refused = (word: "day_limit"): Given => ({ type: "failed", of: "create", failure: { kind: "refused", word } });
const waiting = run([ask, replied(req())]).state;
const joining = run([event(yes)], waiting).state;
const lost = [ask, failedCreate("no_answer"), timer("retry", 2)];
const count = (inputs: readonly Given[], type: "post" | "readList" | "readOne" | "cancelRequest" | "endCall", from?: AskState) =>
  of(run(inputs, from).all, type).length;
const phase = (inputs: readonly Given[], from?: AskState) => run(inputs, from).state.phase;

describe("sending (2143)", () => {
  it("counts one create for one POST, and only an awaited one", () => {
    expect(of(run([ask, failedCreate("no_answer"), failedCreate("no_answer")]).all, "setTimer").filter((e) => e.timer === "retry")).toHaveLength(1);
    expect(run([ask]).effects).toContainEqual({ type: "setTimer", timer: "quota0", delayMs: 60_000 });
    expect(count([ask, timer("retry", 2)], "post")).toBe(1);
    expect(count([ask, again], "post")).toBe(1);
    expect(count([ask, failedCreate("no_answer"), again], "post")).toBe(1);
    expect(count([ask, replied(req()), again], "post")).toBe(1);
  });
  it("lets an old key post nothing more", () => {
    expect(phase([...lost, failedCreate("server", 60)])).toBe("unsure");
    expect(count([ask, failedCreate("no_answer"), { ...online, at: 61 }], "post")).toBe(1);
    expect(phase([...lost, failedCreate("unreadable", 60), listed()])).toBe("noCall");
  });
  it("offers 'Try again' after a 429 and not after a refusal, whose word it keeps", () => {
    expect(run([ask, refused("day_limit")]).state.refusal).toBe("day_limit");
    expect(count([ask, refused("day_limit"), retry], "post")).toBe(1);
    expect(count([ask, failed("create", "rate_limited"), retry], "post")).toBe(2);
  });
  it("times a new key from its own first POST", () => {
    const fresh = run([...lost, failedCreate("no_answer"), timer("keyOld", 60), listed(), { ...retry, at: 61 }, listed()]);
    expect(fresh.effects).toContainEqual({ type: "setTimer", timer: "keyOld", delayMs: 60_000 });
    expect(phase([failedCreate("no_answer", 62)], fresh.state)).toBe("sending");
  });
  it("says 'No connection' no longer once the server has answered", () => {
    expect(run([...lost, failedCreate("server")]).state.offline).toBe(false);
  });
});

describe("waiting and the yes (2154)", () => {
  it("reads at foreground alone", () => {
    expect(count([{ type: "foreground" }], "readOne", waiting)).toBe(1);
  });
  it("is not moved by a word about another request or call", () => {
    const other = req({ id: OTHER, status: "closed" });
    expect(phase([read(other)], waiting)).toBe("waiting");
    expect(phase([event(other)], waiting)).toBe("waiting");
    expect(phase([{ type: "joined", callId: `call_${"U".repeat(22)}` }], joining)).toBe("joining");
    expect(phase([timer("slot")], joining)).toBe("joining");
  });
  it("starts the fast reads anew for each request", () => {
    const done = run([ask, replied(req()), { ...read(req()), at: 70 } as Given], { ...ASK_IDLE(waiting.me), afterEndReads: 10 });
    expect(done.effects).toContainEqual({ type: "setTimer", timer: "read", delayMs: 2_000 });
  });
  it("keeps waiting over a 503, and drops 'No connection' after a good read", () => {
    expect(phase([timer("read", 5), failed("read", "server")], waiting)).toBe("waiting");
    expect(run([timer("read", 5), failed("read", "no_answer"), read(req())], waiting).state.offline).toBe(false);
  });
  it("forgets a ring that was declined", () => {
    expect(phase([slot("ringing"), event(closed), slot("free"), slot("talking")], waiting)).toBe("noCall");
  });
  it("believes a known final word over the list", () => {
    expect(phase([ask, failedCreate("no_answer"), event(closed), timer("keyOld", 60), listed(req())])).toBe("noCall");
  });
});

describe("leaving and conflicts (2165)", () => {
  const left = run([cancel], waiting).state;

  it("takes one answer for the POST it left, and believes what it knows", () => {
    expect(count([ask, cancel, failedCreate("no_answer"), replied(yes)], "endCall")).toBe(0);
    expect(count([ask, cancel, event(closed), replied(req())], "cancelRequest")).toBe(0);
    expect(count([ask, cancel, failedCreate("no_answer"), event(closed), listed(req())], "cancelRequest")).toBe(0);
  });
  it.each(["server", "unreadable"] as const)("looks at the list after a POST that ends in %s", (kind) => {
    expect(count([ask, cancel, failedCreate(kind)], "readList")).toBe(1);
  });
  it("looks at the list at 'Close' of 'not sent', and not while the POST is under way", () => {
    // One look after the second 503 (F-T-041-2328), one at "Close".
    expect(count([ask, failedCreate("server"), timer("retry", 2), failedCreate("server"), listed(), cancel], "readList")).toBe(2);
    expect(count([ask, cancel, online], "readList")).toBe(0);
  });
  it("tries a cancel again after a 429, and after a 409 that left it pending", () => {
    expect(count([failed("cancel", "rate_limited"), timer("leave", 1)], "cancelRequest", left)).toBe(1);
    expect(count([failed("cancel", "conflict"), read(req()), timer("leave", 1)], "cancelRequest", left)).toBe(1);
  });
  it("is done at a 404, to the cancel or to the read", () => {
    expect(count([failed("cancel", "not_found"), online], "cancelRequest", left)).toBe(0);
    expect(count([failed("cancel", "conflict"), failed("read", "not_found", ID), timer("leave", 1)], "cancelRequest", left)).toBe(0);
  });
  it("gives a failing list up after 120 s", () => {
    expect(count([ask, cancel, failedCreate("no_answer"), { ...failed("list", "no_answer"), at: 121 } as Given, again], "post")).toBe(2);
  });
  it("does not take a third person's request for the crossing one", () => {
    const third = req({ requester: `acct_${"U".repeat(22)}`, recipient: waiting.me, id: OTHER });
    expect(run([ask, failed("create", "conflict"), listed(third)]).state).toMatchObject({ phase: "refused", refusal: "conflict" });
  });
});
