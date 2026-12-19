// T-023 slice 1 round 2, Opus second review: adversarial schedules against src/sync/resource.ts and ConsentSync.
// Each test states the property it checks. A failing test is a finding; a passing one is evidence.
import type { CallConsentState } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { Resource, VERIFY_WAIT_MS } from "../src/sync/resource";
import { ConsentSync } from "../src/viewmodel/consentSync";
import { FRIENDSHIP } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const state = (mine: boolean, mutual = false, warmedUp = true): CallConsentState => ({ friendshipId: FRIENDSHIP, warmedUp, mine, mutual }) as CallConsentState;
const tick = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
const OFFLINE = () => new ApiError("network", 0);

function fakeApi() {
  const puts: { enabled: boolean; answer: ReturnType<typeof deferred<CallConsentState>> }[] = [];
  const gets: { answer: ReturnType<typeof deferred<CallConsentState>> }[] = [];
  const api = {
    getCallConsent: jest.fn(() => {
      const answer = deferred<CallConsentState>();
      gets.push({ answer });
      return answer.promise;
    }),
    setCallConsent: jest.fn((input: { friendshipId: string; enabled: boolean }) => {
      const answer = deferred<CallConsentState>();
      puts.push({ enabled: input.enabled, answer });
      return answer.promise;
    }),
  };
  return { api, puts, gets };
}

async function loaded(initial: CallConsentState, fake = fakeApi()) {
  const sync = new ConsentSync(fake.api as never, FRIENDSHIP);
  const loading = sync.load();
  fake.gets.at(-1)!.answer.resolve(initial);
  await loading;
  return { ...fake, sync };
}

/** An API that rejects every request at once (the device is offline). */
function offlineApi() {
  const calls = { gets: 0, puts: 0 };
  let online = true;
  const api = {
    getCallConsent: jest.fn(async () => {
      calls.gets += 1;
      if (online) return state(false);
      throw OFFLINE();
    }),
    setCallConsent: jest.fn(async () => {
      calls.puts += 1;
      throw OFFLINE();
    }),
  };
  return { api, calls, goOffline: () => (online = false) };
}

afterEach(() => jest.useRealTimers());

describe("R2-1 a hung verification never lets its late, older answer overwrite the disable sent after the 5 s bound", () => {
  it("late mutual ON from the hung read is discarded; the disable reply and then a fresh read decide", async () => {
    jest.useFakeTimers();
    const t = await loaded(state(false));
    t.sync.flip(true);
    t.sync.flip(false);
    t.puts[0]!.answer.reject(OFFLINE()); // ambiguous enable
    await jest.advanceTimersByTimeAsync(0);
    expect(t.gets).toHaveLength(2); // verification read, hangs
    await jest.advanceTimersByTimeAsync(VERIFY_WAIT_MS);
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]);
    t.gets[1]!.answer.resolve(state(true, true)); // late: captured before the disable
    await jest.advanceTimersByTimeAsync(0);
    expect(t.sync.getSnapshot().view).toMatchObject({ checked: false, note: null, canCall: false });
    t.puts[1]!.answer.resolve(state(false));
    await jest.advanceTimersByTimeAsync(0);
    expect(t.sync.getSnapshot()).toMatchObject({ server: state(false), checking: true, view: { canCall: false } });
    expect(t.gets).toHaveLength(3);
    t.gets[2]!.answer.resolve(state(false));
    await jest.advanceTimersByTimeAsync(0);
    expect(t.sync.getSnapshot()).toMatchObject({ server: state(false), checking: false, desired: null });
  });

  it("the disable waits at most VERIFY_WAIT_MS after the read started, not after the flip", async () => {
    jest.useFakeTimers();
    const t = await loaded(state(false));
    t.sync.flip(true);
    t.puts[0]!.answer.reject(OFFLINE());
    await jest.advanceTimersByTimeAsync(0);
    expect(t.gets).toHaveLength(2); // hangs
    await jest.advanceTimersByTimeAsync(4_900);
    t.sync.flip(false); // shown ON (optimistic? no: confirmed OFF, so the user re-asserts OFF over an unverified state)
    t.sync.flip(true);
    t.sync.flip(false);
    await jest.advanceTimersByTimeAsync(99);
    expect(t.puts).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]); // the absolute OFF goes out at 5 s
  });

  it("after the bound expired, a later flip is not held again by the same hung read", async () => {
    jest.useFakeTimers();
    const t = await loaded(state(true, true));
    t.sync.onEvent(state(false)); // my other device disabled: a hint, verification read hangs
    await jest.advanceTimersByTimeAsync(0);
    expect(t.gets).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(VERIFY_WAIT_MS + 10_000);
    t.sync.flip(false);
    await jest.advanceTimersByTimeAsync(0);
    expect(t.puts.map((put) => put.enabled)).toEqual([false]);
  });
});

describe("R2-2 retries stay bounded offline", () => {
  it("detached with queued flips: a handful of requests in 10 minutes, no spin", async () => {
    jest.useFakeTimers();
    const o = offlineApi();
    const sync = new ConsentSync(o.api as never, FRIENDSHIP);
    await sync.load();
    o.goOffline();
    sync.flip(true);
    sync.flip(false);
    sync.flip(true);
    sync.flip(false);
    sync.dispose();
    await jest.advanceTimersByTimeAsync(600_000);
    expect(o.calls.puts).toBeLessThanOrEqual(2);
    expect(o.calls.gets).toBeLessThanOrEqual(4); // first load + at most a few verification reads, then nothing while idle and detached
  });

  it("attached and uncertain: verification reads follow 1 s doubling to 30 s (about 25 in 10 minutes)", async () => {
    jest.useFakeTimers();
    const o = offlineApi();
    const sync = new ConsentSync(o.api as never, FRIENDSHIP);
    await sync.load();
    o.goOffline();
    sync.flip(true);
    await jest.advanceTimersByTimeAsync(600_000);
    expect(o.calls.puts).toBe(1);
    expect(o.calls.gets).toBeGreaterThan(5);
    expect(o.calls.gets).toBeLessThanOrEqual(1 + 26);
  });

  it("ten disagreeing hints whose reads keep disagreeing never start more reads than events (no read storm)", async () => {
    const t = await loaded(state(false));
    for (let i = 0; i < 10; i += 1) {
      t.sync.onEvent(state(i % 2 === 0, false));
      await tick();
    }
    const before = t.gets.length;
    expect(before).toBeLessThanOrEqual(1 + 10);
    for (let i = 1; i < t.gets.length; i += 1) t.gets[i]!.answer.resolve(state(false));
    await tick();
    // at most one follow-up for the whole burst
    expect(t.gets.length - before).toBeLessThanOrEqual(1);
  });
});

describe("R2-3 liveness of 'checking' when the verification read hangs", () => {
  it("a new differing event after a hung verification read eventually starts a fresh read (bounded wait)", async () => {
    jest.useFakeTimers();
    const t = await loaded(state(false));
    t.sync.onEvent(state(true)); // hint ON, verification read hangs forever
    await jest.advanceTimersByTimeAsync(0);
    expect(t.gets).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(60_000);
    t.sync.onEvent(state(false)); // a newer event (equal to the cache): still needs a check
    await jest.advanceTimersByTimeAsync(60_000);
    // Without a request timeout the toggle stays "checking" for ever and no read is ever retried.
    expect(t.gets.length).toBeGreaterThan(2);
  });
});

describe("R2-4 a disable event held as a hint while an older write reply arrives", () => {
  it("the stale mutual ON reply is shown with call action while a contradicting disable hint is held (design rule 4)", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    t.sync.onEvent(state(false)); // my other device disabled after my enable reached the server
    t.puts[0]!.answer.resolve(state(true, true)); // older than the event
    await tick();
    const snap = t.sync.getSnapshot();
    expect(snap.checking).toBe(true);
    // Conservative expectation: while a disagreeing disable hint is held, no call action is offered.
    expect(snap.view.canCall).toBe(false);
  });
});

describe("R2-5 an orphaned (detached) instance never sends an older intent after a newer one from the next mount", () => {
  it("unmount with ON queued, remount, user disables: the orphan's older ON must not land last", async () => {
    const fake = fakeApi();
    const first = await loaded(state(true), fake);
    first.sync.flip(false); // PUT OFF hangs
    first.sync.flip(true); // ON queued
    first.sync.dispose(); // navigate away
    const second = await loaded(state(true), fake); // remount: new ConsentSync (ConsentToggle useMemo), server still ON
    second.sync.flip(false); // the user's newest intent
    await tick();
    const offPut = fake.puts.find((put, i) => i > 0 && put.enabled === false)!;
    offPut.answer.resolve(state(false));
    await tick();
    fake.puts[0]!.answer.resolve(state(false)); // the orphan's first PUT settles
    await tick();
    // The orphan now sends its queued ON after the newer OFF.
    expect(fake.puts.map((put) => put.enabled)).toEqual([false, false]);
  });
});

describe("R2-6 a hung write blocks a queued disable without bound (pre-existing: one mutation in flight, no timeout)", () => {
  it("enable PUT never answers; the disable is never sent", async () => {
    jest.useFakeTimers();
    const t = await loaded(state(false));
    t.sync.flip(true);
    t.sync.flip(false);
    await jest.advanceTimersByTimeAsync(600_000);
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]);
  });
});

describe("R2-7 hint recorded while detached with a write in flight (consult item 4)", () => {
  it("a delayed own-echo after another session's disable, both while detached, still forces a read", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    t.sync.flip(false); // keep a pending entry so the detached resource still drains
    t.sync.dispose();
    t.sync.onEvent(state(false)); // other session disabled
    t.sync.onEvent(state(true)); // delayed echo of my enable
    t.puts[0]!.answer.resolve(state(true));
    await tick();
    expect(t.gets).toHaveLength(2); // verification read before the queued disable
    t.sync.attach(); // the detached view is not notified; reattach republishes
    expect(t.sync.getSnapshot()).toMatchObject({ checking: true, server: state(true) });
  });
});

describe("R2-8 the generic resource: a late read that crossed a write is discarded even when its value differs", () => {
  it("late answer {a:7} after the 5 s release does not land in confirmed", async () => {
    const timers: { run: () => void; delay: number }[] = [];
    const reads: ReturnType<typeof deferred<{ a: number }>>[] = [];
    const writes: ReturnType<typeof deferred<{ a: number }>>[] = [];
    const network = new Error("network");
    const resource = new Resource<{ a: number }, { a: number }>({
      read: () => (reads.push(deferred()), reads.at(-1)!.promise),
      write: () => (writes.push(deferred()), writes.at(-1)!.promise),
      fields: { a: (s) => s.a },
      same: (x, y) => x.a === y.a,
      isAmbiguous: (f) => f === network,
      describe: () => "failed",
      schedule: (run, delay) => (timers.push({ run, delay }), () => undefined),
    });
    const loading = resource.refresh();
    reads[0]!.resolve({ a: 0 });
    await loading;
    resource.intend("a", 1);
    resource.intend("a", 2);
    writes[0]!.reject(network);
    await tick();
    timers.find((timer) => timer.delay === VERIFY_WAIT_MS)!.run();
    await tick();
    reads[1]!.resolve({ a: 7 });
    await tick();
    expect(resource.getSnapshot().confirmed).toEqual({ a: 0 });
    expect(resource.getSnapshot().checking).toBe(true);
  });
});

/** A generic resource with a recording scheduler (VERIFY_WAIT_MS timers are recorded apart and never fire). */
function generic() {
  const backoff: { run: () => void; delay: number; cancelled: boolean }[] = [];
  const reads: ReturnType<typeof deferred<{ a: number }>>[] = [];
  const writes: ReturnType<typeof deferred<{ a: number }>>[] = [];
  const network = new Error("network");
  const resource = new Resource<{ a: number }, { a: number }>({
    read: () => (reads.push(deferred()), reads.at(-1)!.promise),
    write: () => (writes.push(deferred()), writes.at(-1)!.promise),
    fields: { a: (s) => s.a },
    same: (x, y) => x.a === y.a,
    isAmbiguous: (f) => f === network,
    describe: () => "failed",
    schedule: (run, delay) => {
      if (delay === VERIFY_WAIT_MS) return () => undefined;
      const timer = { run, delay, cancelled: false };
      backoff.push(timer);
      return () => (timer.cancelled = true);
    },
  });
  return { resource, reads, writes, backoff, network };
}

describe("R2-9 documented backoff rules (client-sync.md section 4) that no committed test pins", () => {
  it("a settled write cancels the backoff timer and the verification read is sent at once (kills M12)", async () => {
    const g = generic();
    const loading = g.resource.refresh();
    g.reads[0]!.resolve({ a: 0 });
    await loading;
    g.resource.intend("a", 1);
    g.writes[0]!.reject(g.network); // uncertain
    await tick();
    g.reads[1]!.reject(g.network); // verification fails: a 1 s timer
    await tick();
    expect(g.backoff).toHaveLength(1);
    g.resource.intend("a", 2); // goes out during the backoff
    await tick();
    g.writes[1]!.resolve({ a: 2 });
    await tick();
    expect(g.backoff[0]!.cancelled).toBe(true);
    expect(g.reads).toHaveLength(3); // sent at once, not when the old timer fires
  });

  it("only an accepted read resets the delay: after recovery the next failure waits 1 s again (kills M17)", async () => {
    const g = generic();
    const loading = g.resource.refresh();
    g.reads[0]!.resolve({ a: 0 });
    await loading;
    g.resource.intend("a", 1);
    g.writes[0]!.reject(g.network);
    await tick();
    for (let i = 1; i <= 3; i += 1) {
      g.reads[i]!.reject(g.network);
      await tick();
      g.backoff.at(-1)!.run();
      await tick();
    }
    g.reads[4]!.resolve({ a: 1 }); // accepted
    await tick();
    g.resource.intend("a", 2);
    g.writes[1]!.reject(g.network);
    await tick();
    g.reads[5]!.reject(g.network);
    await tick();
    expect(g.backoff.map((timer) => timer.delay)).toEqual([1000, 2000, 4000, 1000]);
  });
});
