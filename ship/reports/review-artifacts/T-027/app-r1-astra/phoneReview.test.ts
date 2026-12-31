import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Dimensions, PixelRatio, Platform, ScrollView, StyleSheet, Text, useColorScheme } from "react-native";
import { AppRoot } from "../App";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { EventBus } from "../src/events/bus";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { PracticeReport } from "../src/ui/PracticeReport";
import { LateReportThanks, REPORT_THANKS_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { colours } from "../src/ui/theme";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { wasAsked } from "../src/viewmodel/askedRequests";
import { DELETE_SENTENCES } from "../src/viewmodel/deletionTexts";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage, makeRequest } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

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

// Astra q/empty: erase the practice draft, then type identical words in a second form.
test.each(["chat", "profile"] as const)("579: Close on the empty card preserves the later %s draft and fallback", async (context) => {
  const api = { block: jest.fn(), report: jest.fn() } as never;
  const outbox = new SafetyOutbox(api, new EventBus());
  const card = mount(React.createElement(PracticeReport, {
    reporting: { api, outbox, blockPeer: async () => "ok" as const, open: null, set: jest.fn() },
    reported: { requestId: "r1", accountId: FRIEND, name: "quiet_owl" },
    covered: () => false,
  }));
  let other: Mounted | undefined;
  try {
    await press(card, "Report");
    field(card).onChangeText!("same");
    await card.pass();
    expect(field(card).value).toBe("same");
    field(card).onChangeText!("");
    await card.pass();
    expect(field(card).value).toBe("");
    await press(card, "Report");
    expect(card.drawn().some(({ props }) => typeof props.onChangeText === "function")).toBe(false);
    other = mount(React.createElement(SafetyPanel, {
      api, outbox, openOnly: true, onBlocked: jest.fn(),
      target: { accountId: FRIEND, context, ...(context === "chat" ? { messageId: "m1" } : {}) },
    }));
    field(other).onChangeText!("same");
    await other.pass();
    expect(field(other).value).toBe("same");
    await press(card, "Close");
    await other.pass();
    expect([field(other).value, outbox.draft(FRIEND)]).toEqual(["same", "same"]);
  } finally {
    other?.unmount();
    card.unmount();
  }
});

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

const FRIENDS = "GET /v1/friendships";
const DELETE = `DELETE /v1/friendships/${FRIENDSHIP}`;
const one = { id: FRIENDSHIP, friend: FRIEND, friendHandle: CARD.handle, since: "2026-12-01T10:00:00.000Z" };
const old = request(ME, FRIEND, "accepted");
const empty = () => new Response(null,{status:204});
import { UPDATE_TITLE } from "../src/viewmodel/updateTexts";
test.each(["suspended","client_too_old"])("403 %s while removing",async code=>{
  const {q,reply}=await removing();
  try {
    if (code==="suspended") q.data("GET /v1/account/status",{status:"suspended",until:null,reason:"spam"});
    reply.resolve(jsonResponse({error:code},403));
    await q.app.pass(1000);
    if (code==="suspended") expect(q.owner.auth.getView().barred).not.toBeNull();
    else expect(q.app.text()).toContain(UPDATE_TITLE);
    expect(q.app.text()).not.toContain("Remove friend");
  } finally {q.app.unmount();}
});
test.each([403,503])("submit report and block after %i",async status=>{
  const {q,reply}=await removing();
  try {
    reply.resolve(jsonResponse({error:"internal"},status));
    await q.app.pass(500);
    q.answers.set("POST /v1/reports",empty);
    q.answers.set("POST /v1/blocks",empty);
    await press(q.app,"Report");
    await press(q.app,"Harassment");
    await press(q.app,"Send report");
    expect(q.sent).toContain("POST /v1/reports");
    await press(q.app,"Block");
    await press(q.app,"Block");
    expect(q.sent).toContain("POST /v1/blocks");
  } finally {q.app.unmount();}
});
test("an update over the open question dismisses it",async()=>{
  const q=await phoneApp();
  try {
    q.data(FRIENDS,{items:[one]});
    await q.online();
    await press(q.app,CARD.handle);
    await press(q.app,"Remove friend");
    expect(q.app.text()).toContain("Remove quiet_owl?");
    q.answers.set(FRIENDS,()=>jsonResponse({error:"client_too_old"},403));
    await q.online();
    await q.app.pass(1000);
    expect(q.app.text()).toContain(UPDATE_TITLE);
    await press(q.app,"Not now");
    expect(q.app.text()).not.toContain("Remove quiet_owl?");
    expect(q.sent).not.toContain(DELETE);
  } finally {q.app.unmount();}
});
async function removing() {
  const q = await phoneApp();
  q.data(FRIENDS,{items:[one]});
  q.data(LIST,{items:[old]});
  const reply = deferred<Response>();
  q.answers.set(DELETE,()=>reply.promise);
  await q.online();
  await press(q.app,CARD.handle);
  await press(q.app,"Remove friend");
  await press(q.app,"Remove friend");
  expect(q.sent).toContain(DELETE);
  return {q,reply};
}
test("365: after an accepted request a slow friends read cannot offer another hello or omit the block warning", async () => {
  const q = await phoneApp();
  try {
    q.data(FRIENDS,{items:[one]});
    q.data(LIST,{items:[old]});
    await q.online();
    await q.browse();
    const list = deferred<Response>();
    q.answers.set(FRIENDS,()=>list.promise);
    const start = q.sent.length;
    await q.visit();
    const reads = q.sent.slice(start);
    expect(reads).toContain(LIST);
    if (reads.includes(FRIENDS)) expect(reads.indexOf(FRIENDS)).toBeGreaterThan(reads.indexOf(LIST));
    await q.app.pass(31000);
    const offered = !!action(q.app,OFFER);
    await press(q.app,"Block");
    const warned = q.app.text().includes(CHAT_WARNING);
    list.resolve(jsonResponse({items:[one]}));
    await q.app.pass();
    expect([offered,warned]).toEqual([false,true]);
  } finally {q.app.unmount();}
});
test("366: old profile list cannot override the removal that finished since",async () => {
  const {q,reply} = await removing();
  try {
    await press(q.app,"Back");
    await q.browse();
    const stale = deferred<Response>();
    let reads = 0;
    q.answers.set(FRIENDS,()=>{reads++;return stale.promise;});
    await q.visit();
    expect(reads).toBe(1);
    q.data(FRIENDS,{items:[]});
    reply.resolve(empty());
    await q.app.pass(500);
    expect(q.sent.at(-1)).toBe(FRIENDS);
    stale.resolve(jsonResponse({items:[one]}));
    await q.app.pass(500);
    expect(!!action(q.app,OFFER)).toBe(true);
  } finally {q.app.unmount();}
});
test("367: friends still in Friends after the request aged out should not be offered a hello",async () => {
  const q = await phoneApp();
  try {
    q.data(FRIENDS,{items:[one]});
    q.data(LIST,{items:[]});
    await q.online();
    expect(q.app.text()).toContain(CARD.handle);
    await q.browse();
    await q.visit();
    expect(!!action(q.app,OFFER)).toBe(false);
  } finally {q.app.unmount();}
});
test("unmount before friends read resolves, visit stranger", async () => {
  const q = await phoneApp();
  try {
    const other = {...CARD,handle:"calm_fox",accountId:"acct_FFFFFFFFFFFFFFFFFFFFFF"};
    q.data("GET /v1/discovery",{items:[CARD,other],nextCursor:null});
    q.data(`GET /v1/profiles/${other.accountId}`,other);
    q.data(LIST,{items:[old]});
    await q.browse();
    const stale = deferred<Response>();
    q.answers.set(FRIENDS,()=>stale.promise);
    await q.visit();
    await press(q.app,"Back");
    const tile = q.app.find("second tile",({type,words,props})=>typeof type==="string" && words.includes(other.handle) && !!props.onClick);
    tile.props.onClick!(event);
    await q.app.pass(650);
    stale.resolve(jsonResponse({items:[one]}));
    await q.app.pass(650);
    expect(q.app.text()).toContain(other.handle);
    expect(!!action(q.app,OFFER)).toBe(true);
  } finally {q.app.unmount();}
});
test.each(["incoming","outgoing","accepted"])("409 when now %s",async direction=>{
  const q = await phoneApp();
  try {
    q.data(LIST,{items:[old]});
    await q.browse();
    await q.visit();
    const pending = direction==="incoming" ? request(FRIEND,ME) : request(ME,FRIEND);
    if (direction==="accepted") q.data(FRIENDS,{items:[{...one,id:"fshp_HHHHHHHHHHHHHHHHHHHHHH"}]});
    else q.data(LIST,{items:[{...pending,id:"freq_FFFFFFFFFFFFFFFFFFFFFF"},old]});
    q.answers.set(SEND,()=>jsonResponse({error:"conflict"},409));
    await press(q.app,OFFER);
    expect(q.sent).toContain(SEND);
    expect(!!action(q.app,OFFER)).toBe(false);
    expect(q.app.text()).toContain(direction==="incoming"?"They've already asked":direction==="outgoing"?"You've sent":"already connected");
  } finally {q.app.unmount();}
});
test("sign out before reply", async ()=>{
  const {q,reply}=await removing();
  try {
    const {auth, scopes}=q.owner;
    const before=scopes.current();
    await auth.signOut();
    await q.app.pass();
    await auth.register({handle:"nice_owl",declaredAdult:true,acceptedTerms:true});
    await q.app.pass();
    expect(scopes.current()).not.toBe(before);
    const count=q.sent.length;
    reply.resolve(empty());
    await q.app.pass(500);
    expect(q.sent.length).toBe(count);
    expect(q.app.text()).not.toContain("not your friend");
  } finally {q.app.unmount();}
});
test("401 while removing",async()=>{
  const {q,reply}=await removing();
  try {
    const prior=q.owner.scopes.current();
    reply.resolve(jsonResponse({error:"unauthorized"},401));
    await q.app.pass(1000);
    expect(q.owner.scopes.current()).not.toBe(prior);
    expect(q.app.text()).not.toContain("Remove friend");
  } finally {q.app.unmount();}
});
