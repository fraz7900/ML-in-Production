/** PR #200 round 1 (Opus): each test states the wanted behaviour and FAILS on ab589e9d. */
import { SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { SessionStore, type StoredSession } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, Clock, DAY, hangs, HOUR, iso, KEY } from "../test-support/pr200";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const FRESH: StoredSession = { ...sessionOf("A"), expiresAt: iso(BASE + 25 * DAY) };

describe("F-T-033-201: the server did not confirm the end of the sign-in, so the line must appear", () => {
  it.each([
    ["429", async () => jsonResponse({ error: "rate_limited" }, 429)],
    ["500", async () => jsonResponse({ error: "internal" }, 500)],
    ["503 with an unreadable body", async () => new Response("<html>", { status: 503 })],
    ["404 (server without the route)", async () => jsonResponse({ error: "not_found" }, 404)],
    ["200 instead of 204", async () => new Response("ok", { status: 200 })],
  ])("%s", async (_name, reply) => {
    const h = app({ seed: FRESH, reply });
    await h.auth.load();
    await h.auth.signOut();
    expect(h.auth.getView().state.kind).toBe("signedOut");
    expect(h.auth.getView().error).toBe(SIGN_OUT_UNCONFIRMED_TEXT); // the fix may rename or reword it
  });
});

it("F-T-033-202: after a failed erase is retried, the sign-in screen still says the server was not reached", async () => {
  const h = app({ seed: FRESH, reply: async () => { throw new TypeError("offline"); } });
  await h.auth.load();
  const del = h.storage.deleteItem;
  h.storage.deleteItem = async () => { throw new Error("keystore"); };
  await h.auth.signOut();
  expect(h.auth.getView().state).toEqual({ kind: "signingOut", failed: true });
  h.storage.deleteItem = del;
  await h.auth.retrySignOut();
  expect(h.auth.getView().state.kind).toBe("signedOut");
  expect(h.auth.getView().error).toBe(SIGN_OUT_UNCONFIRMED_TEXT);
});

it("F-T-033-203: a renewal that never answers does not stop later renewals", async () => {
  const h = app({ seed: { ...FRESH, expiresAt: iso(BASE + 19 * DAY) }, reply: hangs });
  await h.auth.load();
  await flush();
  for (let day = 0; day < 18; day += 1) {
    h.clock.advance(DAY + HOUR);
    h.auth.onForeground();
    await flush();
  }
  expect(h.renewals()).toBeGreaterThan(1);
});

it("F-T-033-204: a phone clock 25 days behind does not let a daily user's sign-in run out", async () => {
  // Server truth: 5 days are left when the person comes back; the phone shows 30 days left and so never renews.
  let serverExpiry = BASE + 5 * DAY;
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify({ ...FRESH, expiresAt: iso(serverExpiry) }) });
  for (let day = 0; day <= 6; day += 1) {
    const real = BASE + day * DAY;
    const h = app({
      storage,
      clock: new Clock(real - 25 * DAY),
      reply: async () => {
        if (real >= serverExpiry) return jsonResponse({ error: "unauthorized" }, 401);
        serverExpiry = real + 30 * DAY;
        return jsonResponse({ expiresAt: iso(serverExpiry) }, 200);
      },
    });
    await h.auth.load(); // a new app start every day
    await flush();
    await h.auth.settled();
  }
  expect(serverExpiry).toBeGreaterThan(BASE + 6 * DAY);
  expect(await new SessionStore(storage, () => INSTALL_ID).load()).not.toBeNull();
});
