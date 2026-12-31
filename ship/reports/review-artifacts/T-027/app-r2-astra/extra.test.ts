/** Reviewer O, T-027 app part, round 1: probes. Names say what should hold; a red one is a finding or a note. */
import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";
import { AccessibilityInfo, BackHandler, Platform } from "react-native";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { SignedInApp } from "../src/SignedInApp";
import { isKnownFriend, rememberAsked, wasAsked } from "../src/viewmodel/askedRequests";
import { CHAT_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { errorText } from "../src/viewmodel/errorText";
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
const REMOVE = `DELETE /v1/friendships/${FRIENDSHIP}`;
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const SEND = `POST /v1/friendships/${FRIENDSHIP}/messages`;
const SECOND = "fshp_GGGGGGGGGGGGGGGGGGGGGG";
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const OWL = { ...FOX, id: SECOND, friend: "acct_FFFFFFFFFFFFFFFFFFFFFF", friendHandle: "quiet_owl" };
const REMOVED = "calm_fox is not your friend any more.";
const UNKNOWN = "We don't know if calm_fox was removed. Please try again.";
const CONNECTED = "You're already connected, or a request is open. Look under Requests and Chats.";
const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
const gone204 = () => new Response(null, { status: 204 });

beforeAll(() => void jest.useFakeTimers());
beforeEach(() => {
  mockSockets.length = 0;
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
});
afterEach(() => void jest.restoreAllMocks());

const EVENT = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };

async function app(before: (s: { good: (line: string, body: unknown) => void; no: (line: string, status: number) => void }) => void = () => undefined) {
  const answers = new Map<string, () => Response | Promise<Response>>();
  const good = (line: string, body: unknown) => void answers.set(line, () => jsonResponse(body));
  const no = (line: string, status: number) => void answers.set(line, () => jsonResponse({ error: "internal" }, status));
  const calls: string[] = [];
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"], introPrompts: [] });
  good("GET /v1/discovery", { items: [CARD], nextCursor: null });
  good(`GET /v1/profiles/${FRIEND}`, CARD);
  good(LIST, { items: [FOX, OWL] });
  good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  good(`GET /v1/friendships/${SECOND}/messages`, { items: [] });
  good(REQUESTS, { items: [] });
  answers.set(REMOVE, gone204);
  before({ good, no });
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
  const shown = mount(React.createElement(SignedInApp, { api, session, wsOrigin: "wss://api.example.test", onSignOut: () => undefined }));
  await shown.pass(100);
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
  return { shown, own, good, no, held, answers, press, buttons, remove, type, event, reconnect, profile, offered, sent, text: () => shown.text() };
}

import { BLOCK_CHAT_TEXT } from "../src/viewmodel/block";
const old = makeRequest({ status:"accepted", createdAt:"2026-11-30T00:00:00.000Z", expiresAt:"2026-12-14T00:00:00.000Z" });
const pending = makeRequest({ id:"freq_FFFFFFFFFFFFFFFFFFFFFF", from:ME, to:FRIEND, createdAt:"2026-12-02T00:00:00.000Z", expiresAt:"2026-12-16T00:00:00.000Z" });
const newer = { ...pending, status:"accepted" };
const fresh = { ...FOX, id:"fshp_HHHHHHHHHHHHHHHHHHHHHH", since:"2026-12-03T00:00:00.000Z" };
const fail = () => jsonResponse({error:"internal"},503);
const notFound = () => jsonResponse({error:"not_found"},404);
const unknown = async (a:Awaited<ReturnType<typeof app>>) => {
  await a.press("calm_fox");
  const release = a.held(REMOVE,gone204);
  await a.remove();
  await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
  expect(a.text()).toContain(UNKNOWN);
  return release;
};
it("391 changed acceptance on reconnect with a failed friends read",async()=>{
  const a=await app(({good})=>{
    good(REQUESTS,{items:[pending,old]});
    good(LIST,{items:[OWL]});
  });
  try {
    await a.profile();
    expect(a.text()).toContain("You've sent");
    const before=a.sent(REQUESTS);
    a.good(REQUESTS,{items:[newer,old]});
    a.no(LIST,503);
    await a.reconnect();
    expect(a.sent(REQUESTS)).toBeGreaterThan(before);
    const offered=a.offered();
    await a.press("Block");
    expect([offered,a.text().includes(BLOCK_CHAT_TEXT)]).toEqual([false,true]);
  } finally {a.shown.unmount();}
});
it("remote removal before a profile visit, no socket hint",async()=>{
  const a=await app(({good})=>good(REQUESTS,{items:[old]}));
  try {
    a.good(LIST,{items:[OWL]});
    await a.profile();
    expect(a.offered()).toBe(true);
  } finally {a.shown.unmount();}
});
it("a 404 seen while removing survives Back and a failed list refresh",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const release=a.held(REMOVE,fail);
    await a.remove();
    a.answers.set(HISTORY,notFound);
    a.no(LIST,503);
    await a.reconnect();
    expect(a.sent(HISTORY)).toBe(2);
    await a.press("Back");
    if (a.buttons("calm_fox").length) {
      a.no(HISTORY,503);
      await a.press("calm_fox");
      expect(a.sent(HISTORY)).toBe(3);
      await a.event({type:"chat.message",message:makeMessage("late","2026-12-25T00:00:00.000Z",FRIEND)});
    }
    release();
    await a.shown.pass(100);
    expect(a.text()).not.toContain("hello late");
    expect(a.text()).toContain(REMOVED);
  } finally {a.shown.unmount();}
});
it("an over chat refused after 404 uses the generic notice and stays closed",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const release=a.held(REMOVE,()=>jsonResponse({error:"conflict"},409));
    await a.remove();
    a.answers.set(HISTORY,notFound);
    a.no(LIST,503);
    await a.reconnect();
    release();
    await a.shown.pass(100);
    expect(a.text()).toContain(CHAT_GONE_TEXT);
    expect(a.text()).not.toContain("calm_fox");
  } finally {a.shown.unmount();}
});
it("two concurrent removals settle separately",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const fox=a.held(REMOVE,gone204);
    await a.remove();
    await a.press("Back");
    await a.press("quiet_owl");
    const owl=a.held("DELETE /v1/friendships/"+SECOND,fail);
    await a.remove();
    fox();
    await a.shown.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    owl();
    await a.shown.pass(200);
    expect(a.text()).toContain(UNKNOWN.replace("calm_fox","quiet_owl"));
    await a.press("Back");
    expect(a.text()).not.toContain("calm_fox");
    expect(a.text()).toContain("quiet_owl");
  } finally {a.shown.unmount();}
});
it("an earlier late success beats a later retry failure",async()=>{
  const a=await app();
  try {
    const first=await unknown(a);
    const second=a.held(REMOVE,fail);
    await a.remove();
    first();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    second();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).not.toContain(UNKNOWN);
  } finally {a.shown.unmount();}
});
it("a replacement can be removed and pending survives the timestamp cutoff",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    a.good(LIST,{items:[fresh,OWL]});
    await a.remove();
    expect(a.text()).not.toContain(REMOVED);
    const next="DELETE /v1/friendships/"+fresh.id;
    a.answers.set(next,gone204);
    a.good("GET /v1/friendships/"+fresh.id+"/messages",{items:[]});
    await a.press("calm_fox");
    await a.remove();
    expect(a.sent(next)).toBe(1);
    expect(a.text()).toContain(REMOVED);
    a.good(REQUESTS,{items:[old,newer,{...pending,id:"freq_GGGGGGGGGGGGGGGGGGGGGG"}]});
    await a.profile();
    expect(a.text()).toContain("You've sent");
    expect(a.offered()).toBe(false);
  } finally {a.shown.unmount();}
});
it("a newer accepted request counts despite a removal and failed list",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    a.no(LIST,503);
    await a.remove();
    a.good(REQUESTS,{items:[newer,old]});
    await a.profile();
    expect(a.offered()).toBe(false);
  } finally {a.shown.unmount();}
});
it.each(["incoming","outgoing","accepted"])("393 late removal clears a newer %s request",async direction=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const release=a.held(REMOVE,gone204);
    await a.remove();
    a.good(LIST,{items:[OWL]});
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    const row=direction==="incoming"? {...pending,from:FRIEND,to:ME}:direction==="accepted"?newer:pending;
    if(direction==="accepted") a.no(LIST,503);
    a.good(REQUESTS,{items:[row,old]});
    await a.profile();
    const expected=direction==="incoming"?"They've already asked":direction==="accepted"?CONNECTED:"You've sent";
    expect(a.text()).toContain(expected);
    a.no(REQUESTS,503);
    release();
    await a.shown.pass(200);
    if(direction==="accepted"){
      const offered=a.offered();
      await a.press("Block");
      expect([offered,a.text().includes(BLOCK_CHAT_TEXT)]).toEqual([false,true]);
    } else {
      expect(a.offered()).toBe(false);
      expect(a.text()).toContain(expected);
    }
  } finally {a.shown.unmount();}
});

