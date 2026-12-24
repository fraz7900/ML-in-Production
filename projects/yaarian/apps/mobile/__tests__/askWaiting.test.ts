// T-041 S7 P3b: the asker's machine, waiting and the yes (plan 2.1, rules 5 to 8, and a friend's ring).
import { ask, CALL, closed, delays, event, ID, of, read, replied, req, run, slot, timer, yes } from "../test-support/askHarness";
import { FRIEND } from "../test-support/fixtures";

describe("rule 7: a final word stays, whatever the order", () => {
  const orders = <T>(items: T[]): T[][] =>
    items.length < 2 ? [items] : items.flatMap((item, i) => orders(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]));

  it.each([["accepted", yes, "joining", 1], ["closed", closed, "noCall", 0]] as const)(
    "%s by event, a pending reply and a pending read, in every order",
    (_word, final, phase, joins) => {
      for (const order of orders([event(final), replied(req()), read(req())])) {
        const done = run([ask, ...order]);
        expect(done.state.phase).toBe(phase);
        expect(of(done.all, "join")).toHaveLength(joins);
      }
    },
  );

  it("keeps the first final word", () => {
    expect(run([ask, replied(req()), event(closed), event(yes)]).state.phase).toBe("noCall");
  });
});

describe("rules 5 and 6: when to read, and the clock ends nothing", () => {
  const readTimes = (skewSeconds: number) => {
    let done = run([{ ...ask, at: skewSeconds }, replied(req())]);
    const times: number[] = [];
    let at = 0;
    while (times.length < 20) {
      at += delays(done.effects, "read")[0]!;
      times.push(at);
      done = run([timer("read", skewSeconds + at)], done.state);
      expect(done.effects).toEqual([{ type: "readOne", requestId: ID, asked: expect.any(Number) }]);
      done = run([{ ...read(req()), at: skewSeconds + at }], done.state);
    }
    return { times, state: done.state };
  };

  it("reads at 5 s, every 10 s, 2 s after the end, ten times every 2 s, then every 10 s; a wrong clock changes nothing", () => {
    for (const skew of [0, 300, -300]) {
      const { times, state } = readTimes(skew);
      expect(times).toEqual([5, 15, 25, 35, 45, 55, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82, 92, 102, 112]);
      expect(state.phase).toBe("waiting");
    }
  });

  it("does not count the length anew at a later read, and holds every delay between 2 and 10 s", () => {
    const started = run([ask, replied(req())]).state;
    expect(delays(run([read(req()), read(req()), timer("read", 61), read(req())], started).effects, "read")).toEqual([2]);
    expect(delays(run([{ ...read(req()), at: -999 }], started).effects, "read")).toEqual([10]);
  });

  it("reads once at a time, and at once at online and foreground", () => {
    const started = run([ask, replied(req())]).state;
    const done = run([{ type: "foreground", at: 1 }, { type: "online" }, timer("read")], started);
    expect(of(done.all, "readOne")).toHaveLength(1);
  });

  it("goes on reading after a failed read, and ends when the request is not found", () => {
    const reading = run([ask, replied(req()), timer("read", 5)]).state;
    const lost = run([{ type: "failed", of: "read", requestId: ID, failure: { kind: "no_answer" } }], reading);
    expect(lost.state).toMatchObject({ phase: "waiting", offline: true });
    expect(delays(lost.effects, "read")).toHaveLength(1);
    expect(run([{ type: "failed", of: "read", requestId: ID, failure: { kind: "not_found" } }], reading).state.phase).toBe("noCall");
  });
});

describe("rule 8: a yes counts, and is joined once", () => {
  const waiting = run([ask, replied(req())]).state;

  it("joins after the request's time is over", () => {
    const done = run([{ ...event(yes), at: 75 }], waiting);
    expect(of(done.effects, "join")).toEqual([{ type: "join", callId: CALL, requestId: ID, to: FRIEND, name: "chai_lover" }]);
  });

  it("a refused join is the usual ending, and a second yes does not join again", () => {
    const done = run([event(yes), { type: "joinOver", callId: CALL, silent: false }, event(yes)], waiting);
    expect(done.state.phase).toBe("noCall");
    expect(of(done.all, "join")).toHaveLength(1);
  });

  it("is finished once joined", () => {
    expect(run([event(yes), { type: "joined", callId: CALL }], waiting).state.phase).toBe("none");
  });

  it.each(["ringing", "talking"] as const)("waits 10 s for a %s phone and joins when it is free", (busy) => {
    const held = run([slot(busy), event(yes)], waiting);
    expect(of(held.all, "join")).toHaveLength(0);
    expect(delays(held.effects, "slot")).toEqual([10]);
    expect(of(run([slot("free")], held.state).effects, "join")).toHaveLength(1);
  });

  // F-T-041-2152 changed this rule: it was "waits again and joins a second time".
  it("sends no second join when the phone turns busy before the join is done", () => {
    const sent = run([event(yes), slot("ringing")], waiting);
    expect(delays(sent.effects, "slot")).toEqual([]);
    expect(of(run([slot("free")], sent.state).effects, "join")).toHaveLength(0);
  });

  it("gives up when the phone stays busy: silent in a call, the usual ending under a ring", () => {
    expect(run([slot("talking"), event(yes), timer("slot")], waiting).state.phase).toBe("none");
    expect(run([slot("ringing"), event(yes), timer("slot")], waiting).state.phase).toBe("noCall");
  });
});

describe("a friend rings while the asker waits (question 2a)", () => {
  const waiting = run([ask, replied(req())]).state;

  it.each([
    ["closed in a call: silent", [slot("talking"), event(closed)], "none"],
    ["closed during a ring that is accepted: silent", [slot("ringing"), event(closed), slot("talking"), slot("free")], "none"],
    ["closed during a ring that is declined: shown", [slot("ringing"), event(closed), slot("free")], "noCall"],
    ["closed, then closed again by Close", [event(closed), { type: "cancel" }], "none"],
  ] as const)("%s", (_name, inputs, phase) => {
    expect(run(inputs, waiting).state.phase).toBe(phase);
  });
});

it("changes nothing in place", () => {
  const state = run([ask, replied(req())]).state;
  const copy = JSON.parse(JSON.stringify(state)) as unknown;
  run([slot("ringing"), event(yes), slot("free"), { type: "joined", callId: CALL }], state);
  expect(state).toEqual(copy);
});
