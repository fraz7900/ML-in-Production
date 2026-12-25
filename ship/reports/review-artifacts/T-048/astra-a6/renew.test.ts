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


import {SessionStore} from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import {appOwnerFor} from "../../projects/yaarian/apps/mobile/src/session/appOwner";
import {memoryStorage} from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
const DAY=86400000;
const tick=async(ms:number)=>{await jest.advanceTimersByTimeAsync(ms);for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))};
afterEach(()=>jest.useRealTimers());
const good=()=>jsonResponse({expiresAt:new Date(Date.now()+365*DAY).toISOString()});
it("441 a delayed pre-revocation renewal answers the three later failures forever",async()=>{
 const disk=memoryStorage({[KEY]:JSON.stringify({...sessionOf("A"),expiresAt:new Date(Date.now()+365*DAY).toISOString()})});
 const store=new SessionStore(disk);
 const gate=deferred<Response>();
 let requests=0;
 const fetchImpl=async(url:string)=>url.endsWith("/renew") ? (++requests===1 ? gate.promise : jsonResponse({error:"unauthorized"},401)) :
 url.endsWith("/profile")?jsonResponse({accountId:ME,handle:"me_here",interests:["music"],languages:["en"]}):jsonResponse({items:[]});
 const owner=appOwnerFor(store,{origins:ORIGINS,fetchImpl});
 const screen=mount(React.createElement(AppRoot,{origins:ORIGINS,store,fetchImpl,environment:"test"}));
 await turn();
 expect(requests).toBe(1);
 // Server already committed the startup renewal. The reply is in transit. Server now revokes the key.
 const original=good();
 jest.useFakeTimers({doNotFake:["setImmediate","nextTick","queueMicrotask"]});
 for(const delay of [0,1000,2000]){await tick(delay);Socket.all.at(-1).close();}
 expect(Socket.all).toHaveLength(3);
 gate.resolve(original); await tick(0);
 for(let i=0;i<130;i++){await tick(30000);Socket.all.at(-1).close();await tick(0)}
 const result=[requests,owner.auth.getView().state.kind,disk.data.has(KEY)];
 screen.render(null);
 expect(result).toEqual([2,"signedOut",false]);
});
it("442 one day outage all clients on same deterministic schedule",async()=>{
 const t=await app();
 const initial=Date.now();
 const times:number[]=[];
 t.w.server.renew=()=>{times.push(Date.now()-initial);return jsonResponse({error:"internal"},503)};
 jest.useFakeTimers({now:initial,doNotFake:["setImmediate","nextTick","queueMicrotask"]});
 // Clients start with fresh year. Fail instantly as each socket appears.
 for(let i=0;i<2884;i++){
  Socket.all.at(-1).close();
  await jest.advanceTimersByTimeAsync([1000,2000,4000,8000,16000][i]??30000);
 }
 const socketCount=Socket.all.length-1;
 const at=Date.now()-initial;
 t.w.server.renew=()=>{times.push(Date.now()-initial);return good()};
 for(let i=0;i<3;i++){Socket.all.at(-1).close();await tick(30000)}
 Socket.all.at(-1).onopen();await tick(0);
 console.log({socketCount,at,renewals:times.filter(n=>n<at).length,first:times.slice(0,4),last:times.slice(-4)});
 expect(t.w.storage.data.has(KEY)).toBe(true);
 t.screen.render(null);
},30000);
it("424 ambiguous error envelope on a signed in request",async()=>{
 const t=await app();
 t.w.answers.set("GET /v1/friendships",()=>new Response('{"error":"internal","error":"unauthorized"}',{status:401}));
 await t.w.scope().api.listFriends().catch(()=>null);await turn();await t.w.auth.settled();
 t.screen.render(null);
 expect(t.w.storage.data.has(KEY)).toBe(true);
});
it("425 two roots same store, stale sign-out after another root rejects and registers",async()=>{
 const t=await app();const w=t.w;
 const second=mount(React.createElement(AppRoot,{origins:ORIGINS,store:w.store,fetchImpl:w.fetchImpl,environment:"test"}));
 await turn(); await ask(t);
 const old=t.screen.button(words.SIGN_OUT_FOR_GOOD);
 const callback=old.props.onClick??old.props.onPress;
 await w.auth.sessionRejected(w.auth.token()); await turn();
 w.answers.set("POST /v1/accounts",()=>jsonResponse({...sessionOf("B"),ageAssurance:"declared"},201));
 await w.auth.register({handle:"chai_lover",declaredAdult:true,acceptedTerms:true});
 await turn();await pass(520);
 callback({nativeEvent:{},stopPropagation(){},preventDefault(){},persist(){}});await turn();
 expect(w.auth.token()).toBe(sessionOf("B").sessionToken);
 expect(w.storage.data.has(KEY)).toBe(true);
 second.render(null);t.screen.render(null);
});
