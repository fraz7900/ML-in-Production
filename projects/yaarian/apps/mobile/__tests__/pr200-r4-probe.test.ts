/**
 * PR #200 round 4 (Opus) probes, taken over in T-033 S3b: F-T-033-301 (P1, P2), 304 (P5), 302 (P7).
 * D-339 takes 301 back for the renewal: P1 now expects the session to be kept.
 */
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, iso, KEY } from "../test-support/pr200";
import { jsonResponse } from "../test-support/fixtures";
import { deferred, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const seed = { ...sessionOf("A"), expiresAt: iso(BASE + DAY) };
const unauthorized = () => jsonResponse({ error: "unauthorized" }, 401);
const kind = (h: ReturnType<typeof app>) => [h.auth.getView().state.kind, h.storage.data.has(KEY)];

test("P1 a 401 whose body does not end within the 10 seconds is no useful answer: the session is kept (D-339)", async () => {
  const stalled = () =>
    ({ status: 401, ok: false, headers: new Headers(), text: () => new Promise<string>(() => undefined) }) as unknown as Response;
  const h = app({ seed, reply: async () => stalled() });
  await h.auth.load();
  await flush();
  h.clock.advance(10_000);
  await flush();
  await h.auth.settled();
  expect(kind(h)).toEqual(["signedIn", true]);
});

test("P2 after a lost 401, the next ordinary request ends the session", async () => {
  const h = app({
    seed,
    reply: async (r) => (r.url.endsWith("/v1/session/renew") ? new Promise<Response>(() => undefined) : unauthorized()),
  });
  await h.auth.load();
  await flush();
  h.clock.advance(10_000);
  await flush();
  expect(kind(h)).toEqual(["signedIn", true]);
  await h.owner.current()!.api.listFriends().catch(() => undefined);
  await flush();
  await h.auth.settled();
  expect(kind(h)).toEqual(["signedOut", false]);
});

test("P3 401 of a renewal in flight across a second load still ends it once", async () => {
  const first = deferred<Response>();
  let n = 0;
  const h = app({ seed, reply: async () => (++n === 1 ? first.promise : new Response(null, { status: 503 })) });
  await h.auth.load();
  await flush();
  await h.auth.load();
  await flush();
  const seen: string[] = [];
  h.auth.subscribe(() => seen.push(h.auth.getView().state.kind));
  first.resolve(unauthorized());
  await flush();
  await h.auth.settled();
  expect([...kind(h), seen.length]).toEqual(["signedOut", false, 1]);
});

test("P4 401 that lands while a second load is reading: that load's own renewal ends it", async () => {
  const first = deferred<Response>();
  let n = 0;
  const h = app({ seed, reply: async () => (++n === 1 ? first.promise : unauthorized()) });
  await h.auth.load();
  await flush();
  const gate = deferred<void>();
  h.storage.gates.set(`get ${KEY}`, gate.promise);
  const again = h.auth.load();
  await flush();
  first.resolve(unauthorized());
  await flush();
  gate.resolve();
  await again;
  await flush();
  await h.auth.settled();
  expect(n).toBe(2);
  expect(kind(h)).toEqual(["signedOut", false]);
});

test("P5 a subscriber that throws once on the loading view does not disable later loads", async () => {
  const h = app({ seed, reply: async () => new Response(null, { status: 503 }) });
  let once = true;
  h.auth.subscribe(() => {
    if (once) {
      once = false;
      throw new Error("subscriber");
    }
  });
  const inner = h.auth as unknown as { performLoad: (run: Promise<void>) => Promise<void> };
  const original = inner.performLoad.bind(h.auth);
  const failures: string[] = [];
  inner.performLoad = (run) => original(run).catch((e: Error) => void failures.push(e.message)); // keeps jest alive
  const first = await h.auth.load().then(() => "resolved", () => "rejected");
  await h.auth.load().catch(() => undefined);
  await flush();
  expect({ first, failures, state: h.auth.getView().state.kind }).toEqual({ first, failures: ["subscriber"], state: "signedIn" });
});

/** One process for 120 days, opened `opens` times a day; the elapsed clock runs only `awakeMin` minutes a day. */
async function simulate(awakeMin: number, opens: number, offlineDays: number, leftDays: number, wallClock: boolean): Promise<string> {
  let expiry = BASE + leftDays * DAY;
  let nowMs = BASE;
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(expiry) },
    reply: async () => {
      if (nowMs < BASE + offlineDays * DAY) return new Response(null, { status: 503 });
      if (nowMs >= expiry) return unauthorized();
      expiry = nowMs + 365 * DAY;
      return jsonResponse({ expiresAt: iso(expiry) }, 200);
    },
  });
  await h.auth.load();
  await flush();
  for (let i = 1; i <= 120 * opens; i += 1) {
    nowMs = BASE + (i * DAY) / opens;
    h.clock.nowMs = nowMs;
    h.clock.monotonicMs = wallClock ? nowMs - BASE : (i * awakeMin * 60_000) / opens;
    if (nowMs >= expiry) return `EXPIRED on day ${i / opens}`;
    h.auth.onForeground();
    await flush();
  }
  return `alive after 120 days, ${h.renewals()} renewals`;
}

// F-T-033-302, D-330: the reviewer's table with its results turned round. Every case is kept, with the same number of
// renewals as a clock that runs all day. D-339: renewal under 29 days, so one every second day at one visit a day.
test.each([
  [1, 1, 0, 30, 61],
  [2, 1, 0, 30, 61],
  [3, 1, 0, 30, 61],
  [5, 1, 0, 30, 61],
  [60, 1, 0, 30, 61],
  [5, 1, 0.5, 10, 61],
  [15, 1, 0.5, 5, 61],
  [60, 2, 0.4, 2, 81],
  [60, 4, 0.2, 1, 97],
  [120, 4, 0.2, 1, 97],
])(
  "P7 awake %d min a day, opened %d a day, offline first %d d, %d d left: the sign-in is kept",
  async (awake, opens, offline, left, renewals) => {
    const kept = `alive after 120 days, ${renewals} renewals`;
    expect(await simulate(awake, opens, offline, left, false)).toBe(kept);
    expect(await simulate(awake, opens, offline, left, true)).toBe(kept);
  },
);
