// Review only: the real AppRoot, React's own effects, a WebSocket the test drives, the answers of world().
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { mount, turn } from "./mount";
import { FRIEND, FRIENDSHIP, KEY, ME, ORIGINS, forbidden, jsonResponse, suspendedUntil, world, type World } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

class Socket {
  static all: Socket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  protocol = "yaarian.v1";
  closed = false;
  constructor(readonly url: string, readonly protocols: string[]) { Socket.all.push(this); }
  close() { if (!this.closed) { this.closed = true; this.onclose?.(); } }
}
const said: string[] = [];
let foreground: ((state: string) => void)[] = [];
const realSocket = globalThis.WebSocket;
const STATUS = "GET /v1/account/status";
const LISTS = ["GET /v1/friendships", "GET /v1/catalog", "GET /v1/me/profile"];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  Socket.all = [];
  said.length = 0;
  foreground = [];
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, listener: (state: string) => void) => {
    foreground.push(listener);
    return { remove: () => void (foreground = foreground.filter((item) => item !== listener)) };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

async function app(before: (w: World) => void = () => undefined) {
  const w = await world();
  const good = (line: string, body: unknown) => w.answers.set(line, () => (w.server.barred ? forbidden() : jsonResponse(body)));
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"] });
  good("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  before(w);
  const screen = mount(React.createElement(AppRoot, { origins: ORIGINS, store: w.store, fetchImpl: w.fetchImpl, environment: "test" }));
  await turn();
  const front = async () => { for (const state of ["background", "active"]) for (const listener of [...foreground]) listener(state); await turn(); };
  return { w, screen, front };
}
type App = Awaited<ReturnType<typeof app>>;
const openChat = async ({ screen }: App) => {
  Socket.all[0]!.onopen!();
  await turn();
  screen.tap("calm_fox");
  await turn();
  expect(screen.field("Message")).toBeDefined();
};
const NOW = "Your account is suspended.\nReason: advertising or unwanted messages.";
const onlyTheScreen = ({ screen, w }: App) => {
  expect(screen.text()).toBe(`Yaarian${NOW}Check againSign out`);
  expect(w.storage.data.get(KEY)).toBeDefined();
  expect(screen.errors).toEqual([]);
};
const later = async () => { await new Promise((resolve) => setTimeout(resolve, 1300)); await turn(); }; // past the socket's first wait

it("a chat with typed words: only the one screen, the socket closed and not opened again, nothing sent or said", async () => {
  const t = await app();
  await openChat(t);
  t.screen.field("Message")!.props.onChangeText("typed words");
  await turn();
  said.length = 0;
  t.w.server.barred = true;
  t.screen.tap("Send");
  await turn();
  onlyTheScreen(t);
  const at = t.w.sent.length;
  expect(Socket.all).toHaveLength(1);
  expect(Socket.all[0]!.closed).toBe(true);
  Socket.all[0]!.onmessage?.({ data: JSON.stringify({ v: 1, eventId: "evt_x", type: "x" }) });
  await later();
  expect(Socket.all).toHaveLength(1);
  expect(t.w.lines(at)).toEqual([]);
  expect(t.w.lines().filter((line) => line === STATUS)).toHaveLength(1);
  expect(said).toEqual([NOW]);
});

it.each(["report", "block"])("a %s is what meets the 403: nothing of it is shown or said, and it waits", async (kind) => {
  const t = await app();
  await openChat(t);
  if (kind === "report") {
    t.screen.tap("Report");
    await turn();
    t.screen.tap("Harassment");
    await turn();
  }
  said.length = 0;
  t.w.server.barred = true;
  t.screen.tap(kind === "report" ? "Send report" : "Block");
  await turn();
  onlyTheScreen(t);
  expect(said).toEqual([NOW]);
  await later();
  expect(said).toEqual([NOW]);
  // Lifted.
  t.w.server.barred = false;
  t.w.server.status = () => jsonResponse({ status: "active" });
  const at = t.w.sent.length;
  t.screen.tap("Check again");
  await turn();
  console.log(kind, "after the lift:", t.screen.text(), "| said:", said, "| sent:", t.w.lines(at));
  expect(t.w.lines(at).filter((line) => line.startsWith("POST"))).toEqual([]);
  for (const list of LISTS) expect(t.w.lines(at).filter((line) => line === list)).toHaveLength(1);
  expect(Socket.all).toHaveLength(2);
});

it.each(["report", "block"])("a %s is on its way while another request meets the 403; its answer comes late", async (kind) => {
  for (const ends of ["fails", "works"]) {
    Socket.all = [];
    foreground = [];
    const t = await app();
    await openChat(t);
    const wait = t.w.hold(kind === "report" ? "POST /v1/reports" : "POST /v1/blocks");
    if (kind === "report") { t.screen.tap("Report"); await turn(); t.screen.tap("Harassment"); await turn(); }
    t.screen.tap(kind === "report" ? "Send report" : "Block");
    await turn();
    said.length = 0;
    await t.w.refused();
    await turn();
    onlyTheScreen(t);
    wait.resolve(ends === "fails" ? jsonResponse({ error: "unavailable" }, 503) : new Response(null, { status: 204 }));
    await turn();
    onlyTheScreen(t);
    expect(said).toEqual([NOW]);
    t.w.server.barred = false;
    t.w.server.status = () => jsonResponse({ status: "active" });
    t.screen.tap("Check again");
    await turn();
    console.log(kind, ends, "after the lift:", t.screen.text(), "| said:", said);
  }
});

it("suspended at the start: the one screen, and what was asked and shown on the way", async () => {
  const seen: string[] = [];
  const t = await app((w) => { w.server.barred = true; });
  seen.push(t.screen.text());
  onlyTheScreen(t);
  console.log("start sent:", t.w.lines(), "sockets:", Socket.all.map((s) => s.closed), "said:", said);
  expect(t.w.lines().filter((line) => line === STATUS)).toHaveLength(1);
  expect(Socket.all.every((s) => s.closed)).toBe(true);
  await later();
  expect(Socket.all.every((s) => s.closed)).toBe(true);
});

it("only the socket closes (nothing else is asked): one question, then the screen", async () => {
  const t = await app();
  Socket.all[0]!.onopen!();
  await turn();
  const at = t.w.sent.length;
  Socket.all[0]!.onclose!();
  await turn();
  expect(t.w.lines(at)).toEqual([STATUS]);
  onlyTheScreen(t);
});

it("a person who is not suspended: one more question at a closed socket and nothing else changes", async () => {
  const t = await app();
  t.w.server.status = () => jsonResponse({ status: "active" });
  Socket.all[0]!.onopen!();
  await turn();
  const text = t.screen.text();
  const at = t.w.sent.length;
  Socket.all[0]!.onclose!();
  await turn();
  expect(t.w.lines(at)).toEqual([STATUS]);
  expect(t.screen.text()).toBe(text);
  await later(); // reconnects
  expect(Socket.all).toHaveLength(2);
  Socket.all[1]!.onclose!(); // a failed reconnect asks nothing
  await turn();
  console.log("healthy:", t.w.lines(at));
  expect(t.w.lines(at).filter((line) => line === STATUS)).toHaveLength(1);
  for (const answer of [() => new Response("gone", { status: 404 }), () => jsonResponse({ error: "unavailable" }, 503), () => new Response("<html>", { status: 403 })]) {
    t.w.server.status = answer;
    await t.front();
    expect(t.screen.text()).toBe(text);
  }
});

it("sign-out from the screen: two steps, one DELETE, the key gone, the box empty", async () => {
  const t = await app();
  await openChat(t);
  t.w.server.barred = true;
  t.screen.tap("Block");
  await turn();
  const at = t.w.sent.length;
  t.screen.tap("Sign out");
  await turn();
  expect(t.w.lines(at)).toEqual([]);
  expect(t.screen.text()).toContain("If you sign out, you may not get back into this account.");
  t.screen.tap("Sign out");
  await turn();
  expect(t.w.lines(at)).toEqual(["DELETE /v1/session"]);
  expect(t.w.storage.data.get(KEY)).toBeUndefined();
  expect(t.screen.text()).not.toContain("suspended");
  console.log("after sign-out:", t.screen.text().slice(0, 120));
});

it("coming to the front asks once; the answer active opens; a quick second suspension comes back", async () => {
  const t = await app();
  t.w.server.barred = true;
  await t.w.refused();
  await turn();
  let at = t.w.sent.length;
  await t.front();
  console.log("front, still suspended:", t.w.lines(at));
  onlyTheScreen(t);
  t.w.server.barred = false;
  t.w.server.status = () => jsonResponse({ status: "active" });
  at = t.w.sent.length;
  await t.front();
  console.log("front, lifted:", t.w.lines(at));
  expect(t.screen.text()).toContain("calm_fox");
  t.w.server.status = () => jsonResponse(suspendedUntil(null));
  await t.w.refused();
  await turn();
  onlyTheScreen(t);
  // Status says active while every list still answers 403 (a race of two servers or a cached answer): is there a loop of questions?
  // The server allows 30 questions in its window, then 429.
  let asked = 0;
  t.w.server.status = () => ((asked += 1) <= 30 ? jsonResponse({ status: "active" }) : jsonResponse({ error: "rate_limited" }, 429));
  at = t.w.sent.length;
  t.screen.tap("Check again");
  await later();
  expect(asked).toBeLessThanOrEqual(31);
  console.log("active and 403 at once:", t.w.lines(at).length, t.w.lines(at).filter((line) => line === STATUS).length);
});
