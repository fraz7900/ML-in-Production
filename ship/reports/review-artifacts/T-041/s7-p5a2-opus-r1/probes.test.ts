// Review of T-041 S7 P5a2: the real runtime of the asked person with a stand-in joiner and server.
// A name that begins with OPEN is a case that the code at 8194c503 does not hold.
import { ApiError } from "../src/api/errors";
import type { PracticeCallApi } from "../src/calls/callApi";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerRuntime } from "../src/practice/AnswerRuntime";
import type { PracticeApi } from "../src/practice/practiceApi";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import { ID, req } from "../test-support/askHarness";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";

const A = req({ requester: FRIEND, recipient: ME });
const B = { ...A, id: `treq_${"U".repeat(22)}`, createdAt: "2026-12-16T12:00:01.000Z", expiresAt: "2026-12-16T12:01:01.000Z" } as typeof A;

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const status = new Map<string, string>([[A.id, "pending"], [B.id, "pending"]]);
  const sent: string[] = [];
  const net = { up: true, silent: false };
  const ask = <T>(what: string, act: () => T): Promise<T> => {
    sent.push(what);
    if (net.silent) return new Promise<T>((_, reject) => void clock.setTimer(() => reject(new ApiError("network", 0)), 10_000));
    if (!net.up) return Promise.reject(new ApiError("network", 0));
    return Promise.resolve().then(act);
  };
  const as = (r: typeof A) => ({ ...r, status: status.get(r.id)! }) as typeof A;
  const api = {
    create: () => Promise.reject(new Error("no")), ownState: () => Promise.reject(new Error("no")),
    list: () => ask("list", () => [A, B].map(as).filter((r) => r.status === "pending")),
    one: (id: string) => ask(`one ${id === A.id ? "A" : "B"}`, () => as(id === A.id ? A : B)),
    act: (id: string, action: string) => ask(`${action} ${id === A.id ? "A" : "B"}`, () => {
      if (status.get(id) !== "pending") throw new ApiError("conflict", 409);
      status.set(id, "closed");
      return as(id === A.id ? A : B);
    }),
  } as unknown as PracticeApi;
  let accept: () => Promise<never> = () => Promise.reject(new ApiError("not_found", 404));
  const calls = { accept: () => (sent.push("accept"), accept()), get: () => new Promise(() => undefined), end: () => (sent.push("end"), Promise.resolve()) } as unknown as PracticeCallApi;
  status.set(A.id, "none"); status.set(B.id, "none");
  const runtime = createAnswerRuntime({
    api, calls, bus, selfId: ME, now: clock.now, setTimer: clock.setTimer,
    joiner: { join: () => undefined, busy: () => undefined, stop: () => null, close: () => undefined },
    readProfile: () => Promise.resolve({ handle: "x" }), subscribeBlocks: () => () => undefined,
  });
  const come = async (r: typeof A) => {
    status.set(r.id, "pending");
    bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request: r } as unknown as BusEvent);
    await settle();
  };
  const shown = () => runtime.snapshot().card?.id ?? null;
  return { clock, sent, net, status, runtime, come, shown, onAccept: (f: typeof accept) => (accept = f) };
}

it("OPEN: a card that waited behind a text until long after its length is not drawn before a read (both events lost)", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await t.come(B);
  t.runtime.yes(A.id); // A is gone: "This request is no longer open."
  await settle();
  expect(t.runtime.snapshot().text).toBe("no_longer_open");
  await elapse(t.clock, 60_000);
  t.status.set(B.id, "closed"); // its time is over; the event is lost
  await elapse(t.clock, 120_000); // the text stays up
  const before = t.sent.length;
  t.runtime.dismiss(A.id);
  const atOnce = t.shown() === B.id;
  await settle();
  const model = createPracticeCard(t.runtime, t.clock.setTimer);
  model.start();
  await elapse(t.clock, 1_000);
  const second = t.shown() === B.id;
  t.runtime.yes(B.id);
  await settle();
  process.stdout.write(`dead card at Close: ${atOnce}, a second later: ${second}, sent since Close: ${JSON.stringify(t.sent.slice(before))}\n`);
  expect([atOnce, second]).toEqual([false, false]);
});

it("OPEN: the same behind Connecting: Cancel after the next card's length brings a dead card", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await t.come(B);
  await elapse(t.clock, 50_000);
  const call = { id: `call_${"C".repeat(22)}`, kind: "practice", requestId: A.id, caller: FRIEND, callee: ME, language: "ur", state: "accepted",
    createdAt: A.createdAt, endsAt: "2026-12-16T12:30:00.000Z" };
  t.onAccept(() => Promise.resolve({ call, acceptedByThisSession: true } as never));
  t.runtime.yes(A.id);
  await elapse(t.clock, 15_000); // the join (20 s at most) is still out; the server closed B at the yes
  expect(t.runtime.snapshot().connecting).toBe(true);
  t.status.set(B.id, "closed");
  const before = t.sent.length;
  t.runtime.cancel();
  const drawn = t.shown() === B.id;
  process.stdout.write(`dead card at Cancel: ${drawn}, sent: ${JSON.stringify(t.sent.slice(before))}\n`);
  expect(drawn).toBe(false);
});

it("OPEN: the network goes, my yes fails, I close the text later: the next card, long dead, stands with both answers", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await t.come(B);
  await elapse(t.clock, 45_000);
  t.net.up = false;
  t.onAccept(() => Promise.reject(new ApiError("network", 0)));
  t.runtime.yes(A.id);
  await elapse(t.clock, 10_000);
  expect(t.runtime.snapshot().text).toBe("setup_failed");
  await elapse(t.clock, 25_000); // 80 s: B ended at 61 s
  t.status.set(B.id, "closed");
  t.runtime.dismiss(A.id);
  let stood = 0;
  while (t.shown() === B.id && stood < 300) { await elapse(t.clock, 1_000); stood += 1; }
  process.stdout.write(`offline: the dead card stands for ${stood} s after Close\n`);
  expect(stood).toBe(0);
});

it("OPEN?: the phone was asleep for ten minutes with a card up: what stands there on return, before the list has answered", async () => {
  const t = world();
  await settle();
  await t.come(A);
  t.clock.skip(600_000); // no timer runs while the app is stopped
  t.status.set(A.id, "closed");
  t.net.silent = true;
  t.runtime.foreground();
  const atOnce = t.shown() === A.id;
  await elapse(t.clock, 9_000);
  process.stdout.write(`on return: dead card at once ${atOnce}, 9 s later on a bad network ${t.shown() === A.id}, sent ${JSON.stringify(t.sent)}\n`);
  expect(atOnce).toBe(false);
});

it("a list asked for before a ring and answered after it: its new request is drawn on that old word", async () => {
  const t = world();
  await settle();
  const heard = t.runtime.listStarted();
  t.runtime.callSlot("ringing");
  await elapse(t.clock, 3_000);
  t.runtime.callSlot("free");
  t.status.set(A.id, "pending");
  heard([A]);
  await settle();
  process.stdout.write(`a card on a list older than the ring: ${t.shown() === A.id}\n`);
});

it("a text up for a short time: the next card, still within its length, comes without a read and is read at its end", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await t.come(B);
  t.runtime.yes(A.id);
  await settle();
  await elapse(t.clock, 5_000);
  t.runtime.dismiss(A.id);
  expect(t.shown()).toBe(B.id);
  t.status.set(B.id, "closed");
  await elapse(t.clock, 57_100);
  expect(t.shown()).toBeNull();
});

it("no network at all: reads stop, the card goes, and online brings a living one back", async () => {
  const t = world();
  await settle();
  await t.come(A);
  t.net.up = false;
  await elapse(t.clock, 300_000);
  const reads = t.sent.filter((s) => s === "one A").length;
  expect([t.shown(), reads]).toEqual([null, 6]);
  t.net.up = true;
  t.runtime.online();
  await settle();
  expect(t.shown()).toBe(A.id);
});

it("a card hidden by a ring, no network: nothing is shown, one read at a time; when the network is back it comes by itself", async () => {
  const t = world();
  await settle();
  await t.come(A);
  t.runtime.callSlot("ringing");
  t.net.silent = true;
  t.runtime.callSlot("free");
  await elapse(t.clock, 25_000);
  expect(t.shown()).toBeNull();
  process.stdout.write(`${JSON.stringify(t.sent)}\n`);
  t.net.silent = false;
  await elapse(t.clock, 20_000);
  expect(t.shown()).toBe(A.id);
});

it("rings one after the other while a read hangs: never two reads out, and the card comes", async () => {
  const t = world();
  await settle();
  await t.come(A);
  t.net.silent = true;
  for (let i = 0; i < 5; i += 1) { t.runtime.callSlot("ringing"); t.runtime.callSlot("free"); await elapse(t.clock, 500); }
  expect(t.sent.filter((s) => s === "one A")).toHaveLength(1);
  t.net.silent = false;
  await elapse(t.clock, 10_000);
  expect(t.shown()).toBe(A.id);
});

it("nothing is read after sign-out, nor after a block", async () => {
  const t = world();
  await settle();
  await t.come(A);
  void t.runtime.finish();
  const n = t.sent.length;
  await elapse(t.clock, 200_000);
  t.runtime.close();
  await elapse(t.clock, 200_000);
  expect(t.sent).toHaveLength(n);
});

it("Not now with online in every pause: three declines at most, all for the one request", async () => {
  const t = world();
  await settle();
  await t.come(A);
  await t.come(B);
  t.net.up = false;
  t.runtime.notNow(A.id);
  await settle();
  for (let i = 0; i < 12; i += 1) { t.runtime.online(); await settle(); await elapse(t.clock, 400); }
  expect(t.sent.filter((s) => s.startsWith("decline"))).toEqual(["decline A", "decline A", "decline A"]);
  expect(ID).toBe(A.id);
});
