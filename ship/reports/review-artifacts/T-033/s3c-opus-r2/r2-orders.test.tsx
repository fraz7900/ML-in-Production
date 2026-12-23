/** Round 2: orders of two or three screens with slow and failing storage, on the controller's own rules (real React). */
import { act } from "react";

import { STORAGE_CLEAR_TEXT, STORAGE_READ_TEXT } from "@app/src/session/authController";
import { AuthController } from "@app/src/session/authController";
import { SessionStore } from "@app/src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "@support/fixtures";
import { REGISTER_FORM } from "@support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "@support/storageFakes";

import { DAY, FakeSocket, iso, KEY, ordinary, phone, settle, signedInAs } from "./harness";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const B = sessionOf("B").sessionToken;
const RENEW = "/v1/session/renew";
const replyB = () => jsonResponse({ ...sessionOf("B"), expiresAt: iso(Date.now() + 30 * DAY), ageAssurance: "declared" }, 201);
beforeEach(() => void (FakeSocket.all = []));

test("O1 a registration waits on the server while three screens come and go: one request, Continue off everywhere, then signed in and saved", async () => {
  const late = deferred<Response>();
  const p = phone(async (sent) => (sent.path === "/v1/accounts" ? late.promise : ordinary(sent)));
  const one = await p.show();
  await one.register();
  const two = await p.show({ strict: true });
  await one.leave();
  const three = await p.show();
  await two.register(); // the form is filled in and Continue pressed on both
  await three.register();
  expect(p.count("POST", "/v1/accounts")).toBe(1);
  await two.leave();
  late.resolve(replyB());
  await settle();
  expect([p.count("POST", "/v1/accounts"), p.saved(), three.text().includes("Welcome")]).toEqual([1, B, false]);
});

test("O2 a registration that failed can be tried again, on a new screen too", async () => {
  let n = 0;
  const p = phone(async (sent) => (sent.path === "/v1/accounts" ? (++n === 1 ? new Response(null, { status: 503 }) : replyB()) : ordinary(sent)));
  const one = await p.show();
  await one.register();
  await one.leave();
  const two = await p.show();
  await two.register();
  expect([n, p.saved()]).toEqual([2, B]);
});

test("O3 broken storage: each new screen reads once more, StrictMode too; it ends signed in with one renewal once the storage works", async () => {
  const p = phone(async (sent) => ordinary(sent), signedInAs("A", 5));
  const real = p.storage.getItem;
  let broken = true;
  let reads = 0;
  p.storage.getItem = async (key: string) => {
    if (key === KEY) reads += 1;
    if (broken && key === KEY) throw new Error("busy");
    return real(key);
  };
  const one = await p.show();
  const per = reads;
  await p.show({ strict: true });
  await p.show();
  expect(reads).toBe(3 * per);
  expect(one.text()).toContain(STORAGE_READ_TEXT);
  broken = false;
  const last = await p.show();
  expect([last.text().includes(STORAGE_READ_TEXT), one.text().includes(STORAGE_READ_TEXT), p.count("POST", RENEW)]).toEqual([false, false, 1]);
});

test("O4 signed out with a slow erase that then fails, new screens in between: no read, no request, the warning stays; the retry ends it and registration works", async () => {
  const p = phone(async (sent) => (sent.path === "/v1/accounts" ? replyB() : ordinary(sent)), signedInAs("A", 30));
  const one = await p.show();
  const gate = deferred<void>();
  p.storage.gates.set(`delete ${KEY}`, gate.promise);
  await one.signOut();
  await one.leave();
  const two = await p.show();
  gate.reject(new Error("erase"));
  await settle();
  const before = p.sent.length;
  const three = await p.show();
  expect([two.text().includes(STORAGE_CLEAR_TEXT), three.text().includes(STORAGE_CLEAR_TEXT), p.sent.length - before]).toEqual([true, true, 0]);
  await three.press("Try again");
  await two.register();
  expect([p.saved(), three.text().includes("Welcome")]).toEqual([B, false]);
});

test.each(["slow", "failing"] as const)("O5 483 with a %s save: a sign-out at the moment the write begins leaves nothing, and nothing stays busy", async (kind) => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...sessionOf("B"), ageAssurance: "declared" }) as never);
  await auth.load();
  const gate = deferred<void>();
  const write = storage.setItem;
  storage.setItem = async (key: string, value: string) => {
    if (key !== KEY) return write(key, value);
    void auth.signOut();
    await gate.promise;
    return write(key, value);
  };
  await act(async () => void auth.register(REGISTER_FORM));
  await settle();
  expect(auth.getView().state.kind).toBe("signingOut");
  if (kind === "slow") gate.resolve();
  else gate.reject(new Error("save"));
  await settle();
  await auth.settled();
  expect([auth.getView().state.kind, auth.getView().busy, storage.data.has(KEY), storage.data.has("yaarian.cleanup")]).toEqual(["signedOut", false, false, false]);
});
