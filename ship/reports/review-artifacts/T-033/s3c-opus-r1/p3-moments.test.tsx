/** P3: the screen goes and comes back at every moment (real React). Uses only AppRoot, so it also runs on S3b (S3C_APP). */
import { SIGN_OUT_UNCONFIRMED_TEXT, STORAGE_CLEAR_TEXT, STORAGE_READ_TEXT } from "@app/src/session/authController";
import { jsonResponse } from "@support/fixtures";
import { deferred, sessionOf } from "@support/storageFakes";

import { DAY, FakeSocket, iso, KEY, ordinary, phone, settle, signedInAs, status } from "./harness";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A = sessionOf("A").sessionToken;
const B = sessionOf("B").sessionToken;
const RENEW = "/v1/session/renew";
const registeredB = () => jsonResponse({ ...sessionOf("B"), expiresAt: iso(Date.now() + 30 * DAY), ageAssurance: "declared" }, 201);
beforeEach(() => void (FakeSocket.all = []));

test("M1 StrictMode: one read of the sign-in, one renewal, signed in", async () => {
  const p = phone(async (sent) => ordinary(sent), signedInAs("A", 5));
  const s = await p.show({ strict: true });
  expect(s.text()).not.toContain("Welcome");
  expect(p.count("POST", RENEW)).toBe(1);
  expect(p.storage.log.filter((line) => line === `get ${KEY}`)).toHaveLength(1);
  expect(FakeSocket.live()).toHaveLength(1);
});

test("M2 left while the slow storage is read, back before it answers: signed in, one read, one renewal", async () => {
  const p = phone(async (sent) => ordinary(sent), signedInAs("A", 5));
  const gate = deferred<void>();
  p.storage.gates.set(`get ${KEY}`, gate.promise);
  await (await p.show()).leave();
  const s = await p.show();
  gate.resolve();
  await settle();
  expect(s.text()).not.toContain("Welcome");
  expect(p.count("POST", RENEW)).toBe(1);
  expect(p.storage.log.filter((line) => line === `get ${KEY}`)).toHaveLength(1);
});

test("M3 the first read fails while no screen is there; the store works again: what does the next screen show?", async () => {
  const p = phone(async (sent) => ordinary(sent), signedInAs("A", 5));
  const gate = deferred<void>();
  p.storage.gates.set("get yaarian.cleanup", gate.promise);
  await (await p.show()).leave();
  gate.reject(new Error("keystore busy"));
  await settle();
  const s = await p.show();
  expect(s.text()).not.toContain(STORAGE_READ_TEXT);
});

test("M4 after a failed first read, 'Try again' on a later screen signs in with one renewal", async () => {
  const p = phone(async (sent) => ordinary(sent), signedInAs("A", 5));
  const gate = deferred<void>();
  gate.promise.catch(() => undefined);
  gate.reject(new Error("keystore busy"));
  p.storage.gates.set("get yaarian.cleanup", gate.promise);
  const first = await p.show();
  expect(first.text()).toContain(STORAGE_READ_TEXT);
  const s = await p.show();
  await first.leave();
  if (s.text().includes(STORAGE_READ_TEXT)) await s.press("Try again");
  expect(s.text()).not.toContain(STORAGE_READ_TEXT);
  expect(p.count("POST", RENEW)).toBe(1);
});

test("M5 two screens at once: a registration on one is one request and shows on both; so does a sign-out", async () => {
  const p = phone(async (sent) => (sent.path === "/v1/accounts" ? registeredB() : ordinary(sent)));
  const one = await p.show();
  const two = await p.show();
  await one.register();
  expect(p.count("POST", "/v1/accounts")).toBe(1);
  expect(one.text()).not.toContain("Welcome");
  expect(two.text()).not.toContain("Welcome");
  await two.signOut();
  expect([one.text().includes("Welcome"), two.text().includes("Welcome")]).toEqual([true, true]);
  expect(p.count("DELETE", "/v1/session")).toBe(1);
  expect(p.saved()).toBeNull();
});

test("M6 the erase fails while no screen is there: the next screen says so, and 'Try again' finishes it", async () => {
  const p = phone(async (sent) => ordinary(sent), signedInAs("A", 30));
  const s1 = await p.show();
  const gate = deferred<void>();
  p.storage.gates.set(`delete ${KEY}`, gate.promise);
  await s1.signOut();
  await s1.leave();
  gate.reject(new Error("keystore busy"));
  await settle();
  const s = await p.show();
  expect(s.text()).toContain(STORAGE_CLEAR_TEXT);
  await s.press("Try again");
  expect(s.text()).toContain("Welcome");
  expect(p.saved()).toBeNull();
  expect(p.count("DELETE", "/v1/session")).toBe(1);
});

test("M7 sign-out answered 503 with no screen; the message waits for the next screen and is gone after a new sign-in", async () => {
  const late = deferred<Response>();
  const p = phone(async (sent) => {
    if (sent.method === "DELETE") return late.promise;
    return sent.path === "/v1/accounts" ? registeredB() : ordinary(sent);
  }, signedInAs("A", 30));
  const s1 = await p.show();
  await s1.signOut();
  await s1.leave();
  expect(p.saved()).toBeNull(); // erased at once
  late.resolve(status(503));
  await settle();
  const s = await p.show();
  expect(s.text()).toContain(SIGN_OUT_UNCONFIRMED_TEXT);
  await s.register();
  expect(s.text()).not.toContain(SIGN_OUT_UNCONFIRMED_TEXT);
  expect(p.saved()).toBe(B);
});

test("M8 a renewal answered with no screen is saved, and the next screen sends none", async () => {
  const late = deferred<Response>();
  const p = phone(async (sent) => (sent.path === RENEW ? late.promise : ordinary(sent)), signedInAs("A", 5));
  await (await p.show()).leave();
  const expiresAt = iso(Date.now() + 30 * DAY);
  late.resolve(jsonResponse({ expiresAt }, 200));
  await settle();
  expect(JSON.parse(p.storage.data.get(KEY)!)).toMatchObject({ sessionToken: A, expiresAt });
  await p.show();
  expect(p.count("POST", RENEW)).toBe(1);
});

test("M9 registered with no screen while the save fails: the next screen is signed in and warns", async () => {
  const late = deferred<Response>();
  const p = phone(async (sent) => (sent.path === "/v1/accounts" ? late.promise : ordinary(sent)));
  const s1 = await p.show();
  await s1.register();
  await s1.leave();
  const gate = deferred<void>();
  p.storage.gates.set(`set ${KEY}`, gate.promise);
  late.resolve(registeredB());
  await settle();
  gate.reject(new Error("keystore busy"));
  await settle();
  const s = await p.show();
  expect(s.text()).toContain("couldn't save it");
  expect(p.count("POST", "/v1/accounts")).toBe(1);
});
