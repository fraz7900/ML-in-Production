import { mount, type Mounted } from "../../projects/yaarian/apps/mobile/test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Dimensions, PixelRatio, Platform, ScrollView, StyleSheet, Text, useColorScheme } from "react-native";
import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { ProfileScreen } from "../../projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { appOwnerFor } from "../../projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import { PracticeReport } from "../../projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { LateReportThanks, REPORT_THANKS_TEXT, SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { colours } from "../../projects/yaarian/apps/mobile/src/ui/theme";
import { SafetyOutbox } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { wasAsked } from "../../projects/yaarian/apps/mobile/src/viewmodel/askedRequests";
import { DELETE_SENTENCES } from "../../projects/yaarian/apps/mobile/src/viewmodel/deletionTexts";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage, makeRequest } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { memoryStorage, sessionOf } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const CARD = { accountId: FRIEND, handle: "quiet_owl", ...CATALOG };
const LIST = "GET /v1/friend-requests";
const SEND = "POST /v1/friend-requests";
const OFFER = "Send friend request";
const CHAT_WARNING = "Your chat disappears for both of you and is erased within 3 days.";
const REPORT_FIRST = "If you want to report a message, do that first.";
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const request = (from = ME, to = FRIEND, status: "pending" | "accepted" = "pending") =>
  makeRequest({ from, to, status, expiresAt: "2099-01-01T00:00:00.000Z" });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

class Socket {
  static current: Socket;
  onopen: (() => void) | null = null;
  protocol = "yaarian.v1";
  constructor() { Socket.current = this; }
  close() {}
}

const phone = globalThis as { WebSocket: unknown };
const originalSocket = phone.WebSocket;
beforeEach(() => {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, "OS", "android");
  phone.WebSocket = Socket;
});
afterEach(() => {
  phone.WebSocket = originalSocket;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function action(app: Mounted, label: string, index = 0) {
  return app.drawn().filter(({ type, props, words }) =>
    typeof type === "string" && typeof props.onClick === "function" && (props.accessibilityLabel === label || words === label),
  )[index];
}

async function press(app: Mounted, label: string, index = 0) {
  await app.pass(650);
  const button = action(app, label, index);
  if (button === undefined) throw new Error(`No ${label} in ${app.text()}`);
  button.props.onClick!(event);
  await app.pass(650);
}

function field(app: Mounted) {
  return app.find("report field", ({ type, props }) => typeof type === "string" && typeof props.onChangeText === "function").props;
}

async function phoneApp() {
  const sent: string[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>();
  const data = (key: string, body: unknown) => answers.set(key, () => jsonResponse(body));
  data("GET /v1/catalog", CATALOG);
  data("GET /v1/me/profile", { ...CARD, accountId: ME, handle: "me_here" });
  data("GET /v1/discovery", { items: [CARD], nextCursor: null });
  data(`GET /v1/profiles/${FRIEND}`, CARD);
  data("GET /v1/friendships", { items: [] });
  data(LIST, { items: [] });
  data("GET /v1/account/status", { status: "active" });
  answers.set("DELETE /v1/session", () => new Response(null, { status: 204 }));
  answers.set("POST /v1/accounts", () => jsonResponse({ ...sessionOf("B", ME), ageAssurance: "declared" }, 201));
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    sent.push(key);
    return answers.get(key)?.() ?? jsonResponse({ items: [] });
  }) as typeof fetch;
  const store = new SessionStore(memoryStorage({
    "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A", ME)),
  }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const app = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  const browse = async () => {
    await press(app, "Find friends");
    await press(app, "Music");
    await press(app, "Browse");
  };
  const visit = async () => {
    const tile = app.find("quiet_owl tile", ({ type, props, words }) =>
      typeof type === "string" && typeof props.onClick === "function" && words.includes("quiet_owl"));
    tile.props.onClick!(event);
    await app.pass(650);
  };
  await app.pass();
  return { app, owner, sent, answers, data, browse, visit, online: async () => { Socket.current.onopen?.(); await app.pass(); } };
}

async function openChat(q: Awaited<ReturnType<typeof phoneApp>>) {
  q.data("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: CARD.handle, since: "2026-12-01T10:00:00.000Z" }] });
  q.data(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: ["m1", "m2", "m3"].map((id) => makeMessage(id, "2026-12-24T00:00:00.000Z", FRIEND)) });
  await q.online();
  const tile = q.app.find("friend tile", ({ type, props, words }) => typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle));
  tile.props.onClick!(event);
  await q.app.pass(650);
}


const reports="POST /v1/reports",ok=()=>new Response(null,{status:204})

import { Notice } from "../../projects/yaarian/apps/mobile/src/ui/kit";
test("notice default and split",async()=>{
 for(const split of [false,true]){
 const mountText=(text)=>mount(React.createElement(Notice,{text,live:true,separateLines:split}))
 const lines=(a)=>a.drawn(true).filter(e=>e.type===Text&&e.props.accessibilityLiveRegion==="polite").map(e=>e.words)
 const blank=mountText(null);expect(lines(blank)).toEqual(split?["","",""]:[""]);blank.unmount()
 const named=mountText("a\nb\nc");expect(lines(named)).toEqual(split?["a","b","c"]:["a\nb\nc"]);named.unmount()
 }
})
test("Android same message timeout and return",async()=>{
 const q=await phoneApp(),post=deferred<Response>();try{
 q.answers.set(reports,()=>post.promise);await openChat(q);await press(q.app,"Report message")
 await press(q.app,"Spam or scam");await press(q.app,"Send report");expect(q.sent).toContain(reports)
 await q.app.pass(31000);post.resolve(ok());await q.app.pass()
 const live=()=>q.app.drawn().filter(x=>x.type===Text&&x.props.accessibilityLiveRegion==="polite"&&x.words===REPORT_THANKS_TEXT).length
 const before=live();await press(q.app,"Back");expect([before,live()]).toEqual([1,0])
 }finally{q.app.unmount()}
})
test("acceptance via actual conflict read",async()=>{
 const q=await phoneApp();try{
 await q.browse();await q.visit()
 q.answers.set(SEND,()=>jsonResponse({error:"conflict"},409));q.data(LIST,{items:[request(FRIEND,ME,"accepted")]})
 await press(q.app,OFFER);expect(q.sent).toContain(SEND);expect(action(q.app,OFFER)).toBeUndefined()
 await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING)
 }finally{q.app.unmount()}
})
test("profile known incoming becomes accepted",async()=>{
 const q=await phoneApp();try{
 q.data(LIST,{items:[request(FRIEND,ME)]});await q.browse();await q.visit();expect(q.app.text()).toContain("They've already asked")
 q.data(LIST,{items:[request(FRIEND,ME,"accepted")]});await q.online();expect(action(q.app,OFFER)).toBeUndefined()
 await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING);expect(q.app.text()).not.toContain("Answer under Requests")
 }finally{q.app.unmount()}
})
test("post suspended and replaced, old late failure cannot release replacement",async()=>{
 const q=await phoneApp(),first=deferred<Response>(),next=deferred<Response>();try{
 q.answers.set(SEND,()=>first.promise);await q.browse();await q.visit();await press(q.app,OFFER)
 const {auth,scopes}=q.owner;const scope=scopes.current()
 q.data("GET /v1/account/status",{status:"suspended",until:null,reason:"spam"});auth.suspended(auth.token()!,auth.currentAsked());await q.app.pass()
 q.data("GET /v1/account/status",{status:"active"});await auth.checkAccount();await q.app.pass()
 q.answers.set(SEND,()=>next.promise);await q.browse();await q.visit();await press(q.app,OFFER);expect(q.sent.filter(k=>k===SEND)).toHaveLength(2)
 first.reject(new Error("late"));await q.app.pass();expect(wasAsked(scope,FRIEND)).toBe(true)
 next.reject(new Error("failed"));await q.app.pass();expect(wasAsked(scope,FRIEND)).toBe(false);expect(action(q.app,OFFER)).toBeDefined()
 }finally{q.app.unmount()}
})

