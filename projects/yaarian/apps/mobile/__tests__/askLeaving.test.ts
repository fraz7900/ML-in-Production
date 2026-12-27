// T-041 S7 P3c: the asker's machine, leaving and conflicts (plan 2.1, rules 9 to 12).
import { ask, CALL, delays, event, failed, KEY2, listed, of, replied, req, run, slot, timer, yes, type Given } from "../test-support/askHarness";
import { FRIEND, ME } from "../test-support/fixtures";

const cancel: Given = { type: "cancel" };
const online: Given = { type: "online" };
const cancelled = req({ status: "cancelled" });
const cancelReply: Given = { type: "reply", of: "cancel", request: cancelled };
const second = req({ id: `treq_${"U".repeat(22)}` });
const waiting = run([ask, replied(req())]).state;
const ends = [{ type: "endCall", callId: CALL }];

describe("rule 9: leaving", () => {
  it("closes at once and cancels, after 1, 2, 4, then every 10 s and at online, until answered", () => {
    const lost = failed("cancel", "no_answer");
    const tried = [cancel, lost, timer("leave"), lost, timer("leave"), lost, timer("leave"), lost, timer("leave"), lost];
    const done = run(tried, waiting);
    expect(done.state.phase).toBe("none");
    expect(delays(done.all, "leave")).toEqual([1, 2, 4, 10, 10]);
    expect(of(run([online], done.state).effects, "cancelRequest")).toHaveLength(1);
    const answered = run([online, cancelReply], done.state);
    expect(run([online, timer("leave", 500)], answered.state).all).toEqual([]);
  });

  it("after a 409 reads the request, and ends an accepted one once, never twice", () => {
    const read = run([cancel, failed("cancel", "conflict")], waiting);
    expect(read.effects).toEqual([{ type: "readOne", requestId: req().id, asked: expect.any(Number) }]);
    const done = run([{ type: "reply", of: "read", request: yes }], read.state);
    expect(done.effects).toEqual(ends);
    expect(run([event(yes), cancelReply, online], done.state).all).toEqual([]);
  });

  it("ends a yes that arrives by event after leaving", () => {
    expect(run([cancel, event(yes)], waiting).effects).toEqual(ends);
  });

  it("ends at once a yes that was not joined yet", () => {
    const held = run([slot("talking"), event(yes)], waiting).state;
    expect(run([cancel], held).effects).toEqual(ends);
  });

  it.each([
    ["pending", req(), [{ type: "cancelRequest", requestId: req().id }]],
    ["accepted", yes, ends],
  ])("left before the POST answered, which then says %s", (_word, reply, effects) => {
    const left = run([ask, cancel]);
    expect(left.effects).toEqual([]);
    expect(run([replied(reply)], left.state).effects).toEqual(effects);
  });

  it.each([
    ["one that fits", [req()], [{ type: "cancelRequest", requestId: req().id }]],
    ["an accepted one that fits", [yes], ends],
    ["two that fit", [req(), second], []],
    ["none that fits", [req({ language: "en" })], []],
  ])("left and the POST lost: reads the list and finds %s", (_name, found, effects) => {
    const reading = run([ask, cancel, failed("create", "no_answer")]);
    expect(reading.effects).toEqual([{ type: "readList", asked: expect.any(Number) }]);
    expect(run([listed(...found)], reading.state).effects).toEqual(effects);
  });

  it("repeats that list read with the same pauses, and gives up after 120 s", () => {
    const lost = failed("list", "no_answer");
    const reading = run([ask, failed("create", "no_answer"), cancel, lost, timer("leave", 1), lost]);
    expect(delays(reading.all, "leave")).toEqual([1, 2]);
    expect(run([timer("leave", 119)], reading.state).effects).toEqual([{ type: "readList", asked: expect.any(Number) }]);
    const over = run([timer("leave", 120)], reading.state);
    expect(over.effects).toEqual([]);
    expect(run([online], over.state).effects).toEqual([]);
  });

  it("a refusal of the POST leaves nothing to cancel, and a tap never sent leaves nothing at all", () => {
    // The POST, its key's timer and, since F-T-041-2144, its quota timer.
    expect(run([ask, cancel, failed("create", "rate_limited"), online]).all).toHaveLength(3);
  });

  it("a new tap waits until the old request is settled, then posts with its own key", () => {
    const again = run([cancel, { ...ask, key: KEY2 } as Given, online], waiting);
    expect(of(again.all, "post")).toHaveLength(0);
    expect(again.state.phase).toBe("sending");
    expect(of(run([cancelReply], again.state).effects, "post")[0]!.body.idempotencyKey).toBe(KEY2);
  });
});

describe("rule 10: a request this run did not send", () => {
  const conflicted = run([ask, failed("create", "conflict"), listed(req())]);

  it("is never joined, ended or cancelled by itself", () => {
    expect(run([event(req()), event(yes), listed(req()), online]).all).toEqual([]);
    const met = run([event(yes), slot("free"), timer("leave")], conflicted.state);
    expect(met.all).toEqual([]);
  });

  it("is shown as already open; Close sends nothing", () => {
    expect(conflicted.state).toMatchObject({ phase: "refused", refusal: "open_request" });
    expect(run([cancel, online], conflicted.state).all).toEqual([]);
  });

  it("is cancelled by 'Cancel it', and not ended if it turns out accepted", () => {
    const left = run([{ type: "cancelOpen" }], conflicted.state);
    expect(left.effects).toEqual([{ type: "cancelRequest", requestId: req().id }]);
    const done = run([failed("cancel", "conflict"), { type: "reply", of: "read", request: yes }], left.state);
    expect(of(done.all, "endCall")).toHaveLength(0);
  });
});

describe("rule 11: a 409 conflict on a create", () => {
  const reading = run([ask, failed("create", "conflict")]);
  const theirs = req({ id: second.id, requester: FRIEND, recipient: ME });

  it.each([
    ["their request to me: their card, nothing here", [req(), theirs], "none", null],
    ["my own open request", [req()], "refused", "open_request"],
    ["an accepted one", [yes], "refused", "conflict"],
    ["nothing", [], "refused", "conflict"],
  ])("reads the list and finds %s", (_name, found, phase, refusal) => {
    expect(reading.effects).toEqual([{ type: "readList", asked: expect.any(Number) }]);
    const done = run([listed(...found)], reading.state);
    expect(done.state).toMatchObject({ phase, refusal });
    expect(of(done.all, "join")).toHaveLength(0);
  });

  it("left while reading it, cancels nothing: the request is not this tap's", () => {
    expect(run([cancel, listed(req()), online], reading.state).all).toEqual([]);
  });
});

describe("rule 12: a block", () => {
  const blocked = (accountId: string): Given => ({ type: "blocked", accountId: accountId as typeof FRIEND });

  it("ends the waiting at once and cancels", () => {
    const done = run([blocked(FRIEND)], waiting);
    expect(done.state.phase).toBe("none");
    expect(done.effects).toEqual([{ type: "cancelRequest", requestId: req().id }]);
  });

  it("of somebody else changes nothing", () => {
    expect(run([blocked(ME)], waiting).state).toBe(waiting);
  });

  it("over 'already open' sends nothing", () => {
    const shown = run([ask, failed("create", "conflict"), listed(req())]).state;
    expect(run([blocked(FRIEND)], shown)).toMatchObject({ effects: [], state: { phase: "none" } });
  });
});
