// T-041 S7 P4a: the asker's runtime against a stand-in server. Nothing creates it yet.
import type { TalkRequest } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { EventBus, type BusEvent } from "../src/events/bus";
import type { PracticeApi } from "../src/practice/practiceApi";
import { createPracticeRuntime } from "../src/practice/PracticeRuntime";
import { ID, KEY2, req, yes } from "../test-support/askHarness";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, INSTALL_ID, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const CHOICE = { to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" } as const;
const offline = () => new ApiError("network", 0);
type Op = "create" | "one" | "list" | "act";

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
    act: (id, action) => later("act", [id, action]), ownState: () => Promise.reject(new Error("not asked")),
  };
  const bus = new EventBus();
  let wall = 0;
  const runtime = createPracticeRuntime({
    api, bus, selfId: ME, now: () => clock.now() + wall, setTimer: clock.setTimer,
    newKey: () => keys.shift() ?? null,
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
    clock, sent, of, answer, fail, publish, waiting, phase, runtime, bus,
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

describe("what is never touched, and the end of the session", () => {
  const block = { v: 1, eventId: "evt", type: "block.applied", accountId: FRIEND } as BusEvent;

  it("cancels nothing that this run did not send: after a restart, or on a second phone", async () => {
    const t = world();
    await t.publish(req());
    await t.publish(yes);
    t.bus.publish(block);
    t.runtime.cancel();
    await elapse(t.clock, 120_000);
    await t.runtime.finish();
    expect(t.sent).toEqual([]);
  });

  it("takes a block of the person asked from the server's event", async () => {
    const t = world();
    await t.waiting();
    t.bus.publish(block);
    expect([t.phase(), t.of("act")[0]!.args]).toEqual(["none", [ID, "cancel"]]);
  });

  it("drops every timer and answer at `close`, and writes no log line", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => jest.spyOn(console, name));
    const t = world();
    t.runtime.ask(CHOICE);
    await t.fail("create", new Error("secret"));
    t.runtime.ask(CHOICE);
    t.runtime.close();
    expect([t.clock.pendingTimers(), t.phase()]).toEqual([0, "none"]);
    await t.answer("create", req());
    await t.publish(yes);
    expect([t.sent.length, t.phase()]).toEqual([2, "none"]);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
