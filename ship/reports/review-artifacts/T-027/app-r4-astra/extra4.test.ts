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
it.each(["old first", "new first", "new fails"])("481: an earlier omission cannot prove the failure (%s)",async(order)=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const finish=a.held(REMOVE,failed);
    await a.remove();
    const before=a.sent(LIST);
    const old=a.held(LIST,()=>jsonResponse({items:[OWL]}));
    await a.press("Back");
    expect(a.sent(LIST)).toBe(before+1);
    const fresh=a.held(LIST,order==="new fails"?failed:()=>jsonResponse({items:[FOX,OWL]}));
    finish();
    await a.pass(200);
    expect(a.sent(LIST)).toBe(before+2);
    expect(a.text()).toContain(UNKNOWN);
    if(order==="new first") fresh(); else old();
    await a.pass(200);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.text()).not.toContain(REMOVED);
    if(order==="new first") old(); else fresh();
    await a.pass(200);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.buttons("calm_fox")).toHaveLength(order==="new fails"?0:1);
    a.good(LIST,{items:[OWL]});
    await a.reconnect();
    expect(a.text()).toContain(REMOVED);
    a.good(LIST,{items:[FOX,OWL]});
    await a.reconnect();
    expect(a.text()).not.toContain(REMOVED);
    a.good(LIST,{items:[OWL]});
    await a.reconnect();
    expect(a.text()).not.toContain(REMOVED);
  } finally {a.end();}
});
it("a successful fresh omission wins over late inclusion",async()=>{
  const a=await app();
  try {
    await a.press("calm_fox");
    const finish=a.held(REMOVE,failed);
    await a.remove();
    const old=a.held(LIST,()=>jsonResponse({items:[FOX,OWL]}));
    await a.press("Back");
    a.good(LIST,{items:[OWL]});
    finish();
    await a.pass(200);
    expect(a.text()).toContain(REMOVED);
    old();
    await a.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(a.buttons("calm_fox")).toHaveLength(0);
  } finally {a.end();}
});
it("two remounts and first success only on second remount",async()=>{
  const a=await app({},true);
  try {
    const finish=await after404(a);
    finish();
    await a.pass(200);
    await a.again();
    expect(removalsOf(a.scope!).get(FRIENDSHIP)?.overAt).toBe(0);
    a.good(LIST,{items:[FOX,OWL]});
    a.good(HISTORY,{items:[makeMessage("back","2026-12-26T00:00:00.000Z",FRIEND)]});
    await a.again();
    await a.press("calm_fox");
    expect(a.text()).toContain("hello back");
  } finally {a.end();}
});
it.each([false,true])("482: remembered later acceptance survives old success when profile was closed, listed %s",async(listed)=>{
  const a=await app({[REQUESTS]:{items:[OLD]}},true);
  try {
    const late=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    a.good(REQUESTS,{items:[OLD,{...NEW,status:"accepted"}]});
    if(listed) a.good(LIST,{items:[OWL,FOX_AGAIN]}); else a.no(LIST,503);
    await a.profile();
    expect(a.offered()).toBe(false);
    expect(isKnownFriend(a.scope!,FRIEND)).toBe(true);
    await a.press("Back");
    a.no(REQUESTS,503);
    a.no(LIST,503);
    late();
    await a.pass(200);
    await a.press("calm_fox");
    await a.pass(700);
    const offered=a.offered();
    await a.press("Block");
    const warns=a.text().includes(BLOCK_CHAT_TEXT);
    expect({offered,warns}).toEqual({offered:false,warns:true});
  } finally {a.end();}
});
it("482: send again on this phone, read acceptance, Back, late success, reopen during slow reads",async()=>{
  const a=await app({[REQUESTS]:{items:[OLD]}},true);
  try {
    const late=await backWhileRemoving(a,ok);
    a.good(LIST,{items:[OWL]});
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.profile();
    expect(a.offered()).toBe(true);
    a.good(ASK,NEW);
    await a.press(DISCOVERY_LABELS.sendRequest);
    expect(a.sent(ASK)).toBe(1);
    expect(a.text()).toContain("Friend request sent.");
    await a.pass(5000);
    const accepted={...NEW,status:"accepted"};
    a.good(REQUESTS,{items:[OLD,accepted]});
    const pending: Array<()=>void>=[];
    a.answers.set(LIST,()=>new Promise(resolve=>pending.push(()=>resolve(jsonResponse({items:[FOX_AGAIN,OWL]})))));
    await a.reconnect();
    expect(pending.length).toBeGreaterThan(0);
    expect(a.offered()).toBe(false);
    expect(isKnownFriend(a.scope!,FRIEND)).toBe(true);
    expect(wasAsked(a.scope!,FRIEND)).toBe(false);
    await a.press("Back");
    const reread=a.held(REQUESTS,()=>jsonResponse({items:[OLD,accepted]}));
    late();
    await a.pass(200);
    expect(removalsOf(a.scope!).get(FRIENDSHIP)?.done).toBe(true);
    await a.press("calm_fox");
    await a.pass(700);
    const offered=a.offered();
    await a.press("Block");
    const warns=a.text().includes(BLOCK_CHAT_TEXT);
    a.good(LIST,{items:[FOX_AGAIN,OWL]});
    reread();
    pending.forEach(finish=>finish());
    await a.pass(500);
    const later=a.text().includes(BLOCK_CHAT_TEXT);
    expect({offered,warns,later}).toEqual({offered:false,warns:true,later:true});
  } finally {a.end();}
});
it("491: another removal succeeds after the friendship reappears",async()=>{
  const a=await app();
  try {
    const finish=await backWhileRemoving(a);
    a.good(LIST,{items:[OWL]});
    finish();
    await a.pass(200);
    expect(a.text()).toContain(REMOVED);
    a.good(LIST,{items:[FOX,OWL]});
    await a.reconnect();
    expect(a.buttons("calm_fox")).toHaveLength(1);
    await a.press("calm_fox");
    a.good(LIST,{items:[OWL]});
    await a.remove();
    expect(a.sent(REMOVE)).toBe(2);
    expect(a.buttons("calm_fox")).toHaveLength(0);
    expect(a.text()).toContain(REMOVED);
  } finally {a.end();}
});
