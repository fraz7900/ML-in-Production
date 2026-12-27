// Review only (F5, O): the real AppRoot over simulated answers, after the app's own f5App.test.ts.
import { mount, type Mounted } from "../../projects/yaarian/apps/mobile/test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";
import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { appOwnerFor } from "../../projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage, makeRequest } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { memoryStorage, sessionOf } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";

export { FRIEND, FRIENDSHIP, ME, jsonResponse, mount, React };
export type { Mounted };
export const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
export const THANKS = "Thanks, we received your report.";
export const OFFER = "Send friend request";
export const LIST = "GET /v1/friend-requests";
export const SEND = "POST /v1/friend-requests";
export const REPORT = "POST /v1/reports";
export const WARNING = "Your chat disappears for both of you and is erased within 3 days.";
export const FIRST = "If you want to report a message, do that first.";
export const OTHER = ("acct_" + "Q".repeat(22)) as never;
export const CARD = { accountId: FRIEND, handle: "quiet_owl", interests: ["music"], languages: ["en"] };
export const CARD2 = { ...CARD, accountId: OTHER, handle: "slow_hare" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };

export const request = (from: unknown = ME, to: unknown = FRIEND, status = "pending") =>
  makeRequest({ from: from as never, to: to as never, status: status as never, expiresAt: "2099-01-01T00:00:00.000Z" });
export function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (reason: Error) => void;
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
const real = phone.WebSocket;
export function begin(os: "ios" | "android" = "android") {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, "OS", os);
  phone.WebSocket = Socket;
}
export function end() { phone.WebSocket = real; jest.restoreAllMocks(); jest.useRealTimers(); }
export const ears = () => {
  const spy = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  return { all: () => spy.mock.calls.map(([line]) => line), times: (part: string) => spy.mock.calls.filter(([line]) => line.includes(part)).length };
};
export const action = (app: Mounted, label: string, index = 0) =>
  app.drawn().filter(({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && (props.accessibilityLabel === label || words === label))[index];
export async function press(app: Mounted, label: string, index = 0) {
  await app.pass(650);
  const button = action(app, label, index);
  if (button === undefined) throw new Error(`No ${label} in ${app.text()}`);
  button.props.onClick!(event);
  await app.pass(650);
}
export const field = (app: Mounted) => app.find("report field", ({ type, props }) => typeof type === "string" && typeof props.onChangeText === "function").props;
/** The live lines that a screen reader can reach (`hidden`: also those it cannot). */
export const live = (app: Mounted, hidden = false) => app.drawn(hidden).filter((one) => one.type === Text && one.props["accessibilityLiveRegion"] === "polite").map((one) => one.words);

export async function phoneApp() {
  const sent: string[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>();
  const data = (key: string, body: unknown) => void answers.set(key, () => jsonResponse(body));
  data("GET /v1/catalog", CATALOG);
  data("GET /v1/me/profile", { ...CARD, accountId: ME, handle: "me_here" });
  data("GET /v1/discovery", { items: [CARD, CARD2], nextCursor: null });
  data(`GET /v1/profiles/${FRIEND}`, CARD);
  data(`GET /v1/profiles/${OTHER}`, CARD2);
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
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A", ME)) }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const app = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" } as never));
  const tile = async (name: string) => {
    app.find(`${name} tile`, ({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(name)).props.onClick!(event);
    await app.pass(650);
  };
  await app.pass();
  const q = {
    app, owner, sent, answers, data, tile, rebuild: () => mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" } as never)),
    browse: async () => { await press(app, "Find friends"); await press(app, "Music"); await press(app, "Browse"); },
    visit: async (name = "quiet_owl") => tile(name),
    offered: () => action(app, OFFER) !== undefined,
    online: async () => { Socket.current.onopen?.(); await app.pass(); },
    posts: () => sent.filter((key) => key === SEND).length,
    chat: async () => {
      data("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: CARD.handle, since: "2026-12-01T10:00:00.000Z" }] });
      data(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: ["m1", "m2", "m3"].map((id) => makeMessage(id, "2026-12-24T00:00:00.000Z", FRIEND)) });
      await q.online();
      await tile(CARD.handle);
    },
    suspend: async () => {
      data("GET /v1/account/status", { status: "suspended", until: null, reason: "spam" });
      owner.auth.suspended(owner.auth.token()!, owner.auth.currentAsked());
      await app.pass();
      expect(owner.auth.getView().barred).not.toBeNull();
    },
    lift: async () => {
      data("GET /v1/account/status", { status: "active" });
      await owner.auth.checkAccount();
      await app.pass();
      expect(owner.auth.getView().barred).toBeNull();
    },
  };
  return q;
}
export type Phone = Awaited<ReturnType<typeof phoneApp>>;
