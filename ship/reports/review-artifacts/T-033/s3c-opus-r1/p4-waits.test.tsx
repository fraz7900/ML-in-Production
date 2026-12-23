/** P4: 422 with a lost answer, 425 and the five seconds, and a return after hours (real React, fake timers). */
import { appOwnerFor } from "@app/src/session/appOwner";
import { SIGN_OUT_UNCONFIRMED_TEXT } from "@app/src/session/authController";
import { consentSyncFor } from "@app/src/viewmodel/consentSync";
import { FRIENDSHIP, jsonResponse } from "@support/fixtures";
import { sessionOf } from "@support/storageFakes";

import { DAY, FakeSocket, iso, ordinary, ORIGINS, phone, settle, signedInAs, status, unauthorized } from "./harness";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

beforeEach(() => {
  FakeSocket.all = [];
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
});
afterEach(() => jest.useRealTimers());

const pass = async (ms: number) => {
  for (let left = ms; left > 0; left -= 500) {
    jest.advanceTimersByTime(Math.min(500, left));
    await settle();
  }
};

test("W1 calls switched off, the write is lost, no screen: the owed read goes out and the switch-off made meanwhile is sent once", async () => {
  const state = { friendshipId: FRIENDSHIP, warmedUp: true, mine: false, mutual: false };
  const puts: boolean[] = [];
  let server = false;
  let fail = true;
  const p = phone(async (sent) => {
    if (!sent.path.endsWith("/call-consent")) return ordinary(sent);
    if (sent.method === "PUT") {
      const { enabled } = sent.body as { enabled: boolean };
      puts.push(enabled);
      server = enabled;
      if (fail) {
        fail = false;
        return status(502); // the server took it, the answer was lost
      }
    }
    return jsonResponse({ ...state, mine: server }, 200);
  }, signedInAs("A", 30));
  const s = await p.show();
  const owner = appOwnerFor(p.store, { origins: ORIGINS, fetchImpl: p.fetchImpl });
  const consent = consentSyncFor(owner.scopes.current()!, FRIENDSHIP)!;
  consent.attach();
  await consent.load();
  consent.flip(true);
  consent.flip(false);
  consent.dispose();
  await s.leave();
  await pass(40_000);
  expect(puts).toEqual([true, false]);
  expect(server).toBe(false);
});

test.each([
  ["204", () => status(204), false],
  ["our 401", unauthorized, false],
  ["401 with a page", () => new Response("<html>", { status: 401 }), true],
  ["401 with an empty body", () => status(401), true],
  ["401 with another code", () => jsonResponse({ error: "not_found" }, 401), true],
  ["200", () => jsonResponse({}, 200), true],
  ["302 page", () => new Response("<html>", { status: 302 }), true],
  ["500", () => status(500), true],
])("W2 sign-out answered %s: erased, message %s", async (_name, answer, told) => {
  const p = phone(async (sent) => (sent.method === "DELETE" ? answer() : ordinary(sent)), signedInAs("A", 30));
  const s = await p.show();
  await s.signOut();
  expect(p.saved()).toBeNull();
  expect(s.text().includes(SIGN_OUT_UNCONFIRMED_TEXT)).toBe(told);
});

test.each([
  ["no answer at all", () => new Promise<Response>(() => undefined)],
  ["a 401 whose body never ends", async () => Object.assign(status(401), { text: () => new Promise<string>(() => undefined) })],
])("W3 sign-out with %s: erased at once, registration shown after five seconds with the message", async (_name, answer) => {
  const p = phone(async (sent) => (sent.method === "DELETE" ? answer() : ordinary(sent)), signedInAs("A", 30));
  const s = await p.show();
  await s.signOut();
  expect(p.saved()).toBeNull();
  expect(s.text()).not.toContain("Welcome");
  await pass(4_500);
  expect(s.text()).not.toContain("Welcome");
  await pass(500);
  expect(s.text()).toContain("Welcome");
  expect(s.text()).toContain(SIGN_OUT_UNCONFIRMED_TEXT);
});

test("W4 the screen comes back after 30 hours: the due renewal is tried once, with nothing in between", async () => {
  const p = phone(async (sent) => (sent.path.endsWith("/renew") ? jsonResponse({ expiresAt: iso(Date.now() + 30 * DAY) }, 200) : ordinary(sent)), signedInAs("A", 5));
  await (await p.show()).leave();
  jest.advanceTimersByTime(30 * 60 * 60 * 1000);
  await settle();
  expect(p.count("POST", "/v1/session/renew")).toBe(1);
  const s = await p.show();
  expect(p.count("POST", "/v1/session/renew")).toBe(2);
  await s.leave();
  await p.show();
  expect(p.count("POST", "/v1/session/renew")).toBe(2);
});

test("W5 the session ends by a 401 with no screen: the next screen shows registration with the reason, and a new account is safe", async () => {
  let dead = false;
  const p = phone(async (sent) => {
    if (sent.path === "/v1/accounts") return jsonResponse({ ...sessionOf("B"), expiresAt: iso(Date.now() + 30 * DAY), ageAssurance: "declared" }, 201);
    return dead && sent.token === sessionOf("A").sessionToken ? unauthorized() : ordinary(sent);
  }, signedInAs("A", 30));
  const s1 = await p.show();
  const owner = appOwnerFor(p.store, { origins: ORIGINS, fetchImpl: p.fetchImpl });
  const pinned = owner.scopes.current()!.api;
  await s1.leave();
  dead = true;
  await pinned.listFriends().catch(() => undefined);
  await settle();
  const s = await p.show();
  expect(s.text()).toContain("no longer valid");
  await s.register();
  await pinned.listFriends().catch(() => undefined);
  await settle();
  expect(p.saved()).toBe(sessionOf("B").sessionToken);
});
