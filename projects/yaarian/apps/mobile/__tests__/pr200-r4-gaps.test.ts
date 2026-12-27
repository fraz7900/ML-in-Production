/** PR #200 round 4 (Opus) tests, taken over in T-033 S3b: F-T-033-303 (A1, B2), 305 (C3, C4, C5, C8), 306 (A3). */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import type { ApiClient } from "../src/api/client";
import { AuthController, SESSION_ENDED_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const offline = async () => new Response(null, { status: 503 });
type Element = { props: Record<string, unknown> };

test("A1 the real AppRoot: a renewal 401 after the 10 s limit does not sign the person out", async () => {
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + 5 * DAY) }),
  });
  const spy = jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: () => undefined }) as ReturnType<typeof AppState.addEventListener>);
  const late = deferred<Response>();
  let sent = 0;
  const fetchImpl = (async () => {
    sent += 1;
    return late.promise;
  }) as unknown as typeof fetch;
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  try {
    const root = mountShimmed(AppRoot as unknown as (props: object) => Element, {
      origins: { http: "https://api.example.test", ws: "wss://api.example.test" },
      store: new SessionStore(storage, () => INSTALL_ID),
      fetchImpl,
    });
    root.render();
    await flush();
    expect(sent).toBe(1);
    jest.advanceTimersByTime(10_000);
    await flush();
    late.resolve(jsonResponse({ error: "unauthorized" }, 401));
    await flush();
    expect(root.render().props.session).toBeDefined();
    expect(storage.data.has(KEY)).toBe(true);
  } finally {
    jest.useRealTimers();
    spy.mockRestore();
  }
});

test("A3 the real AppRoot: a 401 to a request of the root client ends the session", async () => {
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + 25 * DAY) }),
  });
  const spy = jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: () => undefined }) as ReturnType<typeof AppState.addEventListener>);
  const fetchImpl = (async (url: string) =>
    url.endsWith("/v1/session/renew")
      ? new Response(null, { status: 503 })
      : jsonResponse({ error: "unauthorized" }, 401)) as unknown as typeof fetch;
  try {
    const root = mountShimmed(AppRoot as unknown as (props: object) => Element, {
      origins: { http: "https://api.example.test", ws: "wss://api.example.test" },
      store: new SessionStore(storage, () => INSTALL_ID),
      fetchImpl,
    });
    root.render();
    await flush();
    const api = root.render().props.api as ApiClient;
    await expect(api.listFriends()).rejects.toMatchObject({ status: 401 });
    await flush();
    expect(root.render().props.error).toBe(SESSION_ENDED_TEXT);
    expect(storage.data.has(KEY)).toBe(false);
  } finally {
    spy.mockRestore();
  }
});

test("B2 without an injected clock the hourly limit reads performance.now(), not Date.now()", async () => {
  const h = app({ seed: { ...sessionOf("A"), expiresAt: iso(BASE + DAY) }, reply: offline });
  let elapsed = 5_000;
  let sent = 0;
  const perf = jest.spyOn(performance, "now").mockImplementation(() => elapsed);
  const date = jest.spyOn(Date, "now").mockImplementation(() => BASE);
  const renewSession = async () => {
    sent += 1;
    throw new Error("offline");
  };
  const auth = new AuthController(h.store, async () => Promise.reject(new Error("unused")), h.clock.now, undefined, {
    api: { renewSession, deleteSession: async () => undefined },
    schedule: h.clock.schedule,
  });
  try {
    await auth.load();
    await flush();
    date.mockImplementation(() => BASE + 5 * HOUR);
    auth.onForeground();
    await flush();
    expect(sent).toBe(1);
    elapsed += HOUR;
    auth.onForeground();
    await flush();
    expect(sent).toBe(2);
  } finally {
    perf.mockRestore();
    date.mockRestore();
  }
});

test.each([
  ["C3 signedOut", false],
  ["C4 signedIn", true],
] as const)("%s: a load() asked for by a subscriber of the result starts a new read", async (_name, stored) => {
  const h = app({ ...(stored ? { seed: sessionOf("A") } : {}), reply: offline });
  let again: Promise<void> | undefined;
  h.auth.subscribe(() => {
    if (again === undefined && h.auth.getView().state.kind !== "loading") again = h.auth.load();
  });
  await h.auth.load();
  await again;
  await flush();
  expect(h.storage.log.filter((x) => x === `get ${KEY}`)).toHaveLength(2);
});

test("C8 the end of a failed load does not forget the retry that is already reading", async () => {
  const h = app({ seed: sessionOf("A"), reply: offline });
  const first = deferred<void>();
  const second = deferred<void>();
  h.storage.gates.set(`get ${KEY}`, first.promise);
  let retry: Promise<void> | undefined;
  h.auth.subscribe(() => {
    if (retry !== undefined || h.auth.getView().state.kind !== "storageError") return;
    h.storage.gates.set(`get ${KEY}`, second.promise);
    retry = h.auth.load();
  });
  const initial = h.auth.load();
  await flush();
  first.reject(new Error("read failed"));
  await initial;
  await flush();
  expect(h.auth.load()).toBe(retry);
  second.resolve();
  await retry;
  expect(h.auth.getView().state.kind).toBe("signedIn");
});

// 481 (T-033 S3c): a sign-in no longer supersedes a restore, so the restore is superseded by a sign-out here.
test("C5 after a restore that was superseded, a later load() reads again", async () => {
  const h = app({ seed: sessionOf("A"), reply: offline });
  const gate = deferred<void>();
  h.storage.gates.set(`get ${KEY}`, gate.promise);
  const first = h.auth.load();
  await flush();
  const out = h.auth.signOut();
  gate.resolve();
  await first;
  await out;
  await h.auth.settled();
  const reads = () => h.storage.log.filter((x) => x === `get ${KEY}`).length;
  const before = reads();
  await h.auth.load();
  expect(reads()).toBe(before + 1);
});
