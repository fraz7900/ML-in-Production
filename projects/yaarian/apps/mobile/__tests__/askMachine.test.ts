// T-041 S7 P3a: the asker's machine, sending (plan 2.1, rules 1 to 4). Pure: no timer, network or screen.
import { ask, delays, event, failedCreate, KEY2, listed, of, replied, req, run, timer, yes, type Given } from "../test-support/askHarness";
import { FRIEND, INSTALL_ID, ME } from "../test-support/fixtures";

describe("rule 1: one key for one tap, old after 60 s", () => {
  it("posts the choice with the key and repeats with the same one", () => {
    const done = run([ask, failedCreate("no_answer"), timer("retry", 2)]);
    const bodies = of(done.all, "post").map((p) => p.body);
    expect(bodies).toEqual([
      { kind: "practice", to: FRIEND, language: "ur", promptId: "practice_short", idempotencyKey: INSTALL_ID },
      bodies[0],
    ]);
  });

  it.each([
    ["the timer fired", [timer("keyOld", 1)]],
    ["the clock says 60 s", [timer("retry", 60)]],
    ["the clock went backwards", [timer("retry", -1)]],
  ])("reads the list instead of sending when %s", (_why, inputs) => {
    const done = run([ask, failedCreate("no_answer"), ...inputs]);
    expect(done.state.phase).toBe("unsure");
    expect(of(done.all, "post")).toHaveLength(1);
    expect(of(done.all, "readList")).toHaveLength(1);
  });
});

describe("rule 2: 503", () => {
  // F-T-041-2328: the list is read after the second 503, and only a list without it says "not sent".
  const twice = [ask, failedCreate("server"), timer("retry", 2), failedCreate("server"), listed()];

  it("repeats once after 2 s by itself, then, after the list, says it was not sent", () => {
    expect(delays(run([ask, failedCreate("server")]).all, "retry")).toEqual([2]);
    const done = run(twice);
    expect(done.state.phase).toBe("notSent");
    expect(of(done.all, "post")).toHaveLength(2);
  });

  it("503, then 201: waiting, and no error left", () => {
    const done = run([ask, failedCreate("server"), timer("retry", 2), replied(req())]);
    expect(done.state).toMatchObject({ phase: "waiting", offline: false, refusal: null });
  });

  it("try again posts once more with the same key while it is fresh", () => {
    const done = run([...twice, { type: "retry", key: KEY2, at: 30 }, failedCreate("server"), timer("retry", 32)]);
    expect(of(done.all, "post").map((p) => p.body.idempotencyKey)).toEqual(Array(4).fill(INSTALL_ID));
  });

  it("try again with an old key reads the list first, then posts the new key", () => {
    const tried = run([...twice, { type: "retry", key: KEY2, at: 61 }]);
    expect(tried.effects).toEqual([{ type: "readList", asked: expect.any(Number) }]);
    expect(of(run([listed()], tried.state).effects, "post")[0]!.body.idempotencyKey).toBe(KEY2);
    expect(run([listed(req())], tried.state).state.phase).toBe("waiting");
  });
});

describe("rule 3: no network", () => {
  it("pauses 2, 4, 8, 8 s, repeats at online, and sends at most 6 a minute", () => {
    const lost = failedCreate("no_answer");
    const five = [ask, lost, timer("retry", 2), lost, timer("retry", 6), lost, timer("retry", 14), lost, timer("retry", 22), lost];
    expect(delays(run(five).all, "retry")).toEqual([2, 4, 8, 8, 8]);
    const done = run([...five, { type: "online", at: 23 }, lost, { type: "online", at: 24 }]);
    expect(of(done.all, "post")).toHaveLength(6);
    expect(done.state).toMatchObject({ phase: "sending", offline: true });
  });

  it("the limit holds across taps", () => {
    const tap: Given[] = [ask, { type: "failed", of: "create", failure: { kind: "refused", word: "not_available" } }];
    const done = run([...tap, ...tap, ...tap, ...tap, ...tap, ...tap, ask]);
    expect(of(done.all, "post")).toHaveLength(6);
    // The seventh tap is only held back: its first send goes out when the minute allows it.
    expect(delays(done.effects, "retry")).toEqual([10]);
    // F-T-041-2144: the minute is counted by timers, so the first create's own timer frees its place.
    expect(of(run([timer("quota0", 60), timer("retry", 60)], done.state).effects, "post")).toHaveLength(1);
  });
});

describe("rule 4:what the list says when the app is unsure", () => {
  const unsure = run([ask, failedCreate("no_answer"), timer("keyOld", 60)]);

  it.each([
    ["pending", req(), "waiting"],
    ["accepted", yes, "joining"],
  ])("a %s request that is this phone's", (_word, found, phase) => {
    expect(run([listed(found)], unsure.state).state.phase).toBe(phase);
  });

  it.each([
    ["nothing", []],
    ["another requester's", [req({ requester: `acct_${"Z".repeat(22)}` })]],
    ["to another person", [req({ recipient: ME, requester: FRIEND })]],
    ["another language", [req({ language: "en" })]],
    ["another sentence", [req({ promptId: "practice_together" })]],
    ["two that fit", [req(), req({ id: `treq_${"U".repeat(22)}` })]],
  ])("%s: not sent", (_name, found) => {
    expect(run([listed(...found)], unsure.state).state.phase).toBe("notSent");
  });

  it("does not take a request this run had met before the tap", () => {
    const old = run([event(req()), ask, failedCreate("no_answer"), timer("keyOld", 60), listed(req())]);
    expect(old.state.phase).toBe("notSent");
  });

  it("after an unreadable reply an empty list is the usual ending, never 'not sent'", () => {
    expect(run([ask, failedCreate("unreadable"), listed()]).state.phase).toBe("noCall");
  });

  it("asks for the list again until it answers, and stays offline", () => {
    const lost: Given = { type: "failed", of: "list", failure: { kind: "no_answer" } };
    expect(delays(run([lost], unsure.state).effects, "list")).toEqual([2]);
    const done = run([lost, timer("list", 62)], unsure.state);
    expect(done.effects).toEqual([{ type: "readList", asked: expect.any(Number) }]);
    expect(done.state).toMatchObject({ phase: "unsure", offline: true });
  });
});
