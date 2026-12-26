// Review only, T-048 S5a2 to S5a4: the real AppRoot, React's own effects, a WebSocket the test drives.
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import { mount, turn, type Host } from "./mount";
import { FRIEND, FRIENDSHIP, KEY, ME, ORIGINS, deferred, incoming, jsonResponse, ringing, sessionOf, world, type World } from "./world";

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
const realSocket = globalThis.WebSocket;
const SIGN_OUT = "Sign out on this phone";
const DELETE = "DELETE /v1/session";
const RENEW = "POST /v1/session/renew";

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  Socket.all = [];
  said.length = 0;
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

async function app(before: (w: World) => void = () => undefined) {
  const w = await world();
  const good = (line: string, body: unknown) => w.answers.set(line, () => jsonResponse(body));
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"] });
  good("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  before(w);
  w.calls(); // with the stand-ins, before the app makes its own
  const screen = mount(React.createElement(AppRoot, { origins: ORIGINS, store: w.store, fetchImpl: w.fetchImpl, environment: "test" }));
  await turn();
  const ring = () => w.scope().bus.publish(ringing(incoming(w.clock)));
  const count = (line: string) => w.lines().filter((item) => item === line).length;
  return { w, screen, ring, count };
}
type App = Awaited<ReturnType<typeof app>>;
const ask = async ({ screen }: App) => { screen.tap("Settings"); await turn(); screen.tap(SIGN_OUT); await turn(); };
const asks = ({ screen }: App) => screen.text().includes(words.SIGN_OUT_TITLE);
const pass = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));


import {makeRequest} from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import {memoryStorage} from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import {SessionStore} from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
const STATUS = "GET /v1/account/status";
const FRIENDS = "GET /v1/friendships";
async function bar(t:App) {
  t.w.answers.delete(FRIENDS);
  await t.w.refused();
  await turn();
  expect(t.screen.text()).toContain("suspended");
  expect(t.screen.errors).toEqual([]);
}
it("351 an Accept success in transit at suspension must not launch a new read",async()=>{
 const t=await app();
 const req=makeRequest();
 t.w.answers.set("GET /v1/friend-requests",()=>jsonResponse({items:[req]}));
 const path="POST /v1/friend-requests/"+req.id+"/actions";
 const result=t.w.hold(path);
 t.screen.tap("Requests"); await turn();
 t.screen.tap("Accept"); await turn();
 expect(t.count(path)).toBe(1);
 await bar(t);
 const at=t.w.sent.length;
 result.resolve(jsonResponse({...req,status:"accepted"})); await turn();
 expect(t.screen.text()).toContain("suspended");
 t.screen.render(null);
 expect(t.w.lines(at)).toEqual([]);
});
it("351 a frame already in Android's queue must not start another read after suspension",async()=>{
 const t=await app();
 const old=Socket.all[0];
 old.onopen();
 // Android close sends a native request. JS listeners remain until websocketClosed.
 let closing=false;
 old.close=()=>{closing=true};
 await bar(t);
 expect(closing).toBe(true);
 const at=t.w.sent.length;
 old.onmessage({data:JSON.stringify({v:1,eventId:"evt_"+"x".repeat(22),type:"block.applied",accountId:FRIEND})});
 await turn();
 t.screen.render(null);
 expect(t.w.lines(at)).toEqual([]);
});
it("361 Cancel then stale Yes should not erase the key",async()=>{
 const t=await app(); await bar(t);
 t.screen.tap("Sign out");await turn();await pass(520);
 t.screen.tap("Cancel"); t.screen.tap("Yes, sign out"); await turn();await turn();
 t.screen.render(null);
 expect([t.count(DELETE),t.w.storage.data.has(KEY)]).toEqual([0,true]);
});
it("362 Check again changes the words then restores them once",async()=>{
 const t=await app();await bar(t);
 t.screen.tap("Check again"); await turn();
 const start=said.length;
 t.w.server.status=()=>jsonResponse({status:"banned",reason:"rules"});
 t.screen.tap("Check again");await turn();
 t.w.server.status=()=>jsonResponse({status:"suspended",until:null,reason:"spam"});
 t.screen.tap("Check again");await turn();
 t.screen.render(null);
 expect(said.slice(start)).toHaveLength(2);
});
it("421 unexpected metadata in an otherwise usable session",async()=>{
 const disk=memoryStorage({[KEY]:JSON.stringify({...sessionOf("A"),ageAssurance:"declared"})});
 const seen=await new SessionStore(disk).load();
 expect([!!seen,disk.data.has(KEY)]).toEqual([false,true]);
});
it("422 a damaged cleanup marker beside a sound key",async()=>{
 const disk=memoryStorage({[KEY]:JSON.stringify(sessionOf("A")),"yaarian.cleanup":"{"});
 await new SessionStore(disk).load().catch(()=>null);
 expect(disk.data.has(KEY)).toEqual(true);
});
it("423 an interrupted renewal write leaves a damaged value on disk",async()=>{
 const disk=memoryStorage({[KEY]:JSON.stringify(sessionOf("A"))});
 const store=new SessionStore(disk);
 const session=await store.load();
 disk.setItem=async(k,v)=>{disk.data.set(k,v.slice(0,-1));throw new Error("partial")};
 await expect(store.updateExpiry(session.sessionToken,session.expiresAt)).rejects.toThrow();
 await new SessionStore(disk).load();
 expect(disk.data.has(KEY)).toBe(true);
});
const tick=async(ms:number)=>{await jest.advanceTimersByTimeAsync(ms);for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
afterEach(()=>jest.useRealTimers());
it("352 a suspension during a socket gap, renewal works but the one status read failed",async()=>{
 const t=await app();
 const first=Socket.all[0];
 first.onopen(); await turn();
 expect(t.screen.text()).toContain("calm_fox");
 jest.useFakeTimers({doNotFake:["setImmediate","nextTick","queueMicrotask"]});
 t.w.server.status=()=>Promise.reject(new Error("offline"));
 first.close();await tick(0);
 expect(t.count(STATUS)).toBe(1);
 t.w.server.status=()=>jsonResponse({status:"suspended",until:null,reason:"rules"});
 t.w.server.barred=true;
 t.w.answers.clear();
 const before=t.count(RENEW);
 for(let i=0;i<12;i++){await tick(30000);Socket.all.at(-1).close();await tick(0)}
 expect(t.count(RENEW)-before).toBe(1);
 const result=[t.count(STATUS),t.screen.text().includes("calm_fox"),!!t.w.auth.getView().barred];
 t.screen.render(null);
 expect(result).toEqual([2,false,true]);
});
