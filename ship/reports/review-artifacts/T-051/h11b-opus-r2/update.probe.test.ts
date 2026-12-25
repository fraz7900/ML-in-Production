// Review only, T-051 H10-0 and H12b: the real AppRoot, React's own effects, and a server that refuses an old app by the
// very list of H12a (`client-version.ts`, 4c44c234), or everything.
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/updateTexts";
import { SIGN_OUT_FOR_GOOD, SIGN_OUT_TITLE } from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import { makeRequest } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { mount, turn, type Host } from "./mount";
import { FRIEND, FRIENDSHIP, KEY, ME, ORIGINS, incoming, jsonResponse, ringing, world, type World } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
const said: string[] = [];
const fronts = new Set<(state: string) => void>();
const realSocket = globalThis.WebSocket;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  said.length = 0;
  fronts.clear();
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (state: string) => void) => {
    fronts.add(heard);
    return { remove: () => void fronts.delete(heard) };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

/** H12a's list at 811a3015, with the reads. */
const OPEN = [
  /^GET \/v1\/me\/(profile|call-settings|practice)$/, /^GET \/v1\/(friendships|friend-requests|talk-requests|events)$/,
  /^GET \/v1\/friendships\/[^/]+\/messages$/, /^GET \/v[12]\/friendships\/[^/]+\/call-consent$/, /^GET \/v1\/talk-requests\/[^/]+$/, /^GET \/v1\/profiles\/[^/]+$/,
  /^POST \/v1\/blocks$/, /^POST \/v1\/reports$/, /^GET \/v1\/calls\/[^/]+$/, /^POST \/v1\/calls\/[^/]+\/(actions|token)$/,
  /^POST \/v1\/friend-requests\/[^/]+\/actions$/, /^POST \/v1\/talk-requests\/[^/]+\/actions$/,
  /^PUT \/v[123]\/friendships\/[^/]+\/call-consent$/, /^GET \/v3\/friendships\/[^/]+\/call-consent$/,
  /^POST \/v[23]\/friendships\/[^/]+\/call-consent\/confirm$/, /^PUT \/v1\/me\/(call-settings|practice)$/,
  /^POST \/v1\/session\/renew$/, /^DELETE \/v1\/session$/, /^GET \/v1\/account\/status$/,
];
/** The reads by which a person gets to those acts: what this review proposes to add. */
const READS = [/^GET \/v1\/me\/profile$/, /^GET \/v1\/friendships$/, /^GET \/v1\/friend-requests$/, /^GET \/v1\/profiles\//];
type Mode = "no" | "list" | "list+reads" | "all";
const HERS = makeRequest({ from: FRIEND, to: ME } as never);

async function app(start: Mode = "no") {
  const w = await world();
  const server = { mode: start };
  const refusedLines: string[] = [];
  const real = w.fetchImpl;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length)}`;
    const open = server.mode === "no" || (server.mode !== "all" && [...OPEN, ...(server.mode === "list+reads" ? READS : [])].some((one) => one.test(line)));
    if (open) return real(url, init);
    refusedLines.push(line);
    return jsonResponse({ error: "client_too_old" }, 403);
  }) as unknown as typeof fetch;
  const good = (line: string, body: unknown) => w.answers.set(line, () => jsonResponse(body));
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"], introPrompts: [] });
  good("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  good("GET /v1/friend-requests", { items: [HERS] });
  good(`GET /v1/profiles/${FRIEND}`, { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] });
  good(`POST /v1/friend-requests/${HERS.id}/actions`, { ...HERS, status: "declined" });
  w.answers.set("POST /v1/blocks", () => new Response(null, { status: 204 }));
  w.answers.set("POST /v1/reports", () => new Response(null, { status: 204 }));
  return { w, server, refusedLines, fetchImpl };
}
/** `world()` has made an owner with its own fetch already, so the app here gets a store of its own. */
async function run(start: Mode = "no", before: (w: World) => void = () => undefined) {
  const made = await app(start);
  const { SessionStore } = require("../../projects/yaarian/apps/mobile/src/session/sessionStore");
  const { appOwnerFor } = require("../../projects/yaarian/apps/mobile/src/session/appOwner");
  const { memoryStorage, sessionOf } = require("../../projects/yaarian/apps/mobile/test-support/storageFakes");
  const { INSTALL_ID } = require("../../projects/yaarian/apps/mobile/test-support/fixtures");
  before(made.w);
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl: made.fetchImpl });
  const from = made.w.sent.length;
  const screen = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl: made.fetchImpl, environment: "test" }));
  await turn(); await turn();
  const count = (line: string) => made.w.lines(from).filter((item) => item === line).length;
  const front = async () => { [...fronts].forEach((heard) => heard("active")); await turn(); await turn(); };
  const tap = async (label: string) => { screen.tap(label); await turn(); await turn(); };
  const anyRefused = async () => { await owner.api.getCatalog().catch(() => undefined); await turn(); };
  return { ...made, storage, owner, screen, count, front, tap, anyRefused };
}
type App = Awaited<ReturnType<typeof run>>;

/** What a finger or a screen reader reaches: no parent hidden or not drawn; under the cover nothing of the app counts. */
function reachable(screen: App["screen"]): string[] {
  const found: string[] = [];
  const walk = (host: Host | string, hidden: boolean): void => {
    if (typeof host === "string") return;
    const styles = [host.props.style].flat(9).filter(Boolean) as { display?: string }[];
    const now = hidden || host.props.accessibilityElementsHidden === true || styles.some(({ display }) => display === "none");
    if (!now && typeof (host.props.onClick ?? host.props.onPress) === "function") found.push(screen.words(host).trim());
    host.children.forEach((child) => walk(child, now));
  };
  walk(screen.hosts()[0]!, false);
  return found;
}
const covers = ({ screen }: App) => screen.text().includes(words.UPDATE_TEXT);

it("the harness: a good server, no notice, the friend is there", async () => {
  const t = await run();
  expect([covers(t), t.refusedLines, reachable(t.screen).includes("calm_fox")]).toEqual([false, [], true]);
  expect(t.screen.errors).toEqual([]);
});

it("refused while it runs: only `Not now` is in reach, said once; then block, by the server's list", async () => {
  const t = await run();
  t.server.mode = "list";
  await t.anyRefused();
  expect(reachable(t.screen)).toEqual([words.NOT_NOW]);
  expect(said).toEqual([`${words.UPDATE_TITLE}. ${words.UPDATE_TEXT}`]);
  await t.tap(words.NOT_NOW);
  await t.tap("calm_fox");
  await t.tap("Block");
  expect(t.count("POST /v1/blocks")).toBe(1);
  expect([covers(t), t.storage.data.has(KEY)]).toEqual([false, true]);
});

it("refused while it runs: a report, with words that the notice came over", async () => {
  const t = await run();
  await t.tap("calm_fox"); await t.tap("Report"); await t.tap("Harassment");
  const field = t.screen.hosts().find((host) => typeof host.props.onChangeText === "function" && host.props.accessibilityLabel !== "Message")!;
  field.props.onChangeText("he was rude"); await turn();
  t.server.mode = "list";
  await t.anyRefused();
  expect(reachable(t.screen)).toEqual([words.NOT_NOW]);
  await t.tap(words.NOT_NOW);
  await t.tap("Send report");
  expect(t.w.sent.filter(({ line }) => line === "POST /v1/reports").map(({ body }) => body.text)).toEqual(["he was rude"]);
});

it("PROBE started again while too old: a friend can still be blocked", async () => {
  const t = await run("list");
  expect(covers(t)).toBe(true);
  await t.tap(words.NOT_NOW);
  expect({ inReach: reachable(t.screen), refused: [...new Set(t.refusedLines)] }).toEqual({ inReach: expect.arrayContaining(["calm_fox"]), refused: expect.anything() });
  await t.tap("calm_fox"); await t.tap("Block");
  expect(t.count("POST /v1/blocks")).toBe(1);
});

it("PROBE started again while too old: a friend request can still be declined", async () => {
  const t = await run("list");
  await t.tap(words.NOT_NOW);
  expect(reachable(t.screen)).toContain("Requests");
  await t.tap("Requests"); await t.tap("Decline");
  expect(t.count(`POST /v1/friend-requests/${HERS.id}/actions`)).toBe(1);
});

it("PROBE it runs, and the requests are opened only now: a friend request can still be declined", async () => {
  const t = await run();
  t.server.mode = "list";
  await t.anyRefused();
  await t.tap(words.NOT_NOW); await t.tap("Requests");
  expect(t.screen.text()).not.toContain("No requests waiting.");
  await t.tap("Decline");
  expect(t.count(`POST /v1/friend-requests/${HERS.id}/actions`)).toBe(1);
});

it("the same with the reads added to the server's list: everything works, the app unchanged, and the notice still comes", async () => {
  const t = await run("list+reads");
  expect(covers(t)).toBe(true);
  await t.tap(words.NOT_NOW);
  await t.tap("Requests"); await t.tap("Decline");
  expect(t.count(`POST /v1/friend-requests/${HERS.id}/actions`)).toBe(1);
  await t.tap("Friends"); await t.tap("calm_fox"); await t.tap("Block");
  expect(t.count("POST /v1/blocks")).toBe(1);
});

it("PROBE the notice at a start is said once (with the reads answered)", async () => {
  const t = await run("list+reads");
  expect(covers(t)).toBe(true);
  expect(said.filter((text) => text.includes(words.UPDATE_TEXT))).toHaveLength(1);
});

it("everything refused at a start: signing out goes, the key goes with it, and the registration says it too", async () => {
  const t = await run("all");
  await t.tap(words.NOT_NOW);
  await t.tap("Sign out on this phone");
  expect(t.screen.text()).toContain(SIGN_OUT_TITLE);
  expect(t.storage.data.has(KEY)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 520));
  await t.tap(SIGN_OUT_FOR_GOOD); await turn();
  expect([t.storage.data.has(KEY), t.owner.auth.getView().state.kind]).toEqual([false, "signedOut"]);
  expect(t.screen.text()).toContain(words.UPDATE_TEXT);
});

it("everything refused: no loop, ten returns ask ten times, the key stays", async () => {
  const t = await run("all");
  const at = t.refusedLines.length;
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  expect(t.refusedLines.slice(at)).toEqual([]);
  for (let n = 0; n < 10; n += 1) { await t.front(); await t.tap(words.NOT_NOW); }
  expect(t.refusedLines.slice(at).filter((line) => line === "GET /v1/catalog")).toHaveLength(10);
  expect([t.storage.data.has(KEY), t.owner.auth.getView().state.kind]).toEqual([true, "signedIn"]);
}, 20_000);

it("the server changes its mind back and forth: each time the notice follows, at a return", async () => {
  const t = await run();
  const seen: boolean[] = [];
  for (const mode of ["list", "no", "list", "no"] as const) {
    t.server.mode = mode;
    if (mode === "list") await t.anyRefused(); else await t.front();
    seen.push(covers(t));
  }
  expect(seen).toEqual([true, false, true, false]);
  expect(reachable(t.screen)).toContain("calm_fox");
});

it("PROBE started while too old, then the server takes it back: after a return the app is there again", async () => {
  const t = await run("list");
  t.server.mode = "no";
  await t.front();
  expect(covers(t)).toBe(false);
  expect({ text: t.screen.text().slice(0, 80), inReach: reachable(t.screen) }).toEqual({ text: expect.not.stringContaining(words.UPDATE_LINE), inReach: expect.arrayContaining(["calm_fox"]) });
});

it("a ring while the notice is there is on top; its end brings the notice back", async () => {
  const t = await run();
  t.server.mode = "list";
  await t.anyRefused();
  const { callRuntimeFor } = require("../../projects/yaarian/apps/mobile/src/calls/callScope");
  const calls = callRuntimeFor(t.owner.scopes.current(), { selfId: ME, environment: "test" });
  const call = incoming(t.w.clock);
  const live = { ...call, ringExpiresAt: new Date(Date.now() + 50_000).toISOString() };
  t.w.answers.set(`GET /v1/calls/${call.id}`, () => jsonResponse(live));
  t.w.answers.set(`POST /v1/calls/${call.id}/actions`, () => jsonResponse({ ...live, state: "declined" }));
  t.owner.scopes.current().bus.publish(ringing(live as never));
  await turn();
  expect(calls.controller.snapshot().phase).not.toBe("idle");
  expect(covers(t)).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 520)); // the call screen's own guard against a stray tap
  await t.tap("Decline"); await turn();
  expect(t.count(`POST /v1/calls/${call.id}/actions`)).toBe(1);
  const after = { phase: calls.controller.snapshot().phase, inReach: reachable(t.screen), sent: t.w.lines().slice(-4), refused: t.refusedLines.slice(-4) };
  await new Promise((resolve) => setTimeout(resolve, 520));
  if (reachable(t.screen).includes("Close")) await t.tap("Close");
  expect({ after, now: calls.controller.snapshot().phase, inReach: reachable(t.screen), covers: covers(t) }).toEqual({ after: expect.objectContaining({ phase: expect.stringMatching(/ended|idle/) }), now: "idle", inReach: [words.NOT_NOW], covers: true });
});

it("Android: the notice's words come into a live line that was there before", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const t = await run();
  const lives = () => t.screen.hosts().filter(({ props }) => props.accessibilityLiveRegion === "polite" || props["aria-live"] === "polite");
  t.server.mode = "list";
  await t.anyRefused();
  expect(lives().filter((host) => t.screen.words(host).includes(words.UPDATE_TEXT))).toHaveLength(1);
});

it("everything refused while it runs: a block that is refused is said, is sent once, and nothing is erased", async () => {
  const t = await run();
  t.server.mode = "all";
  await t.anyRefused(); await t.tap(words.NOT_NOW);
  await t.tap("calm_fox"); await t.tap("Block");
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  expect(t.refusedLines.filter((line) => line === "POST /v1/blocks")).toHaveLength(1);
  expect(t.screen.text()).toContain(words.UPDATE_LINE);
  expect([t.storage.data.has(KEY), t.owner.auth.getView().state.kind, covers(t)]).toEqual([true, "signedIn", false]);
});

it("suspended and too old: the suspended screen, and the notice after it is over", async () => {
  const t = await run();
  t.server.mode = "list";
  await t.anyRefused();
  t.owner.auth.suspended(t.owner.auth.token()); await turn();
  expect(covers(t)).toBe(false);
  expect(t.storage.data.has(KEY)).toBe(true);
});
