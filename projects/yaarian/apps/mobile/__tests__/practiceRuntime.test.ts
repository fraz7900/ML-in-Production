// T-041 S7 P4a: the asker's runtime against a stand-in server. Nothing creates it yet; joining is P4b.
import type { TalkRequest } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { EventBus, type BusEvent } from "../src/events/bus";
import type { PracticeApi } from "../src/practice/practiceApi";
import { createPracticeRuntime, type AskJoiner, type JoinPort } from "../src/practice/PracticeRuntime";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL, ID, KEY2, req, yes } from "../test-support/askHarness";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, INSTALL_ID, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const CHOICE = { to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" } as const;
const offline = () => new ApiError("network", 0);
type Op = "create" | "one" | "list" | "act" | "end";

function world(keys: (string | null)[] = [INSTALL_ID, KEY2]) {
  const clock = new FakeClock();
  const sent: { op: Op; args: unknown; answer: ReturnType<typeof deferred<unknown>>; at: number }[] = [];
  const later = <T>(op: Op, args?: unknown): Promise<T> => {
    const answer = deferred<unknown>();
    sent.push({ op, args, answer, at: (clock.now() - START) / 1000 });
    return answer.promise as Promise<T>;
  };
  const START = clock.now();
  const api: PracticeApi = {
    create: (input) => later("create", input), one: (id) => later("one", id), list: () => later("list"),
    act: (id, action) => later("act", [id, action]), ownState: () => Promise.reject(new Error("not asked")), setRequests: () => Promise.reject(new Error("not asked")),
  };
  const bus = new EventBus();
  const joins: { callId: string; port: JoinPort; at: number }[] = [];
  const stops: string[] = [];
  let taken: Promise<unknown> | null = null;
  const joiner: AskJoiner = {
    join: (effect, port) => joins.push({ callId: effect.callId, port, at: (clock.now() - START) / 1000 }),
    stop: (callId) => {
      stops.push(callId);
      return taken;
    },
    online: jest.fn(),
    ends: () => Promise.resolve(),
    close: jest.fn(),
  };
  let wall = 0;
  const runtime = createPracticeRuntime({
    api, endCall: (callId) => later("end", callId), bus, selfId: ME, now: () => clock.now() + wall, setTimer: clock.setTimer,
    newKey: () => keys.shift() ?? null, joiner,
  });
  const of = (op: Op) => sent.filter((call) => call.op === op);
  const answer = async (op: Op, value: unknown, which = -1) => {
    of(op).at(which)!.answer.resolve(value);
    await settle();
  };
  const fail = async (op: Op, error: unknown = offline()) => {
    of(op).at(-1)!.answer.reject(error);
    await settle();
  };
  const publish = async (request: TalkRequest) => {
    bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request } as unknown as BusEvent);
    await settle();
  };
  const waiting = async () => {
    runtime.ask(CHOICE);
    await answer("create", req());
  };
  const phase = () => runtime.snapshot().phase;
  return {
    clock, sent, of, answer, fail, publish, waiting, phase, runtime, bus, joins, stops, joiner,
    take: (promise: Promise<unknown>) => (taken = promise),
    setBack: (ms: number) => (wall = -ms),
  };
}

describe("requests, reads and the yes", () => {
  it("sends one request with a fresh key and says what a screen needs, without a text", async () => {
    const t = world();
    expect(t.runtime.ask(CHOICE)).toBe(true);
    expect(t.of("create")[0]!.args).toEqual({ kind: "practice", to: FRIEND, language: "ur", promptId: "practice_short", idempotencyKey: INSTALL_ID });
    await t.answer("create", req());
    expect(t.runtime.snapshot()).toEqual({ phase: "waiting", to: FRIEND, name: "chai_lover", refusal: null, offline: false, canRetry: false });
  });

  it("sends nothing without a key", () => {
    const t = world([null]);
    expect(t.runtime.ask(CHOICE)).toBe(false);
    expect([t.sent, t.phase()]).toEqual([[], "none"]);
  });

  it("with both events lost and a yes at second 3, joins before second 20", async () => {
    const t = world();
    await t.waiting();
    for (let second = 0; second < 20 && t.joins.length === 0; second += 1) {
      await elapse(t.clock, 1_000);
      if (t.of("one").length === 1) await t.answer("one", yes);
    }
    expect(t.joins[0]).toMatchObject({ callId: CALL });
    expect(t.joins[0]!.at).toBeLessThan(20);
  });

  it("repeats without network and at once at `online`", async () => {
    const t = world();
    t.runtime.ask(CHOICE);
    await t.fail("create");
    expect(t.runtime.snapshot()).toMatchObject({ phase: "sending", offline: true });
    t.runtime.online();
    expect(t.of("create")).toHaveLength(2);
  });

  it("reads at once at `foreground`", async () => {
    const t = world();
    await t.waiting();
    t.runtime.foreground();
    expect(t.of("one")).toHaveLength(1);
  });

  it("offers 'Try again' after two 503 and sends it with the same key while that is young", async () => {
    const t = world();
    t.runtime.ask(CHOICE);
    await t.fail("create", new ApiError("internal", 503));
    await elapse(t.clock, 2_000);
    await t.fail("create", new ApiError("internal", 503));
    await t.answer("list", []); // F-T-041-2328: only a list without it says "not sent"
    expect(t.runtime.snapshot()).toMatchObject({ phase: "notSent", canRetry: true });
    t.runtime.retry();
    expect(t.of("create")[2]!.args).toMatchObject({ idempotencyKey: INSTALL_ID });
  });

  it("keeps its clock from going back", async () => {
    const t = world();
    t.runtime.ask(CHOICE);
    await elapse(t.clock, 3_000);
    t.setBack(3_600_000);
    await t.fail("create");
    await elapse(t.clock, 2_000);
    expect([t.of("create").length, t.of("list").length]).toEqual([2, 0]);
  });

  it("takes the server's events: a request it says is closed gets the usual ending", async () => {
    const t = world();
    await t.waiting();
    await t.publish(req({ status: "closed" }));
    expect(t.phase()).toBe("noCall");
  });

  it("keeps one timer of each name", async () => {
    const t = world();
    await t.waiting();
    const armed = t.clock.pendingTimers();
    t.runtime.foreground();
    await t.answer("one", req());
    expect(t.clock.pendingTimers()).toBe(armed);
  });

  it("forgets the name and the person when the session ends", async () => {
    const t = world();
    await t.waiting();
    t.runtime.close();
    expect(t.runtime.snapshot()).toMatchObject({ phase: "none", name: null, to: null });
  });

  it("gives every subscriber each change once", async () => {
    const t = world();
    const seen: string[] = [];
    const stop = t.runtime.subscribe((snapshot) => seen.push(snapshot.phase));
    await t.waiting();
    await t.publish(req());
    stop();
    t.runtime.cancel();
    expect(seen).toEqual(["sending", "waiting"]);
  });
});

describe("End and the join (P4b joins)", () => {
  const joining = async (t: ReturnType<typeof world>) => {
    await t.waiting();
    await t.publish(yes);
  };

  it("starts the 25 s net only when the controller holds the join", async () => {
    const t = world();
    await joining(t);
    await elapse(t.clock, 60_000);
    expect([t.phase(), t.of("end").length]).toEqual(["joining", 0]);
    t.joins[0]!.port.held();
    await elapse(t.clock, 24_000);
    expect(t.phase()).toBe("joining");
    await elapse(t.clock, 1_000);
    expect([t.phase(), t.of("end").length]).toEqual(["noCall", 1]);
  });

  it("passes on `joined` and `over`, silent or not", async () => {
    for (const [say, phase] of [["joined", "none"], [false, "noCall"], [true, "none"]] as const) {
      const t = world();
      await joining(t);
      if (say === "joined") t.joins[0]!.port.joined();
      else t.joins[0]!.port.over(say);
      expect([t.phase(), t.of("end").length]).toEqual([phase, 0]);
    }
  });

  it("lets the controller send the End of a join it holds, and waits for that one", async () => {
    const t = world();
    const its = deferred<unknown>();
    t.take(its.promise);
    await joining(t);
    t.runtime.cancel();
    t.runtime.ask(CHOICE);
    expect([t.stops, t.of("end").length, t.of("create").length]).toEqual([[CALL], 0, 1]);
    its.resolve(undefined);
    await settle();
    expect(t.of("create")).toHaveLength(2);
  });

  it.each([["answers 503", (t: ReturnType<typeof world>) => t.fail("end", new ApiError("internal", 503))], ["has no answer for 10 s", (t: ReturnType<typeof world>) => elapse(t.clock, 10_000)]])(
    "after a yes that comes too late sends one End, and goes on when it %s",
    async (_name, end) => {
      const t = world();
      await t.waiting();
      t.runtime.cancel();
      await t.publish(yes);
      await t.publish(yes);
      t.runtime.ask(CHOICE);
      expect([t.of("end").length, t.of("create").length]).toEqual([1, 1]);
      await end(t);
      expect([t.of("end").length, t.of("create").length, t.phase()]).toEqual([1, 2, "sending"]);
    },
  );

  it("ends and cancels nothing that this run did not send: after a restart, or on a second phone", async () => {
    const t = world();
    await t.publish(req());
    await t.publish(yes);
    t.bus.publish({ v: 1, eventId: "evt", type: "block.applied", accountId: FRIEND } as BusEvent);
    t.runtime.cancel();
    await elapse(t.clock, 120_000);
    await t.runtime.finish();
    expect(t.sent).toEqual([]);
  });

  it("takes a block of the person asked from the server's event", async () => {
    const t = world();
    await t.waiting();
    t.bus.publish({ v: 1, eventId: "evt", type: "block.applied", accountId: FRIEND } as BusEvent);
    expect([t.phase(), t.of("act")[0]!.args]).toEqual(["none", [ID, "cancel"]]);
  });
});

describe("sign-out and the end of the session", () => {
  const done = (work: Promise<void>) => {
    const state = { done: false };
    void work.then(() => (state.done = true));
    return state;
  };

  it("waits for the open POST and cancels what it tells", async () => {
    const t = world();
    t.runtime.ask(CHOICE);
    const out = done(t.runtime.finish());
    await t.answer("create", req());
    expect([t.of("act")[0]!.args, out.done]).toEqual([[ID, "cancel"], false]);
    await t.answer("act", req({ status: "cancelled" }));
    expect(out.done).toBe(true);
  });

  it("cancels a waiting request, reads the list when unsure, and ends an accepted one nobody is joining yet", async () => {
    const waiting = world();
    await waiting.waiting();
    void waiting.runtime.finish();
    expect(waiting.of("act")).toHaveLength(1);

    const unsure = world();
    unsure.runtime.ask(CHOICE);
    await unsure.fail("create", new ApiError("invalid_response", 200));
    void unsure.runtime.finish();
    await unsure.answer("list", [req()]);
    expect(unsure.of("act")[0]!.args).toEqual([ID, "cancel"]);

    const accepted = world();
    await accepted.waiting();
    await accepted.publish(yes);
    const out = done(accepted.runtime.finish());
    await accepted.answer("end", {});
    expect([accepted.stops, accepted.of("end").length, out.done]).toEqual([[CALL], 1, true]);
  });

  it("sends nothing for a join the controller holds: the calls end it", async () => {
    const t = world();
    await t.waiting();
    await t.publish(yes);
    t.joins[0]!.port.held();
    await t.runtime.finish();
    t.runtime.cancel();
    expect([t.stops, t.of("end"), t.of("act")]).toEqual([[], [], []]);
  });

  it("takes no tap once signing out", async () => {
    const t = world();
    await t.waiting();
    void t.runtime.finish();
    expect(t.runtime.ask(CHOICE)).toBe(false);
    expect(t.of("create")).toHaveLength(1);
  });

  it("is cut off after 5 s: every timer and answer is dropped", async () => {
    const t = world();
    const scope = new SessionScope({ api: {} as never, bus: t.bus, schedule: t.clock.setTimer });
    scope.owned("practice", () => t.runtime);
    t.runtime.ask(CHOICE);
    const drained = done(scope.drain());
    await elapse(t.clock, 5_000);
    expect([drained.done, t.phase(), t.clock.pendingTimers()]).toEqual([true, "none", 0]);
    await t.answer("create", req());
    await t.publish(yes);
    expect([t.sent.length, t.joins, t.phase()]).toEqual([1, [], "none"]);
    expect(t.joiner.close).toHaveBeenCalled();
  });

  it("writes no log line", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => jest.spyOn(console, name));
    const t = world();
    await t.waiting();
    await t.publish(yes);
    t.joins[0]!.port.over(false);
    t.runtime.ask(CHOICE);
    await t.fail("create", new Error("secret"));
    t.runtime.close();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe("F-T-041-2347, 2356: every failure is told, every door does its part", () => {
  const refusedAsOpen = async () => {
    const t = world();
    t.runtime.ask(CHOICE);
    await t.fail("create", new ApiError("conflict", 409));
    await t.answer("list", [req({ id: `treq_${"O".repeat(22)}`, recipient: "acct_EEEEEEEEEEEEEEEEEEEEEE" as never })]);
    return t;
  };

  it("a failed read", async () => {
    const t = world();
    await t.waiting();
    await elapse(t.clock, 5_000);
    await t.fail("one");
    expect(t.runtime.snapshot().offline).toBe(true);
  });

  it("a failed list", async () => {
    const t = world();
    t.runtime.ask(CHOICE);
    await t.fail("create", new ApiError("conflict", 409));
    await t.fail("list");
    expect(t.runtime.snapshot()).toMatchObject({ phase: "unsure", offline: true });
  });

  it("a failed cancel is tried again", async () => {
    const t = world();
    await t.waiting();
    t.runtime.cancel();
    await t.fail("act");
    await elapse(t.clock, 1_000);
    expect(t.of("act")).toHaveLength(2);
  });

  it("a `received` event is heard too", async () => {
    const t = world();
    await t.waiting();
    t.bus.publish({ v: 1, eventId: "evt", type: "talk.request.received", request: yes } as unknown as BusEvent);
    await settle();
    expect(t.joins).toHaveLength(1);
  });

  it("`foreground` is not `online`: it does not send a create again before its pause", async () => {
    const t = world();
    t.runtime.ask(CHOICE);
    await t.fail("create");
    t.runtime.foreground();
    expect(t.of("create")).toHaveLength(1);
  });

  it("`dismiss` closes an ending, and `cancelOpen` cancels the open request", async () => {
    const t = await refusedAsOpen();
    t.runtime.cancelOpen();
    expect(t.of("act")[0]!.args).toEqual([`treq_${"O".repeat(22)}`, "cancel"]);
    const closed = await refusedAsOpen();
    closed.runtime.dismiss();
    expect(closed.phase()).toBe("none");
  });

  it("an End without an answer leaves no timer behind at close", async () => {
    const t = world();
    await t.waiting();
    await t.publish(yes);
    t.runtime.cancel();
    expect(t.of("end")).toHaveLength(1);
    t.runtime.close();
    expect(t.clock.pendingTimers()).toBe(0);
  });
});
