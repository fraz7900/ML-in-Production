import { mount } from "../test-support/realApp/mount"; // first: settles which React the rest gets
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../App";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { incoming, ringing } from "../test-support/callFakes";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";
import { BackHandler } from "react-native";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const THANKS = "Thanks, we received your report.";
const WORDS_LABEL = "What happened? (optional)";
const M1 = { ...makeMessage("m1", "2026-12-24T00:00:00.000Z", FRIEND), id: "msg_1111111111111111111111" as const, text: "hello m1" };
const M2 = { ...makeMessage("m2", "2026-12-24T00:01:00.000Z", FRIEND), id: "msg_2222222222222222222222" as const, text: "hello m2" };

class Socket {
  static all: Socket[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  protocol = "yaarian.v1";
  closed = false;
  constructor() { Socket.all.push(this); }
  close(): void { this.closed = true; }
}

const empty = () => new Response(null, { status: 204 });
const no = (status: number, error: string) => jsonResponse({ error }, status);
const in30Days = () => new Date(Date.now() + 30 * 86_400_000).toISOString();

function startReal() {
  const reports: Record<string, unknown>[] = [];
  const blocks: Record<string, unknown>[] = [];
  const wait = new Map<string, number>();
  const special = new Map<string, () => Response | Promise<Response>>();
  const friends = [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }];
  const state = { friends };

  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length).split("?")[0]!;
    const line = `${init.method} ${path}`;
    const body = init.body === undefined ? {} : JSON.parse(init.body as string);
    if (line === "POST /v1/reports") reports.push(body);
    if (line === "POST /v1/blocks") blocks.push(body);
    const delay = wait.get(line) ?? 0;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    const override = special.get(line);
    if (override !== undefined) return override();
    if (line === "GET /v1/account/status") return jsonResponse({ status: "active" });
    if (line === "GET /v1/catalog") return jsonResponse({ interests: ["music"], languages: ["en"] });
    if (line === "POST /v1/session/renew") return jsonResponse({ expiresAt: in30Days() });
    if (line === "GET /v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
    if (line === "GET /v1/friendships") return jsonResponse({ items: state.friends });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line === `GET /v1/friendships/${FRIENDSHIP}/messages`) return jsonResponse({ items: [M1, M2] });
    if (line === "POST /v1/reports") return empty();
    if (line === "POST /v1/blocks") {
      state.friends = state.friends.filter((one) => one.friend !== body.accountId);
      return empty();
    }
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

  const buttons = (label: string) =>
    app.drawn().filter((d) => typeof d.type === "string" && d.touchable && d.props.accessibilityRole === "button" && d.words === label);
  const has = (label: string) => buttons(label).length > 0 && buttons(label).some((b) => b.props.disabled !== true);
  const hit = (label: string, index = 0) => {
    const list = buttons(label);
    const b = index < 0 ? list.at(index) : list[index];
    if (b === undefined) throw new Error(`no button "${label}" in: ${app.text()}`);
    if (b.props.disabled === true) return;
    (b.props.onPressIn as (() => void) | undefined)?.();
    (b.props.onPressOut as (() => void) | undefined)?.();
    (b.props.onClick as ((e: object) => void) | undefined)?.({});
    (b.props.onPress as (() => void) | undefined)?.();
  };
  const tap = async (label: string, index = 0) => {
    hit(label, index);
    await app.pass(0);
  };
  const field = (label: string) => app.drawn().find((d) => d.props.accessibilityLabel === label);
  const type = async (label: string, value: string) => {
    const f = field(label);
    if (f === undefined) throw new Error(`no field "${label}" in: ${app.text()}`);
    (f.props.onChangeText as ((v: string) => void))(value);
    await app.pass(0);
  };
  const openChat = async () => {
    await app.pass(0);
    Socket.all.at(-1)?.onopen?.();
    await app.pass(0);
    await tap("Friends");
    await tap("calm_fox");
    await app.pass(100);
  };
  const front = async () => {
    for (const s of ["background", "active"]) {
      for (const cb of [...fronts]) cb(s);
      await app.pass(0);
    }
  };
  const done = () => {
    owner.auth.connectionOpened();
    app.unmount();
    phone.WebSocket = realSocket;
  };
  return { app, owner, reports, blocks, wait, special, state, buttons, has, hit, tap, field, type, openChat, front, done };
}

const origOS = Platform.OS;
let said: string[] = [];
beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  said = [];
  (Platform as { OS: string }).OS = "ios";
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((msg: string) => {
    said.push(msg);
  });
  jest.spyOn(Math, "random").mockReturnValue(0.5);
});
afterEach(() => {
  (Platform as { OS: string }).OS = origOS;
  jest.restoreAllMocks();
});

test("577: double tap on the report form's Back stays in the chat and keeps the half-written message", async () => {
  const c = startReal();
  await c.openChat();
  await c.type("Message", "half a message");
  await c.tap("Report message", 1);
  await c.app.pass(2_000);
  c.hit("Back");
  await c.app.pass(60);
  if (c.has("Back")) c.hit("Back");
  await c.app.pass(100);
  expect(c.field("Message")?.props.value).toBe("half a message");
  c.done();
});

test("578b: with words, a second tap on Send after the thanks sends nothing", async () => {
  const c = startReal();
  await c.openChat();
  await c.tap("Report message", 1);
  await c.app.pass(600);
  await c.tap("Harassment");
  await c.type(WORDS_LABEL, "they were rude");
  await c.tap("Send report");
  await c.app.pass(300);
  expect(c.app.text()).toContain(THANKS);
  if (c.has("Send report")) await c.tap("Send report");
  await c.app.pass(300);
  expect(c.reports).toHaveLength(1);
  c.done();
});

test("578c: a success that comes late (after the failure was said) switches Send off too", async () => {
  const c = startReal();
  await c.openChat();
  await c.tap("Report message", 1);
  await c.app.pass(600);
  await c.tap("Harassment");
  await c.type(WORDS_LABEL, "late words");
  c.wait.set("POST /v1/reports", 40_000);
  await c.tap("Send report");
  await c.app.pass(60_000);
  expect(c.app.text()).toContain(THANKS);
  if (c.has("Send report")) await c.tap("Send report");
  await c.app.pass(100);
  expect(c.reports).toHaveLength(1);
  c.done();
});

test("579: m1's report is on its way, Back, m2's form: no thanks there, m2's words stay", async () => {
  const c = startReal();
  await c.openChat();
  c.wait.set("POST /v1/reports", 5_000);
  await c.tap("Report message", 0);
  await c.app.pass(600);
  await c.type(WORDS_LABEL, "words about m1");
  await c.tap("Harassment");
  await c.tap("Send report");
  await c.tap("Back");
  await c.tap("Report message", 1);
  await c.app.pass(6_000);
  expect(c.app.text()).not.toContain(THANKS);
  expect(c.field(WORDS_LABEL)?.props.value).toBe("words about m1");
  c.done();
});

test("626 (862): another reason tapped while the report is out still shows thanks", async () => {
  const c = startReal();
  await c.openChat();
  c.wait.set("POST /v1/reports", 2_000);
  await c.tap("Report message", 1);
  await c.app.pass(600);
  await c.tap("Harassment");
  await c.type(WORDS_LABEL, "they were rude");
  await c.tap("Send report");
  await c.tap("Hate");
  await c.app.pass(3_000);
  expect(c.app.text()).toContain(THANKS);
  c.done();
});

test("627: on a call's panel, Report then Block 200 ms later blocks at one tap", async () => {
  const block = jest.fn(async () => undefined);
  const s = mount(
    React.createElement(SafetyPanel, {
      api: { block, report: jest.fn() } as never,
      target: { accountId: FRIEND, context: "call" } as never,
      name: "calm_fox",
      onBlocked: jest.fn(),
      onBlockStart: jest.fn(),
    }),
  );
  await s.pass(2_000);
  const click = (label: string) => {
    const b = s.drawn().find((d) => d.touchable && d.props.accessibilityRole === "button" && d.words === label);
    if (!b) throw new Error(`no button ${label}`);
    (b.props.onPressIn as (() => void) | undefined)?.();
    (b.props.onPressOut as (() => void) | undefined)?.();
    (b.props.onPress as (() => void) | undefined)?.();
  };
  click("Report");
  await s.pass(200);
  click("Block");
  await s.pass(50);
  expect(block).toHaveBeenCalledTimes(1);
  s.unmount();
});

test("628: the Block question is told to a screen reader when it opens", async () => {
  const c = startReal();
  await c.openChat();
  said.length = 0;
  await c.tap("Block");
  await c.app.pass(1_000);
  expect(said.join(" ")).toContain("undo");
  c.done();
});

test("630: a cover (ended call) resets the Block question's half-second guard", async () => {
  const c = startReal();
  await c.openChat();
  await c.tap("Block");
  await c.app.pass(2_000);
  const call = { ...incoming({ now: () => Date.now() } as never), ringExpiresAt: new Date(Date.now() + 50_000).toISOString() };
  c.special.set(`GET /v1/calls/${call.id}`, () => jsonResponse(call));
  c.owner.scopes.current()!.bus.publish(ringing(call as never));
  await c.app.pass(300);
  c.special.set(`GET /v1/calls/${call.id}`, () => jsonResponse({ ...call, state: "cancelled" }));
  c.owner.scopes.current()!.bus.publish({ type: "call.cancelled", callId: call.id } as never);
  await c.app.pass(500);
  await c.tap("Close");
  await c.app.pass(50);
  if (c.has("Go back")) await c.tap("Block", -1);
  await c.app.pass(100);
  expect(c.blocks).toEqual([]);
  c.done();
});

test("403: a late failure after the person is gone does not put their removed handle back in the notice", async () => {
  const c = startReal();
  await c.openChat();
  await c.tap("Report");
  await c.app.pass(600);
  await c.tap("Harassment");
  await c.type(WORDS_LABEL, "late failure");
  c.wait.set("POST /v1/reports", 2_000);
  c.special.set("POST /v1/reports", () => no(500, "internal"));
  await c.tap("Send report");
  c.state.friends = [];
  await c.front();
  await c.tap("Back");
  await c.app.pass(3_000);
  expect(c.app.text()).toContain("may not have been sent");
  expect(c.app.text()).not.toContain("calm_fox");
  c.done();
});

test("k6: a form open from its first drawing (Report message) guards Send report for 500 ms", async () => {
  const c = startReal();
  await c.openChat();
  await c.tap("Report message", 0);
  await c.tap("Harassment");
  await c.tap("Send report");
  await c.app.pass(100);
  expect(c.reports).toEqual([]);
  await c.app.pass(500);
  await c.tap("Send report");
  await c.app.pass(100);
  expect(c.reports).toHaveLength(1);
  c.done();
});

test("k7: Android Back button closes the Block confirmation question and nothing else", async () => {
  const listeners: (() => boolean)[] = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_evt: string, cb: () => boolean) => {
    listeners.push(cb);
    return { remove: () => undefined };
  }) as never);
  const c = startReal();
  await c.openChat();
  await c.tap("Block");
  expect(c.app.text()).toContain("Block calm_fox?");
  expect(listeners.length).toBeGreaterThan(0);
  const handled = listeners.at(-1)!();
  await c.app.pass(20);
  expect(handled).toBe(true);
  expect(c.app.text()).not.toContain("Block calm_fox?");
  expect(c.blocks).toEqual([]);
  c.done();
});

test("k13: red Block button uses touchStart so a finger down before 500 ms is refused even after 600 ms", async () => {
  const c = startReal();
  await c.openChat();
  await c.tap("Block");
  await c.app.pass(100);
  const b = c.buttons("Block").at(-1)!;
  (b.props.onTouchStart as (() => void) | undefined)?.();
  await c.app.pass(600);
  (b.props.onTouchEnd as (() => void) | undefined)?.();
  (b.props.onClick as ((e: object) => void) | undefined)?.({});
  await c.app.pass(50);
  expect(c.blocks).toEqual([]);
  c.done();
});

test("k14: Send report button uses touchStart so a finger down before 500 ms is refused even after 600 ms", async () => {
  const c = startReal();
  await c.openChat();
  await c.tap("Report message", 0);
  await c.tap("Harassment");
  await c.app.pass(100);
  const b = c.buttons("Send report")[0]!;
  (b.props.onTouchStart as (() => void) | undefined)?.();
  await c.app.pass(600);
  (b.props.onTouchEnd as (() => void) | undefined)?.();
  (b.props.onClick as ((e: object) => void) | undefined)?.({});
  await c.app.pass(50);
  expect(c.reports).toEqual([]);
  c.done();
});
