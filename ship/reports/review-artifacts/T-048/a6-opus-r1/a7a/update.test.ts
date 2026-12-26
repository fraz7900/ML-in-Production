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
  const server = { mode: start, sharedCache:false };
  const versionLog: [string,string|null][]=[];
  const refusedLines: string[] = [];
  const real = w.fetchImpl;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length)}`;
    const open = server.mode === "no" || (server.mode !== "all" && [...OPEN, ...(server.mode === "list+reads" ? READS : [])].some((one) => one.test(line)));
    const headers=new Headers(init.headers);
    versionLog.push([line,headers.get("Client-Version")]);
    if(server.sharedCache && line==="GET /v1/catalog" && !headers.get("cache-control") && !init.cache) return jsonResponse({interests:["music"],languages:["en"]});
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
  return { w, server, refusedLines, fetchImpl, versionLog };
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
  return { ...made, storage, store, owner, screen, count, front, tap, anyRefused };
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


it.each([204,500])("236 chat report completing behind Please update stays silent (%i)",async status=>{
 const t=await run();
 await t.tap("calm_fox"); await t.tap("Report"); await t.tap("Harassment");
 const wait=t.w.hold("POST /v1/reports");
 await t.tap("Send report"); expect(t.count("POST /v1/reports")).toBe(1);
 t.screen.field("Message")!.props.onChangeText("hello"); await turn();
 t.server.mode="list"; await t.tap("Send");
 expect(t.refusedLines).toEqual(["POST /v1/friendships/"+FRIENDSHIP+"/messages"]);
 expect(reachable(t.screen)).toEqual([words.NOT_NOW]);
 expect(said.join(" ")).toContain(words.UPDATE_TEXT);
 said.length=0;
 wait.resolve(status===204?new Response(null,{status}):jsonResponse({error:"internal"},status)); await turn();
 expect(reachable(t.screen)).toEqual([words.NOT_NOW]);
 const heard=[...said];
 await t.tap(words.NOT_NOW);
 expect(t.screen.errors).toEqual([]);
 if(status===204) expect(t.screen.text()).toContain("Thanks, we received your report.");
 t.screen.render(null);
 expect(heard).toEqual([]);
});
it("237 a fresh cached catalog from a newer build clears a valid notice",async()=>{
 const t=await run();
 t.server.mode="list"; await t.anyRefused(); await t.tap(words.NOT_NOW);
 t.server.sharedCache=true;
 await t.front(); expect(t.owner.update.getState()).toBe("none");
 t.server.sharedCache=false; await t.anyRefused(); expect(covers(t)).toBe(true);
 t.screen.render(null);
});
it("238 chat update error is gone after rollback",async()=>{
 const t=await run(); await t.tap("calm_fox");
 t.screen.field("Message")!.props.onChangeText("hello"); await turn();
 t.server.mode="list"; await t.tap("Send"); expect(covers(t)).toBe(true);
 t.server.mode="no"; await t.front(); expect(covers(t)).toBe(false);
 expect(t.screen.field("Message")!.props.value).toBe("hello");
 const stale=t.screen.text().includes(words.UPDATE_LINE); t.screen.render(null);
 expect(stale).toBe(false);
});
it("unrecognised future catalog kills clearing even on 200",async()=>{
 const t=await run("list"); await t.tap(words.NOT_NOW);
 t.server.mode="no"; t.w.answers.set("GET /v1/catalog",()=>jsonResponse({interests:Array(201).fill("music"),languages:["en"]}));
 await t.front(); expect(covers(t)).toBe(true); t.screen.render(null);
});
it("no profile while old",async()=>{
 const t=await run("list",w=>w.answers.set("GET /v1/me/profile",()=>jsonResponse({error:"not_found"},404)));
 await t.tap(words.NOT_NOW); expect(reachable(t.screen)).toEqual(["Try again","Sign out on this phone"]);
 t.screen.render(null);
});
it("256 clearing another app owner's notice should not cause this owner to make a request",async()=>{
 const a=await run("list"); const b=await run("list");
 expect(covers(a)&&covers(b)).toBe(true);
 const before=b.refusedLines.length;
 a.server.mode="no"; a.owner.update.front(); await turn(); await turn();
 expect(covers(a)).toBe(false); expect(covers(b)).toBe(true);
 a.screen.render(null); b.screen.render(null);
 expect(b.refusedLines.slice(before)).toEqual([]);
});
it("239 replacing the root is a return even without an AppState event",async()=>{
 const t=await run("list"); await t.tap(words.NOT_NOW);
 t.screen.render(null);
 t.server.mode="no";
 const store=t.store;
 t.screen.render(React.createElement(AppRoot, {origins:ORIGINS, store, fetchImpl:t.fetchImpl,environment:"test"})); await turn(); await turn();
 expect(t.screen.errors).toEqual([]); expect(reachable(t.screen)).toContain("calm_fox");
 const state=t.owner.update.getState(); t.screen.render(null); expect(state).toBe("none");
});
it("Android back across a sign-out over an update, then deletion, then sign-out",async()=>{
 const {BackHandler}=require("react-native");
 const backs=new Set<any>();
 jest.replaceProperty(Platform,"OS","android");
 jest.spyOn(BackHandler,"addEventListener").mockImplementation(((_,f)=>{ backs.add(f);return {remove:()=>backs.delete(f)}; }) as any);
 const back=async()=>{expect(backs.size).toBe(1);expect([...backs][0]()).toBe(true);await turn();};
 const t=await run("list"); await back(); expect(backs.size).toBe(0);
 await t.tap("Settings");await t.tap("Sign out on this phone");await t.front();
 expect(reachable(t.screen)).toContain("Stay signed in"); await back();
 expect(reachable(t.screen)).toEqual(["Not now"]); await back();
 await t.tap("Delete my account");await back(); expect(backs.size).toBe(0);
 expect(reachable(t.screen)).toContain("Sign out on this phone");
 await t.tap("Sign out on this phone");await new Promise(r=>setTimeout(r,520));await t.tap(SIGN_OUT_FOR_GOOD);
 expect(t.count("DELETE /v1/session")).toBe(1);expect(t.storage.data.has(KEY)).toBe(false);
 expect([...new Set(t.versionLog.map(x=>x[1]))]).toEqual([require("../../projects/yaarian/apps/mobile/src/config").APP_VERSION]);
 expect(backs.size).toBe(0);expect(t.screen.errors).toEqual([]);t.screen.render(null);
});
it("report retry uses the pinned version, then a cold old app can decline",async()=>{
 const t=await run("list");await t.tap(words.NOT_NOW);
 const box=require("../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox").safetyOutboxFor(t.owner.scopes.current());
 box.keep({kind:"report",report:{targetAccountId:FRIEND,context:"profile",category:"spam_or_scam"}},"calm_fox");
 await turn();await t.tap("Try again");expect(t.count("POST /v1/reports")).toBe(1);
 expect(box.getSnapshot()).toHaveLength(0);
 await t.tap("Requests");await t.tap("Decline");
 expect(t.count("POST /v1/friend-requests/"+HERS.id+"/actions")).toBe(1);
 expect([...new Set(t.versionLog.map(x=>x[1]))]).toEqual([require("../../projects/yaarian/apps/mobile/src/config").APP_VERSION]);
 expect(t.screen.errors).toEqual([]); t.screen.render(null);
});
