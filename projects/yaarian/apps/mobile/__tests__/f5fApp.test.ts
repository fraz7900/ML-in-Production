import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";

import { AppRoot } from "../App";
import * as kit from "../src/ui/kit";
import { SessionStore } from "../src/session/sessionStore";
import { appOwnerFor } from "../src/session/appOwner";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const CARD = { accountId: FRIEND, handle: "quiet_owl", ...CATALOG };
const LIST = "GET /v1/friend-requests";
const REPORTS = "POST /v1/reports";
const PROFILE = "GET /v1/me/profile";
const FRIENDS = "GET /v1/friendships";
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const ok = () => new Response(null, { status: 204 });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

class Socket {
  static current: Socket;
  onopen: (() => void) | null = null;
  protocol = "yaarian.v1";
  constructor() { Socket.current = this; }
  close() {}
}

const phone = globalThis as { WebSocket: unknown };
const originalSocket = phone.WebSocket;
beforeEach(() => {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, "OS", "android");
  phone.WebSocket = Socket;
});
afterEach(() => {
  phone.WebSocket = originalSocket;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function action(app: Mounted, label: string, index = 0) {
  return app.drawn().filter(({ type, props, words }) =>
    typeof type === "string" && typeof props.onClick === "function" && (props.accessibilityLabel === label || words === label),
  )[index];
}

async function press(app: Mounted, label: string, index = 0) {
  await app.pass(650);
  const button = action(app, label, index);
  if (button === undefined) throw new Error(`No ${label} in ${app.text()}`);
  button.props.onClick!(event);
  await app.pass(650);
}

function spyThanks(os: "ios" | "android") {
  jest.replaceProperty(Platform, "OS", os);
  const real = kit.Notice;
  let fills = 0;
  jest.spyOn(kit, "Notice").mockImplementation(function Observe(props) {
    const prev = React.useRef<string | null | undefined>(undefined);
    React.useLayoutEffect(() => {
      if (props.live && props.text === REPORT_THANKS_TEXT && prev.current === null) fills += 1;
      prev.current = props.text;
    });
    return React.createElement(real, props);
  });
  if (os === "ios") {
    const sp = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    sp.mockClear();
    return {
      said: () => sp.mock.calls.filter(([t]) => t === REPORT_THANKS_TEXT).length,
      fills: () => fills,
    };
  }
  return {
    said: () => fills,
    fills: () => fills,
  };
}

function liveThanksVisible(app: Mounted) {
  return app.drawn().some((el) => el.type === Text && el.props.accessibilityLiveRegion === "polite" && el.words.includes(REPORT_THANKS_TEXT));
}

async function phoneApp() {
  const sent: string[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>();
  const data = (key: string, body: unknown) => answers.set(key, () => jsonResponse(body));
  data("GET /v1/catalog", CATALOG);
  data(PROFILE, { ...CARD, accountId: ME, handle: "me_here" });
  data("GET /v1/discovery", { items: [CARD], nextCursor: null });
  data(`GET /v1/profiles/${FRIEND}`, CARD);
  data(FRIENDS, { items: [] });
  data(LIST, { items: [] });
  data("GET /v1/account/status", { status: "active" });
  answers.set("DELETE /v1/session", () => new Response(null, { status: 204 }));
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    sent.push(key);
    return answers.get(key)?.() ?? jsonResponse({ items: [] });
  }) as typeof fetch;
  const store = new SessionStore(memoryStorage({
    "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A", ME)),
  }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const app = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  const rebuild = () => mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  await app.pass();
  return { app, owner, sent, answers, data, rebuild, online: async () => { Socket.current.onopen?.(); await app.pass(); } };
}

async function openChat(q: Awaited<ReturnType<typeof phoneApp>>) {
  q.data(FRIENDS, { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: CARD.handle, since: "2026-12-01T10:00:00.000Z" }] });
  q.data(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: ["m1", "m2", "m3"].map((id) => makeMessage(id, "2026-12-24T00:00:00.000Z", FRIEND)) });
  await q.online();
  const tile = q.app.find("friend tile", ({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle));
  tile.props.onClick!(event);
  await q.app.pass(650);
}

async function suspendAndLift(q: Awaited<ReturnType<typeof phoneApp>>, app: Mounted) {
  const scope = q.owner.scopes.current()!;
  const was = q.answers.get(FRIENDS)!;
  const status = deferred<Response>();
  q.answers.set("GET /v1/account/status", () => status.promise);
  q.answers.set(FRIENDS, () => jsonResponse({ error: "suspended" }, 403));
  await scope.api.listFriends().catch(() => undefined);
  await app.pass();
  expect(q.owner.auth.getView().barred).not.toBeNull();
  q.answers.set(FRIENDS, was);
  status.resolve(jsonResponse({ status: "active" }));
  await app.pass();
  expect(q.owner.auth.getView().barred).toBeNull();
}

// F-T-048-790 (MAJOR): waiting thanks is said on the waiting screen when profile fails (500) or stalls,
// and stays visible without repeating when profile then loads.
test.each([
  ["ios", "rebuild", "500"],
  ["ios", "rebuild", "held"],
  ["ios", "403", "500"],
  ["ios", "403", "held"],
  ["android", "rebuild", "500"],
  ["android", "rebuild", "held"],
  ["android", "403", "500"],
  ["android", "403", "held"],
] as const)("F-T-048-790: thanks is said on waiting screen (%s, %s, profile=%s) and stays once loaded", async (os, route, mode) => {
  const spy = spyThanks(os);
  const q = await phoneApp();
  const scope = q.owner.scopes.current()!;
  const box = safetyOutboxFor(scope)!;
  const report = deferred<Response>();
  const profileWait = deferred<Response>();
  let app = q.app;
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => report.promise);
    await press(app, "Report message", 0);
    await press(app, "Harassment");
    await press(app, "Send report");
    await press(app, "Back");
    const originalProfile = q.answers.get(PROFILE)!;
    q.answers.set(PROFILE, () => profileWait.promise);
    if (route === "rebuild") {
      app.unmount();
      app = q.rebuild();
      await app.pass();
    } else {
      await suspendAndLift(q, app);
    }
    expect(app.text()).toContain("Loading");
    if (mode === "500") profileWait.resolve(jsonResponse({ error: "internal" }, 500));
    await app.pass();
    report.resolve(ok());
    await app.pass(120000);
    expect(spy.said()).toBe(1);
    expect(spy.fills()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
    expect(box.getWaitingThanks()?.said).toBe(true);
    if (mode === "held") {
      profileWait.resolve(await originalProfile());
    } else {
      q.answers.set(PROFILE, originalProfile);
      await press(app, "Try again");
    }
    await app.pass();
    expect(spy.said()).toBe(1);
    expect(spy.fills()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
  } finally {
    app.unmount();
  }
});

// Profile loads fast after rebuild: said once, still visible.
test.each(["ios", "android"] as const)("F-T-048-790: fast profile load after rebuild says thanks once and keeps it (%s)", async (os) => {
  const spy = spyThanks(os);
  const q = await phoneApp();
  const report = deferred<Response>();
  let app = q.app;
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => report.promise);
    await press(app, "Report message", 0);
    await press(app, "Harassment");
    await press(app, "Send report");
    await press(app, "Back");
    await press(app, "Report message", 1);
    report.resolve(ok());
    await app.pass();
    expect(spy.said()).toBe(0);
    app.unmount();
    app = q.rebuild();
    await app.pass();
    expect(spy.said()).toBe(1);
    expect(spy.fills()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
  } finally {
    app.unmount();
  }
});

// Setup screen (404 profile): thanks is said once.
test.each(["ios", "android"] as const)("F-T-048-790: setup screen (404 profile) says thanks once (%s)", async (os) => {
  const spy = spyThanks(os);
  const q = await phoneApp();
  const report = deferred<Response>();
  let app = q.app;
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => report.promise);
    await press(app, "Report message", 0);
    await press(app, "Harassment");
    await press(app, "Send report");
    await press(app, "Back");
    q.answers.set(PROFILE, () => jsonResponse({ error: "not_found" }, 404));
    app.unmount();
    app = q.rebuild();
    await app.pass();
    expect(app.text()).toContain("Set up your profile");
    report.resolve(ok());
    await app.pass();
    expect(spy.said()).toBe(1);
    expect(spy.fills()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
  } finally {
    app.unmount();
  }
});

// After thanks was said: another tab, opening a chat, leaving a chat all clear it and never repeat it.
test.each(["tab", "openChat", "leaveChat"] as const)("F-T-048-790: after thanks is said, %s clears it without repeating", async (how) => {
  const spy = spyThanks("ios");
  const q = await phoneApp();
  const report = deferred<Response>();
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => report.promise);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    if (how !== "leaveChat") await press(q.app, "Back");
    report.resolve(ok());
    await q.app.pass();
    expect(spy.said()).toBe(1);
    expect(liveThanksVisible(q.app)).toBe(true);
    if (how === "tab") {
      await press(q.app, "Find friends");
    } else if (how === "openChat") {
      const tile = q.app.find("friend tile", ({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle));
      tile.props.onClick!(event);
      await q.app.pass(650);
    } else {
      await press(q.app, "Back");
    }
    expect(liveThanksVisible(q.app)).toBe(false);
    expect(spy.said()).toBe(1);
  } finally {
    q.app.unmount();
  }
});

// Waiting -> setup (404) -> save profile -> tabs: stable banner key keeps the thanks line visible and unspoken again.
test.each(["ios", "android"] as const)("F-T-048-790: thanks said on waiting screen stays across setup (404) and saved profile (%s)", async (os) => {
  const spy = spyThanks(os);
  const q = await phoneApp();
  const report = deferred<Response>();
  const profileWait = deferred<Response>();
  let app = q.app;
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => report.promise);
    await press(app, "Report message", 0);
    await press(app, "Harassment");
    await press(app, "Send report");
    await press(app, "Back");
    q.answers.set(PROFILE, () => profileWait.promise);
    q.answers.set("PUT /v1/me/profile", () => jsonResponse({ ...CARD, accountId: ME, handle: "me_here", interests: [] }));
    app.unmount();
    app = q.rebuild();
    await app.pass();
    expect(app.text()).toContain("Loading");
    report.resolve(ok());
    await app.pass();
    expect(spy.said()).toBe(1);
    expect(spy.fills()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
    profileWait.resolve(jsonResponse({ error: "not_found" }, 404));
    await app.pass();
    expect(app.text()).toContain("Set up your profile");
    expect(spy.said()).toBe(1);
    expect(spy.fills()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
    await press(app, "English");
    await press(app, "Save profile");
    expect(action(app, "Find friends")).toBeDefined();
    expect(spy.said()).toBe(1);
    expect(spy.fills()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
  } finally {
    app.unmount();
  }
});
