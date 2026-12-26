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

function field(app: Mounted) {
  return app.find("report field", ({ type, props }) => typeof type === "string" && typeof props.onChangeText === "function").props;
}

function spyThanks(os: "ios" | "android") {
  jest.replaceProperty(Platform, "OS", os);
  if (os === "ios") {
    const sp = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    sp.mockClear();
    return () => sp.mock.calls.filter(([t]) => t === REPORT_THANKS_TEXT).length;
  }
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
  return () => fills;
}

function liveThanksVisible(app: Mounted) {
  return app.drawn().some((el) => el.type === Text && el.props.accessibilityLiveRegion === "polite" && el.words.includes(REPORT_THANKS_TEXT));
}

async function phoneApp() {
  const sent: string[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>();
  const data = (key: string, body: unknown) => answers.set(key, () => jsonResponse(body));
  data("GET /v1/catalog", CATALOG);
  data("GET /v1/me/profile", { ...CARD, accountId: ME, handle: "me_here" });
  data("GET /v1/discovery", { items: [CARD], nextCursor: null });
  data(`GET /v1/profiles/${FRIEND}`, CARD);
  data("GET /v1/friendships", { items: [] });
  data(LIST, { items: [] });
  data("GET /v1/account/status", { status: "active" });
  answers.set("DELETE /v1/session", () => new Response(null, { status: 204 }));
  answers.set("POST /v1/accounts", () => jsonResponse({ ...sessionOf("B", ME), ageAssurance: "declared" }, 201));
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
  q.data("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: CARD.handle, since: "2026-12-01T10:00:00.000Z" }] });
  q.data(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: ["m1", "m2", "m3"].map((id) => makeMessage(id, "2026-12-24T00:00:00.000Z", FRIEND)) });
  await q.online();
  const tile = q.app.find("friend tile", ({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle));
  tile.props.onClick!(event);
  await q.app.pass(650);
}

async function suspendAndLift(q: Awaited<ReturnType<typeof phoneApp>>, app: Mounted) {
  const scope = q.owner.scopes.current()!;
  const was = q.answers.get("GET /v1/friendships")!;
  const status = deferred<Response>();
  q.answers.set("GET /v1/account/status", () => status.promise);
  q.answers.set("GET /v1/friendships", () => jsonResponse({ error: "suspended" }, 403));
  await scope.api.listFriends().catch(() => undefined);
  await app.pass();
  expect(q.owner.auth.getView().barred).not.toBeNull();
  q.answers.set("GET /v1/friendships", was);
  status.resolve(jsonResponse({ status: "active" }));
  await app.pass();
  expect(q.owner.auth.getView().barred).toBeNull();
}

// F-T-048-780 (MAJOR): waiting receipt survives a same-session rebuild (AppRoot again or lifted suspension),
// both (a) with a second attempt failing by 500 or timeout and (b) with NO second attempt at all.
test.each([
  ["ios", "rebuild", "500"],
  ["ios", "rebuild", "timeout"],
  ["ios", "rebuild", "none"],
  ["ios", "403", "500"],
  ["ios", "403", "timeout"],
  ["ios", "403", "none"],
  ["android", "rebuild", "500"],
  ["android", "rebuild", "timeout"],
  ["android", "rebuild", "none"],
  ["android", "403", "500"],
  ["android", "403", "timeout"],
  ["android", "403", "none"],
] as const)("F-T-048-780: waiting thanks survives %s %s retry=%s in same sign-in", async (os, route, how) => {
  const said = spyThanks(os);
  const q = await phoneApp();
  const scope = q.owner.scopes.current()!;
  const box = safetyOutboxFor(scope)!;
  let app = q.app;
  const a = deferred<Response>();
  const b = deferred<Response>();
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => a.promise);
    await press(app, "Report message", 0);
    field(app).onChangeText!("words");
    await app.pass();
    await press(app, "Harassment");
    await press(app, "Send report");
    await press(app, "Back");
    if (how !== "none") {
      await app.pass(31000);
      q.answers.set(REPORTS, () => b.promise);
      await press(app, "Try again");
      expect(q.sent.filter((k) => k === REPORTS)).toHaveLength(2);
    }
    await press(app, "Report message", 1);
    a.resolve(ok());
    await app.pass();
    expect(box.hasOpenForm()).toBe(true);
    expect(said()).toBe(0);
    if (route === "rebuild") {
      app.unmount();
      app = q.rebuild();
      await app.pass();
    } else {
      await suspendAndLift(q, app);
    }
    expect(q.owner.scopes.current()).toBe(scope);
    expect(box.hasOpenForm()).toBe(false);
    if (how === "timeout") await app.pass(31000);
    else if (how === "500") b.resolve(jsonResponse({ error: "internal" }, 500));
    await app.pass(1000);
    expect(said()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
  } finally {
    app.unmount();
  }
});

// Remark 1: rebuilt screen AFTER thanks was said does not draw or say it even for one frame (iOS & Android).
test.each(["ios", "android"] as const)("F-T-048-780: rebuilt screen after thanks was said draws and says nothing (%s)", async (os) => {
  const said = spyThanks(os);
  const q = await phoneApp();
  let app = q.app;
  const post = deferred<Response>();
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => post.promise);
    await press(app, "Report message", 0);
    await press(app, "Harassment");
    await press(app, "Send report");
    await press(app, "Back");
    post.resolve(ok());
    await app.pass();
    expect(said()).toBe(1);
    expect(liveThanksVisible(app)).toBe(true);
    app.unmount();
    app = q.rebuild();
    expect(liveThanksVisible(app)).toBe(false);
    await app.pass();
    expect(said()).toBe(1);
    expect(liveThanksVisible(app)).toBe(false);
  } finally {
    app.unmount();
  }
});

// Two real acceptances in the same sign-in still produce two thanks.
test("F-T-048-780: two real acceptances produce two thanks", async () => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  const a = deferred<Response>();
  const b = deferred<Response>();
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => a.promise);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await q.app.pass(31000);
    q.answers.set(REPORTS, () => b.promise);
    await press(q.app, "Try again");
    a.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(1);
    b.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(2);
  } finally {
    q.app.unmount();
  }
});

// Sign-out clears waiting thanks; a second sign-in (also starting at id 1) sees nothing old and still says its own first thanks.
test("F-T-048-780: sign-out clears waiting thanks and new sign-in says its own first thanks", async () => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  const oldBox = safetyOutboxFor(q.owner.scopes.current()!)!;
  const a = deferred<Response>();
  const b = deferred<Response>();
  try {
    await openChat(q);
    q.answers.set(REPORTS, () => a.promise);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await press(q.app, "Report message", 1);
    a.resolve(ok());
    await q.app.pass();
    expect(oldBox.getWaitingThanks()).toEqual({ id: 1, said: false });
    await q.owner.auth.signOut();
    await q.app.pass();
    expect(oldBox.getWaitingThanks()).toBeNull();
    await q.owner.auth.register({ handle: "nice_owl", declaredAdult: true, acceptedTerms: true });
    await q.app.pass();
    expect(said()).toBe(0);
    expect(liveThanksVisible(q.app)).toBe(false);
    await openChat(q);
    q.answers.set(REPORTS, () => b.promise);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    b.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(1);
    expect(liveThanksVisible(q.app)).toBe(true);
  } finally {
    q.app.unmount();
  }
});

// Remark 5: two screens of the same sign-in alive at the same time say a waiting thanks only once.
test("F-T-048-780: two mounted screens of the same sign-in say a thanks once", async () => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  let second: Mounted | undefined;
  const post = deferred<Response>();
  try {
    await openChat(q);
    second = q.rebuild();
    await second.pass();
    q.answers.set(REPORTS, () => post.promise);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    post.resolve(ok());
    await q.app.pass();
    await second.pass();
    expect(said()).toBe(1);
  } finally {
    second?.unmount();
    q.app.unmount();
  }
});
