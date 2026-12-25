// Review only, T-048 S5c and T-051 H11b, round 2: the registration as a whole in the real AppRoot, React's own effects.
import * as React from "react";
import { AccessibilityInfo, AppState, BackHandler, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { appOwnerFor } from "../../projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/invitationTexts";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { mount, turn } from "./mount";
import { INSTALL_ID, KEY, ORIGINS, deferred, jsonResponse, sessionOf } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const realSocket = globalThis.WebSocket;
class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
const said: string[] = [];
let back: (() => boolean)[] = [];
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  said.length = 0;
  back = [];
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, heard: () => boolean) => {
    back.push(heard);
    return { remove: () => void (back = back.filter((one) => one !== heard)) };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

const CODE = "7K3MQ9ZT0V1XB4HD"; // pragma: allowlist secret
const CODE2 = "ABCDEFGHJKMNPQRS"; // pragma: allowlist secret
const VALUE = "v".repeat(43);
const no = (status: number, error: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error }), { status, headers });
const needs = () => no(403, "invitation_required");
const asksFor = (value: string) => () => no(409, "conflict", { "Existing-Account": value });
const taken = () => no(409, "conflict");
const made = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
const offline = () => Promise.reject(new Error("offline"));
type Answer = () => Response | Promise<Response>;
interface Sent { handle: string; close: string | null; code: string | null }

async function phone(...answers: Answer[]) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    if (!url.endsWith("/v1/accounts")) return jsonResponse({ items: [] });
    sent.push({ handle: JSON.parse(init.body as string).handle, close: headers.get("Close-Account"), code: headers.get("Invitation-Code") });
    return (answers.shift() ?? made)();
  }) as unknown as typeof fetch;
  const store = new SessionStore(storage, () => INSTALL_ID);
  const element = React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  const screen = mount(element);
  await turn();
  const { auth } = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const put = async (label: string, text: string) => { screen.field(label)!.props.onChangeText(text); await turn(); };
  const code = (text: string) => put(words.INVITATION_LABEL, text);
  const handle = (text: string) => put("Choose a handle", text);
  const switches = () => screen.hosts().filter((host) => typeof host.props.onChange === "function" && host.props.accessibilityRole === "switch");
  const flip = async (index: number) => { switches()[index]!.props.onChange({ nativeEvent: { value: true, target: 1 } }); await turn(); };
  const fill = async (name = "chai_lover") => { await handle(name); await flip(0); await flip(1); };
  const go = async () => { screen.tap("Continue"); await turn(); };
  const wait = () => new Promise((resolve) => setTimeout(resolve, 520));
  const yes = async () => { await wait(); screen.tap(account.CLOSE_AND_MAKE); await turn(); };
  const shows = (text: string) => screen.text().includes(text);
  const asks = () => shows(account.EXISTING_ACCOUNT_TEXT);
  const pressable = (label: string) => { const host = screen.button(label); return host !== undefined && host.props.accessibilityState?.disabled !== true; };
  const open = () => ({
    handle: screen.field("Choose a handle")!.props.editable !== false,
    code: screen.field(words.INVITATION_LABEL)?.props.editable !== false,
    switches: switches().map(({ props }) => props.disabled !== true && props.enabled !== false),
  });
  const live = () => screen.hosts().filter(({ props }) => props.accessibilityLiveRegion === "polite" || props["aria-live"] === "polite");
  return { screen, sent, answers, storage, element, auth, put, code, handle, fill, go, yes, wait, shows, asks, pressable, open, live, switches };
}

const ALL_OPEN = { handle: true, code: true, switches: [true, true] };
const ALL_SHUT = { handle: false, code: false, switches: [false, false] };

describe("an empty field", () => {
  it("PROBE after a refusal, emptied and sent: does the person see or hear that something happened?", async () => {
    const t = await phone(needs, needs, needs);
    await t.fill(); await t.go(); await t.code(CODE); await t.go();
    expect(t.shows(words.CODE_REFUSED_TEXT)).toBe(true);
    await t.code("");
    const before = t.screen.text();
    const from = said.length;
    await t.go();
    expect(t.sent.map(({ code }) => code)).toEqual([null, CODE, null]); // it did go out, and was refused
    expect({ changed: t.screen.text() !== before, said: said.slice(from) }).not.toEqual({ changed: false, said: [] });
  });
  it("PROBE the same without a refusal before it: asked for a code, Continue with nothing typed", async () => {
    const t = await phone(needs, needs);
    await t.fill(); await t.go();
    const before = t.screen.text();
    const from = said.length;
    await t.go();
    expect({ changed: t.screen.text() !== before, said: said.slice(from) }).not.toEqual({ changed: false, said: [] });
  });
  it("it never sticks: after it the code can be typed and goes", async () => {
    const t = await phone(needs, needs, made);
    await t.fill(); await t.go(); await t.go(); await t.code(CODE); await t.go();
    expect([t.sent.map(({ code }) => code), t.storage.data.has(KEY)]).toEqual([[null, null, CODE], true]);
  });
  it("only invisible marks are no empty field and are not sent as a code", async () => {
    const t = await phone(needs, made);
    await t.fill(); await t.go(); await t.code("\u200b"); await t.go();
    expect([t.sent.length, t.shows(words.CODE_UNREADABLE_TEXT)]).toEqual([1, true]);
  });
});

describe("the locked form", () => {
  it.each<[string, Answer, string]>([
    ["offline", offline, "Can't reach Yaarian"], ["500", () => no(500, "internal"), "Something went wrong"],
    ["429", () => no(429, "rate_limited"), account.TOO_MANY_TEXT], ["taken", taken, account.HANDLE_TAKEN_TEXT],
  ])("shut while the request is out, open again after: %s", async (_name, answer, text) => {
    const first = deferred<void>();
    const t = await phone(needs, () => first.promise.then(answer));
    await t.fill(); await t.go(); await t.code(CODE);
    expect(t.open()).toEqual(ALL_OPEN);
    await t.go();
    expect([t.open(), t.pressable("Continue")]).toEqual([ALL_SHUT, false]);
    first.resolve(); await turn();
    expect([t.open(), t.pressable("Continue"), t.shows(text)]).toEqual([ALL_OPEN, true, true]);
  });
  it("after the question, `Go back` and the back button: open, nothing was lost, nothing sent", async () => {
    for (const how of ["tap", "back"]) {
      const t = await phone(asksFor(VALUE), asksFor(VALUE), made);
      await t.fill(); await t.go();
      expect([t.asks(), back.length]).toEqual([true, 1]);
      if (how === "tap") t.screen.tap(account.GO_BACK); else expect(back.at(-1)!()).toBe(true);
      await turn();
      expect([t.asks(), back.length, t.open(), t.sent.length, t.screen.field("Choose a handle")!.props.value]).toEqual([false, 0, ALL_OPEN, 1, "chai_lover"]);
      await t.go();
      expect(t.sent.map(({ close }) => close)).toEqual([null, null]); // asked anew, no yes was taken
      expect(t.asks()).toBe(true);
      t.screen.render(null);
      expect(back).toHaveLength(0);
    }
  });
  it("back, then the button of the same drawing: no yes", async () => {
    const t = await phone(asksFor(VALUE), made);
    await t.fill(); await t.go(); await t.wait();
    const late = t.screen.button(account.CLOSE_AND_MAKE)!;
    back.at(-1)!();
    (late.props.onClick ?? late.props.onPress)({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
    await turn();
    expect(t.sent.map(({ close }) => close)).toEqual([null]);
  });
  it("`Close it`, then back in the same moment: the yes goes once, and nothing is asked again", async () => {
    const reply = deferred<Response>();
    const t = await phone(asksFor(VALUE), () => reply.promise);
    await t.fill(); await t.go(); await t.wait();
    const pressed = back.at(-1)!;
    t.screen.tap(account.CLOSE_AND_MAKE); pressed(); await turn();
    // No field for a code here, so its place in `open()` says nothing.
    expect([t.sent.map(({ close }) => close), { ...t.open(), code: false }]).toEqual([[null, VALUE], ALL_SHUT]);
    reply.resolve(made()); await turn();
    expect(t.storage.data.has(KEY)).toBe(true);
  });
});

it("NOTE after a yes whose reply was lost, another handle goes out with the same yes and without a question", async () => {
  const t = await phone(asksFor(VALUE), offline, made);
  await t.fill(); await t.go(); await t.yes();
  await t.handle("other_name"); await t.go();
  expect(t.sent.map(({ handle, close }) => [handle, close])).toEqual([["chai_lover", null], ["chai_lover", VALUE], ["other_name", VALUE]]);
});

it("registered, signed out, a second registration right after: nothing of the first is there", async () => {
  const t = await phone(needs, asksFor(VALUE), made, needs, made);
  await t.fill(); await t.go(); await t.code(CODE); await t.go(); await t.yes(); await turn();
  expect(t.auth.getView().state.kind).toBe("signedIn");
  await t.auth.signOut(); await turn();
  expect([t.shows("Welcome to Yaarian"), t.screen.field(words.INVITATION_LABEL), t.screen.field("Choose a handle")!.props.value]).toEqual([true, undefined, ""]);
  await t.fill("second_one"); await t.go();
  expect(t.sent.at(-1)).toEqual({ handle: "second_one", close: null, code: null });
  expect(t.screen.field(words.INVITATION_LABEL)!.props.value).toBe("");
  await t.code(CODE2); await t.go(); await turn();
  expect([t.sent.at(-1), t.auth.getView().state.kind]).toEqual([{ handle: "second_one", close: null, code: CODE2 }, "signedIn"]);
});

describe("what is said", () => {
  it("iOS: every error once, also the same one twice; nothing at a change of the code", async () => {
    const t = await phone(needs, needs, taken, taken, offline, () => no(429, "rate_limited"));
    await t.fill(); await t.go(); await t.code(CODE); await t.go();
    await t.code(CODE2); await t.go(); await t.go(); await t.go(); await t.go();
    expect(said).toEqual([words.INVITATION_TEXT, words.CODE_REFUSED_TEXT, account.HANDLE_TAKEN_TEXT, account.HANDLE_TAKEN_TEXT, "Can't reach Yaarian. Check your connection.", account.TOO_MANY_TEXT]);
  });
  it("PROBE iOS: an old error about the handle is not said again while the person types on at an unreadable code", async () => {
    const t = await phone(needs, taken);
    await t.fill(); await t.go(); await t.code(CODE); await t.go();
    await t.handle("another_one"); await t.code("7K3M"); await t.go();
    expect(t.shows(words.CODE_UNREADABLE_TEXT)).toBe(true);
    const from = said.length;
    await t.code("7K3M-Q");
    expect({ shown: t.shows(account.HANDLE_TAKEN_TEXT), said: said.slice(from) }).toEqual({ shown: false, said: [] });
  });
  it("PROBE iOS: too old at the registration: is it said once?", async () => {
    const t = await phone(() => no(403, "client_too_old"));
    await t.fill(); await t.go();
    expect(said.filter((text) => text.includes("Please update Yaarian"))).toHaveLength(1);
  });
  it.each(["ios", "android"] as const)("PROBE %s: signed out by the server: is the reason said when the registration comes?", async (os) => {
    jest.replaceProperty(Platform, "OS", os);
    const t = await phone(made);
    await t.fill(); await t.go(); await turn();
    const token = t.auth.token()!;
    const from = said.length;
    // How the words come: into a line that was there empty, or with the line.
    const born = new Map<number, string>();
    const look = () => t.live().forEach((host) => { if (!born.has(host.id)) born.set(host.id, t.screen.words(host)); });
    const stop = t.auth.subscribe(() => queueMicrotask(look));
    await t.auth.sessionRejected(token); await turn(); look(); stop();
    expect(t.shows(account.SESSION_ENDED_TEXT)).toBe(true);
    if (os === "ios") return expect(said.slice(from)).toEqual([account.SESSION_ENDED_TEXT]);
    const line = t.live().find((host) => t.screen.words(host) === account.SESSION_ENDED_TEXT)!;
    expect(born.get(line.id)).toBe("");
  });
  it("Android: each error comes into the one line that was there, also after the question", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    const reply = deferred<void>();
    const t = await phone(asksFor(VALUE), () => reply.promise.then(taken), offline);
    await t.fill(); await t.go(); await t.yes();
    const line = t.live().at(-1)!;
    expect(t.screen.words(line)).toBe("");
    reply.resolve(); await turn();
    expect([t.live().at(-1)!.id, t.screen.words(t.live().at(-1)!)]).toEqual([line.id, account.HANDLE_TAKEN_TEXT]);
    await t.go();
    expect([t.live().at(-1)!.id, t.screen.words(t.live().at(-1)!)]).toEqual([line.id, "Can't reach Yaarian. Check your connection."]);
    expect(said).toEqual([]);
  });
});

it("random ways through the registration against a model of the server", async () => {
  let seed = 20261225;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const realNow = Date.now;
  let shift = 0;
  jest.spyOn(Date, "now").mockImplementation(() => realNow() + shift);
  const seen = { requests: 0, yes: 0, refusedShown: 0, silent: 0, done: 0, questions: 0 };
  for (let round = 0; round < 60; round += 1) {
    const t = await phone();
    const values = ["a", "b"].map((letter) => letter.repeat(43));
    const yesFor = new Set<string>();
    let answer = "";
    const kinds = ["needs", "taken", "ask0", "ask1", "offline", "500", "429"];
    const plan = (kind: string): Response | Promise<Response> => {
      answer = kind;
      return { needs, taken, ask0: asksFor(values[0]!), ask1: asksFor(values[1]!), offline, "500": () => no(500, "internal"), "429": () => no(429, "rate_limited"), made }[kind]!();
    };
    await t.fill(`name_${round}`);
    let asked: { value: string; sent: Sent } | null = null;
    for (let step = 0; step < 14; step += 1) {
      const kind = step === 13 ? "made" : kinds[rnd(kinds.length)]!;
      t.answers.splice(0, t.answers.length, () => plan(kind));
      const before = t.sent.length;
      if (t.asks()) {
        seen.questions += 1;
        const { value, sent } = asked!;
        const way = rnd(4);
        shift += 600;
        if (way === 0) { t.screen.tap(account.GO_BACK); await turn(); expect(t.sent.length).toBe(before); expect(t.asks()).toBe(false); continue; }
        if (way === 1) { back.at(-1)!(); await turn(); expect(t.sent.length).toBe(before); expect(t.asks()).toBe(false); continue; }
        yesFor.add(value); seen.yes += 1;
        t.screen.tap(account.CLOSE_AND_MAKE); if (way === 2) t.screen.tap(account.CLOSE_AND_MAKE); await turn();
        expect(t.sent.slice(before)).toEqual([{ ...sent, close: value }]);
      } else {
        const code = t.screen.field(words.INVITATION_LABEL);
        if (rnd(3) === 0) await t.handle(`name_${round}_${step}`);
        if (code !== undefined && rnd(2) === 0) await t.code(["", CODE, CODE2, "7K3M", ` ${CODE} `][rnd(5)]!);
        const typed = t.screen.field(words.INVITATION_LABEL)?.props.value ?? "";
        t.screen.tap("Continue"); if (rnd(3) === 0) t.screen.tap("Continue"); await turn();
        const unreadable = typed === "7K3M";
        expect(t.sent.length - before).toBe(unreadable ? 0 : 1);
        if (unreadable) { expect(t.shows(words.CODE_UNREADABLE_TEXT)).toBe(true); expect(t.shows(words.CODE_REFUSED_TEXT)).toBe(false); continue; }
      }
      seen.requests += 1;
      const last = t.sent.at(-1)!;
      if (last.close !== null) expect(yesFor.has(last.close)).toBe(true);
      if (answer === "made") { seen.done += 1; expect(t.auth.getView().state.kind).toBe("signedIn"); break; }
      const isQuestion = answer.startsWith("ask");
      expect(t.asks()).toBe(isQuestion);
      if (isQuestion) { asked = { value: values[Number(answer.at(-1))]!, sent: { ...last, close: null } }; continue; }
      expect(t.shows(words.CODE_REFUSED_TEXT)).toBe(answer === "needs" && last.code !== null);
      if (answer === "needs" && last.code !== null) seen.refusedShown += 1;
      if (answer === "needs" && last.code === null) seen.silent += 1;
      expect([t.open(), t.pressable("Continue"), t.auth.getView().busy]).toEqual([ALL_OPEN, true, false]); // never stuck
    }
    t.screen.render(null);
    expect(t.screen.errors).toEqual([]);
    expect(back).toHaveLength(0);
  }
  process.stdout.write(`random ways: ${JSON.stringify(seen)}\n`);
}, 120_000);
