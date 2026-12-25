/**
 * T-033 S3b fresh Opus review, probes at 6b15c4a3. Copy into apps/mobile/__tests__/ to run.
 * Each test states the behaviour a person needs; a failing one is a reproduction of a finding.
 */
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY, hangs } from "../test-support/pr200";
import { jsonResponse } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const MIN = 60_000;
const offline = () => new Response(null, { status: 503 });
const seedWith = (leftMs: number) => ({ ...sessionOf("A"), expiresAt: iso(BASE + leftMs) });

test("control: online at the start, the sign-in gets its 30 days", async () => {
  const h = app({ seed: seedWith(DAY), reply: async () => jsonResponse({ expiresAt: iso(BASE + 30 * DAY) }, 200) });
  await h.auth.load();
  await flush();
  expect(h.auth.getView().state).toMatchObject({ kind: "signedIn", session: { expiresAt: iso(BASE + 30 * DAY) } });
});

test("R1 no network at the start, back in the app online 20 minutes later: the sign-in is renewed", async () => {
  let online = false;
  const h = app({
    seed: seedWith(DAY),
    reply: async () => (online ? jsonResponse({ expiresAt: iso(BASE + 30 * DAY) }, 200) : Promise.reject(new Error("offline"))),
  });
  await h.auth.load();
  await flush();
  expect(h.renewals()).toBe(1);
  online = true;
  for (const minute of [5, 10, 20, 40, 59]) {
    h.clock.nowMs = BASE + minute * MIN;
    h.clock.monotonicMs = minute * MIN;
    h.auth.onForeground();
    await flush();
  }
  expect(h.renewals()).toBeGreaterThan(1);
});

test("R2 the app stays open and online after a failed start: something renews it before it runs out", async () => {
  let online = false;
  const h = app({
    seed: seedWith(DAY),
    reply: async () => (online ? jsonResponse({ expiresAt: iso(BASE + 30 * DAY) }, 200) : offline()),
  });
  await h.auth.load();
  await flush();
  online = true;
  for (let hour = 1; hour < 24; hour += 1) {
    h.clock.advance(HOUR);
    h.clock.monotonicMs = hour * HOUR;
    await flush();
  }
  expect(h.renewals()).toBeGreaterThan(1);
});

test("R3 the phone sleeps during an attempt: the first return, hours later, tries again", async () => {
  const h = app({ seed: seedWith(DAY), reply: hangs });
  await h.auth.load();
  await flush();
  // The phone sleeps before the 10-second timer fires; Android sends `active` before it runs timers again.
  h.clock.nowMs = BASE + 5 * HOUR;
  h.auth.onForeground();
  await flush();
  h.clock.advance(10_000); // the old timer fires now
  await flush();
  expect(h.renewals()).toBe(2);
});

/** A failed attempt made while the date was `aheadMs` ahead; then the date is corrected and the phone mostly sleeps. */
async function afterCorrection(aheadMs: number, awakeMinPerDay: number): Promise<string> {
  let nowMs = BASE;
  const expiry = BASE + 2 * DAY;
  let online = false;
  let kept = false;
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(expiry) },
    reply: async () => {
      if (!online) return offline();
      kept = nowMs < expiry;
      return kept ? jsonResponse({ expiresAt: iso(nowMs + 30 * DAY) }, 200) : jsonResponse({ error: "unauthorized" }, 401);
    },
  });
  h.clock.nowMs = BASE + aheadMs;
  await h.auth.load();
  await flush();
  online = true;
  for (let i = 1; i <= 12 && !kept; i += 1) {
    nowMs = BASE + (i * DAY) / 4;
    h.clock.nowMs = nowMs;
    h.clock.monotonicMs = (i * awakeMinPerDay * MIN) / 4;
    h.auth.onForeground();
    await flush();
  }
  return kept ? "kept" : `lost (${h.auth.getView().state.kind})`;
}

test("R4 control: a date that is right, 20 awake minutes a day", async () => {
  expect(await afterCorrection(0, 20)).toBe("kept");
});
test("R4 a date 3 days ahead at the failed start, then corrected, 20 awake minutes a day", async () => {
  expect(await afterCorrection(3 * DAY, 20)).toBe("kept");
});
test("R4 a manual clock moved back 8 hours for a time zone does not lose it", async () => {
  expect(await afterCorrection(8 * HOUR, 20)).toBe("kept");
});

test("D1 a date that jumps up and down gives one attempt per new hour of the date, not one per jump", async () => {
  const h = app({ seed: seedWith(DAY), reply: async () => offline() });
  await h.auth.load();
  await flush();
  for (let i = 0; i < 50; i += 1) {
    h.clock.nowMs = BASE + (i % 2 === 0 ? 5 * HOUR : -5 * HOUR);
    h.auth.onForeground();
    await flush();
  }
  expect(h.renewals()).toBe(2);
});

test("J1 a caller that joins a load whose subscriber throws is rejected too, and nothing hangs", async () => {
  const h = app({ seed: seedWith(25 * DAY), reply: async () => offline() });
  let joined: Promise<void> | null = null;
  let once = true;
  h.auth.subscribe(() => {
    if (!once) return;
    once = false;
    joined = h.auth.load();
    joined.catch(() => undefined);
    throw new Error("subscriber");
  });
  await expect(h.auth.load()).rejects.toThrow("subscriber");
  await expect(joined!).rejects.toThrow("subscriber");
  expect(h.auth.getView().state.kind).toBe("storageError"); // was "loading" before F-T-033-365
  await h.auth.load();
  expect(h.auth.getView().state.kind).toBe("signedIn");
});

test.each([
  ["a proxy's HTML page", () => new Response("<html>login</html>", { status: 401 })],
  ["an empty body", () => new Response(null, { status: 401 })],
// S3d, turned (384, D-348): an ordinary request ended the session on such a 401. Now no request does.
])("W1 a wrong 401 with %s: the renewal keeps the session (D-339), and so does an ordinary request (384)", async (_name, reply) => {
  const viaRenewal = app({ seed: seedWith(25 * DAY), reply: async () => reply() });
  await viaRenewal.auth.load();
  await flush();
  await viaRenewal.auth.settled();
  const viaRequest = app({ seed: seedWith(25 * DAY), reply: async (r) => (r.url.endsWith("/renew") ? offline() : reply()) });
  await viaRequest.auth.load();
  await flush();
  await viaRequest.owner.current()!.api.listFriends().catch(() => undefined);
  await flush();
  await viaRequest.auth.settled();
  const end = (h: typeof viaRenewal) => [h.auth.getView().state.kind, h.storage.data.has(KEY)];
  expect(end(viaRenewal)).toEqual(["signedIn", true]);
  expect(end(viaRequest)).toEqual(["signedIn", true]);
});
