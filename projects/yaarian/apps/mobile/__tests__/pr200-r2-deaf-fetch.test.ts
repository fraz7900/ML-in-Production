/** PR #200 round 2 (Opus), F-T-033-222: both tests FAIL on fbe8d67b. A fetch that ignores its abort signal (Expo 58.1.4's source does not). */
import type { StoredSession } from "../src/session/sessionStore";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, iso, KEY } from "../test-support/pr200";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A: StoredSession = { ...sessionOf("A"), expiresAt: iso(BASE + 19 * DAY) };
const deaf = () => new Promise<Response>(() => undefined);

it("D1 renewal: a later one is still sent", async () => {
  const h = app({ seed: A, reply: deaf });
  await h.auth.load();
  h.clock.advance(DAY);
  await flush();
  h.auth.onForeground();
  await flush();
  expect(h.renewals()).toBe(2);
});

it("D2 sign-out: it still ends", async () => {
  const h = app({ seed: A, reply: deaf });
  await h.auth.load();
  void h.auth.signOut();
  await flush();
  h.clock.advance(5_000);
  await flush();
  h.clock.advance(5_000);
  await flush();
  expect(h.storage.data.has(KEY)).toBe(false);
  expect(h.auth.getView().state.kind).toBe("signedOut");
});
