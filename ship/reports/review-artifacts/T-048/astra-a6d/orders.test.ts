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

const tick=async(ms:number)=>{await jest.advanceTimersByTimeAsync(ms);for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
afterEach(()=>jest.useRealTimers());
it("old socket cannot add a request or trigger a lookup after lift",async()=>{
 const t=await app();
 const old=Socket.all[0];
 old.onopen();await turn();
 let closing=false;
 old.close=()=>{closing=true};
 await bar(t);
 expect(closing).toBe(true);
 t.w.server.barred=false;
 t.w.server.status=()=>jsonResponse({status:"active"});
 t.screen.tap("Check again"); await turn();await turn();
 expect(Socket.all.length).toBe(2);
 t.screen.tap("Requests"); await turn();
 expect(t.screen.text()).toContain("No requests waiting.");
 const at=t.w.sent.length;
 old.onmessage({data:JSON.stringify({v:1,eventId:"evt_"+"x".repeat(22),type:"friend.request.received",request:makeRequest()})});
 await turn();await turn();
 const actual=[t.w.lines(at),t.screen.text().includes("Accept"),t.screen.errors.length];
 t.screen.render(null);
 expect(actual).toEqual([[],false,0]);
});
it("late suspension status after a live reconnect",async()=>{
 const t=await app();
 const pending=deferred<Response>();
 jest.useFakeTimers({doNotFake:["setImmediate","nextTick","queueMicrotask"]});
 t.w.server.status=()=>pending.promise;
 for(const ms of [0,1000,2000]){await tick(ms);Socket.all.at(-1).close();await tick(0)}
 expect(t.count(STATUS)).toBe(1);
 await tick(4000);
 Socket.all.at(-1).onopen();await tick(0);
 t.w.server.status=()=>jsonResponse({status:"active"});
 pending.resolve(jsonResponse({status:"suspended",until:null,reason:"rules"}));
 await tick(0);await tick(3600000);
 const result=[t.count(STATUS),!!t.w.auth.getView().barred,Socket.all.at(-1).closed,t.screen.text().includes("suspended")];
 t.screen.render(null);
 expect(result).toEqual([1,false,false,false]);
});
it("suspension after an active answer without reconnect",async()=>{
 const t=await app();
 jest.useFakeTimers({doNotFake:["setImmediate","nextTick","queueMicrotask"]});
 t.w.server.status=()=>jsonResponse({status:"active"});
 for(const ms of [0,1000,2000]){await tick(ms);Socket.all.at(-1).close();await tick(0)}
 expect(t.count(STATUS)).toBe(1);
 t.w.server.status=()=>jsonResponse({status:"suspended",until:null,reason:"rules"});
 t.w.server.barred=true;
 for(let i=0;i<130;i++){await tick(30000);Socket.all.at(-1).close();await tick(0)}
 const result=[t.count(STATUS),!!t.w.auth.getView().barred,t.screen.text().includes("calm_fox")];
 t.screen.render(null);
 expect(result).toEqual([2,true,false]);
});
