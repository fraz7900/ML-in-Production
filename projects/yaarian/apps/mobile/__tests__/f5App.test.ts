import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Dimensions, PixelRatio, Platform, ScrollView, StyleSheet, Text, useColorScheme } from "react-native";
import { AppRoot } from "../App";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { EventBus } from "../src/events/bus";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { PracticeReport } from "../src/ui/PracticeReport";
import { LateReportThanks, REPORT_THANKS_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { colours } from "../src/ui/theme";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { wasAsked } from "../src/viewmodel/askedRequests";
import { DELETE_SENTENCES } from "../src/viewmodel/deletionTexts";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage, makeRequest } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const CARD = { accountId: FRIEND, handle: "quiet_owl", ...CATALOG };
const LIST = "GET /v1/friend-requests";
const SEND = "POST /v1/friend-requests";
const OFFER = "Send friend request";
const CHAT_WARNING = "Your chat disappears for both of you and is erased within 3 days.";
const REPORT_FIRST = "If you want to report a message, do that first.";
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const request = (from = ME, to = FRIEND, status: "pending" | "accepted" = "pending") =>
  makeRequest({ from, to, status, expiresAt: "2099-01-01T00:00:00.000Z" });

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

// Astra q/empty: erase the practice draft, then type identical words in a second form.
test.each(["chat", "profile"] as const)("579: Close on the empty card preserves the later %s draft and fallback", async (context) => {
  const api = { block: jest.fn(), report: jest.fn() } as never;
  const outbox = new SafetyOutbox(api, new EventBus());
  const card = mount(React.createElement(PracticeReport, {
    reporting: { api, outbox, blockPeer: async () => "ok" as const, open: null, set: jest.fn() },
    reported: { requestId: "r1", accountId: FRIEND, name: "quiet_owl" },
    covered: () => false,
  }));
  let other: Mounted | undefined;
  try {
    await press(card, "Report");
    field(card).onChangeText!("same");
    await card.pass();
    expect(field(card).value).toBe("same");
    field(card).onChangeText!("");
    await card.pass();
    expect(field(card).value).toBe("");
    await press(card, "Report");
    expect(card.drawn().some(({ props }) => typeof props.onChangeText === "function")).toBe(false);
    other = mount(React.createElement(SafetyPanel, {
      api, outbox, openOnly: true, onBlocked: jest.fn(),
      target: { accountId: FRIEND, context, ...(context === "chat" ? { messageId: "m1" } : {}) },
    }));
    field(other).onChangeText!("same");
    await other.pass();
    expect(field(other).value).toBe("same");
    await press(card, "Close");
    await other.pass();
    expect([field(other).value, outbox.draft(FRIEND)]).toEqual(["same", "same"]);
  } finally {
    other?.unmount();
    card.unmount();
  }
});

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

// Astra o/lift: the same scope survives a suspension, with a new API client.
test.each(["sent", "held", "off"] as const)("73: same sign-in suspension then active, POST %s", async (how) => {
  const q = await phoneApp();
  const post = deferred<Response>();
  q.answers.set(SEND, () => post.promise);
  try {
    await q.browse();
    await q.visit();
    await press(q.app, OFFER);
    expect(q.sent.filter((key) => key === SEND)).toHaveLength(1);
    if (how === "sent") {
      post.resolve(jsonResponse(request(), 201));
      await q.app.pass();
      expect(q.app.text()).toContain("Friend request sent.");
    }
    q.answers.set(LIST, () => jsonResponse({ error: "internal" }, 500));
    const { auth, scopes } = q.owner;
    const scope = scopes.current();
    if (how === "off") {
      await auth.signOut();
      post.resolve(jsonResponse(request(), 201));
      await q.app.pass();
      await auth.register({ handle: "nice_owl", declaredAdult: true, acceptedTerms: true });
      await q.app.pass();
      expect(scopes.current()).not.toBe(scope);
    } else {
      const oldClient = scope!.api;
      q.data("GET /v1/account/status", { status: "suspended", until: null, reason: "spam" });
      auth.suspended(auth.token()!, auth.currentAsked());
      await q.app.pass();
      expect(auth.getView().barred).not.toBeNull();
      q.data("GET /v1/account/status", { status: "active" });
      await auth.checkAccount();
      await q.app.pass();
      expect(auth.getView().barred).toBeNull();
      expect(scopes.current()).toBe(scope);
      expect(scope!.api).not.toBe(oldClient);
    }
    await q.browse();
    await q.visit();
    if (how === "held") {
      post.resolve(jsonResponse(request(), 201));
      await q.app.pass();
    }
    expect(action(q.app, OFFER) !== undefined).toBe(how !== "sent");
    if (how === "sent") {
      expect(wasAsked(scope!, FRIEND)).toBe(true);
      await auth.signOut();
      expect(wasAsked(scope!, FRIEND)).toBe(false);
    }
  } finally {
    q.app.unmount();
  }
});

// Opus N1: reconnect confirms the request before the original POST fails.
test("170: a list naming the request wins over the lost POST, including at the next visit", async () => {
  const q = await phoneApp();
  const post = deferred<Response>();
  q.answers.set(SEND, () => post.promise);
  try {
    await q.browse();
    await q.visit();
    await press(q.app, OFFER);
    expect(q.sent.filter((key) => key === SEND)).toHaveLength(1);
    const before = q.sent.filter((key) => key === LIST).length;
    q.data(LIST, { items: [request()] });
    await q.online();
    expect(q.sent.filter((key) => key === LIST).length).toBeGreaterThan(before);
    post.reject(new Error("offline"));
    await q.app.pass();
    const offeredNow = action(q.app, OFFER) !== undefined;
    await press(q.app, "Back");
    q.answers.set(LIST, () => deferred<Response>().promise);
    await q.visit();
    expect([offeredNow, action(q.app, OFFER) !== undefined]).toEqual([false, false]);
  } finally {
    q.app.unmount();
  }
});

// Opus V5: a stale discovery result can lead to either direction of an accepted request.
test.each([[FRIEND, ME], [ME, FRIEND]])("147: no hello after an accepted request from %s to %s or on revisit", async (from, to) => {
  const q = await phoneApp();
  try {
    befriend(q);
    q.data(LIST, { items: [request(from, to, "accepted")] });
    q.answers.set(SEND, () => jsonResponse({ error: "conflict" }, 409));
    await q.browse();
    await q.visit();
    const first = action(q.app, OFFER) !== undefined;
    if (first) await press(q.app, OFFER);
    await q.online();
    const after = action(q.app, OFFER) !== undefined;
    await press(q.app, "Back");
    q.answers.set(LIST, () => deferred<Response>().promise);
    await q.visit();
    expect([first, after, action(q.app, OFFER) !== undefined]).toEqual([false, false, false]);
  } finally {
    q.app.unmount();
  }
});

test.each([[FRIEND, ME], [ME, FRIEND]])("147: accepted request from %s to %s is recognized with own profile unloaded", async (from, to) => {
  const api = {
    getProfile: async () => CARD,
    listFriendRequests: async () => ({ items: [request(from, to, "accepted")] }),
  } as never;
  const app = mount(React.createElement(ProfileScreen, { api, profile: CARD, own: null, onBack: jest.fn() }));
  try {
    await app.pass();
    expect(app.text()).toContain("You're already connected");
    expect(action(app, OFFER)).toBeUndefined();
  } finally {
    app.unmount();
  }
});

// Opus R1: after a late thanks has appeared, opening and closing another form does not replay it.
test.each([false, true])("710: late thanks appears and is spoken once (arrives with a form open: %s)", async (whileOpen) => {
  if (whileOpen) jest.replaceProperty(Platform, "OS", "ios");
  const spoken = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set("POST /v1/reports", () => post.promise);
    await openChat(q);
    await press(q.app, "Report message");
    field(q.app).onChangeText!("a");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    expect(q.sent).toContain("POST /v1/reports");
    await press(q.app, "Back");
    if (whileOpen) await press(q.app, "Report message", 1);
    post.resolve(new Response(null, { status: 204 }));
    await q.app.pass();
    if (whileOpen) {
      expect(q.app.text()).not.toContain(REPORT_THANKS_TEXT);
      expect(spoken.mock.calls.filter(([line]) => line === REPORT_THANKS_TEXT)).toHaveLength(0);
      await press(q.app, "Back");
    }
    const first = q.app.text().includes(REPORT_THANKS_TEXT);
    await press(q.app, "Report message", 1);
    const beside = q.app.text().includes(REPORT_THANKS_TEXT);
    await press(q.app, "Back");
    const second = q.app.text().includes(REPORT_THANKS_TEXT);
    await press(q.app, "Report message", 2);
    await press(q.app, "Back");
    expect([first, beside, second, q.app.text().includes(REPORT_THANKS_TEXT)]).toEqual([true, false, false, false]);
    if (whileOpen) expect(spoken.mock.calls.filter(([line]) => line === REPORT_THANKS_TEXT)).toHaveLength(1);
  } finally {
    q.app.unmount();
  }
});

test("710: Android fills the mounted late-thanks live line", async () => {
  const app = mount(React.createElement(LateReportThanks, { text: REPORT_THANKS_TEXT }));
  const liveWords = () => app.drawn(true)
    .filter((line) => line.type === Text && line.props.accessibilityLiveRegion === "polite")
    .map((line) => line.words);
  try {
    expect(liveWords()).toEqual([""]);
    await app.pass();
    expect(liveWords()).toEqual([REPORT_THANKS_TEXT]);
    await app.pass();
    expect(liveWords()).toEqual([REPORT_THANKS_TEXT]);
  } finally {
    app.unmount();
  }
});

test.each(["chat", "unsent message report", "sent message report", "gone chat"] as const)("block chat warning: %s", async (where) => {
  const q = await phoneApp();
  try {
    await openChat(q);
    if (where !== "chat") await press(q.app, "Report message");
    if (where === "sent message report") {
      q.answers.set("POST /v1/reports", () => new Response(null, { status: 204 }));
      await press(q.app, "Harassment");
      await press(q.app, "Send report");
      expect(q.app.text()).toContain(REPORT_THANKS_TEXT);
    }
    if (where === "gone chat") {
      q.data("GET /v1/friendships", { items: [] });
      q.answers.set(`GET /v1/friendships/${FRIENDSHIP}/messages`, () => jsonResponse({ error: "not_found" }, 404));
      await q.online();
      expect(q.app.text()).toContain("This chat is no longer available.");
    }
    await press(q.app, "Block");
    expect(q.app.text()).toContain("You won't see or reach each other any more.");
    expect(q.app.text().includes(CHAT_WARNING)).toBe(where !== "gone chat");
    expect(q.app.text().includes(REPORT_FIRST)).toBe(where === "chat" || where === "unsent message report");
  } finally {
    q.app.unmount();
  }
});

test.each(["incoming", "outgoing", "non-friend", "loading", "failed"] as const)("block profile warning: %s", async (status) => {
  const q = await phoneApp();
  try {
    if (status === "incoming" || status === "outgoing") befriend(q);
    if (status === "incoming") q.data(LIST, { items: [request(FRIEND, ME, "accepted")] });
    if (status === "outgoing") q.data(LIST, { items: [request(ME, FRIEND, "accepted")] });
    if (status === "loading") q.answers.set(LIST, () => deferred<Response>().promise);
    if (status === "failed") q.answers.set(LIST, () => jsonResponse({ error: "internal" }, 500));
    await q.browse();
    await q.visit();
    await press(q.app, "Block");
    expect(q.app.text()).toContain("You won't see or reach each other any more.");
    expect(q.app.text().includes(CHAT_WARNING)).toBe(status === "incoming" || status === "outgoing");
  } finally {
    q.app.unmount();
  }
});

test("an open Block question keeps the known chat warning through a failed list refresh and says it once", async () => {
  jest.replaceProperty(Platform, "OS", "ios");
  const spoken = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  const q = await phoneApp();
  const refresh = deferred<Response>();
  try {
    befriend(q);
    q.data(LIST, { items: [request(FRIEND, ME, "accepted")] });
    await q.browse();
    await q.visit();
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    const readsBefore = q.sent.filter((key) => key === LIST).length;
    q.answers.set(LIST, () => refresh.promise);
    await q.online();
    expect(q.sent.filter((key) => key === LIST).length).toBeGreaterThan(readsBefore);
    const whileWaiting = q.app.text().includes(CHAT_WARNING);
    refresh.resolve(jsonResponse({ error: "internal" }, 500));
    await q.app.pass();
    const afterFailure = q.app.text().includes(CHAT_WARNING);
    const blockAnnouncements = spoken.mock.calls.filter(([line]) => line.includes("You won't see or reach each other"));
    expect([whileWaiting, afterFailure, blockAnnouncements.length]).toEqual([true, true, 1]);
    expect(blockAnnouncements[0]?.[0]).toContain(CHAT_WARNING);
  } finally {
    q.app.unmount();
  }
});

test("Block in a call still acts immediately", async () => {
  const block = jest.fn(async () => undefined);
  const app = mount(React.createElement(SafetyPanel, { api: { block } as never, target: { accountId: FRIEND, context: "call" }, onBlocked: jest.fn() }));
  try {
    await press(app, "Block");
    expect(block).toHaveBeenCalledWith({ accountId: FRIEND });
    expect(app.text()).not.toContain(CHAT_WARNING);
  } finally {
    app.unmount();
  }
});

test.each([
  ["ios", "light"], ["ios", "dark"], ["android", "light"], ["android", "dark"],
] as const)("deletion and block copy in scrollable screens at 2x on %s in %s mode", async (os, scheme) => {
  jest.replaceProperty(Platform, "OS", os);
  (useColorScheme as jest.Mock).mockReturnValue(scheme);
  jest.spyOn(PixelRatio, "getFontScale").mockReturnValue(2);
  jest.spyOn(Dimensions, "get").mockReturnValue({ width: 320, height: 568, scale: 2, fontScale: 2 });
  const q = await phoneApp();
  const attainable = (labels: string[], sentences: readonly string[]) => {
    const elements = q.app.drawn();
    const scroller = elements.find((element) => element.type === ScrollView && labels.every((label) => element.words.includes(label)));
    expect(scroller).toBeDefined();
    for (const label of labels) expect(action(q.app, label)?.touchable).toBe(true);
    for (const sentence of sentences) {
      const line = q.app.find(sentence, (element) => element.type === Text && element.words === sentence);
      expect(line.props.numberOfLines).toBeUndefined();
      expect(StyleSheet.flatten(line.props.style as never)).toMatchObject({ color: colours[scheme].greyText });
      expect(StyleSheet.flatten(line.props.style as never)).not.toHaveProperty("height");
    }
  };
  try {
    await openChat(q);
    await press(q.app, "Block");
    attainable(["Go back", "Block"], [CHAT_WARNING, REPORT_FIRST]);
    await press(q.app, "Go back");
    await press(q.app, "Back");
    await press(q.app, "Settings");
    await press(q.app, "Delete my account");
    attainable(["Keep my account", "Delete for good"], DELETE_SENTENCES);
    const eraseBy = "2027-01-24T12:00:00.000Z";
    q.data("DELETE /v1/account", { eraseBy });
    await press(q.app, "Delete for good");
    const date = new Date(eraseBy).toLocaleDateString(undefined, { dateStyle: "long" });
    const farewell = [
      "Your account is deleted.",
      `Your chats are erased within 3 days, your profile, requests and calls by ${date}.`,
      "If a call was not closed properly, the record that it took place can stay longer.",
    ];
    for (const sentence of farewell) {
      const line = q.app.find(sentence, (element) => element.type === Text && element.words === sentence);
      expect(line.props.accessibilityLiveRegion).toBe("polite");
    }
  } finally {
    (useColorScheme as jest.Mock).mockReset();
    q.app.unmount();
  }
});
