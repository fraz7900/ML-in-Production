// Review only, T-048 S5c and T-051 H11b, round 2: back button, layers, loading again; the real AppRoot, React's own effects.
import * as React from "react";
import { AccessibilityInfo, AppState, BackHandler, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { appOwnerFor } from "../../projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import { safetyOutboxFor } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/updateTexts";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { callEvent } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { mount, turn, type Host } from "./mount";
import { FRIEND, FRIENDSHIP, INSTALL_ID, KEY, ME, ORIGINS, deferred, incoming, jsonResponse, ringing, sessionOf, world } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
const said: string[] = [];
const fronts = new Set<(state: string) => void>();
let back: (() => boolean)[] = [];
const realSocket = globalThis.WebSocket;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  said.length = 0; fronts.clear(); back = [];
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (state: string) => void) => {
    fronts.add(heard);
    return { remove: () => void fronts.delete(heard) };
  }) as never);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, heard: () => boolean) => {
    back.push(heard);
    return { remove: () => void (back = back.filter((one) => one !== heard)) };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

const SIGN_OUT = "Sign out on this phone";
const PROFILE = { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] };
const OPEN = [
  /^GET \/v1\/me\/(profile|call-settings|practice)$/, /^GET \/v1\/(friendships|friend-requests|talk-requests|events)$/, /^GET \/v1\/profiles\/[^/]+$/,
  /^GET \/v1\/friendships\/[^/]+\/messages$/, /^POST \/v1\/(blocks|reports)$/, /^GET \/v1\/calls\/[^/]+$/, /^POST \/v1\/calls\/[^/]+\/(actions|token)$/,
  /^POST \/v1\/session\/renew$/, /^DELETE \/v1\/session$/, /^GET \/v1\/account\/status$/,
];
type Mode = "no" | "list" | "all";

/** The app with the clock and fakes of `world()`, and a store and an owner of its own. */
async function app({ mode = "no" as Mode, signedIn = true, unreadable = false } = {}) {
  const w = await world();
  const server = { mode };
  const sent: { line: string; auth: string | null }[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>();
  const good = (line: string, body: unknown) => answers.set(line, () => jsonResponse(body));
  good("GET /v1/me/profile", PROFILE);
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"], introPrompts: [] });
  good("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  good("GET /v1/friend-requests", { items: [] });
  good("POST /v1/session/renew", { expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() });
  answers.set("DELETE /v1/session", () => new Response(null, { status: 204 }));
  answers.set("POST /v1/accounts", () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201));
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length)}`;
    sent.push({ line, auth: new Headers(init.headers).get("authorization") });
    if (server.mode === "all" || (server.mode === "list" && !OPEN.some((one) => one.test(line)))) return jsonResponse({ error: "client_too_old" }, 403);
    return answers.get(line)?.() ?? jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, ...(signedIn ? { [KEY]: JSON.stringify(sessionOf("A")) } : {}) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  if (unreadable) jest.spyOn(store, "load").mockRejectedValue(new Error("locked"));
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const element = React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  const start = async () => { const made = mount(element); await turn(); await turn(); return made; };
  const count = (line: string, from = 0) => sent.slice(from).filter((one) => one.line === line).length;
  const lines = (from: number) => sent.slice(from).map(({ line }) => line).sort();
  const front = async () => { [...fronts].forEach((heard) => heard("active")); await turn(); await turn(); };
  const calls = () => callRuntimeFor(owner.scopes.current()!, { selfId: ME, environment: "test" })!;
  const ring = async () => {
    const call = incoming(w.clock);
    const live = { ...call, ringExpiresAt: new Date(Date.now() + 50_000).toISOString() };
    good(`GET /v1/calls/${call.id}`, live);
    owner.scopes.current()!.bus.publish(ringing(live as never));
    await turn();
    return live;
  };
  return { w, server, sent, answers, good, storage, store, owner, start, count, lines, front, calls, ring };
}
type Screen = ReturnType<typeof mount>;
const press = async (screen: Screen, label: string) => { screen.tap(label); await turn(); await turn(); };
const pressBack = async () => { const taken = back.length > 0 && back.at(-1)!(); await turn(); return taken; };
const pass = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What a screen reader or a finger reaches: `os` picks the property that this system reads. */
function reach(screen: Screen, os: "ios" | "android" | "finger" = "ios") {
  const buttons: string[] = [];
  const lives: string[] = [];
  const walk = (host: Host | string, hidden: boolean): void => {
    if (typeof host === "string") return;
    const { props } = host;
    const styles = [props.style].flat(9).filter(Boolean) as { display?: string }[];
    const mine = os === "ios" ? props.accessibilityElementsHidden === true : os === "android" ? props.importantForAccessibility === "no-hide-descendants" : props.pointerEvents === "none";
    const now = hidden || mine || styles.some(({ display }) => display === "none");
    if (!now && typeof (props.onClick ?? props.onPress) === "function") buttons.push(screen.words(host).trim());
    if (!now && (props.accessibilityLiveRegion === "polite" || props["aria-live"] === "polite")) lives.push(screen.words(host));
    host.children.forEach((child) => walk(child, now));
  };
  walk(screen.hosts()[0]!, false);
  return { buttons, lives };
}

describe("the back button, screen by screen", () => {
  it("answers nothing on: friends, search, requests, settings, a chat, the registration, the suspended screen", async () => {
    const t = await app();
    const screen = await t.start();
    const seen: Record<string, number> = { friends: back.length };
    for (const tab of ["Find friends", "Requests", "Settings", "Friends"]) { await press(screen, tab); seen[tab] = back.length; }
    await press(screen, "calm_fox"); seen.chat = back.length;
    t.owner.auth.suspended(t.owner.auth.token()!); await turn(); seen.suspended = back.length;
    await t.owner.auth.signOut(); await turn(); seen.registration = back.length;
    expect(Object.values(seen).every((n) => n === 0)).toBe(true);
    expect(screen.text()).toContain("Welcome to Yaarian");
  });

  it("the sign-out question: from the settings, from the waiting screen and from the profile's setup; once, and gone again", async () => {
    for (const place of ["settings", "waiting", "setup"]) {
      const t = await app();
      if (place === "waiting") t.answers.set("GET /v1/me/profile", () => jsonResponse({ error: "internal" }, 500));
      if (place === "setup") t.answers.set("GET /v1/me/profile", () => jsonResponse({ error: "not_found" }, 404));
      const screen = await t.start();
      if (place === "settings") await press(screen, "Settings");
      await press(screen, SIGN_OUT);
      expect([place, screen.text().includes(account.SIGN_OUT_TEXT), back.length]).toEqual([place, true, 1]);
      expect(await pressBack()).toBe(true);
      expect([place, screen.text().includes(account.SIGN_OUT_TEXT), back.length, t.count("DELETE /v1/session"), t.storage.data.has(KEY)]).toEqual([place, false, 0, 0, true]);
      expect(await pressBack()).toBe(false); // now it leaves the app, as before
      screen.render(null);
    }
  });

  it("the unreadable account: back reads again, and gives nothing up", async () => {
    const t = await app({ unreadable: true });
    const screen = await t.start();
    expect([screen.text().includes(account.STORAGE_READ_TEXT), back.length]).toEqual([true, 0]);
    await press(screen, account.MAKE_NEW_ACCOUNT);
    expect(back).toHaveLength(1);
    const reads = (t.store.load as jest.Mock).mock.calls.length;
    await pressBack();
    expect([(t.store.load as jest.Mock).mock.calls.length > reads, t.storage.data.has(KEY), back.length]).toEqual([true, true, 0]);
  });

  it("the cover: back is `Not now`; with a call on top it is not ours, and it is again after the call", async () => {
    const t = await app();
    const screen = await t.start();
    t.server.mode = "list";
    await t.owner.api.getCatalog().catch(() => undefined); await turn();
    expect([reach(screen).buttons, back.length]).toEqual([[words.NOT_NOW], 1]);
    const live = await t.ring();
    expect([screen.text().includes(words.UPDATE_TEXT), back.length]).toEqual([false, 0]);
    t.good(`POST /v1/calls/${live.id}/actions`, { ...live, state: "declined" });
    await pass(520);
    await press(screen, "Decline"); await pass(520);
    if (reach(screen).buttons.includes("Close")) await press(screen, "Close");
    expect([reach(screen).buttons, back.length]).toEqual([[words.NOT_NOW], 1]);
    await pressBack();
    expect([t.owner.update.getState(), back.length, screen.text().includes(words.UPDATE_LINE)]).toEqual(["lifted", 0, true]);
  });

  it("the question, then the notice after it, then a call: always at most one listener, and none is left", async () => {
    const t = await app();
    const screen = await t.start();
    await press(screen, "Settings"); await press(screen, SIGN_OUT);
    t.server.mode = "list";
    await t.owner.api.getCatalog().catch(() => undefined); await turn();
    expect([screen.text().includes(account.SIGN_OUT_TEXT), back.length]).toEqual([true, 1]);
    await pressBack();
    expect([screen.text().includes(words.UPDATE_TEXT), back.length]).toEqual([true, 1]);
    screen.render(null); await turn();
    expect(back).toHaveLength(0);
  });
});

describe("a call and the sign-out question", () => {
  it.each(["waiting", "setup"])("PROBE on the %s screen, where no call is drawn: a ring that the caller gave up; can the person still sign out?", async (place) => {
    const t = await app();
    const failure = place === "waiting" ? () => jsonResponse({ error: "internal" }, 500) : () => jsonResponse({ error: "not_found" }, 404);
    t.answers.set("GET /v1/me/profile", failure);
    const screen = await t.start();
    const live = await t.ring();
    const phase = t.calls().controller.snapshot().phase;
    const drawn = screen.text().includes("is calling you");
    t.good(`GET /v1/calls/${live.id}`, { ...live, state: "cancelled" });
    t.owner.scopes.current()!.bus.publish(callEvent("call.cancelled", live.id)); await turn(); await turn();
    const { phase: after, overlay, endedReason } = t.calls().controller.snapshot();
    const before = screen.text();
    for (let n = 0; n < 3; n += 1) { await press(screen, SIGN_OUT); await pass(100); }
    process.stdout.write(`${place}: ${JSON.stringify({ phase, drawn, after, overlay, endedReason, changed: screen.text() !== before })}\n`);
    expect({ drawn, asked: screen.text().includes(account.SIGN_OUT_TEXT) }).toEqual({ drawn: false, asked: true });
  });

  it("in the app: after the call's screen is closed the question opens again", async () => {
    const t = await app();
    const screen = await t.start();
    await press(screen, "Settings");
    const live = await t.ring();
    t.good(`POST /v1/calls/${live.id}/actions`, { ...live, state: "declined" });
    await pass(520);
    await press(screen, "Decline"); await pass(520);
    if (reach(screen).buttons.includes("Close")) await press(screen, "Close");
    await press(screen, SIGN_OUT);
    expect(screen.text()).toContain(account.SIGN_OUT_TEXT);
  });
});

describe("what is in reach under a question or the notice", () => {
  it.each(["ios", "android", "finger"] as const)("a failed block's box, in the three places, for %s; and it comes back", async (os) => {
    for (const place of ["app", "waiting", "setup", "chat"]) {
      const t = await app();
      if (place === "waiting") t.answers.set("GET /v1/me/profile", () => jsonResponse({ error: "internal" }, 500));
      if (place === "setup") t.answers.set("GET /v1/me/profile", () => jsonResponse({ error: "not_found" }, 404));
      const screen = await t.start();
      if (place === "chat") await press(screen, "calm_fox");
      safetyOutboxFor(t.owner.scopes.current()!)!.keep({ kind: "block", accountId: FRIEND } as never, "calm_fox"); await turn();
      expect([place, reach(screen, os).buttons.includes("Close")]).toEqual([place, true]);
      const before = reach(screen, os);
      t.server.mode = "list";
      await t.owner.api.getCatalog().catch(() => undefined); await turn();
      expect([place, reach(screen, os).buttons]).toEqual([place, [words.NOT_NOW]]);
      expect([place, reach(screen, os).lives]).toEqual([place, [words.UPDATE_TEXT]]);
      await pressBack();
      expect([place, reach(screen, os)]).toEqual([place, before]);
      screen.render(null);
    }
  });
  it("iOS: the notice once at a start, once more at each return, the question once; nothing from beneath", async () => {
    const t = await app({ mode: "list" });
    const profile = deferred<Response>();
    t.answers.set("GET /v1/me/profile", () => profile.promise);
    const screen = await t.start();
    const notice = `${words.UPDATE_TITLE}. ${words.UPDATE_TEXT}`;
    expect(said).toEqual([notice]);
    const view = () => screen.hosts().find((host) => screen.words(host) === words.UPDATE_TEXT && host.props.accessibilityLiveRegion === "polite")?.id;
    const first = view();
    profile.resolve(jsonResponse(PROFILE)); await turn(); await turn();
    expect([said, view()]).toEqual([[notice], first]);
    await press(screen, words.NOT_NOW);
    await t.front();
    expect(said).toEqual([notice, notice]);
  });
});

describe("loading again when the notice goes", () => {
  it("everything refused at a start: each load once more, the catalog twice (the question and its load), then rest", async () => {
    const t = await app({ mode: "all" });
    const screen = await t.start();
    t.server.mode = "no";
    let from = t.sent.length;
    await t.front();
    expect(t.lines(from).filter((line) => line !== "POST /v1/session/renew")).toEqual(["GET /v1/catalog", "GET /v1/catalog", "GET /v1/friendships", "GET /v1/me/profile"]);
    expect(reach(screen).buttons).toContain("calm_fox");
    from = t.sent.length;
    for (let n = 0; n < 5; n += 1) await t.front();
    await pass(300);
    expect(t.lines(from).filter((line) => line !== "POST /v1/session/renew")).toEqual([]);
  });

  it("the server changes its mind twenty times: no more than the refused loads each time", async () => {
    const t = await app({ mode: "all" });
    await t.start();
    const from = t.sent.length;
    for (let n = 0; n < 20; n += 1) { t.server.mode = "no"; await t.front(); t.server.mode = "all"; await t.owner.api.getCatalog().catch(() => undefined); await turn(); }
    const count = (line: string) => t.count(line, from);
    // The first time three loads; after that nothing had been refused: a question and my own request each time.
    expect([count("GET /v1/me/profile"), count("GET /v1/friendships"), count("GET /v1/catalog")]).toEqual([1, 1, 41]);
  });

  it("the server takes it back for the question only and refuses the loads: one more round, the notice is there, no storm", async () => {
    const t = await app({ mode: "all" });
    const screen = await t.start();
    let asked = 0;
    t.server.mode = "no";
    for (const line of ["GET /v1/me/profile", "GET /v1/friendships"]) t.answers.set(line, () => jsonResponse({ error: "client_too_old" }, 403));
    t.answers.set("GET /v1/catalog", () => ((asked += 1), jsonResponse({ interests: ["music"], languages: ["en"], introPrompts: [] })));
    const from = t.sent.length;
    await t.front(); await pass(500);
    expect([t.count("GET /v1/me/profile", from), t.count("GET /v1/friendships", from), asked]).toEqual([1, 1, 2]);
    expect(reach(screen).buttons).toEqual([words.NOT_NOW]);
  });

  it("screens that were left ask nothing: chat, requests, settings opened and closed while too old", async () => {
    const t = await app({ mode: "list" });
    const screen = await t.start();
    await press(screen, words.NOT_NOW);
    t.server.mode = "all";
    await press(screen, "Requests");
    expect(screen.text()).toContain(words.UPDATE_LINE);
    await press(screen, "Friends"); await press(screen, "calm_fox"); await press(screen, "Back");
    t.server.mode = "no";
    const from = t.sent.length;
    await t.front();
    expect(t.lines(from).filter((line) => line !== "POST /v1/session/renew")).toEqual(["GET /v1/catalog", "GET /v1/catalog", "GET /v1/friendships"]); // `Back` had asked for the friends, and was refused
  });

  it("the requests that are open: 'Please update' goes and the list comes", async () => {
    const t = await app({ mode: "list" });
    const screen = await t.start();
    await press(screen, words.NOT_NOW);
    t.server.mode = "all"; await press(screen, "Requests");
    t.server.mode = "no"; await t.front();
    expect(screen.text()).not.toContain(words.UPDATE_LINE);
    expect(t.count("GET /v1/friend-requests")).toBe(2);
  });

  it("another account: signed out while too old, registered anew, the notice goes: nothing with the old key", async () => {
    const t = await app({ mode: "all" });
    const screen = await t.start();
    const old = t.sent.find(({ auth }) => auth !== null)!.auth;
    await t.owner.auth.signOut(); await turn();
    const from = t.sent.length;
    await t.front();
    expect(t.lines(from)).toEqual(["GET /v1/catalog"]);
    t.server.mode = "no";
    const later = t.sent.length;
    await t.front();
    expect(t.lines(later)).toEqual(["GET /v1/catalog"]);
    await t.owner.auth.register({ handle: "second_one", declaredAdult: true, acceptedTerms: true }); await turn(); await turn();
    expect(t.sent.slice(from).some(({ auth }) => auth === old)).toBe(false);
    expect(reach(screen).buttons).toContain("calm_fox");
  });

  it("a load of its own that is still out when the notice goes: the newest answer counts, and it ends well", async () => {
    const t = await app({ mode: "all" });
    const screen = await t.start();
    await press(screen, words.NOT_NOW);
    t.server.mode = "no";
    const slow = deferred<Response>();
    t.answers.set("GET /v1/me/profile", () => slow.promise);
    await press(screen, "Try again");
    t.good("GET /v1/me/profile", PROFILE);
    await t.front();
    expect(reach(screen).buttons).toContain("calm_fox");
    slow.resolve(jsonResponse({ error: "internal" }, 500)); await turn();
    expect(reach(screen).buttons).toContain("calm_fox");
  });

  it("not a too-old failure: not asked again", async () => {
    const t = await app({ mode: "list" });
    t.answers.set("GET /v1/friendships", () => jsonResponse({ error: "internal" }, 500));
    await t.start();
    t.server.mode = "no";
    await t.front();
    expect(t.count("GET /v1/friendships")).toBe(1);
  });
});
