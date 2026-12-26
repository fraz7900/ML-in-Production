import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { AppRoot } from "../App";
import { SessionStore } from "../src/session/sessionStore";
import { appOwnerFor } from "../src/session/appOwner";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage, makeRequest } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const CARD = { accountId: FRIEND, handle: "quiet_owl", ...CATALOG };
const LIST = "GET /v1/friend-requests";
const OFFER = "Send friend request";
const REPORTS = "POST /v1/reports";
const CHAT_WARNING = "Your chat disappears for both of you and is erased within 3 days.";
const REPORT_FIRST = "If you want to report a message, do that first.";
const SENT_LINE = "You've sent a request. You'll be friends when they accept.";
const ASKED_YOU_LINE = "They've already asked you. Answer under Requests.";
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const request = (from = ME, to = FRIEND, status: "pending" | "accepted" = "pending") =>
  makeRequest({ from, to, status, expiresAt: "2099-01-01T00:00:00.000Z" });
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

function spyThanks() {
  jest.replaceProperty(Platform, "OS", "ios");
  const sp = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  sp.mockClear();
  return () => sp.mock.calls.filter(([t]) => t === REPORT_THANKS_TEXT).length;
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
  const browse = async () => {
    await press(app, "Find friends");
    await press(app, "Music");
    await press(app, "Browse");
  };
  const visit = async () => {
    const tile = app.find("quiet_owl tile", ({ type, props, words }) =>
      typeof type === "string" && typeof props.onClick === "function" && words.includes("quiet_owl"));
    tile.props.onClick!(event);
    await app.pass(650);
  };
  await app.pass();
  return { app, owner, sent, answers, data, browse, visit, online: async () => { Socket.current.onopen?.(); await app.pass(); } };
}

async function openChat(q: Awaited<ReturnType<typeof phoneApp>>) {
  q.data("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: CARD.handle, since: "2026-12-01T10:00:00.000Z" }] });
  q.data(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: ["m1", "m2", "m3"].map((id) => makeMessage(id, "2026-12-24T00:00:00.000Z", FRIEND)) });
  await q.online();
  const tile = q.app.find("friend tile", ({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle));
  tile.props.onClick!(event);
  await q.app.pass(650);
}

// F-T-048-741 (MAJOR): one report receipt must be thanked once (timeout and reopened form).
test("F-T-048-741: late thanks after 30 s timeout is spoken once, not again after Back", async () => {
  const count = spyThanks();
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    field(q.app).onChangeText!("text0");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await q.app.pass(31000);
    post.resolve(ok());
    await q.app.pass();
    const first = count();
    await press(q.app, "Back");
    await q.app.pass();
    expect([first, count()]).toEqual([1, 1]);
  } finally {
    q.app.unmount();
  }
});

test("F-T-048-741: late thanks when same message form is reopened is spoken once, not again after Back", async () => {
  const count = spyThanks();
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    field(q.app).onChangeText!("xxx");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await press(q.app, "Report message", 0);
    post.resolve(ok());
    await q.app.pass();
    const first = count();
    await press(q.app, "Back");
    await q.app.pass();
    expect([first, count()]).toEqual([1, 1]);
  } finally {
    q.app.unmount();
  }
});

// F-T-052-671 / 662 (MAJOR), F-T-054-191, 201: known friend memory across revisit.
test.each([
  ["mine", "pending"],
  ["mine", "failed"],
  ["theirs", "pending"],
  ["theirs", "failed"],
] as const)("F-T-052-671/662: known friend (%s) revisit with %s list keeps chat warning and neutral line", async (who, mode) => {
  const q = await phoneApp();
  try {
    q.data(LIST, { items: [who === "mine" ? request(ME, FRIEND, "accepted") : request(FRIEND, ME, "accepted")] });
    await q.browse();
    await q.visit();
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).toContain(REPORT_FIRST);
    await press(q.app, "Go back");
    await press(q.app, "Back");
    q.answers.set(LIST, () => (mode === "pending" ? deferred<Response>().promise : jsonResponse({ error: "internal" }, 500)));
    await q.visit();
    expect(action(q.app, OFFER)).toBeUndefined();
    expect(q.app.text()).not.toContain(SENT_LINE);
    expect(q.app.text()).not.toContain(ASKED_YOU_LINE);
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).toContain(REPORT_FIRST);
  } finally {
    q.app.unmount();
  }
});

// F-T-052-672 / 660 (MAJOR): report-first advice follows message id, not global open form.
test.each(["other", "edit", "return"] as const)("F-T-052-672/660: report-first advice by message id (%s)", async (mode) => {
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    field(q.app).onChangeText!("xxx");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    if (mode === "other") {
      await press(q.app, "Back");
      await press(q.app, "Report message", 1);
      await press(q.app, "Block");
      expect(q.app.text()).toContain(CHAT_WARNING);
      expect(q.app.text()).toContain(REPORT_FIRST);
      return;
    }
    post.resolve(ok());
    await q.app.pass();
    if (mode === "edit") {
      field(q.app).onChangeText!("extra");
      await q.app.pass();
    } else {
      await press(q.app, "Back");
      await press(q.app, "Report message", 0);
    }
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).not.toContain(REPORT_FIRST);
  } finally {
    q.app.unmount();
  }
});
