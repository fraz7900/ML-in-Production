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

import {appOwnerFor} from "../../projects/yaarian/apps/mobile/src/session/appOwner";
afterEach(()=>jest.useRealTimers());
it.each(["foreground", "timeout", "control"])("due retry taking over the check after sleep also asks status (%s)",async mode=>{
 jest.useFakeTimers({doNotFake:["setImmediate","nextTick","queueMicrotask"]});
 const disk=memoryStorage({[KEY]:JSON.stringify({...sessionOf("A"),expiresAt:new Date(Date.now()+60000).toISOString()})});
 const store=new SessionStore(disk);
 const pending=deferred<Response>();
 let renew=0, statuses=0;
 const fetchImpl=async(url:string)=>{
  if(url.endsWith("/renew"))return ++renew===1?pending.promise:jsonResponse({expiresAt:new Date(Date.now()+365*86400000).toISOString()});
  if(url.endsWith("/status")){statuses++;return jsonResponse({status:"suspended",until:null,reason:"rules"})}
  if(url.endsWith("/profile"))return jsonResponse({accountId:ME,handle:"me_here",interests:["music"],languages:["en"]});
  return jsonResponse({items:[]});
 };
 const owner=appOwnerFor(store,{origins:ORIGINS,fetchImpl});
 const screen=mount(React.createElement(AppRoot,{origins:ORIGINS,store,fetchImpl,environment:"test"}));
 const tick=async(ms:number)=>{await jest.advanceTimersByTimeAsync(ms);for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r))};
 await tick(0);
 for(const ms of [0,1000,2000]){await tick(ms);Socket.all.at(-1).close();await tick(0)}
 expect(Socket.all.length).toBe(3);
 expect(renew).toBe(1);
 if(mode==="timeout")owner.auth.onForeground();
 jest.setSystemTime(Date.now()+20000);
 if(mode==="foreground")owner.auth.onForeground();
 if(mode==="timeout")await tick(7000);
 else {pending.reject(new Error("offline"));await tick(0)}
 for(let i=0;i<12;i++){await tick(30000);Socket.all.at(-1).close();await tick(0)}
 const result=[renew,statuses,!!owner.auth.getView().barred];
 screen.render(null);
 expect(result).toEqual([2,1,true]);
});
