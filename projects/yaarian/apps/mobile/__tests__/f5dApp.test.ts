import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";

import { AppRoot } from "../App";
import * as kit from "../src/ui/kit";
import { SessionStore } from "../src/session/sessionStore";
import { appOwnerFor } from "../src/session/appOwner";
import { EventBus } from "../src/events/bus";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const CARD = { accountId: FRIEND, handle: "quiet_owl", ...CATALOG };
const LIST = "GET /v1/friend-requests";
const REPORTS = "POST /v1/reports";
const CHAT_WARNING = "Your chat disappears for both of you and is erased within 3 days.";
const REPORT_FIRST = "If you want to report a message, do that first.";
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
  if (os === "ios") {
    const sp = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    sp.mockClear();
    return () => sp.mock.calls.filter(([t]) => t === REPORT_THANKS_TEXT).length;
  }
  const real = kit.Notice;
  let fills = 0;
  jest.spyOn(kit, "Notice").mockImplementation(function Observed(props) {
    const prev = React.useRef<string | null | undefined>(undefined);
    React.useLayoutEffect(() => {
      if (props.live && props.text === REPORT_THANKS_TEXT && prev.current === null) fills += 1;
      prev.current = props.text;
    });
    return React.createElement(real, props);
  });
  return () => fills;
}

function liveThanksCount(app: Mounted) {
  return app.drawn()
    .filter((el) => el.type === Text && el.props.accessibilityLiveRegion === "polite" && el.words.includes(REPORT_THANKS_TEXT))
    .length;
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

async function showUpdateCover(q: Awaited<ReturnType<typeof phoneApp>>) {
  const was = q.answers.get("GET /v1/friendships")!;
  q.answers.set("GET /v1/friendships", () => jsonResponse({ error: "client_too_old" }, 403));
  await q.owner.api.listFriends().catch(() => undefined);
  await q.app.pass();
  q.answers.set("GET /v1/friendships", was);
  expect(action(q.app, "Not now")).toBeDefined();
}

// F-T-048-760 (MAJOR): failed Try again after original report arrived must not emit a second thanks.
test.each([
  ["ios", "", "500"],
  ["ios", "", "timeout"],
  ["ios", "message", "500"],
  ["ios", "message", "timeout"],
  ["android", "", "500"],
  ["android", "", "timeout"],
  ["android", "message", "500"],
  ["android", "message", "timeout"],
] as const)("F-T-048-760: failed Try again (%s, words=%s, %s) does not replay thanks", async (os, words, how) => {
  const said = spyThanks(os);
  const q = await phoneApp();
  const first = deferred<Response>();
  const retry = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => first.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    if (words) {
      field(q.app).onChangeText!(words);
      await q.app.pass();
    }
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await q.app.pass(31000);
    q.answers.set(REPORTS, () => retry.promise);
    await press(q.app, "Try again");
    expect(q.sent.filter((k) => k === REPORTS)).toHaveLength(2);
    first.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(1);
    if (os === "android") expect(liveThanksCount(q.app)).toBe(1);
    if (how === "timeout") await q.app.pass(31000);
    else retry.resolve(jsonResponse({ error: "internal" }, 500));
    await q.app.pass();
    expect(said()).toBe(1);
    if (os === "android") expect(liveThanksCount(q.app)).toBe(1);
  } finally {
    q.app.unmount();
  }
});

// Extra (a): form for the same report stands open during the failing second attempt (in front and covered).
test.each([false, true] as const)("F-T-048-760: open form during failing Try again says thanks once (covered=%s)", async (covered) => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  const first = deferred<Response>();
  const retry = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => first.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    field(q.app).onChangeText!("words");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await q.app.pass(31000);
    await press(q.app, "Report message", 0);
    q.answers.set(REPORTS, () => retry.promise);
    await press(q.app, "Try again");
    expect(q.sent.filter((k) => k === REPORTS)).toHaveLength(2);
    if (covered) await showUpdateCover(q);
    first.resolve(ok());
    await q.app.pass();
    retry.resolve(jsonResponse({ error: "internal" }, 500));
    await q.app.pass();
    if (covered) {
      expect(said()).toBe(0);
      await press(q.app, "Not now");
      await press(q.app, "Back");
      await q.app.pass();
    }
    expect(said()).toBe(1);
  } finally {
    q.app.unmount();
  }
});

// Extra (b): two real 204 acceptances remain two receipts and two thanks.
test("F-T-048-760: two real report acceptances still say thanks twice", async () => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  const first = deferred<Response>();
  const retry = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => first.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    await q.app.pass(31000);
    q.answers.set(REPORTS, () => retry.promise);
    await press(q.app, "Try again");
    expect(q.sent.filter((k) => k === REPORTS)).toHaveLength(2);
    first.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(1);
    retry.resolve(ok());
    await q.app.pass();
    expect(said()).toBe(2);
  } finally {
    q.app.unmount();
  }
});

// Block deliveredAfter: a failed block retry whose block.applied already arrived still notifies listeners with unseen=true.
test("F-T-048-760: failed Block retry after deliveredAfter still passes unseen=true", async () => {
  const bus = new EventBus();
  const block = jest.fn(async () => {
    bus.publish({ type: "block.applied", accountId: FRIEND, at: "2026-12-26T12:00:00.000Z" } as never);
    throw new Error("offline");
  });
  const box = new SafetyOutbox({ block, report: jest.fn() }, bus);
  const seen: boolean[] = [];
  box.onSent((request, unseen) => {
    if (request.kind === "block") seen.push(unseen);
  });
  box.keep({ kind: "block", accountId: FRIEND }, "quiet_owl");
  await box.retry(FRIEND);
  expect(seen).toEqual([false, true]);
  box.close();
});

// F-T-048-762: covered profile form does not unconditionally close or lose sent snapshot.
test.each(["words", "reason", "none"] as const)("F-T-048-762: covered profile late receipt respects edit=%s and keeps sent snapshot", async (change) => {
  const said = spyThanks("ios");
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await q.browse();
    await q.visit();
    await press(q.app, "Report");
    field(q.app).onChangeText!("first");
    await q.app.pass();
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await q.app.pass(31000);
    if (change === "words") {
      field(q.app).onChangeText!("second");
      await q.app.pass();
    }
    if (change === "reason") await press(q.app, "Hate");
    await showUpdateCover(q);
    post.resolve(ok());
    await q.app.pass();
    await press(q.app, "Not now");
    const open = action(q.app, "Send report") !== undefined;
    expect(open).toBe(change !== "none");
    if (change === "words") expect(field(q.app).value).toBe("second");
    if (open) await press(q.app, "Report");
    expect(said()).toBe(1);
    if (change === "none") {
      await press(q.app, "Report");
      expect((action(q.app, "Send report")?.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled).toBe(true);
    }
  } finally {
    q.app.unmount();
  }
});

// F-T-052-700 (m11_onlyUnseen with !unseen): late success after Back keeps report-first advice away on reopen.
test("F-T-052-700/m11_onlyUnseen: late success after Back keeps report-first advice hidden on reopen", async () => {
  const q = await phoneApp();
  const post = deferred<Response>();
  try {
    q.answers.set(REPORTS, () => post.promise);
    await openChat(q);
    await press(q.app, "Report message", 0);
    await press(q.app, "Harassment");
    await press(q.app, "Send report");
    await press(q.app, "Back");
    post.resolve(ok());
    await q.app.pass();
    await press(q.app, "Report message", 0);
    await press(q.app, "Block");
    expect(q.app.text()).toContain(CHAT_WARNING);
    expect(q.app.text()).not.toContain(REPORT_FIRST);
  } finally {
    q.app.unmount();
  }
});
