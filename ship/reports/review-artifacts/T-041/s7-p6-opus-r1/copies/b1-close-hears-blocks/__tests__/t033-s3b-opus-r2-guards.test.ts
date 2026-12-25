/**
 * T-033 S3b, second fresh Opus review: an attempt of an earlier sign-in ends while a new one is signed in. Both tests
 * pass at 90e52064; no test of the branch fails when the guard they hold is taken out. Copy into apps/mobile/__tests__/.
 */
import { jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, iso, type Sent } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const MINUTE = 60_000;
const bearer = (sent: Sent): string => (sent.init.headers as Record<string, string>).Authorization!;

/** A's renewal is still open; A signed out, B signed in, and B's own attempt has been sent. */
async function bothSent(replyB: () => Promise<Response>) {
  const forA = deferred<Response>();
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(BASE + DAY) },
    reply: async (sent) => {
      if (sent.method === "DELETE") return new Response(null, { status: 204 });
      return bearer(sent) === `Bearer ${tokenFor("A")}` ? forA.promise : replyB();
    },
  });
  await h.auth.load();
  await flush();
  await h.auth.signOut();
  await h.auth.register(REGISTER_FORM); // B's stored expiry is far outside the expected range, so B is renewed
  h.auth.onForeground();
  await flush();
  const sentByB = (): number => h.sent.filter((s) => s.url.endsWith("/renew") && bearer(s) === `Bearer ${tokenFor("B")}`).length;
  expect(sentByB()).toBe(1);
  return { h, forA, sentByB };
}

// D-339: only a success holds for the hour, so A's late answer is a success here (it was a 429).
test("a late success for A does not make B wait an hour after B's own unanswered attempt", async () => {
  const { h, forA, sentByB } = await bothSent(async () => new Response(null, { status: 503 }));
  forA.resolve(jsonResponse({ expiresAt: iso(BASE + 30 * DAY) }, 200));
  await flush();
  h.clock.nowMs = BASE + MINUTE;
  h.clock.monotonicMs = MINUTE;
  h.auth.onForeground();
  await flush();
  expect(sentByB()).toBe(2);
});

test("the end of A's attempt does not let B send a second one while B's is running", async () => {
  const forB = deferred<Response>();
  const { h, forA, sentByB } = await bothSent(() => forB.promise);
  forA.resolve(new Response(null, { status: 503 }));
  await flush();
  h.clock.nowMs = BASE + 2 * MINUTE; // no timer runs: the phone slept
  h.auth.onForeground();
  await flush();
  expect(sentByB()).toBe(1);
});
