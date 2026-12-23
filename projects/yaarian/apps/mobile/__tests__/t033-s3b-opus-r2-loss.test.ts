/**
 * T-033 S3b, second fresh Opus review, probes at 90e52064. Copy into apps/mobile/__tests__/ to run.
 * Each test states what a person needs. A failing one is the reproduction of a finding; "control" tests must pass.
 */
import { jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, Clock, DAY, HOUR, iso, KEY, type Sent } from "../test-support/pr200";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const SECOND = 1000;
const MINUTE = 60_000;
const html = (status: number) => new Response("<html>gateway</html>", { status });

/** A server with one session: it renews to 30 days from the real time and answers 401 once the session ran out. */
function server(leftMs: number, clock: Clock, network: (realMs: number, count: number) => Response | "offline" | "ok", dateOffsetMs = 0) {
  const state = { expiry: BASE + leftMs, count: 0 };
  const reply = async (_sent: Sent): Promise<Response> => {
    const realMs = clock.nowMs - dateOffsetMs;
    state.count += 1;
    const answer = network(realMs, state.count);
    if (answer === "offline") throw new Error("offline");
    if (answer !== "ok") return answer;
    if (realMs >= state.expiry) return jsonResponse({ error: "unauthorized" }, 401);
    state.expiry = realMs + 30 * DAY;
    return jsonResponse({ expiresAt: iso(state.expiry) }, 200);
  };
  return { state, reply };
}

async function openFor(clock: Clock, seconds: number, step = 1): Promise<void> {
  for (let passed = 0; passed < seconds; passed += step) {
    clock.advance(step * SECOND);
    await flush();
  }
}

/** The app is away (its timers do not run) and comes back. "kept": the SERVER session was still alive at that moment (the view alone proves nothing). */
async function returnsAfter(h: ReturnType<typeof app>, srv: ReturnType<typeof server>, ms: number): Promise<string> {
  h.clock.nowMs += ms;
  const alive = h.clock.nowMs < srv.state.expiry;
  h.auth.onForeground();
  await flush();
  return alive ? "kept" : `lost (${h.auth.getView().state.kind})`;
}

describe("381 a short visit that starts before the network is there", () => {
  async function visit(onlineAfterS: number, lengthS: number): Promise<string> {
    const clock = new Clock();
    const srv = server(2 * DAY, clock, (now) => (now < BASE + onlineAfterS * SECOND ? "offline" : "ok"));
    const h = app({ clock, seed: { ...sessionOf("A"), expiresAt: iso(BASE + 2 * DAY) }, reply: srv.reply });
    await h.auth.load();
    await flush();
    await openFor(clock, onlineAfterS);
    h.auth.onForeground(); // the event socket opens
    await flush();
    await openFor(clock, lengthS - onlineAfterS);
    return await returnsAfter(h, srv, 5 * DAY);
  }
  test("control: a visit of 90 seconds keeps the sign-in", async () => expect(await visit(5, 90)).toBe("kept"));
  test("online after 5 seconds, the visit lasts 45 seconds: the sign-in is kept", async () => expect(await visit(5, 45)).toBe("kept"));
});

describe("382 one 4xx that is not the server's, then the server answers again", () => {
  async function visit(first: () => Response, minutes: number): Promise<string> {
    const clock = new Clock();
    const srv = server(2 * DAY, clock, (_now, count) => (count === 1 ? first() : "ok"));
    const h = app({ clock, seed: { ...sessionOf("A"), expiresAt: iso(BASE + 2 * DAY) }, reply: srv.reply });
    await h.auth.load();
    await flush();
    for (let minute = 0; minute < minutes; minute += 1) {
      await openFor(clock, 60, 5);
      h.auth.onForeground(); // returns and socket openings, once a minute
      await flush();
    }
    return await returnsAfter(h, srv, 5 * DAY);
  }
  test("control: a 503 of a gateway", async () => expect(await visit(() => html(503), 55)).toBe("kept"));
  test.each([403, 404, 407, 408, 421, 425, 429])("a %d of a gateway, 55 minutes in the app: the sign-in is kept", async (status) =>
    expect(await visit(() => html(status), 55)).toBe("kept"),
  );
  test("the server's own 429, 55 minutes in the app: the sign-in is kept", async () =>
    expect(await visit(() => jsonResponse({ error: "rate_limited" }, 429), 55)).toBe("kept"));
});

describe("383 the 20-day limit: how long somebody may stay away after a visit with the app online", () => {
  async function awayAfter(daysSinceRenewal: number, awayDays: number, coldOffline: boolean): Promise<string> {
    const left = (30 - daysSinceRenewal) * DAY;
    const clock = new Clock();
    const srv = server(coldOffline ? left : 30 * DAY, clock, (_now, count) => (coldOffline && count === 1 ? "offline" : "ok"));
    const h = app({ clock, seed: { ...sessionOf("A"), expiresAt: iso(BASE + (coldOffline ? left : 30 * DAY)) }, reply: srv.reply });
    await h.auth.load();
    await flush();
    if (!coldOffline) {
      clock.nowMs += daysSinceRenewal * DAY; // the app stayed in memory
      h.auth.onForeground();
      await flush();
    }
    await openFor(clock, 1800, 5); // half an hour in the app, online
    h.auth.onForeground();
    await flush();
    return await returnsAfter(h, srv, awayDays * DAY);
  }
  test("control: used on day 9, away for 20 days", async () => expect(await awayAfter(9, 20, false)).toBe("kept"));
  test("used on day 9 (app still in memory), away for 22 days: kept", async () => expect(await awayAfter(9, 22, false)).toBe("kept"));
  test("started without network on day 8, then half an hour online, away for 23 days: kept", async () =>
    expect(await awayAfter(8, 23, true)).toBe("kept"));
});

test("383 a date 15 days behind, 8 real days left, no network at the start: renewed in the hour that follows", async () => {
  const clock = new Clock(BASE - 15 * DAY);
  const srv = server(8 * DAY, clock, (_now, count) => (count === 1 ? "offline" : "ok"), -15 * DAY);
  const h = app({ clock, seed: { ...sessionOf("A"), expiresAt: iso(BASE + 8 * DAY) }, reply: srv.reply });
  await h.auth.load();
  await flush();
  await openFor(clock, 3700, 5);
  h.auth.onForeground();
  await flush();
  expect(srv.state.expiry).toBeGreaterThan(BASE + 29 * DAY);
});

describe("384 a wrong 401 while the app is open and idle", () => {
  async function idle(wrong: () => Response): Promise<[string, boolean]> {
    const clock = new Clock();
    const srv = server(2 * DAY, clock, (_now, count) => (count === 1 ? "offline" : count === 2 ? wrong() : "ok"));
    const h = app({ clock, seed: { ...sessionOf("A"), expiresAt: iso(BASE + 2 * DAY) }, reply: srv.reply });
    await h.auth.load();
    await flush();
    await openFor(clock, 300, 1);
    await h.auth.settled();
    return [h.auth.getView().state.kind, h.storage.data.has(KEY)];
  }
  test("control: a 502 instead", async () => expect(await idle(() => html(502))).toEqual(["signedIn", true]));
  test("one 401 with a proxy's page after an unanswered start: still signed in, the token still stored", async () =>
    expect(await idle(() => html(401))).toEqual(["signedIn", true]));
});

test("measure: a date that goes 2 days ahead and back, 50 times, no elapsed time (429)", async () => {
  const h = app({ seed: { ...sessionOf("A"), expiresAt: iso(BASE + DAY) }, reply: async () => html(429) });
  await h.auth.load();
  await flush();
  for (let i = 0; i < 100; i += 1) {
    h.clock.nowMs = BASE + (i % 2 === 0 ? 2 * DAY : 0);
    h.auth.onForeground();
    await flush();
  }
  expect(h.renewals()).toBe(51); // one for each step forward: slow by hand, harmless (D-330 "each time")
});

test("measure: an hour of outage with the socket opening every second", async () => {
  const h = app({ seed: { ...sessionOf("A"), expiresAt: iso(BASE + DAY) }, reply: async () => html(503) });
  await h.auth.load();
  await flush();
  for (let second = 0; second < HOUR / SECOND; second += 1) {
    h.clock.advance(SECOND);
    h.auth.onForeground();
    await flush();
  }
  expect(h.renewals()).toBeLessThanOrEqual(241); // D-339: at most 4 a minute, and one at the start (was 61)
});
