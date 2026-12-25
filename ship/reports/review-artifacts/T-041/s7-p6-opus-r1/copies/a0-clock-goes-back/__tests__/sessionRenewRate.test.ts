/** T-033 S3b, D-339: how often the app asks for a renewal, in ordinary use and in an outage. */
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso } from "../test-support/pr200";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Harness = ReturnType<typeof app>;

/** Time passes with the app open, and every `stepMs` something triggers a check (a return, the socket opening). */
async function triggers(h: Harness, count: number, stepMs: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    h.clock.advance(stepMs);
    h.auth.onForeground();
    await flush();
  }
}

test("with 25 days left and the server answering, one renewal a day at the most", async () => {
  const h = app({ seed: { ...sessionOf("A"), expiresAt: iso(BASE + 25 * DAY) } });
  await h.auth.load();
  await flush();
  await triggers(h, 72, HOUR); // three days, a return every hour
  await h.auth.settled();
  expect(h.renewals()).toBe(3); // at the start, after 25 hours and after 50
});

test("in an outage with a trigger every second, at most four attempts a minute", async () => {
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(BASE + DAY) },
    reply: async () => new Response(null, { status: 503 }),
  });
  await h.auth.load();
  await flush();
  await triggers(h, 59, 1000);
  expect(h.renewals()).toBe(4);
});
