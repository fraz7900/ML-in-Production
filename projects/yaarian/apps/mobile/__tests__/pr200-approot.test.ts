/** PR #200 round 1 (Opus): the wiring in App.tsx itself (the branch's tests copy that wiring instead of mounting it). */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { askSignOut } from "../test-support/signOut";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const KEY = "yaarian.session";
const DAY = 24 * 60 * 60 * 1000;
type Element = { props: Record<string, never> & { onSignOut?: () => void; error?: string | null; session?: { expiresAt: string } } };

it("AppRoot renews at start, again on foreground after an hour, and signs out with one DELETE whose 401 is silent", async () => {
  const seed = { ...sessionOf("A"), expiresAt: new Date(Date.now() + 5 * DAY).toISOString() };
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(seed) });
  const active: ((state: string) => void)[] = [];
  const spy = jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    active.push(listener as (state: string) => void);
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url}`);
    // A success that leaves the sign-in due: the hour applies and the app sets no check of its own (D-339).
    return init.method === "DELETE" ? jsonResponse({ error: "unauthorized" }, 401) : jsonResponse({ expiresAt: seed.expiresAt }, 200);
  }) as unknown as typeof fetch;
  const now = jest.spyOn(Date, "now");
  try {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
    const root = mountShimmed(AppRoot as unknown as (props: object) => Element, { origins: { http: "https://api.example.test", ws: "wss://api.example.test" }, store: new SessionStore(storage, () => INSTALL_ID), fetchImpl });
    root.render();
    await flush();
    expect(sent).toEqual(["POST https://api.example.test/v1/session/renew"]);
    for (const run of active) run("active");
    await flush();
    expect(sent).toHaveLength(1);
    jest.advanceTimersByTime(60 * 60 * 1000 + 1000);
    for (const run of active) run("active");
    await flush();
    expect(sent).toHaveLength(2);
    askSignOut(() => root.render().props)();
    await flush();
    expect(sent.slice(2)).toEqual(["DELETE https://api.example.test/v1/session"]);
    expect(storage.data.has(KEY)).toBe(false);
    expect(root.render().props.error).toBeNull();
  } finally {
    jest.useRealTimers();
    now.mockRestore();
    spy.mockRestore();
  }
});
