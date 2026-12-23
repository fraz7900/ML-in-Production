/** T-033 S3b: how long an attempt blocks the next one (D-335, D-339; F-T-033-361, 362, 364, 381, 382). */
import { jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, hangs, iso, type Sent } from "../test-support/pr200";
import { deferred, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const MINUTE = 60_000;
const WAIT = 15_000;
const seed = { ...sessionOf("A"), expiresAt: iso(BASE + DAY) };
const status = (code: number) => async () => jsonResponse({ error: "unavailable" }, code);
/** A success that leaves the sign-in due for renewal. */
const renewed = async () => jsonResponse({ expiresAt: iso(BASE + DAY) }, 200);

/** A signed-in app whose forced attempt at start was made with the date at `startMs`. */
async function started(reply: (sent: Sent) => Promise<Response>, startMs = BASE) {
  const h = app({ seed, reply });
  h.clock.nowMs = startMs;
  await h.auth.load();
  await flush();
  const foreground = async (dateMs: number, elapsedMs: number): Promise<number> => {
    h.clock.nowMs = dateMs;
    h.clock.monotonicMs = elapsedMs;
    h.auth.onForeground();
    await flush();
    return h.renewals();
  };
  /** Both clocks `ms` after the start. */
  const after = (ms: number): Promise<number> => foreground(BASE + ms, ms);
  return { h, foreground, after };
}

test("503 for ten minutes with a return to the app every five seconds: four attempts a minute", async () => {
  const { h, after } = await started(status(503));
  for (let seconds = 5; seconds < 600; seconds += 5) await after(seconds * 1000);
  expect(h.renewals()).toBe(40);
});

test.each([
  ["no network", async () => Promise.reject(new Error("offline"))],
  ["a 500", status(500)],
  ["a 503", status(503)],
  ["a 200 that cannot be read", async () => new Response("<html></html>", { status: 200 })],
  ["a 429", status(429)],
  ["a 400", status(400)],
  ["a 403", status(403)],
  ["a gateway's 404", async () => new Response("<html></html>", { status: 404 })],
  ["a 401 that is not our server's", async () => new Response("<html>login</html>", { status: 401 })],
  ["a 401 with another code", status(401)],
])("%s blocks the next attempt for fifteen seconds", async (_name, reply) => {
  const { h, after } = await started(reply);
  expect(await after(WAIT - 1)).toBe(1);
  expect(await after(WAIT)).toBe(2);
  expect(h.auth.getView().state.kind).toBe("signedIn");
});

test("a time-out blocks the next attempt for fifteen seconds", async () => {
  const { h, after } = await started(hangs);
  h.clock.advance(10_000);
  await flush();
  expect(await after(WAIT - 1)).toBe(1);
  expect(await after(WAIT)).toBe(2);
});

test("a success blocks the next attempt for an hour", async () => {
  const { after } = await started(renewed);
  expect(await after(MINUTE)).toBe(1);
  expect(await after(HOUR - 1)).toBe(1);
  expect(await after(HOUR)).toBe(2);
});

test("the fifteen seconds are counted on either clock", async () => {
  const byDate = await started(status(503));
  expect(await byDate.foreground(BASE + WAIT, 0)).toBe(2);
  const byElapsed = await started(status(503));
  expect(await byElapsed.foreground(BASE - HOUR, WAIT)).toBe(2);
});

test("361 a date more than a day ahead at the last attempt is reset, so the corrected date counts from then on", async () => {
  const { foreground } = await started(renewed, BASE + DAY + 1);
  expect(await foreground(BASE, 0)).toBe(1);
  expect(await foreground(BASE + HOUR - 1, 0)).toBe(1);
  expect(await foreground(BASE + HOUR, 0)).toBe(2);
});

test("361 a date exactly a day ahead is not reset", async () => {
  const { foreground } = await started(renewed, BASE + DAY);
  expect(await foreground(BASE, 0)).toBe(1);
  expect(await foreground(BASE + HOUR, 0)).toBe(1);
});

/** The first attempt stays open until the test answers it. */
async function inFlight(reply: () => Promise<Response>) {
  const first = deferred<Response>();
  let sent = 0;
  const h = await started(async () => (++sent === 1 ? first.promise : status(503)()));
  const answer = async (): Promise<number> => {
    first.resolve(await reply());
    await flush();
    return h.h.renewals();
  };
  return { ...h, answer };
}

test("364 a return during an attempt is checked once when the attempt ends", async () => {
  const { after, answer } = await inFlight(status(503));
  expect(await after(2 * MINUTE)).toBe(1);
  expect(await answer()).toBe(2);
});

test("364 without a return during the attempt nothing follows it", async () => {
  const { h, answer } = await inFlight(status(503));
  h.clock.nowMs = BASE + 2 * MINUTE;
  expect(await answer()).toBe(1);
});

test("364 the check after the attempt keeps the limits", async () => {
  const { after, answer } = await inFlight(renewed);
  expect(await after(2 * MINUTE)).toBe(1);
  expect(await answer()).toBe(1);
});
