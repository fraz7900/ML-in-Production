import { mount } from "../test-support/realApp/mount"; // first: settles which React the rest gets
import * as React from "react";
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { connectEvents } from "../src/events/eventSocket";
import { appOwnerFor } from "../src/session/appOwner";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const in30Days = () => new Date(Date.now() + 30 * 86_400_000).toISOString();
const no = (status: number, error: string) => jsonResponse({ error }, status);

class Socket {
  static all: Socket[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  protocol = "yaarian.v1";
  closed = false;
  constructor() { Socket.all.push(this); }
  close(): void { this.closed = true; }
}

function startAppRoot(opts?: { statusOnce?: () => Response }) {
  const state = {
    suspended: false,
    wait: new Map<string, number>(),
    statusCalls: 0,
    refuseStatus: false,
  };
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length).split("?")[0]!;
    const line = `${init.method} ${path}`;
    const delay = state.wait.get(line) ?? 0;
    const wasSuspended = state.suspended;
    if (line === "GET /v1/account/status") {
      state.statusCalls += 1;
      if (opts?.statusOnce && state.statusCalls === 1) return opts.statusOnce();
      return jsonResponse(state.suspended ? { status: "suspended", until: null, reason: "rules" } : { status: "active" });
    }
    if (line === "GET /v1/catalog") return jsonResponse({ interests: ["music"], languages: ["en"] });
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    if (wasSuspended) return no(403, "suspended");
    if (line === "POST /v1/session/renew") return jsonResponse({ expiresAt: in30Days() });
    if (line === "GET /v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
    if (line === "GET /v1/friendships") return jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line === `GET /v1/friendships/${FRIENDSHIP}/messages`) return jsonResponse({ items: [makeMessage("a", "2026-12-24T00:00:00.000Z", FRIEND)] });
    return no(404, "not_found");
  }) as unknown as typeof fetch;

  Socket.all = [];
  const phone = globalThis as { WebSocket: unknown };
  const realSocket = phone.WebSocket;
  phone.WebSocket = Socket;
  const fronts = new Set<(s: string) => void>();
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, cb: (s: string) => void) => {
    fronts.add(cb);
    return { remove: () => void fronts.delete(cb) };
  }) as never);

  const disk = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    "yaarian.session": JSON.stringify(sessionOf("A", ME)),
  });
  const store = new SessionStore(disk, () => INSTALL_ID);
  const app = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });

  const front = async () => {
    for (const s of ["background", "active"]) {
      for (const cb of [...fronts]) cb(s);
      await app.pass(0);
    }
  };
  const openSocket = async () => {
    Socket.all.at(-1)?.onopen?.();
    await app.pass(0);
  };
  const done = () => {
    owner.auth.connectionOpened();
    app.unmount();
    phone.WebSocket = realSocket;
  };
  return { app, owner, state, front, openSocket, done };
}

function makeAuthWithClocks() {
  let mono = 10_000;
  let wall = 1_700_000_000_000;
  const disk = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    "yaarian.session": JSON.stringify(sessionOf("A", ME)),
  });
  const store = new SessionStore(disk, () => INSTALL_ID);
  const accountStatus = jest.fn(async () => ({ status: "active" as const }));
  const auth = new AuthController(store, jest.fn(), () => new Date(wall), undefined, {
    api: {
      renewSession: async () => sessionOf("A", ME),
      deleteSession: async () => undefined,
      accountStatus,
    },
  });
  jest.spyOn(performance, "now").mockImplementation(() => mono);
  return {
    auth,
    accountStatus,
    token: sessionOf("A", ME).sessionToken,
    setMono: (v: number) => { mono = v; },
    setWall: (v: number) => { wall = v; },
  };
}

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
afterEach(() => jest.restoreAllMocks());

test.each([3_000, 6_000, 9_000])("565: slow 403 suspended arriving %i ms late after lift does not bar active person", async (late) => {
  const c = startAppRoot();
  await c.app.pass(0);
  await c.openSocket();
  await c.app.pass(100);
  // Open chat so a return reads both friendships (slow) and chat messages (fast).
  const fox = c.app.drawn().find((d) => typeof d.type === "string" && d.touchable && d.props.accessibilityRole === "button" && d.words === "calm_fox");
  if (!fox) throw new Error("no calm_fox button");
  (fox.props.onClick as ((e: object) => void) | undefined)?.({});
  await c.app.pass(100);

  // Suspend: slow FRIENDS request and fast MESSAGES request both see suspended.
  c.state.suspended = true;
  c.state.wait.set("GET /v1/friendships", late);
  await c.front();
  await c.app.pass(100);
  expect(c.app.text()).toContain("Check again");

  // Lift immediately; clear wait and return so lift becomes known.
  c.state.suspended = false;
  c.state.wait.delete("GET /v1/friendships");
  await c.app.pass(300);
  await c.front();
  await c.app.pass(200);
  expect(c.app.text()).not.toContain("Check again");

  // Now let the slow 403 arrive: must NOT bar the active person again (even briefly before status replies).
  let barredAgain = false;
  const stop = c.owner.auth.subscribe(() => {
    if (c.owner.auth.getView().barred !== null) barredAgain = true;
  });
  await c.app.pass(late + 500);
  stop();
  expect(barredAgain).toBe(false);
  c.done();
});

test("k17: timerDueAt uses elapsed clock so wall clock jumping back does not delay foreground shortening", async () => {
  const sockets: { onopen?: () => void; onclose?: () => void; protocol: string; close: () => void }[] = [];
  const orig = (globalThis as { WebSocket: unknown }).WebSocket;
  (globalThis as { WebSocket: unknown }).WebSocket = class {
    onopen?: () => void;
    onclose?: () => void;
    protocol = "yaarian.v1";
    constructor() { sockets.push(this); }
    close() {}
  };
  let wall = 0;
  let onFg: (() => void) | undefined;
  jest.spyOn(Date, "now").mockImplementation(() => wall);
  jest.spyOn(performance, "now").mockReturnValue(10_000);
  jest.spyOn(Math, "random").mockReturnValue(0);
  try {
    const stop = connectEvents({
      url: "wss://api.example.test/v1/events",
      token: "yr1_" + "a".repeat(43),
      onEvent: jest.fn(),
      onStatus: jest.fn(),
      onForeground: (cb) => { onFg = cb; return () => undefined; },
    });
    sockets[0]!.onclose?.();
    await jest.advanceTimersByTimeAsync(1_000);
    sockets[1]!.onclose?.();
    // Next wait is 2000 ms (longer than firstWait 1000 ms). If timerDueAt uses Date.now() (2000) while targetAt uses elapsed (11000), shortening fails.
    wall = 0;
    onFg?.();
    await jest.advanceTimersByTimeAsync(1_100);
    expect(sockets).toHaveLength(3);
    stop();
  } finally {
    (globalThis as { WebSocket: unknown }).WebSocket = orig;
  }
});

test("s2: 60 s floor on return uses wall clock when elapsed clock stood still during sleep", async () => {
  const c = makeAuthWithClocks();
  await c.auth.load();
  await c.auth.checkAccount();
  expect(c.accountStatus).toHaveBeenCalledTimes(1);
  c.auth.connectionRefused(c.token, true);
  c.setWall(1_700_000_000_000 + 61_000); // wall jumped forward 61 s; mono stood still
  c.auth.onForeground();
  await jest.advanceTimersByTimeAsync(0);
  expect(c.accountStatus).toHaveBeenCalledTimes(2);
});

test("s3: 60 s floor on return uses elapsed clock when wall clock moved backward", async () => {
  const c = makeAuthWithClocks();
  await c.auth.load();
  await c.auth.checkAccount();
  expect(c.accountStatus).toHaveBeenCalledTimes(1);
  c.auth.connectionRefused(c.token, true);
  c.setWall(1_700_000_000_000 - 3_600_000); // wall jumped backward 1 hour
  c.setMono(10_000 + 61_000); // elapsed moved forward 61 s
  c.auth.onForeground();
  await jest.advanceTimersByTimeAsync(0);
  expect(c.accountStatus).toHaveBeenCalledTimes(2);
});

test("s6: unaccepted socket close keeps counting return floor from attempt start, not close time", async () => {
  const sockets: { onopen?: () => void; onclose?: () => void; protocol: string; close: () => void }[] = [];
  const orig = (globalThis as { WebSocket: unknown }).WebSocket;
  (globalThis as { WebSocket: unknown }).WebSocket = class {
    onopen?: () => void;
    onclose?: () => void;
    protocol = "yaarian.v1";
    constructor() { sockets.push(this); }
    close() {}
  };
  let onFg: (() => void) | undefined;
  jest.spyOn(Math, "random").mockReturnValue(0); // firstWait = 1000 ms
  try {
    const stop = connectEvents({
      url: "wss://api.example.test/v1/events",
      token: "yr1_" + "a".repeat(43),
      onEvent: jest.fn(),
      onStatus: jest.fn(),
      onForeground: (cb) => { onFg = cb; return () => undefined; },
    });
    // Never opened! Close after 2000 ms (> 1000 ms firstWait from attempt start).
    await jest.advanceTimersByTimeAsync(2_000);
    sockets[0]!.onclose?.();
    onFg?.();
    await jest.advanceTimersByTimeAsync(100);
    // Because it was NOT accepted, floor is from attempt start (t=0), so 2000 >= 1000 -> reconnects at once.
    expect(sockets).toHaveLength(2);
    stop();
  } finally {
    (globalThis as { WebSocket: unknown }).WebSocket = orig;
  }
});

test("566 (App.tsx:213 / i8): accepted loss puts an existing watch forward (fails if App.tsx drops accepted)", async () => {
  const c = startAppRoot();
  await c.app.pass(0);
  // Three unaccepted closes start a watch (asks once, then waits 5..7 minutes).
  Socket.all.at(-1)?.onclose?.();
  await c.app.pass(6_000);
  Socket.all.at(-1)?.onclose?.();
  await c.app.pass(6_000);
  Socket.all.at(-1)?.onclose?.();
  await c.app.pass(15_000);
  const before = c.state.statusCalls;
  expect(before).toBeGreaterThanOrEqual(1);
  // Open an accepted socket and close it: with accepted=true, watch is put forward after 60 s floor (before 5..7 min).
  await c.openSocket();
  Socket.all.at(-1)?.onclose?.();
  await c.app.pass(75_000);
  expect(c.state.statusCalls).toBe(before + 1);
  c.done();
});
