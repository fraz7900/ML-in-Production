// T-041 S7 P3d: the reproductions of review round 1 (data/reviews/t041-s7-p3*-opus-r1.json). Taken from the reviewer's
// probes; where the fix adds an input or a timer, the sequence names it.
import { ask, CALL, event, failed, failedCreate, ID, KEY2, listed, of, read, replied, req, run, slot, timer, yes, type Given } from "../test-support/askHarness";

const cancel: Given = { type: "cancel" };
const again = (key: string, at?: number): Given => ({ ...ask, key, ...(at === undefined ? {} : { at }) }) as Given;

describe("F-T-041-2161: an id this run has met before the tap is never this tap's", () => {
  // Phone 2 of A has the request open; this phone meets it in the list after a 409 and shows "already open".
  const met = [ask, failed("create", "conflict"), listed(req()), cancel, again(KEY2, 5), failedCreate("no_answer", 15)];

  it("cancel: the other phone's request is not cancelled", () => {
    expect(of(run([...met, cancel, listed(req())]).all, "cancelRequest")).toEqual([]);
  });
  it("end: the other phone's running call is not ended", () => {
    expect(of(run([...met, cancel, listed(yes)]).all, "endCall")).toEqual([]);
  });
  it("join: the other phone's call is not joined", () => {
    expect(of(run([...met, timer("keyOld", 65), listed(yes)]).all, "join")).toEqual([]);
  });
  it("one End: a call this run has ended is not ended again by the next tap", () => {
    const done = run([ask, cancel, replied(yes), again(KEY2, 2), failedCreate("no_answer"), cancel, listed(yes)]);
    expect(of(done.all, "endCall")).toHaveLength(1);
  });
  it("an id learned while a tap waits is not that tap's", () => {
    const waited = [ask, replied(req()), cancel, again(KEY2, 1), event(yes), { type: "ended", callId: CALL } as Given];
    expect(of(run([...waited, failedCreate("no_answer"), cancel, listed(yes)]).all, "endCall")).toHaveLength(1);
  });
});

it("2161: the tap's own request, heard before a second POST, stays this tap's", () => {
  const done = run([ask, failedCreate("no_answer"), event(req()), timer("retry", 2), failedCreate("no_answer", 60), listed(req())]);
  expect(done.state.phase).toBe("waiting");
});

describe("F-T-041-2151: a join that ends neither connected nor with a 403", () => {
  const joining = run([ask, replied(req()), event(yes)]);

  it("has a safety timer of 25 s", () => {
    expect(joining.effects).toContainEqual({ type: "setTimer", timer: "join", delayMs: 25_000 });
  });
  it("ends at that timer: the usual ending, one End, and a new tap works", () => {
    const over = run([timer("join", 25)], joining.state);
    expect(over.state.phase).toBe("noCall");
    expect(over.effects).toEqual([{ type: "endCall", callId: CALL }]);
    const later = run([timer("join", 26), { type: "ended", callId: CALL }, again(KEY2, 27)], over.state);
    expect(of(later.all, "endCall")).toEqual([]);
    expect(of(later.all, "post")).toHaveLength(1);
  });
  it("is over with joinOver, for whatever reason, and the machine sends no End: the call controller has", () => {
    const over = run([{ type: "joinOver", callId: CALL, silent: false }], joining.state);
    expect(over.state.phase).toBe("noCall");
    expect(of(over.all, "endCall")).toEqual([]);
    expect(of(run([timer("join", 25)], over.state).all, "endCall")).toEqual([]);
  });
  it("F-T-041-2152: one join for each request", () => {
    expect(of(run([slot("ringing"), slot("free")], joining.state).all, "join")).toEqual([]);
  });
});

describe("F-T-041-2162: a new tap waits until End is answered", () => {
  const left = run([ask, replied(req()), cancel, again(KEY2, 1)]);

  it("does not go out in the same step as the End of the old call", () => {
    const said = run([event(yes)], left.state);
    expect(of(said.effects, "endCall")).toHaveLength(1);
    expect(of(said.effects, "post")).toEqual([]);
    expect(of(run([event(yes), { type: "online" }], said.state).all, "endCall")).toEqual([]);
    expect(of(run([{ type: "ended", callId: CALL }], said.state).effects, "post")).toHaveLength(1);
  });
  it("only the answer to that End lets it go", () => {
    const said = run([event(yes)], left.state).state;
    expect(of(run([{ type: "online" }, { type: "ended", callId: `call_${"U".repeat(22)}` }], said).all, "post")).toEqual([]);
  });
});

describe("F-T-041-2163: a failure belongs to one request", () => {
  it("a late failure of the old cancel does not read a request without an id", () => {
    const done = run([ask, replied(req()), cancel, event(req({ status: "closed" })), again(KEY2, 1), cancel, failed("cancel", "conflict")]);
    expect(of(done.all, "readOne")).toEqual([]);
  });
  it("a failure of another request's read changes nothing", () => {
    const waiting = run([ask, replied(req()), timer("read", 5)]).state;
    expect(run([failed("read", "not_found", `treq_${"U".repeat(22)}`)], waiting).state).toBe(waiting);
  });
});

describe("F-T-041-2141 and 2142: after a POST without an answer", () => {
  const lost = [ask, failedCreate("no_answer"), timer("retry", 2)];

  it("a 429 leads to the list, and Close looks there", () => {
    // F-T-041-2253: the list asked before "Close" no longer answers, so "Close" asks its own.
    expect(of(run([...lost, failed("create", "rate_limited"), cancel]).all, "readList")).toHaveLength(2);
  });
  it("two 503 do not say 'not sent' without a look at the list", () => {
    const done = run([...lost, failedCreate("server"), timer("retry", 4), failedCreate("server")]);
    expect(done.state.phase).toBe("unsure");
  });
  it("leaving, POST lost once and then 429: the list is read", () => {
    expect(of(run([...lost, cancel, failed("create", "rate_limited")]).all, "readList")).toHaveLength(1);
  });
  it("a 429 to the first POST is still the refusal", () => {
    expect(run([ask, failed("create", "rate_limited")]).state).toMatchObject({ phase: "refused", refusal: "rate_limited" });
  });
  it("a request known to have ended is not called 'not sent'", () => {
    const done = run([ask, failedCreate("no_answer"), event(req({ status: "closed" })), timer("keyOld", 60), listed()]);
    expect(done.state.phase).toBe("noCall");
  });
});

describe("F-T-041-2153: online and foreground are remembered while something hangs", () => {
  it.each(["online", "foreground"] as const)("%s while a read hangs: the read goes out as soon as that one fails", (type) => {
    const done = run([ask, replied(req()), timer("read", 5), { type, at: 8 }, { ...failed("read", "no_answer"), at: 15 } as Given]);
    expect(done.effects).toEqual([{ type: "readOne", requestId: ID, asked: 2 }]);
  });
  it("only a failure for no answer is repeated at once, and only while that one request hangs", () => {
    const hung = [ask, replied(req()), timer("read", 5), { type: "online", at: 8 } as Given];
    expect(of(run([...hung, failed("read", "server")]).effects, "readOne")).toEqual([]);
    const later = run([...hung, read(req()), timer("read", 20), failed("read", "no_answer")]);
    expect(of(later.effects, "readOne")).toEqual([]);
  });
  it("the same for the list, the POST and the cancel", () => {
    const online: Given = { type: "online" };
    const unsure = [ask, failedCreate("no_answer"), timer("keyOld", 60)];
    expect(of(run([...unsure, online, failed("list", "no_answer")]).effects, "readList")).toHaveLength(1);
    expect(of(run([ask, online, failedCreate("no_answer")]).effects, "post")).toHaveLength(1);
    expect(run([ask, replied(req()), cancel, online, failed("cancel", "no_answer")]).effects).toEqual([{ type: "cancelRequest", requestId: ID }]);
  });
});

describe("F-T-041-2144 and 2164", () => {
  it("a clock that jumps does not lift the limit of 6 a minute", () => {
    const tap = [ask, failed("create", "not_found")];
    const jumped = run([...tap, ...tap, ...tap, ...tap, ...tap, ...tap, again(KEY2, 9_000)]);
    expect(of(jumped.all, "post")).toHaveLength(6);
  });
  it("a tap that waits for the old request says that there is no connection", () => {
    const done = run([ask, replied(req()), cancel, failed("cancel", "no_answer"), again(KEY2, 1)]);
    expect(done.state.offline).toBe(true);
    expect(run([{ type: "reply", of: "cancel", request: req({ status: "closed" }) }], done.state).state.offline).toBe(false);
  });
});
