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

it.each(["Accept","frame"])("held 401 plus deletion retry must not re-enable the old list loader (%s)",async mode=>{
 const t=await app();
 const old=Socket.all[0];
 old.onopen();await turn();
 let closing=false;
 const close=old.close.bind(old);
 old.close=()=>{closing=true;if(mode==="Accept")close()};
 const req=makeRequest();
 t.w.answers.set("GET /v1/friend-requests",()=>jsonResponse({items:[req]}));
 const path="POST /v1/friend-requests/"+req.id+"/actions";
 const result=t.w.hold(path);
 t.screen.tap("Requests");await turn();
 t.screen.tap("Accept");await turn();
 expect(t.count(path)).toBe(1);
 t.screen.tap("Settings");await turn();
 const read=t.w.hold("GET /v1/friend-requests");
 t.screen.tap("Requests");await turn();
 expect(t.count("GET /v1/friend-requests")).toBe(2);
 const first=deferred<Response>(), again=deferred<Response>();
 let deletes=0;
 t.w.answers.set("DELETE /v1/account",()=>++deletes===1?first.promise:again.promise);
 t.screen.tap("Settings");await turn();
 t.screen.tap("Delete my account");await turn();await pass(510);
 t.screen.tap("Delete for good");await turn();
 expect(deletes).toBe(1);
 read.resolve(jsonResponse({error:"unauthorized"},401));
 await turn();
 expect(t.w.scopes.current()).toBeNull();
 first.reject(new Error("lost delete reply"));await turn();
 expect(deletes).toBe(2);
 expect(t.screen.errors).toEqual([]);
 const during=Socket.all.length;
 again.resolve(jsonResponse({eraseBy:"2027-01-24T00:00:00.000Z"}));await turn();await turn();
 expect(t.w.auth.getView().state.kind).toBe("signedOut");
 expect(t.w.storage.data.has(KEY)).toBe(false);
 expect(closing).toBe(true);
 const at=t.w.sent.length;
 if(mode==="Accept")result.resolve(jsonResponse({...req,status:"accepted"}));
 else old.onmessage({data:JSON.stringify({v:1,eventId:"evt_"+"x".repeat(22),type:"block.applied",accountId:FRIEND})});
 await turn();
 const actual=[during,t.w.lines(at),t.screen.errors.length];
 t.screen.render(null);
 expect(actual).toEqual([1,[],0]);
});
