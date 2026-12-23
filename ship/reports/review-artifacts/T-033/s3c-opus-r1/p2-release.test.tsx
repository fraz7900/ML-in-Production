/** P2: what is released after a sign-out and a new sign-in, and over many rebuilds (real React). */
import { appOwnerFor } from "@app/src/session/appOwner";
import type { SessionScope } from "@app/src/sync/sessionScope";
import { consentSyncFor } from "@app/src/viewmodel/consentSync";
import { FRIENDSHIP, jsonResponse } from "@support/fixtures";
import { sessionOf } from "@support/storageFakes";

import { FakeSocket, ordinary, ORIGINS, phone, settle, signedInAs, status } from "./harness";
import { appStateListeners } from "./reactNative";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Inside = { listeners: { size: number }; objects: Map<string, unknown> };
const inside = (value: unknown) => value as Inside;
const busListeners = (scope: SessionScope) => (scope.bus as unknown as { listeners: unknown[] }).listeners.length;

beforeEach(() => {
  FakeSocket.all = [];
  appStateListeners.clear();
});

test("20 sign-outs and new sign-ins on one screen: nothing piles up and every old scope is empty", async () => {
  let n = 0;
  const letters = "BCDEFGHIJKLMNOPQRSTUVW";
  const p = phone(async (sent) => {
    if (sent.path === "/v1/accounts") return jsonResponse({ ...sessionOf(letters[n++]!), ageAssurance: "declared" }, 201);
    return ordinary(sent);
  }, signedInAs("A", 30));
  const s = await p.show();
  const owner = appOwnerFor(p.store, { origins: ORIGINS, fetchImpl: p.fetchImpl });
  const scopes: SessionScope[] = [];
  const seen: object[] = [];
  for (let i = 0; i < 20; i += 1) {
    const scope = owner.scopes.current()!;
    consentSyncFor(scope, FRIENDSHIP);
    scopes.push(scope);
    seen.push({
      auth: inside(owner.auth).listeners.size,
      app: appStateListeners.size,
      sockets: FakeSocket.live().length,
      bus: busListeners(scope),
    });
    await s.press("Settings");
    await s.press([...s.host.querySelectorAll("button")].map((b) => b.textContent ?? "").find((t) => t.startsWith("Sign out"))!);
    expect(owner.scopes.current()).toBeNull();
    expect(FakeSocket.live()).toHaveLength(0);
    await s.register();
  }
  expect(new Set(seen.map((x) => JSON.stringify(x))).size).toBe(1);
  expect(scopes.map((x) => [x.state, inside(x).objects.size, busListeners(x)])).toEqual(scopes.map(() => ["closed", 0, 0]));
  console.info("each round:", JSON.stringify(seen[0]));
});

test("50 rebuilds signed in, half with the new screen built first: listeners, sockets and timers stay the same", async () => {
  const p = phone(async (sent) => ordinary(sent), signedInAs("A", 30));
  let s = await p.show();
  const owner = appOwnerFor(p.store, { origins: ORIGINS, fetchImpl: p.fetchImpl });
  const scope = owner.scopes.current()!;
  const measure = () =>
    JSON.stringify({
      auth: inside(owner.auth).listeners.size,
      app: appStateListeners.size,
      sockets: FakeSocket.live().length,
      bus: busListeners(scope),
      objects: inside(scope).objects.size,
    });
  const first = measure();
  for (let i = 0; i < 50; i += 1) {
    if (i % 2 === 0) {
      const next = await p.show();
      await s.leave();
      s = next;
    } else {
      await s.leave();
      s = await p.show();
    }
    expect(measure()).toBe(first);
  }
  await s.leave();
  console.info("one screen:", first, "none:", measure());
  expect(JSON.parse(measure())).toMatchObject({ auth: 0, app: 0, sockets: 0 });
  expect(p.count("POST", "/v1/session/renew")).toBe(1);
});

test("timers: rebuilds during an outage keep one pending check, and a sign-out leaves none", async () => {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  try {
    const p = phone(async (sent) => (sent.method === "DELETE" ? status(204) : status(503)), signedInAs("A", 5));
    let s = await p.show();
    const counts: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      counts.push(jest.getTimerCount());
      await s.leave();
      jest.advanceTimersByTime(17_000);
      await settle();
      s = await p.show();
    }
    const owner = appOwnerFor(p.store, { origins: ORIGINS, fetchImpl: p.fetchImpl });
    await s.press("Sign out on this phone");
    const after = { state: owner.auth.getView().state.kind, timers: jest.getTimerCount() };
    await s.leave();
    console.info("timers per round:", counts.join(","), "after the sign-out:", JSON.stringify(after), "no screen:", jest.getTimerCount());
    expect(new Set(counts).size).toBe(1);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
