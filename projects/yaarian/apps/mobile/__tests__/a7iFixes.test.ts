/** T-048 A7i: F-T-048-492, 536, 537, 538, 539. */
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { connectEvents } from "../src/events/eventSocket";
import { INSTALL_ID, TOKEN } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { deferred, memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

const KEY = "yaarian.session";
const SEC = 1000;
const MIN = 60 * SEC;
const SUSPENDED = { status: "suspended", until: null, reason: "spam" } as const;
afterEach(() => (jest.restoreAllMocks(), jest.useRealTimers()));

async function makeController(chance = () => 0) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const timers: { at: number; run: () => void; off: boolean }[] = [];
  let elapsedMs = 0, dateMs = 1_700_000_000_000;
  const status = jest.fn<Promise<unknown>, []>(async () => ({ status: "active" }));
  const renew = jest.fn(async () => ({ expiresAt: new Date(dateMs + 24 * 60 * MIN).toISOString() }));
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => Promise.reject(new Error("no")), () => new Date(dateMs), undefined, {
    api: { renewSession: renew, accountStatus: status, deleteAccount: async () => Promise.reject(new Error("off")), deleteSession: async () => undefined } as never,
    monotonicNow: () => elapsedMs,
    schedule: (run, ms) => {
      const timer = { at: elapsedMs + ms, run, off: false };
      timers.push(timer);
      return () => void (timer.off = true);
    },
    chance,
  });
  await auth.load();
  await flush();
  const liveTimers = () => timers.filter((t) => !t.off).sort((a, b) => a.at - b.at);
  const advance = async (ms: number) => {
    const target = elapsedMs + ms;
    while (liveTimers()[0] && liveTimers()[0].at <= target) {
      const next = liveTimers()[0], step = Math.max(0, next.at - elapsedMs);
      elapsedMs += step; dateMs += step; next.off = true; next.run();
      await flush();
    }
    const rest = Math.max(0, target - elapsedMs);
    elapsedMs += rest; dateMs += rest;
    await flush();
  };
  return { auth, status, liveTimers, advance, passClocks: (e: number, d: number) => void ((elapsedMs += e), (dateMs += d)) };
}

function fakeSockets() {
  const sockets: { protocol: string; onopen: (() => void) | null; onmessage: ((m: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; close: () => void }[] = [];
  const createSocket = (() => {
    const made = { protocol: "yaarian.v1", onopen: null, onmessage: null, onclose: null, onerror: null, close: () => undefined };
    sockets.push(made);
    return made;
  }) as never;
  return { sockets, createSocket };
}

describe("F-T-048-492: old answer before connectionAccepted counts for nothing", () => {
  it("bars nothing if asked before connectionAccepted, even before 10 s", async () => {
    const t = await makeController(), slow = deferred<unknown>();
    t.status.mockReturnValueOnce(slow.promise);
    void t.auth.checkAccount();
    await flush();
    t.auth.connectionAccepted();
    slow.resolve(SUSPENDED);
    await flush();
    expect(t.auth.getView().barred).toBeNull();
  });
  it("still bars if asked after connectionAccepted, even before connectionOpened", async () => {
    const t = await makeController();
    t.auth.connectionAccepted();
    t.status.mockResolvedValueOnce(SUSPENDED);
    await t.auth.checkAccount();
    t.auth.connectionOpened();
    expect(t.auth.getView().barred).not.toBeNull();
  });
});

describe("F-T-048-536 & 539: accepted loss within 0..10 s, floored at 60 s after last question", () => {
  it("asks at most 60 times/h when an accepted connection cuts every 11 s", async () => {
    const t = await makeController();
    for (let i = 0; i < 327; i += 1) {
      t.auth.connectionAccepted();
      await t.advance(11 * SEC);
      t.auth.connectionRefused(tokenFor("A"), true);
    }
    await t.advance(0);
    expect(t.status.mock.calls.length).toBeLessThanOrEqual(60);
    expect(t.status.mock.calls.length).toBeGreaterThanOrEqual(55);
  });
  it("remembers the 60 s floor across checkAccount and connectionOpened", async () => {
    const t = await makeController();
    await t.auth.checkAccount();
    t.auth.connectionAccepted();
    await t.advance(11 * SEC);
    t.auth.connectionOpened();
    t.auth.connectionRefused(tokenFor("A"), true);
    await t.advance(48 * SEC);
    expect(t.status).toHaveBeenCalledTimes(1);
    await t.advance(1 * SEC);
    expect(t.status).toHaveBeenCalledTimes(2);
  });
  it("pulls an existing 5..7 min watch forward, keeping one watch", async () => {
    const t = await makeController();
    t.auth.connectionRefused(tokenFor("A"), false);
    await flush();
    await t.advance(70 * SEC);
    t.auth.connectionRefused(tokenFor("A"), true);
    await flush();
    expect([t.status.mock.calls.length, t.liveTimers().length]).toEqual([2, 1]);
    await t.advance(4 * MIN + 59 * SEC);
    expect(t.status).toHaveBeenCalledTimes(2);
    await t.advance(1 * SEC);
    expect(t.status).toHaveBeenCalledTimes(3);
  });
  it("uses both clocks: either reaching 60 s clears the floor", async () => {
    const t1 = await makeController(), t2 = await makeController();
    await t1.auth.checkAccount();
    t1.passClocks(0, 60 * SEC);
    t1.auth.connectionRefused(tokenFor("A"), true);
    await t2.auth.checkAccount();
    t2.passClocks(60 * SEC, -10 * MIN);
    t2.auth.connectionRefused(tokenFor("A"), true);
    await flush();
    expect([t1.status.mock.calls.length, t2.status.mock.calls.length]).toEqual([2, 2]);
  });
  it("never asks two questions at once and skips when barred or signed out", async () => {
    const t = await makeController(), pending = deferred<unknown>();
    t.status.mockReturnValueOnce(pending.promise);
    void t.auth.checkAccount();
    await flush();
    t.passClocks(65 * SEC, 65 * SEC);
    t.auth.connectionRefused(tokenFor("A"), true);
    await flush();
    expect(t.status).toHaveBeenCalledTimes(1);
    pending.resolve(SUSPENDED);
    await t.advance(5 * SEC);
    expect(t.status).toHaveBeenCalledTimes(1); // barred now: skips
    await t.auth.signOut();
    t.passClocks(2 * MIN, 2 * MIN);
    t.auth.connectionRefused(tokenFor("A"), true);
    await flush();
    expect(t.status).toHaveBeenCalledTimes(1);
  });
  it("retries a watch question with no answer once after 60 s, then waits 5..7 min", async () => {
    const t = await makeController();
    t.status.mockRejectedValueOnce(new Error("503")).mockRejectedValueOnce(new Error("503"));
    t.auth.connectionRefused(tokenFor("A"), true);
    await flush();
    expect(t.status).toHaveBeenCalledTimes(1);
    await t.advance(59 * SEC);
    expect(t.status).toHaveBeenCalledTimes(1);
    await t.advance(1 * SEC);
    expect(t.status).toHaveBeenCalledTimes(2);
    await t.advance(4 * MIN + 59 * SEC);
    expect(t.status).toHaveBeenCalledTimes(2);
    await t.advance(1 * SEC);
    expect(t.status).toHaveBeenCalledTimes(3);
  });
});

it("F-T-048-538: adds scatter at 1000, 2000, 4000 ms, and none at 8000 ms", () => {
  jest.useFakeTimers();
  const { sockets, createSocket } = fakeSockets();
  const stop = connectEvents({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: jest.fn(), onStatus: jest.fn(), createSocket, chance: () => 0.5 });
  const delays = [0, 1, 2, 3].map(() => {
    const start = Date.now();
    sockets.at(-1)!.onclose!();
    jest.advanceTimersToNextTimer();
    return Date.now() - start;
  });
  expect(delays).toEqual([3250, 4000, 5500, 6000]);
  stop();
});

it("F-T-048-537: foreground resets backoff, rate-limits returns, ignores open/connecting/stopped", () => {
  jest.useFakeTimers();
  const { sockets, createSocket } = fakeSockets();
  let onFront: (() => void) | null = null;
  const unsub = jest.fn();
  const stop = connectEvents({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: jest.fn(), onStatus: jest.fn(), onForeground: (fn) => ((onFront = fn), unsub), createSocket, chance: () => 0 });
  onFront!();
  expect(sockets).toHaveLength(1); // connecting
  for (let i = 0; i < 6; i += 1) { sockets.at(-1)!.onclose!(); jest.advanceTimersToNextTimer(); }
  const before = sockets.length;
  sockets.at(-1)!.onclose!();
  jest.advanceTimersByTime(100);
  onFront!();
  jest.advanceTimersByTime(899);
  expect(sockets).toHaveLength(before);
  jest.advanceTimersByTime(1);
  expect(sockets).toHaveLength(before + 1);
  const start = sockets.length;
  for (let s = 0; s < 10; s += 1) { sockets.at(-1)!.onclose?.(); onFront!(); jest.advanceTimersByTime(1000); }
  expect(sockets.length - start).toBeLessThanOrEqual(10);
  const openCount = sockets.length;
  sockets.at(-1)!.onopen!();
  onFront!();
  stop();
  onFront!();
  expect([sockets.length, unsub.mock.calls.length]).toEqual([openCount, 1]);
});
