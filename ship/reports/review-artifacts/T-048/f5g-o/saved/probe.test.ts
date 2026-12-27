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


import {CoveredContext} from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
test.each(["timeout","paired"])("real report receipts %s",async mode=>{
 const count=spy(),q=await phoneApp(),posts=[deferred<Response>(),deferred<Response>()];let i=0
 try{
 q.answers.set(reports,()=>posts[i++].promise);await openChat(q)
 for(let n=0;n<(mode==="paired"?2:1);n++){
 await press(q.app,"Report message",n);field(q.app).onChangeText!("text"+n);await q.app.pass();await press(q.app,"Harassment");await press(q.app,"Send report")
 expect(i).toBe(n+1)
 if(mode==="paired")await press(q.app,"Back")
 if(!n)await q.app.pass(31000)
 }
 posts[0].resolve(ok());await q.app.pass();const first=count();console.log(mode,first,q.app.text())
 if(mode==="paired")posts[1].resolve(ok());else await press(q.app,"Back")
 await q.app.pass();console.log(mode,count(),q.app.text())
 expect([first,count()]).toEqual([1,mode==="paired"?2:1])
 }finally{q.app.unmount()}
})
test("no words lost when a sent draft was erased and retyped in another profile form",async()=>{
 const box=new SafetyOutbox({} as never,new EventBus())
 const k="profile\0",r={kind:"report",report:{targetAccountId:FRIEND,context:"profile",category:"harassment",text:"same"}}
 box.setDraftFor(FRIEND,k,"same");box.draftShownAt(FRIEND,"card r1",k);box.started(r)
 box.setDraftFor(FRIEND,k,"");box.draftShownAt(FRIEND,"card r1",k);box.setDraftFor(FRIEND,k,"same")
 box.sent(r,true);expect([box.draftFor(FRIEND,k),box.draft(FRIEND)]).toEqual(["same","same"])
})
test("identical replacement while card collapsed survives Close",()=>{
 const box=new SafetyOutbox({} as never,new EventBus())
 box.setDraftFor(FRIEND,"profile\0","same");box.draftShownAt(FRIEND,"card r1","profile\0")
 box.setDraftFor(FRIEND,"chat\0m2","same");box.giveUpDraft(FRIEND,"card r1")
 expect(box.draft(FRIEND)).toBe("same")
})
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
const spy=()=>{jest.replaceProperty(Platform,"OS","ios");const sp=jest.spyOn(AccessibilityInfo,"announceForAccessibilityWithOptions").mockImplementation(()=>undefined);sp.mockClear();return ()=>sp.mock.calls.filter(([t])=>t===REPORT_THANKS_TEXT).length}
const ok=()=>new Response(null,{status:204})
const reports="POST /v1/reports"
test.each(["pending","failed"])("known friend revisit, list %s",async mode=>{
 const q=await phoneApp();try{
 q.data(LIST,{items:[request(FRIEND,ME,"accepted")]});await q.browse();await q.visit();await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING)
 await press(q.app,"Go back");await press(q.app,"Back")
 q.answers.set(LIST,()=>mode==="pending"?deferred<Response>().promise:jsonResponse({error:"internal"},500))
 await q.visit();expect(action(q.app,OFFER)).toBeUndefined();await press(q.app,"Block")
 expect(q.app.text()).toContain(CHAT_WARNING)
 }finally{q.app.unmount()}
})
test.each(["same","other","edit","return","inflight"])("advice and receipts %s",async mode=>{
 const count=spy();const q=await phoneApp();const post=deferred<Response>()
 try{
 q.answers.set(reports,()=>post.promise);await openChat(q)
 await press(q.app,"Report message");field(q.app).onChangeText!("xxx");await q.app.pass();await press(q.app,"Harassment");await press(q.app,"Send report")
 expect(q.sent).toContain(reports)
 if(mode==="inflight"||mode==="other"){
 if(mode==="other"){await press(q.app,"Back");await press(q.app,"Report message",1)}
 await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING)
 expect(q.app.text().includes(REPORT_FIRST)).toBe(mode==="other");return}
 if(mode==="same"){await press(q.app,"Back");await press(q.app,"Report message")}
 post.resolve(ok());await q.app.pass()
 if(mode==="same"){
 const first=count();const said=q.app.text().includes(REPORT_THANKS_TEXT)
 await press(q.app,"Back");console.log("reopened",first,said,count(),q.app.text())
 expect(count()).toBe(1);return}
 expect(q.app.text()).toContain(REPORT_THANKS_TEXT)
 if(mode==="edit"){field(q.app).onChangeText!("extra");await q.app.pass()}
 if(mode==="return"){await press(q.app,"Back");await press(q.app,"Report message")}
 await press(q.app,"Block");expect(q.app.text()).toContain(CHAT_WARNING);expect(q.app.text()).not.toContain(REPORT_FIRST)
 }finally{q.app.unmount()}
})
test("two distinct receipts in a row",async()=>{
 const count=spy();const q=await phoneApp()
 try{
 const box=safetyOutboxFor(q.owner.scopes.current()!)!
 for(const messageId of ["m1","m2"]){
 box.sent({kind:"report",report:{context:"chat",category:"harassment",targetAccountId:FRIEND,messageId}},true);await q.app.pass();expect(q.app.text()).toContain(REPORT_THANKS_TEXT)}
 expect(count()).toBe(2)
 }finally{q.app.unmount()}
})
test("cover remains silent",async()=>{
 const count=spy();const a=mount(React.createElement(CoveredContext.Provider,{value:()=>true},React.createElement(LateReportThanks,{text:REPORT_THANKS_TEXT})))
 try{await a.pass();expect(count()).toBe(0)}finally{a.unmount()}
})
test.each(["success","refusal"])("same words retyped on different message before %s",async mode=>{
 const q=await phoneApp();const post=deferred<Response>();try{
 q.answers.set(reports,()=>post.promise);await openChat(q);await press(q.app,"Report message")
 field(q.app).onChangeText!("abc");await q.app.pass();await press(q.app,"Harassment");await press(q.app,"Send report");await press(q.app,"Back")
 await press(q.app,"Report message",1);const inherited=field(q.app).value;field(q.app).onChangeText!("");await q.app.pass();field(q.app).onChangeText!("abc");await q.app.pass();await press(q.app,"Back")
 post.resolve(mode==="success"?ok():jsonResponse({error:"invalid_request"},400));await q.app.pass()
 if(mode==="refusal")await press(q.app,"Close")
 const box=safetyOutboxFor(q.owner.scopes.current()!)!;const fallback=box.draft(FRIEND);await press(q.app,"Report message",1)
 console.log("draft",mode,inherited,field(q.app).value,fallback)
 expect([field(q.app).value,fallback]).toEqual(["abc","abc"])
 }finally{q.app.unmount()}
})
test("older list from another profile versus confirmed list then send failure",async()=>{
 const first=deferred<any>(),post=deferred<any>();let i=0
 const api={getProfile:async()=>CARD,listFriendRequests:()=>++i===1?first.promise:Promise.resolve({items:i===2?[]:[request()]}),sendFriendRequest:()=>post.promise}
 const render=(resyncs:number)=>React.createElement(ProfileScreen,{api,profile:CARD,own:CARD,onBack:jest.fn(),resyncs})
 let refresh
 function Second(){const [n,set]=React.useState(0);refresh=()=>set(1);return render(n)}
 const a=mount(render(0));await a.pass();const b=mount(React.createElement(Second))
 try{await b.pass();await press(b,OFFER);refresh();await b.pass();expect(i).toBe(3)
 post.reject(new Error("lost"));await b.pass();first.resolve({items:[]});await a.pass();await b.pass()
 console.log("after stale",a.text(),b.text());expect([!!action(a,OFFER),!!action(b,OFFER)]).toEqual([false,false])}finally{a.unmount();b.unmount()}
})

