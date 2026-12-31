/** T-027: removing a friend from the chat. */
import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";
import { BackHandler } from "react-native";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { ChatScreen } from "../src/screens/ChatScreen";
import { SignedInApp } from "../src/SignedInApp";
import { Underneath } from "../src/ui/Underneath";
import { EventBus } from "../src/events/bus";
import { isKnownFriend, rememberAsked, rememberFriend, wasAsked } from "../src/viewmodel/askedRequests";
import { BLOCK_CONFIRM_TEXT } from "../src/ui/ReportPanel";
import { BLOCK_CHAT_TEXT, BLOCK_REPORT_FIRST_TEXT } from "../src/viewmodel/block";
import { errorText } from "../src/viewmodel/errorText";
import { CHAT_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeMessage } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const mockSockets: { onEvent: (event: object) => void; onStatus: (status: string) => void }[] = [];
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: (typeof mockSockets)[number]) => (mockSockets.push(options), () => undefined),
}));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const ORIGIN = "https://api.example.test";
const LIST = "GET /v1/friendships";
const REMOVE = `DELETE /v1/friendships/${FRIENDSHIP}`;
const SECOND = "fshp_GGGGGGGGGGGGGGGGGGGGGG";
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const OWL = { ...FOX, id: SECOND, friend: "acct_FFFFFFFFFFFFFFFFFFFFFF", friendHandle: "quiet_owl" };
const REMOVED = "calm_fox is not your friend any more.";
const UNKNOWN = "We don't know if calm_fox was removed. Please try again.";
const QUESTION = [
  "You won't be friends any more.",
  BLOCK_CHAT_TEXT,
  "We don't send calm_fox a message about it.",
  "You can become friends again later, with a new, empty chat.",
  BLOCK_REPORT_FIRST_TEXT,
];

let backs: (() => boolean)[] = [];
// One fake clock for the whole file: React's scheduler keeps the first one that it saw.
beforeAll(() => void jest.useFakeTimers());
beforeEach(() => {
  mockSockets.length = 0;
  backs = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, heard: () => boolean) => {
    backs.push(heard);
    return { remove: () => void (backs = backs.filter((one) => one !== heard)) };
  }) as never);
});
afterEach(() => void jest.restoreAllMocks());

function server() {
  const answers = new Map<string, () => Response | Promise<Response>>();
  const good = (line: string, body: unknown) => void answers.set(line, () => jsonResponse(body));
  const no = (line: string, status: number) => void answers.set(line, () => jsonResponse({ error: status === 404 ? "not_found" : "internal" }, status));
  const calls: { line: string; url: string; init: RequestInit }[] = [];
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"], introPrompts: [] });
  good(LIST, { items: [FOX, OWL] });
  good(`GET /v1/friendships/${FRIENDSHIP}/messages`, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
  good(`GET /v1/friendships/${SECOND}/messages`, { items: [] });
  good("GET /v1/friend-requests", { items: [] });
  answers.set(REMOVE, () => new Response(null, { status: 204 }));
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGIN.length).split("?")[0]}`;
    calls.push({ line, url, init });
    return (await answers.get(line)?.()) ?? jsonResponse({ error: "internal" }, 500);
  }) as unknown as typeof fetch;
  /** The next answer to `line` waits until it is let go. */
  const held = (line: string, answer: () => Response) => {
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const before = answers.get(line)!;
    answers.set(line, () => {
      answers.set(line, before);
      return gate.then(answer);
    });
    return release;
  };
  const api = new ApiClient({ baseUrl: ORIGIN, getToken: () => null, onUnauthorized: () => undefined, fetchImpl });
  const sent = (line: string) => calls.filter((call) => call.line === line);
  return { api, good, no, held, sent };
}

type Shown = ReturnType<typeof mount>;
const EVENT = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };
/** What a finger or a screen reader can press under these words. */
const reachable = (shown: Shown, label: string) =>
  shown.drawn().filter((one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
const tap = (shown: Shown, label: string) => {
  const found = reachable(shown, label)[0] ?? shown.find(label, (one) => typeof one.props.onClick === "function" && one.words.includes(label));
  found.props.onClick!(EVENT);
};

async function app() {
  const s = server();
  const session = sessionOf("A");
  const own = s.api.forSession(session.sessionToken);
  const scoped = jest.spyOn(s.api, "forSession").mockReturnValue(own);
  const shown = mount(React.createElement(SignedInApp, { api: s.api, session, wsOrigin: "wss://api.example.test", onSignOut: () => undefined }));
  await shown.pass(100);
  scoped.mockRestore();
  const buttons = (label: string) => reachable(shown, label);
  const press = async (label: string) => {
    tap(shown, label);
    await shown.pass(20);
  };
  const tab = async (label: string) => press(label);
  /** "Remove friend" under the chat, then the same words on the question, after a person's pause. */
  const remove = async () => {
    await press("Remove friend");
    await shown.pass(1000);
    await press("Remove friend");
  };
  const type = async (text: string) => {
    (shown.find("message field", ({ props }) => props.label === "Message" && typeof props.onChangeText === "function").props.onChangeText!)(text);
    await shown.pass(20);
  };
  const catchUp = async () => {
    mockSockets.at(-1)!.onEvent({ type: "block.applied", accountId: OWL.friend });
    await shown.pass(100);
  };
  const open = async (name = "calm_fox") => press(name);
  const text = () => shown.text();
  return { ...s, shown, buttons, press, tab, remove, type, catchUp, open, text, own };
}

const historyPath = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const incoming = () => mockSockets.at(-1)!.onEvent({
  type: "chat.message", message: makeMessage("late", "2026-12-25T00:00:00.000Z", FRIEND)
});
const ok = () => new Response(null, {status:204});
import { AppState, AccessibilityInfo, Platform, PixelRatio } from "react-native";
it("368: a chat event cannot erase a definitive history 404 while removal is pending",async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE,()=>jsonResponse({error:"internal"},503));
    await a.remove();
    a.no(historyPath,404);
    a.no(LIST,503);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.sent(historyPath)).toHaveLength(2);
    incoming();
    await a.shown.pass(200);
    release();
    await a.shown.pass(200);
    expect(a.text()).not.toContain("hello late");
    expect(a.text()).toContain(REMOVED);
  } finally {a.shown.unmount();}
});
it("a success in the background survives foreground refresh", async () => {
  const listeners: Function[]=[];
  jest.spyOn(AppState,"addEventListener").mockImplementation(((_,fn)=>{listeners.push(fn);return {remove:()=>{}};}) as never);
  const a=await app();
  try {
    await a.open();
    const release=a.held(REMOVE,ok);
    await a.remove();
    listeners.forEach(fn=>fn("background"));
    a.good(LIST,{items:[OWL]});
    release();
    await a.shown.pass(100);
    const count=a.sent(LIST).length;
    listeners.forEach(fn=>fn("active"));
    await a.shown.pass(100);
    expect(a.sent(LIST).length).toBeGreaterThan(count);
    expect(a.text()).toContain(REMOVED);
    expect(a.text().replace(REMOVED,"")).not.toContain(FOX.friendHandle);
  } finally {a.shown.unmount();}
});
it("iOS speaks the question once with large fonts",async()=>{
  jest.replaceProperty(Platform,"OS","ios");
  jest.spyOn(PixelRatio,"getFontScale").mockReturnValue(2);
  const said=jest.spyOn(AccessibilityInfo,"announceForAccessibilityWithOptions").mockImplementation(()=>undefined);
said.mockClear();
  const a=await app();
  try {
    await a.open();
    await a.press("Remove friend");
    incoming();
    await a.shown.pass(200);
    expect(said.mock.calls.filter(([words])=>words.includes(BLOCK_CHAT_TEXT))).toHaveLength(1);
    expect(a.buttons("Keep")).toHaveLength(1);
    expect(a.buttons("Remove friend")).toHaveLength(1);
    expect(a.buttons("Block")).toHaveLength(0);
  } finally {a.shown.unmount();}
});
it("369: a call starting before confirm is processed cancels the question",async()=>{
  const s=server();
  let up=false;
  const heard:Function[]=[];
  const calls={snapshot:()=>up?{phase:"active",overlay:true}:{phase:"idle",overlay:false},subscribe:(fn:Function)=>{heard.push(fn);return ()=>{};}};
  const chat=React.createElement(ChatScreen,{api:s.api.forSession(sessionOf("A").sessionToken),me:ME,friendship:FOX as never,bus:new EventBus(),onBack:jest.fn(),onBlocked:jest.fn()});
  const shown=mount(React.createElement(Underneath,{calls:calls as never,children:chat}));
  try {
    await shown.pass(100);
    tap(shown,"Remove friend");
    await shown.pass(1000);
    const go=reachable(shown,"Remove friend")[0]!;
    up=true;
    heard.forEach(fn=>fn());
    go.props.onClick!(EVENT);
    await shown.pass(100);
    expect(s.sent(REMOVE).length).toBe(0);
  } finally {shown.unmount();}
});

it("361: reopening a chat cannot send a second simultaneous removal", async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE, ok);
    await a.remove();
    expect(a.sent(REMOVE)).toHaveLength(1);
    await a.press("Back");
    await a.open();
    if (a.buttons("Remove friend").length) await a.remove();
    expect(a.sent(REMOVE)).toHaveLength(1);
    release();
  } finally { a.shown.unmount(); }
});

it("362: a history failure cannot suppress an unclear removal answer", async () => {
  const a = await app();
  try {
    a.no(historyPath, 503);
    await a.open();
    expect(a.sent(historyPath)).toHaveLength(1);
    a.no(REMOVE, 503);
    await a.remove();
    expect(a.sent(REMOVE)).toHaveLength(1);
    expect(a.text()).toContain(UNKNOWN);
  } finally { a.shown.unmount(); }
});

it("363: an old success must not contradict the new friendship", async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    const fresh = {...FOX, id:"fshp_HHHHHHHHHHHHHHHHHHHHHH"};
    a.good(LIST, {items:[fresh, OWL]});
    await a.catchUp();
    expect(a.text()).toContain(FOX.friendHandle);
    release();
    await a.shown.pass(100);
    expect(a.text().replace(REMOVED, "")).toContain(FOX.friendHandle);
    expect(a.text()).not.toContain(REMOVED);
  } finally { a.shown.unmount(); }
});

it("364: a repeated late success does not announce a second time", async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE, ok);
    await a.remove();
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(UNKNOWN);
    a.good(LIST, {items:[OWL]});
    await a.remove();
    expect(a.text()).toContain(REMOVED);
    await a.tab("Settings");
    await a.tab("Friends");
    expect(a.text()).not.toContain(REMOVED);
    release();
    await a.shown.pass(100);
    expect(a.text()).not.toContain(REMOVED);
  } finally { a.shown.unmount(); }
});

it("a message while waiting, a failed list and reconnect cannot bring it back", async () => {
  const a = await app();
  try {
    await a.open();
    const release = a.held(REMOVE, ok);
    await a.remove();
    incoming();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello late");
    a.no(LIST,503);
    release();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    a.good(LIST,{items:[FOX,OWL]});
    mockSockets.at(-1)!.onStatus("open");
    incoming();
    await a.shown.pass(1000);
    expect(a.text().replace(REMOVED,"")).not.toContain(FOX.friendHandle);
    expect(a.text()).toContain(OWL.friendHandle);
  } finally { a.shown.unmount(); }
});

it.each([403,503])("chat works after %i", async status => {
  const a = await app();
  try {
    await a.open();
    a.no(REMOVE,status);
    await a.remove();
    incoming();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello late");
    const send = historyPath.replace("GET","POST");
    a.good(send,makeMessage("test","2026-12-26T00:00:00.000Z"));
    await a.type("hello test");
    await a.press("Send");
    expect(a.sent(send)).toHaveLength(1);
    expect(a.text()).toContain("hello test");
    await a.press("Report message");
    expect(a.text()).toContain("About this message:");
    await a.shown.pass(1000);
    await a.press("Back");
    await a.press("Block");
    expect(a.text()).toContain(BLOCK_CONFIRM_TEXT);
    await a.press("Go back");
    await a.shown.pass(1000);
    await a.press("Back");
    expect(a.text()).toContain(OWL.friendHandle);
  } finally { a.shown.unmount(); }
});

it("touch down early, lift late",async () => {
  const a = await app();
  try {
    await a.open();
    await a.press("Remove friend");
    const go = a.shown.find("confirm",({props})=>props.label==="Remove friend" && props.kind==="danger").props;
    (go.onTouchStart as Function)();
    await a.shown.pass(1000);
    (go.onTouchEnd as Function)();
    tap(a.shown,"Remove friend");
    await a.shown.pass(50);
    expect(a.sent(REMOVE)).toHaveLength(0);
  } finally { a.shown.unmount(); }
});
