/** Reviewer O, T-027 app part, round 2: probes. Names say what should hold; a red one is a finding or a note. */
import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";
import { BackHandler } from "react-native";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { BLOCK_CHAT_TEXT } from "../src/viewmodel/block";
import { CHAT_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import { FRIEND, FRIENDSHIP, ME, jsonResponse, makeMessage, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const mockSockets: { onEvent: (event: object) => void; onStatus: (status: string) => void }[] = [];
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: (typeof mockSockets)[number]) => (mockSockets.push(options), () => undefined),
}));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const ORIGIN = "https://api.example.test";
const LIST = "GET /v1/friendships";
const REQUESTS = "GET /v1/friend-requests";
const ASK = "POST /v1/friend-requests";
const REMOVE = `DELETE /v1/friendships/${FRIENDSHIP}`;
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const SECOND = "fshp_GGGGGGGGGGGGGGGGGGGGGG";
const THIRD = "fshp_HHHHHHHHHHHHHHHHHHHHHH";
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const OWL = { ...FOX, id: SECOND, friend: "acct_FFFFFFFFFFFFFFFFFFFFFF", friendHandle: "quiet_owl" };
/** The same person, a friend again. */
const FOX_AGAIN = { ...FOX, id: THIRD, since: "2026-12-20T10:00:00.000Z" };
const REMOVED = "calm_fox is not your friend any more.";
const OWL_REMOVED = "quiet_owl is not your friend any more.";
const UNKNOWN = "We don't know if calm_fox was removed. Please try again.";
const CONNECTED = "You're already connected, or a request is open. Look under Requests and Chats.";
const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
/** The request that made the first friendship: older than its `since`, as the server writes them. */
const OLD = makeRequest({ status: "accepted", createdAt: "2026-11-30T10:00:00.000Z" });
/** The one I send after the removal. */
const NEW = makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF", from: ME, to: FRIEND, createdAt: "2026-12-19T10:00:00.000Z" });
const ok = () => new Response(null, { status: 204 });
const failed = () => jsonResponse({ error: "internal" }, 503);

beforeAll(() => void jest.useFakeTimers());
beforeEach(() => {
  mockSockets.length = 0;
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
});
afterEach(() => void jest.restoreAllMocks());

const EVENT = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };

async function app(answersFirst: Record<string, unknown> = {}, withScope = false) {
  const answers = new Map<string, () => Response | Promise<Response>>();
  const good = (line: string, body: unknown) => void answers.set(line, () => jsonResponse(body));
  const no = (line: string, status: number) => void answers.set(line, () => jsonResponse({ error: status === 404 ? "not_found" : "internal" }, status));
  const calls: string[] = [];
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"], introPrompts: [] });
  good("GET /v1/discovery", { items: [CARD], nextCursor: null });
  good(`GET /v1/profiles/${FRIEND}`, CARD);
  good(LIST, { items: [FOX, OWL] });
  good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  good(`GET /v1/friendships/${SECOND}/messages`, { items: [] });
  good(`GET /v1/friendships/${THIRD}/messages`, { items: [] });
  good(REQUESTS, { items: [] });
  for (const id of [FRIENDSHIP, SECOND, THIRD]) answers.set(`DELETE /v1/friendships/${id}`, ok);
  for (const [line, body] of Object.entries(answersFirst)) good(line, body);
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGIN.length).split("?")[0]}`;
    calls.push(line);
    return (await answers.get(line)?.()) ?? jsonResponse({ error: "internal" }, 500);
  }) as unknown as typeof fetch;
  const held = (line: string, answer: () => Response) => {
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const usual = answers.get(line)!;
    answers.set(line, () => {
      answers.set(line, usual);
      return gate.then(answer);
    });
    return release;
  };
  const api = new ApiClient({ baseUrl: ORIGIN, getToken: () => null, onUnauthorized: () => undefined, fetchImpl });
  const session = sessionOf("A");
  const own = api.forSession(session.sessionToken);
  jest.spyOn(api, "forSession").mockReturnValue(own);
  const scope = withScope ? new SessionScope({ api: own, bus: new EventBus() }) : undefined;
  const start = () => mount(React.createElement(SignedInApp, { api, session, wsOrigin: "wss://api.example.test", onSignOut: () => undefined, ...(scope === undefined ? {} : { scope }) }));
  let shown = start();
  await shown.pass(100);
  const again = async () => {
    shown.unmount();
    shown = start();
    await shown.pass(100);
  };
  const buttons = (label: string) =>
    shown.drawn().filter((one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
  const press = async (label: string) => {
    const found = buttons(label)[0] ?? shown.find(label, (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words.includes(label));
    found.props.onClick!(EVENT);
    await shown.pass(20);
  };
  const remove = async () => {
    await press("Remove friend");
    await shown.pass(1000);
    await press("Remove friend");
  };
  const type = async (text: string) => {
    (shown.find("message field", ({ props }) => props.label === "Message" && typeof props.onChangeText === "function").props.onChangeText!)(text);
    await shown.pass(20);
  };
  const event = async (one: object) => {
    mockSockets.at(-1)!.onEvent(one);
    await shown.pass(100);
  };
  const reconnect = async () => {
    mockSockets.at(-1)!.onStatus("open");
    await shown.pass(3000);
  };
  const profile = async () => {
    await press("Find friends");
    await press("Music");
    await press("Browse");
    await shown.pass(700);
    await press("calm_fox");
    await shown.pass(700);
  };
  const offered = () => buttons(DISCOVERY_LABELS.sendRequest).length > 0;
  const sent = (line: string) => calls.filter((one) => one === line).length;
  const linkOff = () => shown.find("link", ({ props }) => props.label === "Remove friend" && props["kind"] === "link").props["disabled"];
  return {
    pass: (ms: number) => shown.pass(ms), end: () => shown.unmount(), text: () => shown.text(),
    again, scope, own, good, no, held, answers, press, buttons, remove, type, event, reconnect, profile, offered, sent, linkOff,
  };
}

import { removalsOf } from "../src/viewmodel/unfriend";
import { wasAsked, isKnownFriend } from "../src/viewmodel/askedRequests";
const backWhileRemoving = async (a: Awaited<ReturnType<typeof app>>, reply = failed) => {
  await a.press("calm_fox");
  const finish = a.held(REMOVE, reply);
  await a.remove();
  expect(a.sent(REMOVE)).toBe(1);
  await a.press("Back");
  return finish;
};
const after404 = async (a: Awaited<ReturnType<typeof app>>, reply = failed) => {
  await a.press("calm_fox");
  const finish = a.held(REMOVE, reply);
  await a.remove();
  a.no(HISTORY,404);
  a.no(LIST,503);
  await a.reconnect();
  expect(a.sent(HISTORY)).toBe(2);
  await a.press("Back");
  return finish;
};
it("replacement while failure is visible must cancel the old notice", async () => {
  const a=await app();
  try {
    const finish=await backWhileRemoving(a);
    a.no(LIST,503);
    finish();
    await a.pass(100);
    expect(a.text()).toContain(UNKNOWN);
    a.good(LIST,{items:[FOX_AGAIN,OWL]});
    await a.reconnect();
    expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).not.toContain(REMOVED);
    expect(a.text()).not.toContain(UNKNOWN);
  } finally {a.end();}
});
it("full list and a later complete list", async () => {
  const a=await app();
  try {
    const finish=await backWhileRemoving(a);
    const items=Array.from({length:200},(_,i)=>({...OWL,id:"fshp_"+String(i).padStart(22,"H"),friend:"acct_"+String(i).padStart(22,"F")}));
    a.good(LIST,{items});
    finish();
    await a.pass(200);
    expect(a.buttons("quiet_owl")).toHaveLength(200);
    expect(a.text()).toContain(UNKNOWN);
    a.good(LIST,{items:[OWL]});
    await a.reconnect();
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).not.toContain(UNKNOWN);
  } finally {a.end();}
});
it("same scope remount honors the first new complete list after temporary suspension",async()=>{
  const a=await app({},true);
  try {
    const finish=await after404(a,()=>jsonResponse({error:"rate_limited"},429));
    finish();
    await a.pass(200);
    a.scope!.suspend(true);
    a.scope!.suspend(false);
    a.good(LIST,{items:[FOX,OWL]});
    a.good(HISTORY,{items:[makeMessage("current","2026-12-26T00:00:00.000Z",FRIEND)]});
    const reads=a.sent(LIST);
    await a.again();
    expect(a.sent(LIST)).toBeGreaterThan(reads);
    expect(a.buttons("calm_fox")).toHaveLength(1);
    await a.press("calm_fox");
    await a.pass(200);
    expect(a.text()).toContain("hello current");
  } finally {a.end();}
});
it("a list begun before 404, history load, send and delayed event cannot undo the 404",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const finish=a.held(REMOVE,failed);
    await a.remove();
    a.no(HISTORY,404);
    const old=a.held(LIST,()=>jsonResponse({items:[FOX,OWL]}));
    await a.reconnect();
    expect(removalsOf(a.own).get(FRIENDSHIP)?.overAt).toBeDefined();
    a.no(LIST,503);
    await a.press("Back");
    const history=a.held(HISTORY,()=>jsonResponse({items:[makeMessage("stale","2026-12-25T00:00:00.000Z",FRIEND)]}));
    await a.press("calm_fox");
    old();
    history();
    await a.pass(200);
    await a.event({type:"chat.message",message:makeMessage("late","2026-12-26T00:00:00.000Z",FRIEND)});
    await a.type("draft");
    await a.press("Send");
    expect(a.sent(HISTORY.replace("GET","POST"))).toBe(0);
    expect(a.text()).not.toContain("hello late");
    expect(a.text()).not.toContain("hello stale");
    finish();
    await a.pass(200);
    expect(a.text()).toContain(REMOVED);
  } finally {a.end();}
});
it.each([false,true])("a cached list before accepting a question does not prove removal, later refresh succeeds %s",async(refresh)=>{
  const a=await app({[LIST]:{items:[OWL]}});
  try {
    const request=makeRequest({introPromptId:"ask_song"});
    a.good(REQUESTS,{items:[request]});
    const created={...FOX,since:"2026-12-24T00:00:00.000Z",opener:{askedBy:FRIEND,introPromptId:"ask_song"}};
    a.good("POST /v1/friend-requests/"+request.id+"/actions",{...request,status:"accepted",friendship:created});
    a.no(LIST,503);
    await a.press("Requests");
    await a.press("Accept");
    await a.pass(200);
    expect(a.text()).toContain("hello abc");
    const finish=a.held(REMOVE,failed);
    await a.remove();
    await a.press("Back");
    await a.press("Friends");
    expect(a.sent(REMOVE)).toBe(1);
    const freshList=refresh?a.held(LIST,()=>jsonResponse({items:[OWL,created]})):undefined;
    finish();
    await a.pass(200);
    freshList?.();
    await a.pass(200);
    if(refresh) expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.text()).not.toContain(REMOVED);
  } finally {a.end();}
});
it("revisit after profile unmount before success forgets the original friendship",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}});
  try {
    const finish=await backWhileRemoving(a,ok);
    await a.profile();
    expect(a.offered()).toBe(false);
    expect(isKnownFriend(a.own,FRIEND)).toBe(true);
    await a.press("Back");
    a.good(LIST,{items:[OWL]});
    a.no(REQUESTS,503);
    finish();
    await a.pass(200);
    await a.press("calm_fox");
    await a.pass(700);
    expect(a.offered()).toBe(true);
  } finally {a.end();}
});
it("a send from the profile during removal stays after success with no requests reread",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}});
  try {
    const finish=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    await a.profile();
    expect(a.offered()).toBe(true);
    a.good(ASK,NEW);
    await a.press(DISCOVERY_LABELS.sendRequest);
    expect(a.text()).toContain("Friend request sent.");
    a.no(REQUESTS,503);
    finish();
    await a.pass(200);
    expect(wasAsked(a.own,FRIEND)).toBe(true);
    expect(a.offered()).toBe(false);
    expect(a.text()).toMatch(/You've sent|Friend request sent/);
  } finally {a.end();}
});
it("a conflict during removal keeps the neutral notice when rereads fail",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}});
  try {
    const finish=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    await a.reconnect();
    await a.profile();
    expect(a.offered()).toBe(true);
    a.no(REQUESTS,503);
    a.answers.set(ASK,()=>jsonResponse({error:"conflict"},409));
    await a.press(DISCOVERY_LABELS.sendRequest);
    expect(a.text()).toContain(CONNECTED);
    finish();
    await a.pass(200);
    expect(a.offered()).toBe(false);
    expect(a.text()).toContain(CONNECTED);
  } finally {a.end();}
});
it("newest accepted id changes behind an old first row once per change",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD,NEW]},[LIST]:{items:[OWL]}});
  try {
    const before=a.sent(LIST);
    await a.profile();
    expect(a.sent(LIST)-before).toBe(1);
    a.good(REQUESTS,{items:[OLD,{...NEW,status:"accepted"}]});
    a.no(LIST,503);
    await a.reconnect();
    const after=a.sent(LIST);
    expect(after-before).toBe(3);
    expect(a.offered()).toBe(false);
    await a.reconnect();
    await a.pass(120000);
    expect(a.sent(LIST)-after).toBe(1);
  } finally {a.end();}
});
it("a restored friend can receive a send and the removal can be tried again",async()=>{
  const a=await app();
  try {
    const finish=await after404(a,()=>jsonResponse({error:"rate_limited"},429));
    finish();
    await a.pass(200);
    a.good(LIST,{items:[FOX,OWL]});
    a.good(HISTORY,{items:[]});
    await a.reconnect();
    await a.press("calm_fox");
    const post=HISTORY.replace("GET","POST");
    a.good(post,makeMessage("sent","2026-12-27T00:00:00.000Z",ME));
    await a.type("hello sent");
    await a.press("Send");
    expect(a.sent(post)).toBe(1);
    expect(a.text()).toContain("hello sent");
    a.good(LIST,{items:[OWL]});
    await a.remove();
    expect(a.sent(REMOVE)).toBe(2);
    expect(a.text()).toContain(REMOVED);
  } finally {a.end();}
});
it("old history closed, no list answer, timeout and a late success",async()=>{
  const a=await app();
  try {
    const finish=await after404(a,ok);
    a.held(LIST,failed);
    a.no(HISTORY,503);
    await a.press("calm_fox");
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.press("Settings");
    await a.press("Friends");
    finish();
    await a.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    expect(a.buttons("calm_fox")).toHaveLength(0);
  } finally {a.end();}
});
it("successful requests read before a late older list and a 204, followed by failed reads",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}});
  try {
    const finish=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    const stale=a.held(REQUESTS,()=>jsonResponse({items:[OLD]}));
    await a.profile();
    a.good(REQUESTS,{items:[NEW,OLD]});
    await a.reconnect();
    expect(a.text()).toContain("You've sent");
    stale();
    await a.pass(200);
    a.no(REQUESTS,503);
    finish();
    await a.pass(200);
    expect(a.text()).toContain("You've sent");
    expect(a.offered()).toBe(false);
  } finally {a.end();}
});
it("another sign-in does not inherit a replay or read started in the old scope",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}},true);
  const finish=await backWhileRemoving(a,ok);
  const stale=a.held(REQUESTS,()=>jsonResponse({items:[NEW]}));
  await a.profile();
  a.end();
  a.scope!.close();
  const b=await app({[LIST]:{items:[OWL]}},true);
  try {
    await b.profile();
    const reads=b.sent(LIST);
    stale();
    finish();
    await b.pass(300);
    expect(b.sent(LIST)).toBe(reads);
    expect(b.offered()).toBe(true);
    expect(wasAsked(b.scope!,FRIEND)).toBe(false);
    expect(removalsOf(b.scope!).size).toBe(0);
  } finally {b.end();}
});
