// Review only, T-048 S5b: the registration in the real AppRoot, against a small copy of the server's rules (auth/replace.ts).
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import { mount, turn } from "./mount";
import { INSTALL_ID, KEY, ORIGINS, deferred, jsonResponse, sessionOf } from "./world";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const realSocket = globalThis.WebSocket;
class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
const logged: string[] = [];
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  logged.length = 0;
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  for (const how of ["log", "warn", "error", "info", "debug"] as const) jest.spyOn(console, how).mockImplementation((...parts) => void logged.push(parts.map(String).join(" ")));
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

const VALUE = "v".repeat(43);
const OTHER = "w".repeat(43);
const no = (status: number, error: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error }), { status, headers });
const asksFor = (value: string) => no(409, "conflict", { "Existing-Account": value });
const made = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
type Answer = () => Response | Promise<Response>;

async function phone(...answers: Answer[]) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const sent: { handle: string; close: string | null; body: string }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (!url.endsWith("/v1/accounts")) return jsonResponse({ items: [] });
    sent.push({ handle: JSON.parse(init.body as string).handle, close: new Headers(init.headers).get("Close-Account"), body: init.body as string });
    return (answers.shift() ?? made)();
  }) as unknown as typeof fetch;
  const store = new SessionStore(storage, () => INSTALL_ID);
  const element = React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  const screen = mount(element);
  await turn();
  const type = async (handle: string) => { screen.field("Choose a handle")!.props.onChangeText(handle); await turn(); };
  const switches = () => screen.hosts().filter((host) => typeof host.props.onChange === "function" && host.props.accessibilityRole === "switch");
  const flip = async (index: number, value: boolean) => { switches()[index]!.props.onChange({ nativeEvent: { value, target: 1 } }); await turn(); };
  const fill = async (handle = "chai_lover") => { await type(handle); await flip(0, true); await flip(1, true); };
  const go = async () => { screen.tap("Continue"); await turn(); };
  const asks = () => screen.text().includes(words.EXISTING_ACCOUNT_TEXT);
  const yes = async () => { await new Promise((resolve) => setTimeout(resolve, 520)); screen.tap(words.CLOSE_AND_MAKE); await turn(); };
  const closes = () => sent.map(({ close }) => close);
  return { screen, sent, storage, store, element, type, flip, fill, go, asks, yes, closes };
}

it("the whole way: asked, yes, signed in; the value is in no body, no storage, no text and no log", async () => {
  const t = await phone(() => asksFor(VALUE), made);
  await t.fill(); await t.go();
  expect(t.asks()).toBe(true);
  const seen = JSON.stringify(t.screen.hosts().map(({ props }) => Object.values(props).filter((value) => typeof value === "string")));
  await t.yes(); await turn();
  expect(t.closes()).toEqual([null, VALUE]);
  expect(t.storage.data.has(KEY)).toBe(true);
  for (const place of [seen, t.sent.map(({ body }) => body).join(), [...t.storage.data.values()].join(), logged.join()]) expect(place).not.toContain(VALUE);
  expect(t.screen.errors).toEqual([]);
});

it("a double tap on `Close it`, early and late: one registration", async () => {
  const wait = deferred<Response>();
  const t = await phone(() => asksFor(VALUE), () => wait.promise);
  await t.fill(); await t.go();
  t.screen.tap(words.CLOSE_AND_MAKE); await turn();
  expect(t.closes()).toEqual([null]);
  await new Promise((resolve) => setTimeout(resolve, 520));
  t.screen.tap(words.CLOSE_AND_MAKE); t.screen.tap(words.CLOSE_AND_MAKE); await turn();
  expect(t.closes()).toEqual([null, VALUE]);
  wait.resolve(made()); await turn();
  expect(t.closes()).toEqual([null, VALUE]);
});

it("a lost reply after the yes: said, and `Continue` sends the same yes", async () => {
  const t = await phone(() => asksFor(VALUE), () => Promise.reject(new Error("offline")), made);
  await t.fill(); await t.go(); await t.yes();
  expect(t.screen.text()).toContain("Can't reach Yaarian");
  await t.go();
  expect(t.closes()).toEqual([null, VALUE, VALUE]);
});

it("the handle is taken after the yes: the words, no second question; another account is asked about, and `Go back` then sends the old yes only", async () => {
  const t = await phone(() => asksFor(VALUE), () => no(409, "conflict"), () => asksFor(OTHER), () => asksFor(OTHER));
  await t.fill(); await t.go(); await t.yes();
  expect([t.asks(), t.screen.text().includes(words.HANDLE_TAKEN_TEXT)]).toEqual([false, true]);
  await t.type("chai_later"); await t.go();
  expect(t.asks()).toBe(true);
  t.screen.tap(words.GO_BACK); await turn();
  expect(t.screen.field("Choose a handle")!.props.value ?? t.screen.field("Choose a handle")!.props.text).toBe("chai_later");
  await t.go();
  expect(t.closes()).toEqual([null, VALUE, VALUE, VALUE]);
  expect(t.asks()).toBe(true);
});

it("PROBE `Close it` tapped in the same moment as `Go back`: does a question that is gone still close the account?", async () => {
  const t = await phone(() => asksFor(VALUE), made);
  await t.fill(); await t.go();
  await new Promise((resolve) => setTimeout(resolve, 520));
  const late = t.screen.button(words.CLOSE_AND_MAKE)!;
  t.screen.tap(words.GO_BACK);
  (late.props.onClick ?? late.props.onPress)({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
  await turn();
  expect(t.closes()).toEqual([null]);
});

it("PROBE the form is changed while the first registration is out: `Close it` sends the same registration once more", async () => {
  const wait = deferred<Response>();
  const t = await phone(() => wait.promise, made);
  await t.fill("chai_lover"); await t.go();
  await t.type("chai_l"); // still typing
  wait.resolve(asksFor(VALUE)); await turn();
  await t.yes();
  expect(t.sent.map(({ handle }) => handle)).toEqual(["chai_lover", "chai_lover"]);
});

it("PROBE the form is not complete any more when the question comes: `Close it` does something or says why not", async () => {
  const wait = deferred<Response>();
  const t = await phone(() => wait.promise, made);
  await t.fill("chai_lover"); await t.go();
  await t.type("");
  wait.resolve(asksFor(VALUE)); await turn();
  await t.yes();
  const before = t.screen.text();
  expect([t.sent.length > 1, before]).toEqual([true, expect.anything()]);
});

it("the screen is built anew while the question is there: nothing is sent, and the new one knows no yes", async () => {
  const t = await phone(() => asksFor(VALUE), () => asksFor(VALUE));
  await t.fill(); await t.go();
  t.screen.render(null);
  t.screen.render(t.element); await turn();
  expect(t.asks()).toBe(false);
  await t.fill(); await t.go();
  expect([t.closes(), t.asks()]).toEqual([[null, null], true]);
});

it.each<[string, Answer, string]>([
  ["429", () => no(429, "rate_limited"), words.TOO_MANY_TEXT],
  ["403", () => no(403, "suspended"), words.BARRED_PHONE_TEXT],
  ["503", () => no(503, "internal"), "Something went wrong"],
  ["a proxy's 409", () => new Response("<html/>", { status: 409, headers: { "Existing-Account": VALUE } }), "Something went wrong"],
  ["a 403 with a value", () => no(403, "suspended", { "Existing-Account": VALUE }), words.BARRED_PHONE_TEXT],
  ["two values", () => no(409, "conflict", { "Existing-Account": `${VALUE}, ${VALUE}` }), words.HANDLE_TAKEN_TEXT],
  ["400", () => no(400, "invalid_request"), ""],
])("the answer %s: said, no question, and the person can go on", async (_name, answer, text) => {
  const t = await phone(answer, made);
  await t.fill(); await t.go();
  expect([t.asks(), t.screen.text().includes(text)]).toEqual([false, true]);
  await t.go(); await turn();
  expect([t.closes(), t.storage.data.has(KEY)]).toEqual([[null, null], true]);
});
