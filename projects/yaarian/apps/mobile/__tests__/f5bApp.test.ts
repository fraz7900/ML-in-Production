import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";

import { AppRoot } from "../App";
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { SessionStore } from "../src/session/sessionStore";
import { appOwnerFor } from "../src/session/appOwner";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { BlockBack, LateReportThanks, REPORT_THANKS_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { SaidError } from "../src/ui/SaidError";
import { CoveredContext } from "../src/ui/Underneath";
import { isKnownFriend, wasAsked } from "../src/viewmodel/askedRequests";
import { SafetyOutbox, safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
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
    befriend(q);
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

// F-T-052-672/660 + b4/during/b7: in-flight for same message hides advice; failure restores it; general form keeps it.
test("F-T-052-672/660: in-flight hides advice for this message, failure restores it, general chat keeps it", async () => {
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).not.toContain(REPORT_FIRST);
    await press(q.app, "Go back");
    post.resolve(jsonResponse({ error: "internal" }, 500));
    await q.app.pass();
    await press(q.app, "Block");
    expect(q.app.text()).toContain(REPORT_FIRST);
    await press(q.app, "Go back");
    q.answers.set(REPORTS, () => ok());
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).toContain(REPORT_FIRST);
  } finally {
    q.app.unmount();
  }
});

// b7: general profile/chat form without messageId keeps report-first advice even after reporting without outbox.
test("F-T-052-663/b7: general form keeps report-first advice after sending a report (no outbox)", async () => {
  const app = mount(React.createElement(SafetyPanel, {
    api: { report: async () => undefined, block: async () => undefined } as never,
    target: { accountId: FRIEND, context: "profile" },
    losesChat: true,
    onBlocked: jest.fn(),
  }));
  try {
    await press(app, "Report");
    await press(app, "Harassment");
    await press(app, "Send report");
    await press(app, "Block");
    expect(app.text()).toContain(CHAT_WARNING);
    expect(app.text()).toContain(REPORT_FIRST);
  } finally {
    app.unmount();
  }
});

// 672/660 (a): a second failed report about an already-reported message keeps the advice hidden.
test("F-T-052-672/660: failed second report on an already-reported message keeps report-first advice hidden", async () => {
  const q = await phoneApp();
  try {
    q.answers.set(REPORTS, () => ok());
    await openChat(q);
    await press(q.app, "Report message", 0);
    field(q.app).onChangeText!("first");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    field(q.app).onChangeText!("second");
    await q.app.pass();
    q.answers.set(REPORTS, () => jsonResponse({ error: "internal" }, 500));
    await press(q.app, "Send report");
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).not.toContain(REPORT_FIRST);
  } finally {
    q.app.unmount();
  }
});

// 672/660 (b): retrying a failed report hides the advice while on the way, and restores it if it fails again.
test("F-T-052-672/660: Try again hides report-first advice while in flight and restores it on repeat failure", async () => {
  const q = await phoneApp();
  const retryPost = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => jsonResponse({ error: "internal" }, 500));
    await openChat(q);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Block");
    expect(q.app.text()).toContain(REPORT_FIRST);
    await press(q.app, "Go back");
    await press(q.app, "Back");
    await press(q.app, "Report message", 0);
    q.answers.set(REPORTS, () => retryPost.promise);
    const box = safetyOutboxFor(q.owner.scopes.current()!)!;
    const retrying = box.retry(FRIEND);
    await q.app.pass();
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).not.toContain(REPORT_FIRST);
    await press(q.app, "Go back");
    retryPost.resolve(jsonResponse({ error: "internal" }, 500));
    await retrying;
    await q.app.pass();
    await press(q.app, "Block");
    expect(q.app.text()).toContain(REPORT_FIRST);
  } finally {
    q.app.unmount();
  }
});

// F-T-052-671/662: friend memory cleared on sign-out, kept against older/failed list, cleared by newer list.
test("F-T-052-671/662: friend memory clears on sign-out and resists older or failed lists", async () => {
  const q = await phoneApp();
  const older = deferred<{ items: [] }>();
  let listCalls = 0;
  try {
    befriend(q);
    q.answers.set(LIST, () => {
      listCalls += 1;
      if (listCalls === 1) return jsonResponse({ items: [] });
      if (listCalls === 2) return jsonResponse({ items: [request(FRIEND, ME, "accepted")] });
      return jsonResponse({ error: "internal" }, 500);
    });
    const scope = q.owner.scopes.current()!;
    await q.browse();
    await q.visit();
    // An older empty list started before acceptance must not undo a newer accepted confirmation.
    const second = mount(React.createElement(ProfileScreen, {
      api: {
        getProfile: async () => CARD,
        listFriendRequests: () => older.promise,
      } as never,
      scope,
      profile: CARD,
      own: CARD,
      onBack: jest.fn(),
    }));
    await second.pass();
    await q.online();
    expect(isKnownFriend(scope, FRIEND)).toBe(true);
    older.resolve({ items: [] });
    await second.pass();
    await q.app.pass();
    second.unmount();
    expect(isKnownFriend(scope, FRIEND)).toBe(true);
    await q.online();
    expect(isKnownFriend(scope, FRIEND)).toBe(true);
    q.data("GET /v1/friendships", { items: [] });
    q.answers.set(LIST, () => jsonResponse({ items: [] }));
    await q.online();
    expect(isKnownFriend(scope, FRIEND)).toBe(false);
    befriend(q);
    q.data(LIST, { items: [request(FRIEND, ME, "accepted")] });
    await q.online();
    expect(isKnownFriend(scope, FRIEND)).toBe(true);
    await q.owner.auth.signOut();
    expect(isKnownFriend(scope, FRIEND)).toBe(false);
  } finally {
    q.app.unmount();
  }
});

// F-T-054-190 + 201: failed send does not replace list line; accepted incoming replaces Answer under Requests.
test("F-T-054-190/201: failed send keeps incoming request line; accepted replaces it with neutral line", async () => {
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(LIST, () => deferred<Response>().promise);
    q.answers.set("POST /v1/friend-requests", () => post.promise);
    await q.browse();
    await q.visit();
    await press(q.app, OFFER);
    q.data(LIST, { items: [request(FRIEND, ME, "pending")] });
    await q.online();
    expect(q.app.text()).toContain(ASKED_YOU_LINE);
    post.reject(new Error("offline"));
    await q.app.pass();
    expect(q.app.text()).toContain(ASKED_YOU_LINE);
    befriend(q);
    q.data(LIST, { items: [request(FRIEND, ME, "accepted")] });
    await q.online();
    expect(q.app.text()).not.toContain(ASKED_YOU_LINE);
    expect(q.app.text()).toContain("You're already connected");
  } finally {
    q.app.unmount();
  }
});

// F-T-048-742: two consecutive late receipts are each announced once.
test("F-T-048-742: two late receipts in a row are both announced", async () => {
  const count = spyThanks();
  const q = await phoneApp();
  try {
    const box = safetyOutboxFor(q.owner.scopes.current()!)!;
    for (const messageId of ["m1", "m2"]) {
      box.sent({ kind: "report", report: { context: "chat", category: "harassment", targetAccountId: FRIEND, messageId } }, true);
      await q.app.pass();
      expect(q.app.text()).toContain(REPORT_THANKS_TEXT);
    }
    expect(count()).toBe(2);
  } finally {
    q.app.unmount();
  }
});

// F-T-048-730: late thanks arriving under a cover is spoken when the cover goes.
test("F-T-048-730: late thanks waits silently under a cover and speaks once uncovered", async () => {
  const count = spyThanks();
  let isCovered = true;
  let uncover!: () => void;
  function Wrapper() {
    const [, setTick] = React.useState(0);
    uncover = () => {
      isCovered = false;
      setTick((n) => n + 1);
    };
    return React.createElement(
      CoveredContext.Provider,
      { value: () => isCovered },
      React.createElement(LateReportThanks, { text: REPORT_THANKS_TEXT }),
    );
  }
  const app = mount(React.createElement(Wrapper));
  try {
    await app.pass();
    expect(count()).toBe(0);
    uncover();
    await app.pass();
    expect(count()).toBe(1);
    expect(app.text()).toContain(REPORT_THANKS_TEXT);
  } finally {
    app.unmount();
  }
});

// F-T-048-731: thanks waiting beside an open form survives leaving by tab; a shown thanks does not return.
test("F-T-048-731: waiting thanks survives leaving by tab, shown thanks clears on tab change", async () => {
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await q.browse();
    await q.visit();
    await press(q.app, "Report");
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await q.visit();
    await press(q.app, "Report");
    post.resolve(ok());
    await q.app.pass();
    expect(q.app.text()).not.toContain(REPORT_THANKS_TEXT);
    await press(q.app, "Friends");
    expect(q.app.text()).toContain(REPORT_THANKS_TEXT);
    await press(q.app, "Settings");
    expect(q.app.text()).not.toContain(REPORT_THANKS_TEXT);
  } finally {
    q.app.unmount();
  }
});

// F-T-052-661 + b6: Block question lines mount empty on Android before filling.
test("F-T-052-661/b6: Block question mounts empty live lines first on Android, including a joining chat warning", async () => {
  const liveLines = (host: Mounted) => host.drawn(true).filter((el) => el.type === Text && el.props.accessibilityLiveRegion === "polite").map((el) => el.words);
  const app = mount(React.createElement(BlockBack, { onKeep: jest.fn(), losesChat: false, reportFirst: true }));
  try {
    expect(liveLines(app)).toEqual([""]);
    await app.pass();
    expect(liveLines(app)).toEqual(["You won't see or reach each other any more. You can't undo this."]);
  } finally {
    app.unmount();
  }
  const joined = mount(React.createElement(BlockBack, { onKeep: jest.fn(), losesChat: true, reportFirst: true }));
  try {
    expect(liveLines(joined)).toEqual(["", "", ""]);
    await joined.pass();
    expect(liveLines(joined)).toEqual([
      "You won't see or reach each other any more. You can't undo this.",
      CHAT_WARNING,
      REPORT_FIRST,
    ]);
  } finally {
    joined.unmount();
  }
});

// F-T-052-663 / b2: gone profile does not name a chat in the Block question.
test("F-T-052-663/b2: gone profile in report-only mode does not show chat-loss warning", async () => {
  const api = {
    getProfile: async () => { throw new ApiError("not_found", 404); },
    listFriendRequests: async () => ({ items: [request(FRIEND, ME, "accepted")] }),
    block: jest.fn(),
    report: jest.fn(),
  } as never;
  const outbox = new SafetyOutbox(api, new EventBus());
  outbox.setDraft(FRIEND, "draft");
  const app = mount(React.createElement(ProfileScreen, { api, profile: CARD, own: CARD, outbox, onBack: jest.fn() }));
  try {
    await app.pass();
    await press(app, "Block");
    expect(app.text()).not.toContain(CHAT_WARNING);
  } finally {
    app.unmount();
  }
});

// F-T-052-663 / n1, n3, split: SaidError with good=true mounts 3 separate empty live lines.
test("F-T-052-663/n1/n3/split: SaidError good=true mounts three separate empty live lines", async () => {
  const app = mount(React.createElement(SaidError, { text: "One.\nTwo.\nThree.", good: true }));
  const liveLines = () => app.drawn(true).filter((el) => el.type === Text && el.props.accessibilityLiveRegion === "polite").map((el) => el.words);
  try {
    expect(liveLines()).toEqual(["", "", ""]);
    await app.pass();
    expect(liveLines()).toEqual(["One.", "Two.", "Three."]);
  } finally {
    app.unmount();
  }
});

// F-T-048-733 / 740 (d1, d3, d4, d7, equal): draft object identity checks on Close.
test("F-T-048-733/740: draft identity checks preserve newer identical words on Close (d1, d3, d4, d7, equal)", async () => {
  const box = new SafetyOutbox({} as never, new EventBus());
  // d1: fallback is the same object reference as scoped draft, so closing that draft clears fallback too.
  box.setDraftFor(FRIEND, "chat\0m1", "drop");
  box.draftShownAt(FRIEND, "card r0", "chat\0m1");
  box.giveUpDraft(FRIEND, "card r0");
  expect(box.draft(FRIEND)).toBe("");
  // d4 + equal: replacing fallback with identical words from another form survives Close.
  box.setDraftFor(FRIEND, "profile\0", "same");
  box.draftShownAt(FRIEND, "card r1", "profile\0");
  box.setDraftFor(FRIEND, "chat\0m2", "same");
  box.giveUpDraft(FRIEND, "card r1");
  expect(box.draft(FRIEND)).toBe("same");
  // d3: scoped draft replaced with identical words survives Close.
  box.setDraftFor(FRIEND, "chat\0m3", "keep");
  box.draftShownAt(FRIEND, "card r2", "chat\0m3");
  box.setDraftFor(FRIEND, "chat\0m3", "keep");
  box.giveUpDraft(FRIEND, "card r2");
  expect(box.draftFor(FRIEND, "chat\0m3")).toBe("keep");
  // d7: closing a scoped draft sets empty string rather than deleting and exposing fallback.
  box.setDraftFor(FRIEND, "chat\0m4", "first");
  box.draftShownAt(FRIEND, "card r3", "chat\0m4");
  box.setDraftFor(FRIEND, "chat\0m5", "second");
  box.giveUpDraft(FRIEND, "card r3");
  expect(box.draftFor(FRIEND, "chat\0m4")).toBe("");
});

// F-T-054-192 (a7, a11): failure after suspension does not write; failure does not overwrite confirmed list line.
test("F-T-054-192/a7: failure arriving after suspension does not alter asked memory", async () => {
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set("POST /v1/friend-requests", () => post.promise);
    q.answers.set(LIST, () => jsonResponse({ error: "internal" }, 500));
    await q.browse();
    await q.visit();
    await press(q.app, OFFER);
    const { auth, scopes } = q.owner;
    const scope = scopes.current()!;
    expect(wasAsked(scope, FRIEND)).toBe(true);
    q.data("GET /v1/account/status", { status: "suspended", until: null, reason: "spam" });
    auth.suspended(auth.token()!, auth.currentAsked());
    await q.app.pass();
    expect(wasAsked(scope, FRIEND)).toBe(false);
    post.resolve(jsonResponse({ error: "conflict" }, 409));
    await q.app.pass();
    expect(wasAsked(scope, FRIEND)).toBe(false);
  } finally {
    q.app.unmount();
  }
});

test("F-T-054-192/a11: failed send does not replace confirmed outgoing request line", async () => {
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(LIST, () => deferred<Response>().promise);
    q.answers.set("POST /v1/friend-requests", () => post.promise);
    await q.browse();
    await q.visit();
    await press(q.app, OFFER);
    q.data(LIST, { items: [request(ME, FRIEND, "pending")] });
    await q.online();
    expect(q.app.text()).toContain(SENT_LINE);
    post.reject(new Error("offline"));
    await q.app.pass();
    expect(q.app.text()).toContain(SENT_LINE);
  } finally {
    q.app.unmount();
  }
});
