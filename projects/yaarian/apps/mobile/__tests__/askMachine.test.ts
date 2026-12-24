// T-041 S7 P3: the asker's machine, sending and waiting (plan 2.1, rules 1 to 8). Pure: no timer, network or screen.
import type { TalkRequest } from "@yaarian/shared";

import { ASK_IDLE, next, type AskEffect, type AskInput, type AskState } from "../src/practice/askMachine";
import { FRIEND, INSTALL_ID, ME } from "../test-support/fixtures";

const ID = `treq_${"T".repeat(22)}`;
const CALL = `call_${"C".repeat(22)}`;
const KEY2 = "22222222-2222-4222-8222-222222222222";
const T0 = Date.parse("2026-12-16T12:00:00.000Z");
const req = (over: Partial<TalkRequest> = {}): TalkRequest => ({
  id: ID, kind: "practice", requester: ME, recipient: FRIEND, language: "ur", promptId: "practice_short",
  status: "pending", createdAt: "2026-12-16T12:00:00.000Z", expiresAt: "2026-12-16T12:01:00.000Z", ...over,
});
const yes = req({ status: "accepted", callId: CALL });
const closed = req({ status: "closed" });

type Given = AskInput extends infer I ? (I extends AskInput ? Omit<I, "now"> & { at?: number } : never) : never;

/** Feeds inputs; `at` is seconds after the start and stays until the next one. */
function run(inputs: readonly Given[], from: AskState = ASK_IDLE(ME)) {
  let at = 0;
  return inputs.reduce<{ state: AskState; effects: AskEffect[]; all: AskEffect[] }>(
    (before, { at: when, ...input }) => {
      at = when ?? at;
      const step = next(before.state, { ...input, now: T0 + at * 1000 } as AskInput);
      return { state: step.state, effects: [...step.effects], all: [...before.all, ...step.effects] };
    },
    { state: from, effects: [], all: [] },
  );
}

const ask: Given = { type: "ask", to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short", key: INSTALL_ID, at: 0 };
const replied = (request: TalkRequest): Given => ({ type: "reply", of: "create", request });
const read = (request: TalkRequest): Given => ({ type: "reply", of: "read", request });
const event = (request: TalkRequest): Given => ({ type: "event", request });
const failedCreate = (kind: "no_answer" | "server" | "conflict" | "unreadable", at?: number): Given => ({
  type: "failed", of: "create", failure: { kind }, ...(at === undefined ? {} : { at }),
});
const listed = (...requests: TalkRequest[]): Given => ({ type: "list", requests });
const timer = (kind: "retry" | "keyOld" | "read" | "slot", at?: number): Given => ({
  type: "timer", timer: kind, ...(at === undefined ? {} : { at }),
});
const slot = (value: "free" | "ringing" | "talking"): Given => ({ type: "callSlot", slot: value });
const of = <T extends AskEffect["type"]>(effects: AskEffect[], type: T) =>
  effects.filter((e): e is Extract<AskEffect, { type: T }> => e.type === type);
const delays = (effects: AskEffect[], name: string) => of(effects, "setTimer").filter((e) => e.timer === name).map((e) => e.delayMs / 1000);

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
  const twice = [ask, failedCreate("server"), timer("retry", 2), failedCreate("server")];

  it("repeats once after 2 s by itself, then says it was not sent; no waiting before", () => {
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
    expect(tried.effects).toEqual([{ type: "readList" }]);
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
    const tap = [ask, { type: "failed", of: "create", failure: { kind: "refused", word: "not_available" } } as Given];
    const done = run([...tap, ...tap, ...tap, ...tap, ...tap, ...tap, ask]);
    expect(of(done.all, "post")).toHaveLength(6);
  });
});

describe("rule 4: what the list says when the app is unsure", () => {
  const unsure = run([ask, failedCreate("no_answer"), timer("keyOld", 60)]);

  it.each([
    ["pending", req(), "waiting"],
    ["accepted", yes, "joining"],
  ])("a %s request that is this phone's", (_word, found, phase) => {
    expect(run([listed(found)], unsure.state).state.phase).toBe(phase);
  });

  it.each([
    ["nothing", []],
    ["another person's", [req({ recipient: ME, requester: FRIEND })]],
    ["another language", [req({ language: "en" })]],
    ["another sentence", [req({ promptId: "practice_together" })]],
    ["two that fit", [req(), req({ id: `treq_${"U".repeat(22)}` })]],
  ])("%s: not sent, nothing joined", (_name, found) => {
    const done = run([listed(...found)], unsure.state);
    expect(done.state.phase).toBe("notSent");
    expect(of(done.all, "join")).toHaveLength(0);
  });

  it("does not take a request this run had met before the tap", () => {
    const old = run([event(req()), ask, failedCreate("no_answer"), timer("keyOld", 60), listed(req())]);
    expect(old.state.phase).toBe("notSent");
  });

  it("after an unreadable reply an empty list is the usual ending, never 'not sent'", () => {
    expect(run([ask, failedCreate("unreadable"), listed()]).state.phase).toBe("noCall");
  });

  it("asks for the list again until it answers, and stays offline", () => {
    const done = run([{ type: "failed", of: "list", failure: { kind: "no_answer" } }, { type: "timer", timer: "list", at: 62 }], unsure.state);
    expect(done.effects).toEqual([{ type: "readList" }]);
    expect(done.state).toMatchObject({ phase: "unsure", offline: true });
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
      expect(done.effects).toEqual([{ type: "readOne", requestId: ID }]);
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
});

describe("rule 8: a yes counts, and is joined once", () => {
  const waiting = run([ask, replied(req())]).state;

  it("joins after the request's time is over", () => {
    const done = run([{ ...event(yes), at: 75 }], waiting);
    expect(done.effects).toEqual([{ type: "join", callId: CALL, requestId: ID, to: FRIEND, name: "chai_lover" }]);
  });

  it("a refused join is the usual ending, and a second yes does not join again", () => {
    const done = run([event(yes), { type: "joinRefused", callId: CALL }, event(yes)], waiting);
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
