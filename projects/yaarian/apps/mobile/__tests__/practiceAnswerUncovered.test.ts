// T-041 S7 P5a3: a card that comes into sight is not drawn on an old word when its length is over (F-T-041-2501, 2503).
// The real runtime of the asked person, with a stand-in joiner and server.
import { ApiError } from "../src/api/errors";
import type { PracticeCallApi } from "../src/calls/callApi";
import type { BlockListener } from "../src/calls/CallController";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerRuntime } from "../src/practice/AnswerRuntime";
import type { PracticeApi } from "../src/practice/practiceApi";
import { req } from "../test-support/askHarness";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";

const A = req({ requester: FRIEND, recipient: ME });
const B = {
  ...A, id: `treq_${"U".repeat(22)}`, createdAt: "2026-12-16T12:00:01.000Z", expiresAt: "2026-12-16T12:01:01.000Z",
} as typeof A;

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const status = new Map<string, string>([[A.id, "none"], [B.id, "none"]]);
  const sent: string[] = [];
  const net = { up: true, silent: false };
  const ask = <T>(what: string, act: () => T): Promise<T> => {
    sent.push(what);
    if (net.silent) return new Promise<T>((_, reject) => void clock.setTimer(() => reject(new ApiError("network", 0)), 10_000));
    if (!net.up) return Promise.reject(new ApiError("network", 0));
    return Promise.resolve().then(act);
  };
  const as = (of: typeof A) => ({ ...of, status: status.get(of.id)! }) as typeof A;
  const by = (id: string) => (id === A.id ? A : B);
  const name = (id: string) => (id === A.id ? "A" : "B");
  const api = {
    list: () => ask("list", () => [A, B].map(as).filter((of) => of.status === "pending")),
    one: (id: string) => ask(`one ${name(id)}`, () => as(by(id))),
    act: (id: string, action: string) => ask(`${action} ${name(id)}`, () => {
      if (status.get(id) !== "pending") throw new ApiError("conflict", 409);
      status.set(id, "closed");
      return as(by(id));
    }),
  } as unknown as PracticeApi;
  const server = { accept: (): Promise<unknown> => Promise.reject(new ApiError("not_found", 404)) };
  const calls = {
    accept: () => (sent.push("accept"), server.accept()), get: () => new Promise(() => undefined),
    end: () => Promise.resolve(),
  } as unknown as PracticeCallApi;
  let tapped: BlockListener = () => undefined;
  const runtime = createAnswerRuntime({
    api, calls, bus, selfId: ME, now: clock.now, setTimer: clock.setTimer,
    joiner: { join: () => undefined, busy: () => undefined, stop: () => null, close: () => undefined },
    readProfile: () => Promise.resolve({ handle: "x" }),
    subscribeBlocks: (listener) => {
      tapped = listener;
      return () => undefined;
    },
  });
  /** A block that the server has not answered yet. */
  const block = (accountId: string) => tapped(accountId, new Promise(() => undefined));
  const come = async (of: typeof A) => {
    status.set(of.id, "pending");
    bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request: of } as unknown as BusEvent);
    await settle();
  };
  const shown = () => runtime.snapshot().card?.id ?? null;
  /** A in front and B behind it. */
  const two = async () => {
    await settle();
    await come(A);
    await come(B);
  };
  return { clock, sent, net, status, server, runtime, come, two, shown, block };
}

const accepted = () => ({
  call: {
    id: `call_${"C".repeat(22)}`, kind: "practice", requestId: A.id, caller: FRIEND, callee: ME, language: "ur",
    state: "accepted", createdAt: A.createdAt, endsAt: "2026-12-16T12:30:00.000Z",
  },
  acceptedByThisSession: true,
});

describe("F-T-041-2501: what is uncovered after its length is read first", () => {
  it("a card that waited behind a text", async () => {
    const t = world();
    await t.two();
    t.runtime.yes(A.id); // A is gone: "This request is no longer open."
    await settle();
    expect(t.runtime.snapshot().text).toBe("no_longer_open");
    await elapse(t.clock, 60_000);
    t.status.set(B.id, "closed"); // its time is over; the event is lost
    await elapse(t.clock, 120_000);
    t.runtime.dismiss(A.id);
    expect(t.shown()).toBeNull();
    await elapse(t.clock, 1_000);
    expect(t.shown()).toBeNull();
  });

  it("a card behind Connecting, after Cancel", async () => {
    const t = world();
    await t.two();
    await elapse(t.clock, 50_000);
    t.server.accept = () => Promise.resolve(accepted());
    t.runtime.yes(A.id);
    await elapse(t.clock, 15_000);
    expect(t.runtime.snapshot().connecting).toBe(true);
    t.status.set(B.id, "closed");
    t.runtime.cancel();
    expect(t.shown()).toBeNull();
  });

  it("without a network, after a yes that failed", async () => {
    const t = world();
    await t.two();
    await elapse(t.clock, 45_000);
    t.net.up = false;
    t.server.accept = () => Promise.reject(new ApiError("network", 0));
    t.runtime.yes(A.id);
    await elapse(t.clock, 10_000);
    expect(t.runtime.snapshot().text).toBe("setup_failed");
    await elapse(t.clock, 25_000);
    t.status.set(B.id, "closed");
    t.runtime.dismiss(A.id);
    expect(t.shown()).toBeNull();
    await elapse(t.clock, 1_000);
    expect(t.shown()).toBeNull();
  });
});

describe("the other ways a card is uncovered", () => {
  it.each(["Not now", "a block", "its end"])("the one in front goes by %s: the next is read before it is drawn", async (how) => {
    const t = world();
    await settle();
    await t.come(A);
    await t.come({ ...B, requester: `acct_${"C".repeat(22)}` } as typeof A);
    await elapse(t.clock, 61_500);
    t.status.set(B.id, "closed"); // its time is over; the event is lost
    if (how === "Not now") t.runtime.notNow(A.id);
    else if (how === "a block") t.block(A.requester);
    else await t.come({ ...A, status: "closed" } as typeof A);
    expect(t.shown()).toBeNull();
  });

  it("a card that came while a text without a card was up", async () => {
    const t = world();
    await settle();
    await t.come(A);
    t.runtime.yes(A.id);
    await settle();
    await t.come(B);
    await elapse(t.clock, 90_000);
    t.status.set(B.id, "closed");
    t.runtime.dismiss(A.id);
    expect(t.shown()).toBeNull();
  });

  it("the cards at the end of a call's screen", async () => {
    const t = world();
    await t.two();
    t.runtime.callSlot("talking");
    await elapse(t.clock, 90_000);
    t.status.set(A.id, "closed");
    t.status.set(B.id, "closed");
    t.runtime.callSlot("free");
    expect(t.shown()).toBeNull();
  });
});

describe("F-T-041-2503: back to the front", () => {
  /** The app was stopped for ten minutes: no timer ran. */
  async function slept() {
    const t = world();
    await settle();
    await t.come(A);
    t.clock.skip(600_000);
    return t;
  }

  it("draws no card whose length is over until the server has answered", async () => {
    const t = await slept();
    t.status.set(A.id, "closed");
    t.net.silent = true;
    t.runtime.foreground();
    expect(t.shown()).toBeNull();
    await elapse(t.clock, 9_000);
    expect(t.shown()).toBeNull();
  });

  it("draws it again when the server says it is still open", async () => {
    const t = await slept();
    t.runtime.foreground();
    expect(t.shown()).toBeNull();
    await settle();
    expect(t.shown()).toBe(A.id);
  });

  it("leaves a card whose length is not over where it is", async () => {
    const t = world();
    await settle();
    await t.come(A);
    t.net.silent = true;
    t.runtime.foreground();
    expect(t.shown()).toBe(A.id);
  });
});
