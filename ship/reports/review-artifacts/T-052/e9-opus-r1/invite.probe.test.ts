// Review only, T-051 H11: the registration in the real AppRoot, against a small copy of the server's rules (H10, 5e8378fe).
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/invitationTexts";
import { UPDATE_TEXT } from "../../projects/yaarian/apps/mobile/src/viewmodel/updateTexts";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { mount, turn } from "./mount";
import { INSTALL_ID, KEY, ORIGINS, deferred, jsonResponse, sessionOf } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const realSocket = globalThis.WebSocket;
class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
const logged: string[] = [];
const said: string[] = [];
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  logged.length = 0;
  said.length = 0;
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  for (const how of ["log", "warn", "error", "info", "debug"] as const) jest.spyOn(console, how).mockImplementation((...parts) => void logged.push(parts.map(String).join(" ")));
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

const CODE = "7K3MQ9ZT0V1XB4HD"; // pragma: allowlist secret
const TYPED = "7k3m-q9zt-0v1x-b4hd";
const VALUE = "v".repeat(43);
const no = (status: number, error: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error }), { status, headers });
const needs = () => no(403, "invitation_required");
const made = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
const offline = () => Promise.reject(new Error("offline"));
type Answer = () => Response | Promise<Response>;

async function phone(...answers: Answer[]) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const sent: { handle: string; close: string | null; code: string | null; body: string }[] = [];
  const others: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (!url.endsWith("/v1/accounts")) { others.push(`${url} ${JSON.stringify(init)}`); return jsonResponse({ items: [] }); }
    sent.push({ handle: JSON.parse(init.body as string).handle, close: headers.get("Close-Account"), code: headers.get("Invitation-Code"), body: init.body as string });
    return (answers.shift() ?? made)();
  }) as unknown as typeof fetch;
  const store = new SessionStore(storage, () => INSTALL_ID);
  const element = React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  const screen = mount(element);
  await turn();
  const put = async (label: string, text: string) => { screen.field(label)!.props.onChangeText(text); await turn(); };
  const code = async (text: string) => put(words.INVITATION_LABEL, text);
  const switches = () => screen.hosts().filter((host) => typeof host.props.onChange === "function" && host.props.accessibilityRole === "switch");
  const flip = async (index: number) => { switches()[index]!.props.onChange({ nativeEvent: { value: true, target: 1 } }); await turn(); };
  const fill = async () => { await put("Choose a handle", "chai_lover"); await flip(0); await flip(1); };
  const go = async () => { screen.tap("Continue"); await turn(); };
  const yes = async () => { await new Promise((resolve) => setTimeout(resolve, 520)); screen.tap(account.CLOSE_AND_MAKE); await turn(); };
  const codes = () => sent.map((one) => one.code);
  const shows = (text: string) => screen.text().includes(text);
  const asksCode = () => screen.field(words.INVITATION_LABEL) !== undefined;
  return { screen, sent, others, storage, element, put, code, fill, go, yes, codes, shows, asksCode };
}

it("the whole way: asked, typed, in; the code is in no body, no other request, no storage and no log", async () => {
  const t = await phone(needs, made);
  await t.fill(); await t.go();
  expect([t.asksCode(), t.shows(words.INVITATION_TEXT), t.shows(words.CODE_REFUSED_TEXT)]).toEqual([true, true, false]);
  await t.code(TYPED); await t.go(); await turn();
  expect(t.codes()).toEqual([null, CODE]);
  expect(t.storage.data.has(KEY)).toBe(true);
  const left = [t.sent.map(({ body }) => body).join(), t.others.join(), [...t.storage.data.values()].join(), logged.join()].join().toUpperCase();
  expect([left.includes(CODE), left.includes(TYPED.toUpperCase())]).toEqual([false, false]);
  expect(t.others.length).toBeGreaterThan(0);
  expect(t.screen.errors).toEqual([]);
});

it("a lost reply, 500, 429, 503 and a proxy's 403: said, the code stays and goes again", async () => {
  const t = await phone(needs, offline, () => no(500, "internal"), () => no(429, "rate_limited"), () => no(503, "internal"), () => new Response("<html/>", { status: 403 }), made);
  await t.fill(); await t.go(); await t.code(TYPED);
  const seen: boolean[] = [];
  for (const text of ["Can't reach Yaarian", "Something went wrong", account.TOO_MANY_TEXT, "Something went wrong", "Something went wrong"]) { await t.go(); seen.push(t.shows(text) && !t.shows(words.CODE_REFUSED_TEXT) && t.asksCode()); }
  await t.go();
  expect(seen).toEqual([true, true, true, true, true]);
  expect(t.codes()).toEqual([null, CODE, CODE, CODE, CODE, CODE, CODE]);
  expect(t.storage.data.has(KEY)).toBe(true);
});

it("a word of a newer server that this app does not know: said, and the person can go on", async () => {
  const t = await phone(() => no(403, "email_needed_first"), () => no(451, "x"), needs, made);
  await t.fill(); await t.go();
  expect([t.shows("Something went wrong"), t.asksCode()]).toEqual([true, false]);
  await t.go(); await t.go();
  expect(t.asksCode()).toBe(true);
});

it("code first, then the question of the phone's account, then a code that is asked for again: nothing is lost", async () => {
  const t = await phone(needs, () => no(409, "conflict"), () => no(409, "conflict", { "Existing-Account": VALUE }), needs, made);
  await t.fill(); await t.go(); await t.code(TYPED); await t.go();
  expect(t.shows(account.HANDLE_TAKEN_TEXT)).toBe(true);
  await t.put("Choose a handle", "chai_later"); await t.go(); await t.yes();
  expect([t.shows(words.CODE_REFUSED_TEXT), t.asksCode()]).toEqual([true, true]);
  await t.go();
  expect(t.sent.map(({ code, close, handle }) => [code, close, handle])).toEqual([
    [null, null, "chai_lover"], [CODE, null, "chai_lover"], [CODE, null, "chai_later"], [CODE, VALUE, "chai_later"], [CODE, VALUE, "chai_later"],
  ]);
});

it("the question first, then `Go back`: no code was asked for, none is shown", async () => {
  const t = await phone(() => no(409, "conflict", { "Existing-Account": VALUE }), made);
  await t.fill(); await t.go();
  t.screen.tap(account.GO_BACK); await turn();
  expect([t.asksCode(), t.shows(words.INVITATION_TEXT)]).toEqual([false, false]);
});

it("two taps, with a code and with something that is none", async () => {
  const wait = deferred<Response>();
  const t = await phone(needs, () => wait.promise);
  await t.fill(); await t.go();
  await t.code("nope"); t.screen.tap("Continue"); t.screen.tap("Continue"); await turn();
  expect(t.sent).toHaveLength(1);
  await t.code(TYPED); t.screen.tap("Continue"); t.screen.tap("Continue"); await turn();
  expect(t.sent).toHaveLength(2);
  wait.resolve(made()); await turn();
  expect(t.storage.data.has(KEY)).toBe(true);
});

it("the screen is built anew: the field stays, the code is gone, nothing is sent", async () => {
  const t = await phone(needs, needs);
  await t.fill(); await t.go(); await t.code(TYPED);
  t.screen.render(null); t.screen.render(t.element); await turn();
  expect([t.asksCode(), t.screen.field(words.INVITATION_LABEL)!.props.value, t.sent.length]).toEqual([true, "", 1]);
});

it("too old at the registration: said at the top, and no code is asked for", async () => {
  const t = await phone(() => no(403, "client_too_old"), needs, made);
  await t.fill(); await t.go();
  expect([t.shows(UPDATE_TEXT), t.asksCode()]).toEqual([true, false]);
  await t.go(); await t.code(TYPED); await t.go();
  expect(t.storage.data.has(KEY)).toBe(true);
});

it("iOS: the words, each error, and the same refusal twice are said", async () => {
  const t = await phone(needs, needs, needs);
  await t.fill(); await t.go();
  await t.code("nope"); await t.go(); await t.code(TYPED); await t.go(); await t.go();
  expect(said).toEqual([words.INVITATION_TEXT, words.CODE_UNREADABLE_TEXT, words.CODE_REFUSED_TEXT, words.CODE_REFUSED_TEXT]);
});

it.each([["not a code", "nope", words.CODE_UNREADABLE_TEXT], ["refused", TYPED, words.CODE_REFUSED_TEXT]])(
  "PROBE Android: the error `%s` comes into a live line that was there before", async (_name, typed, text) => {
    jest.replaceProperty(Platform, "OS", "android");
    const t = await phone(needs, needs);
    await t.fill(); await t.go();
    const live = () => t.screen.hosts().filter(({ props }) => props.accessibilityLiveRegion === "polite" || props["aria-live"] === "polite");
    const before = new Set(live().map(({ id }) => id));
    await t.code(typed); await t.go();
    expect(t.shows(text)).toBe(true);
    expect(live().filter((host) => before.has(host.id) && t.screen.words(host).includes(text))).not.toHaveLength(0);
  });

it("Android: the invitation's words come into a live line that was there before", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const t = await phone(needs);
  await t.fill();
  const live = () => t.screen.hosts().filter(({ props }) => props.accessibilityLiveRegion === "polite" || props["aria-live"] === "polite");
  const before = new Set(live().map(({ id }) => id));
  expect(before.size).toBeGreaterThan(0);
  await t.go();
  expect(live().filter((host) => before.has(host.id) && t.screen.words(host).includes(words.INVITATION_TEXT))).not.toHaveLength(0);
});

it("PROBE `This code doesn't work` is not said again of a code that was not tried", async () => {
  const t = await phone(needs, needs);
  await t.fill(); await t.go(); await t.code(TYPED); await t.go();
  expect(t.shows(words.CODE_REFUSED_TEXT)).toBe(true);
  await t.code("7K3M"); await t.go();
  expect([t.shows(words.CODE_UNREADABLE_TEXT), t.shows(words.CODE_REFUSED_TEXT)]).toEqual([true, false]);
  const from = said.length;
  await t.code("7K3M-Q"); // still typing the next one
  expect({ shown: t.shows(words.CODE_REFUSED_TEXT), said: said.slice(from) }).toEqual({ shown: false, said: [] });
});

it("PROBE the server asks for codes no longer: a person without one can go on", async () => {
  const t = await phone(needs, made);
  await t.fill(); await t.go();
  await t.go();
  expect(t.sent).toHaveLength(2);
});

it.each([
  ["a left-to-right mark in front", `\u200e${TYPED}`], ["isolates around it", `\u2066${TYPED}\u2069`], ["a zero-width space", `7K3M\u200b-Q9ZT-0V1X-B4HD`],
  ["a word joiner", `${TYPED}\u2060`], ["a minus sign", TYPED.replace(/-/g, "\u2212")], ["a line end", `${TYPED}\r\n`], ["a no-break space", TYPED.replace(/-/g, "\u00a0")],
])("PROBE pasted with %s", async (_name, text) => {
  const t = await phone(needs, made);
  await t.fill(); await t.go(); await t.code(text); await t.go();
  expect(t.codes()).toEqual([null, CODE]);
});

it("PROBE the code is changed while the old one is out: the refusal is not shown for the new one", async () => {
  const wait = deferred<Response>();
  const t = await phone(needs, () => wait.promise);
  await t.fill(); await t.go(); await t.code(TYPED); await t.go();
  await t.code("AAAA-BBBB-CCCC-DDDD");
  wait.resolve(needs()); await turn();
  expect(t.shows(words.CODE_REFUSED_TEXT)).toBe(false);
});
