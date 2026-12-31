/** T-027: removing a friend from the chat. */
import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";
import { AccessibilityInfo, BackHandler, Platform } from "react-native";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { ChatScreen } from "../src/screens/ChatScreen";
import { SignedInApp } from "../src/SignedInApp";
import { Underneath } from "../src/ui/Underneath";
import { EventBus } from "../src/events/bus";
import { isKnownFriend, rememberAsked, rememberFriend, wasAsked } from "../src/viewmodel/askedRequests";
import { BLOCK_CONFIRM_TEXT } from "../src/ui/ReportPanel";
import { BLOCK_CHAT_TEXT, BLOCK_REPORT_FIRST_TEXT } from "../src/viewmodel/block";
import { errorText } from "../src/viewmodel/errorText";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import { CHAT_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { SessionScope } from "../src/sync/sessionScope";
import { removalsOf } from "../src/viewmodel/unfriend";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeMessage, makeRequest } from "../test-support/fixtures";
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

async function app(withScope = false) {
  const s = server();
  const session = sessionOf("A");
  const own = s.api.forSession(session.sessionToken);
  const scoped = jest.spyOn(s.api, "forSession").mockReturnValue(own);
  const scope = withScope ? new SessionScope({ api: own, bus: new EventBus() }) : undefined;
  const shown = mount(React.createElement(SignedInApp, {
    api: s.api, session, wsOrigin: "wss://api.example.test", onSignOut: () => undefined, ...(scope === undefined ? {} : { scope }),
  }));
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
  return { ...s, shown, buttons, press, tab, remove, type, catchUp, open, text, own, scope };
}

it.each([false,true])("remount in same scope with suspension %s", async suspended => {
  const a=await app(true);
  const scope=a.scope!;
  await a.open();
  const release=a.held(REMOVE,()=>new Response(null,{status:204}));
  await a.remove();
  a.shown.unmount();
  if(suspended) scope.suspend(true);
  expect(removalsOf(scope).get(FRIENDSHIP)?.running).toBe(true);
  if(suspended) scope.suspend(false);
  const mountAgain=()=>mount(React.createElement(SignedInApp,{api:a.api,session:sessionOf("A"),wsOrigin:"wss://api.example.test",scope,onSignOut:()=>undefined}));
  const b=mountAgain();
  await b.pass(200);
  tap(b,"calm_fox");
  await b.pass(100);
  expect(b.find("link",({props})=>props.label==="Remove friend").props.disabled).toBe(true);
  release();
  await b.pass(200);
  expect(b.text()).toContain(REMOVED);
  expect(a.sent(REMOVE)).toHaveLength(1);
  b.unmount();
  const c=mountAgain();
  await c.pass(100);
  expect(c.text()).not.toContain("calm_fox");
  scope.close();
  expect(removalsOf(scope).size).toBe(0);
  c.unmount();
});
