/** T-033 S3b: when a sign-in may be renewed again (F-T-033-302, D-330) and a failing `loading` view (F-T-033-304). */
import { jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

/** Longer than a sign-in lasts, so that a date set back by it leaves the sign-in due too. */
const YEAR = 400 * DAY;
const seed = { ...sessionOf("A"), expiresAt: iso(BASE + DAY) };
const offline = async () => new Response(null, { status: 503 });

/** An answer after which the hour applies (D-339: only a success). It leaves the sign-in due for renewal. */
const limited = async () => jsonResponse({ expiresAt: iso(BASE + DAY) }, 200);

/** A signed-in app whose forced attempt at start has already failed. */
async function started() {
  const h = app({ seed, reply: limited });
  await h.auth.load();
  await flush();
  const foreground = async (dateMs: number, elapsedMs: number): Promise<number> => {
    h.clock.nowMs = dateMs;
    h.clock.monotonicMs = elapsedMs;
    h.auth.onForeground();
    await flush();
    return h.renewals();
  };
  return { h, foreground };
}

test("an hour on the date alone allows a new attempt: the elapsed clock stands still while the phone sleeps", async () => {
  const { foreground } = await started();
  expect(await foreground(BASE + HOUR - 1, 0)).toBe(1);
  expect(await foreground(BASE + HOUR, 0)).toBe(2);
});

test("a date set back by a year does not block: the elapsed hour still counts", async () => {
  const { foreground } = await started();
  expect(await foreground(BASE - YEAR, HOUR - 1)).toBe(1);
  expect(await foreground(BASE - YEAR, HOUR)).toBe(2);
});

test("a date set forward allows one attempt more, and no further one", async () => {
  const { foreground } = await started();
  expect(await foreground(BASE + YEAR, 0)).toBe(2);
  expect(await foreground(BASE + YEAR, 0)).toBe(2);
  expect(await foreground(BASE + YEAR + 60_000, 60_000)).toBe(2);
});

test("many foreground events within a minute give one attempt", async () => {
  const { foreground } = await started();
  expect(await foreground(BASE + HOUR, HOUR)).toBe(2);
  for (let second = 1; second < 60; second += 1) await foreground(BASE + HOUR + second * 1000, HOUR + second * 1000);
  expect(await foreground(BASE + HOUR + 60_000, HOUR + 60_000)).toBe(2);
});

test("a subscriber that throws on the loading view makes load() reject, and the next load() reads again", async () => {
  const h = app({ seed, reply: offline });
  let once = true;
  h.auth.subscribe(() => {
    if (once) {
      once = false;
      throw new Error("subscriber");
    }
  });
  await expect(h.auth.load()).rejects.toThrow("subscriber");
  expect(h.auth.getView().state.kind).toBe("storageError"); // the screen with "Try again" (F-T-033-365)
  await h.auth.load();
  expect(h.storage.log.filter((x) => x === `get ${KEY}`)).toHaveLength(1);
  expect(h.auth.getView().state.kind).toBe("signedIn");
});
