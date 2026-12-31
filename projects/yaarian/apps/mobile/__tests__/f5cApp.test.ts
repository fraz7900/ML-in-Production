import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";

import { AppRoot } from "../App";
import { SessionStore } from "../src/session/sessionStore";
import { appOwnerFor } from "../src/session/appOwner";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { isKnownFriend } from "../src/viewmodel/askedRequests";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage, makeRequest } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const CARD = { accountId: FRIEND, handle: "quiet_owl", ...CATALOG };
const OTHER_ID = "acct_ZZZZZZZZZZZZZZZZZZZZZZ";
const OTHER_CARD = { accountId: OTHER_ID, handle: "slow_hare", ...CATALOG };
const LIST = "GET /v1/friend-requests";
const REPORTS = "POST /v1/reports";
const CHAT_WARNING = "Your chat disappears for both of you and is erased within 3 days.";
const REPORT_FIRST = "If you want to report a message, do that first.";
const request = (from = ME, to = FRIEND, status: "pending" | "accepted" = "pending") =>
  makeRequest({ from, to, status, expiresAt: "2099-01-01T00:00:00.000Z" });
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

function spyThanks(os: "ios" | "android" = "ios") {
  jest.replaceProperty(Platform, "OS", os);
  const sp = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  sp.mockClear();
  return () => sp.mock.calls.filter(([t]) => t === REPORT_THANKS_TEXT).length;
}

function liveThanksCount(app: Mounted, all = false) {
  return app.drawn(all)
    .filter((el) => el.type === Text && el.props.accessibilityLiveRegion === "polite" && el.words.includes(REPORT_THANKS_TEXT))
    .length;
}

async function phoneApp() {
  const sent: string[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>();
  const data = (key: string, body: unknown) => answers.set(key, () => jsonResponse(body));
  data("GET /v1/catalog", CATALOG);
  data("GET /v1/me/profile", { ...CARD, accountId: ME, handle: "me_here" });
  data("GET /v1/discovery", { items: [CARD, OTHER_CARD], nextCursor: null });
  data(`GET /v1/profiles/${FRIEND}`, CARD);
  data(`GET /v1/profiles/${OTHER_ID}`, OTHER_CARD);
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
  await app.pass();
  return { app, owner, sent, answers, data, online: async () => { Socket.current.onopen?.(); await app.pass(); } };
}

// An accepted request alone is not a friendship: the friends list has to hold the person too (T-027).
const befriend = (q: Awaited<ReturnType<typeof phoneApp>>) =>
  q.data("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: CARD.handle, since: "2026-12-01T10:00:00.000Z" }] });

async function openChat(q: Awaited<ReturnType<typeof phoneApp>>) {
  befriend(q);
  q.data(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: ["m1", "m2", "m3"].map((id) => makeMessage(id, "2026-12-24T00:00:00.000Z", FRIEND)) });
  await q.online();
  const tile = q.app.find("friend tile", ({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle));
  tile.props.onClick!(event);
  await q.app.pass(650);
}

async function showUpdateCover(q: Awaited<ReturnType<typeof phoneApp>>) {
  const was = q.answers.get("GET /v1/friendships")!;
  q.answers.set("GET /v1/friendships", () => jsonResponse({ error: "client_too_old" }, 403));
  await q.owner.api.listFriends().catch(() => undefined);
  await q.app.pass();
  q.answers.set("GET /v1/friendships", was);
  expect(action(q.app, "Not now")).toBeDefined();
}

// F-T-048-750 (MAJOR): a late thanks arriving to an open form under a cover must be taken by the app's line, not silenced by the covered form.
test.each([
  ["ios", "failed line up"],
  ["ios", "form opened again"],
  ["android", "failed line up"],
  ["android", "form opened again"],
] as const)("F-T-048-750: late thanks under cover (%s, %s) is silent while covered and said once both are gone", async (os, how) => {
  const said = spyThanks(os);
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    field(q.app).onChangeText!("words");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    if (how === "failed line up") await q.app.pass(31000);
    else {
      await press(q.app, "Back");
      await press(q.app, "Report message", 0);
    }
    await showUpdateCover(q);
    post.resolve(ok());
    await q.app.pass();
    if (os === "ios") expect(said()).toBe(0);
    else expect(liveThanksCount(q.app)).toBe(0);
    await press(q.app, "Not now");
    await press(q.app, "Back");
    await q.app.pass();
    if (os === "ios") expect(said()).toBe(1);
    else expect(liveThanksCount(q.app)).toBe(1);
  } finally {
    q.app.unmount();
  }
});

// F-T-048-751 (MAJOR): iOS thanks already said must not be repeated when leaving or opening a chat.
test.each(["chat by Back", "open chat"] as const)("F-T-048-751: already-said thanks is not spoken again on iOS (%s)", async (way) => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    if (way === "open chat") await press(q.app, "Back");
    post.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(1);
    expect(q.app.text()).toContain(REPORT_THANKS_TEXT);
    if (way === "open chat") {
      const tile = q.app.find("friend tile", ({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle));
      tile.props.onClick!(event);
      await q.app.pass(650);
    } else {
      await press(q.app, "Back");
    }
    expect(said()).toBe(1);
  } finally {
    q.app.unmount();
  }
});

// F-T-048-753 (first half): thanks waiting under a cover survives the chat closing beneath it.
test("F-T-048-753: thanks waiting under a cover survives the chat closing beneath it", async () => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await showUpdateCover(q);
    post.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(0);
    q.data("GET /v1/friendships", { items: [] });
    q.answers.set(`GET /v1/friendships/${FRIENDSHIP}/messages`, () => jsonResponse({ error: "not_found" }, 404));
    await q.online();
    await q.app.pass(1000);
    await press(q.app, "Not now");
    await q.app.pass();
    expect(said()).toBe(1);
    expect(q.app.text()).toContain(REPORT_THANKS_TEXT);
  } finally {
    q.app.unmount();
  }
});

// Covered profile form clears its old failure line and closes silently while the app's line takes the receipt (faults b, c).
test("F-T-048-750: covered profile form clears its old failure line and closes silently when late answer arrives", async () => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await press(q.app, "Find friends");
    await press(q.app, "Music");
    await press(q.app, "Browse");
    const tile = q.app.find("quiet_owl tile", ({ type, props, words }) =>
      typeof type === "string" && typeof props.onClick === "function" && words.includes("quiet_owl"));
    tile.props.onClick!(event);
    await q.app.pass(650);
    await press(q.app, "Report");
    field(q.app).onChangeText!("words");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await q.app.pass(31000);
    expect(q.app.text()).toContain("Send report");
    await showUpdateCover(q);
    post.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(0);
    await press(q.app, "Not now");
    await q.app.pass();
    expect(said()).toBe(1);
    expect(q.app.text()).toContain(REPORT_THANKS_TEXT);
    expect(action(q.app, "Send report")).toBeUndefined();
    expect(q.app.text()).not.toContain("Can't reach Yaarian");
    expect(q.app.text()).not.toContain("timed out");
  } finally {
    q.app.unmount();
  }
});

// F-T-052-700 (f12): friend memory is per person, not everyone once one friend is known.
test("F-T-052-700/f12: a stranger is not treated as a known friend after visiting a friend", async () => {
  const q = await phoneApp();
  try {
    befriend(q);
    q.data(LIST, { items: [request(FRIEND, ME, "accepted")] });
    await press(q.app, "Find friends");
    await press(q.app, "Music");
    await press(q.app, "Browse");
    const friendTile = q.app.find("quiet_owl tile", ({ type, props, words }) =>
      typeof type === "string" && typeof props.onClick === "function" && words.includes("quiet_owl"));
    friendTile.props.onClick!(event);
    await q.app.pass(650);
    expect(isKnownFriend(q.owner.scopes.current()!, FRIEND)).toBe(true);
    expect(isKnownFriend(q.owner.scopes.current()!, OTHER_ID)).toBe(false);
    await press(q.app, "Back");
    q.answers.set(LIST, () => deferred<Response>().promise);
    const otherTile = q.app.find("slow_hare tile", ({ type, props, words }) =>
      typeof type === "string" && typeof props.onClick === "function" && words.includes("slow_hare"));
    otherTile.props.onClick!(event);
    await q.app.pass(650);
    expect(action(q.app, "Send friend request")).toBeDefined();
    await press(q.app, "Block");
    expect(q.app.text()).not.toContain(CHAT_WARNING);
  } finally {
    q.app.unmount();
  }
});

// F-T-052-700 (m11): an in-time report success is remembered when the form is opened again.
test("F-T-052-700/m11: report accepted in time stays remembered when reopening the form", async () => {
  const q = await phoneApp();
  try {
    q.answers.set(REPORTS, () => ok());
    await openChat(q);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await press(q.app, "Report message", 0);
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).not.toContain(REPORT_FIRST);
  } finally {
    q.app.unmount();
  }
});

// F-T-052-700 (f10): lifting a suspension keeps the friend memory.
test("F-T-052-700/f10: a suspension does not empty the friend memory", async () => {
  const q = await phoneApp();
  try {
    befriend(q);
    q.data(LIST, { items: [request(FRIEND, ME, "accepted")] });
    await press(q.app, "Find friends");
    await press(q.app, "Music");
    await press(q.app, "Browse");
    const friendTile = q.app.find("quiet_owl tile", ({ type, props, words }) =>
      typeof type === "string" && typeof props.onClick === "function" && words.includes("quiet_owl"));
    friendTile.props.onClick!(event);
    await q.app.pass(650);
    const { auth, scopes } = q.owner;
    const scope = scopes.current()!;
    expect(isKnownFriend(scope, FRIEND)).toBe(true);
    q.data("GET /v1/account/status", { status: "suspended", until: null, reason: "spam" });
    auth.suspended(auth.token()!, auth.currentAsked());
    await q.app.pass();
    q.data("GET /v1/account/status", { status: "active" });
    await auth.checkAccount();
    await q.app.pass();
    expect(isKnownFriend(scope, FRIEND)).toBe(true);
  } finally {
    q.app.unmount();
  }
});

// F-T-048-753 (two receipts): thanks 1 stands, cover comes up, thanks 2 replaces notice 1 under the cover, chat closes beneath.
test.each(["ios", "android"] as const)("F-T-048-753: second late thanks replacing a shown thanks under cover survives chat closing (%s)", async (os) => {
  const said = spyThanks(os);
  const q = await phoneApp();
  const post1 = deferred<Response>();
  const post2 = deferred<Response>();
  let call = 0;
  try {
    q.answers.set(REPORTS, () => (++call === 1 ? post1.promise : post2.promise));
    await openChat(q);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await q.app.pass(31000);
    await press(q.app, "Report message", 1);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    post1.resolve(ok());
    await q.app.pass();
    if (os === "ios") expect(said()).toBe(1);
    else expect(liveThanksCount(q.app)).toBe(1);
    await showUpdateCover(q);
    post2.resolve(ok());
    await q.app.pass();
    if (os === "ios") expect(said()).toBe(1);
    else expect(liveThanksCount(q.app)).toBe(0);
    q.data("GET /v1/friendships", { items: [] });
    q.answers.set(`GET /v1/friendships/${FRIENDSHIP}/messages`, () => jsonResponse({ error: "not_found" }, 404));
    await q.online();
    await q.app.pass(1000);
    await press(q.app, "Not now");
    await q.app.pass();
    if (os === "ios") expect(said()).toBe(2);
    else expect(liveThanksCount(q.app)).toBe(1);
    expect(q.app.text()).toContain(REPORT_THANKS_TEXT);
  } finally {
    q.app.unmount();
  }
});
