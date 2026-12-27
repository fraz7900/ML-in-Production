/** T-033 S3b: after an attempt without a useful answer the app checks again by itself (D-335, the gap left by 362/363). */
import { jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, hangs, iso, type Sent } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Harness = ReturnType<typeof app>;
const gone = () => new Response(null, { status: 204 });
const unanswered = () => new Response(null, { status: 503 });
const renewed = () => jsonResponse({ expiresAt: iso(BASE + 365 * DAY) }, 200);

const pendingTimers = (h: Harness): number => (h.clock as unknown as { timers: Map<number, unknown> }).timers.size;

/** The app is simply left open: time passes, nothing else happens. */
async function leftOpen(h: Harness, seconds: number): Promise<void> {
  for (let second = 0; second < seconds; second += 1) {
    h.clock.advance(1000);
    await flush();
  }
}

async function started(renewal: () => Promise<Response> | Response, leftMs = DAY) {
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(BASE + leftMs) },
    reply: async (sent: Sent) => (sent.method === "DELETE" ? gone() : sent.url.endsWith("/renew") ? renewal() : unanswered()),
  });
  await h.auth.load();
  await flush();
  return h;
}

test("503 for ten minutes with the app simply open: a check every 16 seconds, then a 200 ends it", async () => {
  let online = false;
  const h = await started(() => (online ? renewed() : unanswered()));
  await leftOpen(h, 599);
  expect(h.renewals()).toBe(38);
  online = true;
  await leftOpen(h, 61);
  expect(h.renewals()).toBe(39);
  expect(pendingTimers(h)).toBe(0);
  await leftOpen(h, (2 * HOUR) / 1000);
  expect(h.renewals()).toBe(39);
});

test("a time-out is followed by a check as well", async () => {
  let online = false;
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(BASE + DAY) },
    reply: async (sent: Sent) => (online ? renewed() : hangs(sent)),
  });
  await h.auth.load();
  await flush();
  await leftOpen(h, 10); // the time-out
  online = true;
  await leftOpen(h, 15);
  expect(h.renewals()).toBe(1);
  await leftOpen(h, 2); // 16 seconds after the attempt ended
  expect(h.renewals()).toBe(2);
  expect(pendingTimers(h)).toBe(0);
});

test("a success ends the checks, also one that leaves the sign-in due", async () => {
  let sent = 0;
  const h = await started(() => (++sent === 1 ? unanswered() : jsonResponse({ expiresAt: iso(BASE + DAY) }, 200)));
  await leftOpen(h, 17);
  expect(h.renewals()).toBe(2);
  expect(pendingTimers(h)).toBe(0); // the success set no further check
  await leftOpen(h, 600);
  expect(h.renewals()).toBe(2);
});

test.each([429, 403, 401])("a %d that is not our server's word is followed by a check", async (status) => {
  const h = await started(() => new Response(null, { status }));
  await leftOpen(h, 17);
  expect(h.renewals()).toBe(2);
  expect(pendingTimers(h)).toBe(1);
  await h.auth.signOut();
});

test("365 days left: one attempt at the start, no repeats and no timer", async () => {
  const h = await started(unanswered, 365 * DAY);
  expect(pendingTimers(h)).toBe(0);
  await leftOpen(h, 600);
  expect(h.renewals()).toBe(1);
});

test("there is one pending check, also after an attempt that a return to the app made first", async () => {
  const h = await started(unanswered);
  expect(pendingTimers(h)).toBe(1);
  h.clock.nowMs = BASE + 15_000;
  h.clock.monotonicMs = 15_000;
  h.auth.onForeground();
  await flush();
  expect(h.renewals()).toBe(2);
  expect(pendingTimers(h)).toBe(1);
  await h.auth.signOut();
});

test("signed out while a check is pending: nothing is sent", async () => {
  const h = await started(unanswered);
  await h.auth.signOut();
  expect(pendingTimers(h)).toBe(0);
  await leftOpen(h, 600);
  expect(h.renewals()).toBe(1);
});

test("an attempt that is still running at sign-out sets no check when it ends", async () => {
  const late = deferred<Response>();
  const h = await started(() => late.promise);
  await h.auth.signOut();
  late.resolve(unanswered());
  await flush();
  expect(pendingTimers(h)).toBe(0);
});

test("a rejected session cancels the pending check", async () => {
  const h = await started(unanswered);
  const { state } = h.auth.getView();
  if (state.kind !== "signedIn") throw new Error("expected signedIn");
  await h.auth.sessionRejected(state.session.sessionToken);
  expect(pendingTimers(h)).toBe(0);
});

test("a new sign-in does not inherit the old check", async () => {
  const h = await started(unanswered);
  expect(pendingTimers(h)).toBe(1);
  await h.auth.signOut(); // a registration is only possible when signed out (481)
  await h.auth.register(REGISTER_FORM);
  await h.auth.settled();
  expect(h.auth.token()).toBe(sessionOf("B").sessionToken); // without a new sign-in the rest would say nothing (522)
  expect(pendingTimers(h)).toBe(0);
  await leftOpen(h, 600);
  expect(h.renewals()).toBe(1);
});
