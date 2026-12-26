/**
 * T-048 A7g: one question for a lost connection, a connection that does not stand, a dead key that asks nothing, a
 * screen out of reach, and two missing tests (F-T-048-506 to 510, F-T-052-321).
 */
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../App";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { useTapGuard } from "../src/ui/tapGuard";
import { DELETE_ENTRY } from "../src/viewmodel/deletionTexts";
import { INVITATION_TEXT } from "../src/viewmodel/invitationTexts";
import { INSTALL_ID, TOKEN, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
let mockSocket: { onStatus: (status: string) => void; onStood?: () => void };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: typeof mockSocket) => ((mockSocket = options), () => undefined),
}));
const real = jest.requireActual<typeof import("../src/events/eventSocket")>("../src/events/eventSocket");

const KEY = "yaarian.session";
const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const DAY = 24 * 60 * 60_000;

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** A controller signed in as A: its timers, what it asked, and our server's answers. */
async function controller() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const timers: { ms: number; run: () => void; off: boolean }[] = [];
  const status = jest.fn<Promise<unknown>, []>(async () => ({ status: "active" }));
  const remove = jest.fn<Promise<unknown>, []>(async () => Promise.reject(new Error("offline")));
  // A day left: a renewal is due at every trigger, once the hour after the last one is over (`pass`).
  const renew = jest.fn(async () => ({ expiresAt: new Date(Date.now() + DAY).toISOString() }));
  let ahead = 0;
  const now = () => new Date(Date.now() + ahead);
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => Promise.reject(new Error("no")), now, undefined, {
    api: { renewSession: renew, accountStatus: status, deleteAccount: remove, deleteSession: async () => undefined } as never,
    monotonicNow: () => performance.now() + ahead,
    schedule: (run, ms) => {
      const timer = { ms, run, off: false };
      timers.push(timer);
      return () => void (timer.off = true);
    },
    chance: () => 0,
  });
  await auth.load();
  await flush();
  /** Every wait that is still on, run once. */
  const later = async () => {
    for (const timer of timers.filter((one) => !one.off)) {
      timer.off = true;
      timer.run();
      await flush();
    }
  };
  return { auth, status, remove, renew, later, pass: (ms: number) => void (ahead += ms) };
}

it("508: the rule asks only when no other question is out, and asks then", async () => {
  const t = await controller();
  const first = deferred<unknown>();
  t.status.mockReturnValueOnce(first.promise);
  void t.auth.checkAccount();
  t.auth.connectionRefused(tokenFor("A"));
  await flush();
  expect(t.status).toHaveBeenCalledTimes(1);
  first.resolve({ status: "active" });
  await flush();
  await t.later();
  expect(t.status).toHaveBeenCalledTimes(2);
});

describe("507: with the deletion unknown and the key dead nothing asks by itself", () => {
  async function dead(barred = false) {
    const t = await controller();
    if (barred) t.status.mockResolvedValueOnce({ status: "suspended", until: null, reason: "spam" });
    t.auth.connectionRefused(tokenFor("A"));
    await flush();
    const answer = deferred<unknown>();
    t.remove.mockReturnValueOnce(answer.promise);
    const gone = t.auth.deleteAccount();
    await t.auth.sessionRejected(tokenFor("A")); // our 401, held while the request is out
    answer.reject(new Error("offline"));
    await gone;
    expect([t.auth.getView().deletion, t.remove.mock.calls.length]).toEqual(["unknown", 2]);
    t.status.mockImplementation(async () => Promise.reject(Object.assign(new Error("401"), { code: "unauthorized" })));
    return { ...t, asked: () => [t.remove.mock.calls.length, t.status.mock.calls.length, t.renew.mock.calls.length] };
  }

  it.each([false, true])("no timer, no return, no connection, no late 401, no due renewal (suspended: %s)", async (barred) => {
    const t = await dead(barred);
    expect(t.auth.getView().barred !== null).toBe(barred);
    t.pass(2 * 60 * 60_000);
    const before = t.asked();
    await t.later();
    t.auth.onForeground();
    t.auth.connectionAccepted();
    t.auth.connectionRefused(tokenFor("A"));
    await t.auth.sessionRejected(tokenFor("A"));
    await t.later();
    expect(t.asked()).toEqual(before);
  });

  it("the person's own tap does", async () => {
    const t = await dead();
    await t.auth.deleteAccount();
    expect(t.remove).toHaveBeenCalledTimes(3);
    t.auth.forgetDeletion();
    await flush();
    expect(t.auth.getView().state.kind).toBe("signedOut");
  });
});

it("509: a connection that is closed at once makes the wait grow; one that has stood 10 s starts again", () => {
  jest.useFakeTimers();
  const sockets: { protocol: string; onopen: (() => void) | null; onclose: (() => void) | null }[] = [];
  const createSocket = (() => {
    const made = { protocol: "yaarian.v1", onopen: null, onmessage: null, onclose: null, onerror: null, close: () => undefined };
    sockets.push(made);
    return made;
  }) as never;
  const onStood = jest.fn();
  const stop = real.connectEvents({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: jest.fn(), onStatus: jest.fn(), onStood, createSocket, chance: () => 0 });
  const closed = (after: number) => {
    sockets.at(-1)!.onopen!();
    jest.advanceTimersByTime(after);
    sockets.at(-1)!.onclose!();
    const start = Date.now();
    jest.advanceTimersToNextTimer();
    return Date.now() - start;
  };
  expect([closed(0), closed(9_999), closed(0)]).toEqual([1000, 2000, 4000]);
  expect(onStood).not.toHaveBeenCalled();
  expect(closed(10_000)).toBe(1000);
  expect(onStood).toHaveBeenCalledTimes(1);
  // A server that asks for an update on a fresh connection: that one never counts as stood.
  const last = sockets.at(-1) as unknown as { onopen: () => void; onmessage: (frame: { data: string }) => void };
  last.onopen();
  last.onmessage({ data: '{"v":99}' });
  jest.advanceTimersByTime(10_000);
  expect(onStood).toHaveBeenCalledTimes(1);
  stop();
});

it("508, 509: the app tells a lost connection and three that did not stand, and an opening that stood", () => {
  const onRefused = jest.fn();
  const onStood = jest.fn();
  const quiet = () => new Promise<never>(() => undefined);
  const api = { forSession: () => api, listFriends: quiet, getCatalog: quiet, getMyProfile: quiet } as never;
  mountShimmed(SignedInApp, { api, session: sessionOf("A"), wsOrigin: ORIGINS.ws, onSignOut: () => undefined, onRefused, onStood }).render();
  const statuses = (...all: string[]) => all.forEach((status) => mockSocket.onStatus(status));
  statuses("closed", "closed");
  expect(onRefused).not.toHaveBeenCalled();
  statuses("closed");
  expect(onRefused).toHaveBeenLastCalledWith(false);
  expect(onRefused).toHaveBeenCalledTimes(1);
  statuses("open", "closed");
  expect(onRefused).toHaveBeenLastCalledWith(true);
  expect(onRefused).toHaveBeenCalledTimes(2);
  statuses("open");
  mockSocket.onStood!();
  expect(onStood).toHaveBeenCalledTimes(1);
  statuses("closed");
  expect(onRefused).toHaveBeenLastCalledWith(true);
  expect(onRefused).toHaveBeenCalledTimes(3);
  statuses("closed"); // the first failed try after it
  expect(onRefused).toHaveBeenCalledTimes(3);
});

it("506: beneath the delete screen there is nothing of the small screen", async () => {
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (init.method === "DELETE") return new Promise(() => undefined);
    return jsonResponse(url.endsWith("/v1/session/renew") ? { expiresAt: new Date(Date.now() + 365 * DAY).toISOString() } : { items: [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const root = mountShimmed(AppRoot as unknown as (props: object) => unknown, { origins: ORIGINS, store, fetchImpl });
  root.render();
  owner.screenShown();
  await flush();
  type Element = { type?: unknown; props?: { label?: string; children?: unknown; onDelete?: () => void; wsOrigin?: string } };
  const all = (node: unknown): Element[] =>
    Array.isArray(node) ? node.flatMap(all) : node === null || typeof node !== "object" ? [] : [node as Element, ...all((node as Element).props?.children)];
  all(root.render()).find((one) => one.props?.wsOrigin !== undefined)!.props!.onDelete!();
  void owner.auth.deleteAccount();
  owner.scopes.current()!.close(); // as its own client does on our 401
  await owner.auth.sessionRejected(tokenFor("A"));
  const drawn = all(root.render());
  expect(drawn.some((one) => typeof one.type === "function" && one.type.name === "DeleteScreen")).toBe(true);
  expect(drawn.filter((one) => one.props?.label === DELETE_ENTRY)).toEqual([]);
});

it("510: under the question about the old account the form says neither the invitation nor an error", async () => {
  jest.replaceProperty(Platform, "OS", "ios");
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  const props = { busy: false, error: null as string | null, invited: false, onSubmit: async () => "v".repeat(43) };
  const mounted = mountShimmed(RegisterScreen, props, { followDeps: true });
  const find = (node: unknown, label: string): (() => void) | undefined => {
    if (Array.isArray(node)) return node.map((child) => find(child, label)).find(Boolean);
    const element = node as { props?: { label?: string; onPress?: () => void; children?: unknown } } | null;
    if (element === null || typeof element !== "object") return undefined;
    return element.props?.label === label ? element.props.onPress : find(element.props?.children, label);
  };
  find(mounted.render(), "Continue")!();
  await flush();
  mounted.render();
  said.mockClear();
  props.invited = true;
  props.error = "Something went wrong.";
  mounted.render();
  mounted.render();
  expect(said.mock.calls.map(([text]) => String(text)).filter((text) => text === INVITATION_TEXT || text === props.error)).toEqual([]);
});

it("321: the late end of an old touch forgets no newer one", () => {
  jest.useFakeTimers();
  let ms = 0;
  const host = mountShimmed(() => useTapGuard(() => ms, { current: 0 }, 500), {});
  const guard = host.render();
  ms = 100;
  guard.pressIn();
  guard.pressOut();
  ms = 200;
  guard.pressIn(); // the next finger, before the old touch was forgotten
  jest.advanceTimersByTime(1);
  ms = 1_000;
  expect(guard()).toBe(false);
});
