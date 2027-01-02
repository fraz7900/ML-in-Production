/** T-027: removing a friend from the chat. */
import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";
import { AccessibilityInfo, BackHandler, Platform } from "react-native";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { ChatScreen } from "../src/screens/ChatScreen";
import { SignedInApp } from "../src/SignedInApp";
import { Underneath } from "../src/ui/Underneath";
import { EventBus } from "../src/events/bus";
import { finishSendingAsked, isKnownFriend, nextAskedReadSeq, rememberAsked, rememberFriend, startSendingAsked, wasAsked } from "../src/viewmodel/askedRequests";
import { MAX_LIST_ITEMS } from "../src/api/endpoints";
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

async function app(withScope = false, prepare?: (s: ReturnType<typeof server>) => void) {
  const s = server();
  prepare?.(s);
  const session = sessionOf("A");
  const own = s.api.forSession(session.sessionToken);
  const scoped = jest.spyOn(s.api, "forSession").mockReturnValue(own);
  const scope = withScope ? new SessionScope({ api: own, bus: new EventBus() }) : undefined;
  const start = () => mount(React.createElement(SignedInApp, {
    api: s.api, session, wsOrigin: "wss://api.example.test", onSignOut: () => undefined, ...(scope === undefined ? {} : { scope }),
  }));
  let shown = start();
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
  /** The signed-in screens are built again in the same sign-in (only with a scope). */
  const again = async () => {
    shown.unmount();
    shown = start();
    await shown.pass(100);
  };
  return { ...s, again, get shown() { return shown; }, buttons, press, tab, remove, type, catchUp, open, text, own, scope };
}

const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const failed = () => jsonResponse({ error: "internal" }, 503);
const ok = () => new Response(null, { status: 204 });
describe("Astra", () => {
  // Round 2 of the review.
  const late = () => mockSockets.at(-1)!.onEvent({ type: "chat.message", message: makeMessage("late", "2026-12-25T00:00:00.000Z", FRIEND) });
  /** The chat learns that it is over while the removal runs, and is left. */
  const overThenBack = async (a: Awaited<ReturnType<typeof app>>, answer: () => Response) => {
    await a.open();
    const release = a.held(REMOVE, answer);
    await a.remove();
    a.no(HISTORY, 404);
    a.no(LIST, 503);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    await a.press("Back");
    return release;
  };

  // Insert inside the sign-in describe, at the D-649 marker.
  it("review A 537: late success while the restored chat is open after leaving Friends", async()=>{
    const a = await app();
    await a.open();
    const lateSuccess = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.tab("Settings");
    await a.tab("Friends");
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    await a.open();
    expect(a.text()).toContain("hello abc");
    lateSuccess();
    await a.shown.pass(200);
    expect(a.text()).toContain("Friends");
    expect(a.text()).toContain(REMOVED);
    a.shown.unmount();
  });
  it("review A 538: a good read when the chat comes back removes the history error",async()=>{
    const a = await app();
    await overThenBack(a, ok);
    a.no(HISTORY, 503);
    await a.open();
    expect(a.text()).toContain(errorText("internal"));
    a.good(LIST, { items: [FOX, OWL] });
    a.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
    await a.catchUp();
    expect(a.text()).toContain("hello abc");
    expect(a.text()).not.toContain(errorText("internal"));
    a.shown.unmount();
  });
  it("review A 531: the late list brings back an actionable row beside its removal notice", async () => {
    const a = await app();
    a.no(REMOVE, 503);
    await a.open();
    await a.remove();
    a.no(LIST, 503);
    const before = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(a.buttons("calm_fox").length).toBe(0);
    before();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(a.buttons("calm_fox").length).toBe(0);
    a.shown.unmount();
  });
  it("review A 532: a real successful history refresh clears just the history", async () => {
    const a = await app();
    const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
    a.no(HISTORY,503);
    await a.open();
    a.held(POST, () => jsonResponse({error:"rate_limited"},429))();
    await a.type("new");
    await a.press("Send");
    expect(a.text()).toContain(errorText("rate_limited"));
    expect(a.text()).toContain(errorText("internal"));
    a.good(HISTORY, {items: []});
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.sent(HISTORY).length).toBe(2);
    expect(a.text()).toContain(errorText("rate_limited"));
    expect(a.text()).not.toContain(errorText("internal"));
    a.shown.unmount();
  });
  it.each([false,true])("review A 533: an older success should not erase the newer draft's failure (history failed %s)", async (down) => {
    const a = await app();
    const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
    if (down) a.no(HISTORY,503);
    await a.open();
    const first = a.held(POST, () => jsonResponse(makeMessage("first", "2026-12-27T00:00:00.000Z", ME)));
    await a.type("hello first");
    await a.press("Send");
    a.held(POST, () => jsonResponse({error:"rate_limited"},429))();
    await a.type("second");
    await a.press("Send");
    expect(a.sent(POST).length).toBe(2);
    expect(a.text()).toContain(errorText("rate_limited"));
    first();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello first");
    expect(a.text()).toContain(errorText("rate_limited"));
    a.shown.unmount();
  });
  it("review A 534: failed history and successful send settle in the same turn", async () => {
    const a = await app();
    const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
    const bad = a.held(HISTORY,failed);
    await a.open();
    const good = a.held(POST, () => jsonResponse(makeMessage("first", "2026-12-27T00:00:00.000Z", ME)));
    await a.type("hello first");
    await a.press("Send");
    bad();
    good();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello first");
    expect(a.text()).toContain(errorText("internal"));
    a.shown.unmount();
  });
  it("review A 535: a second pending list cannot retract words produced on Friends", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    const missing = a.held(LIST, () => jsonResponse({items:[OWL]}));
    answer();
    await a.shown.pass(100);
    expect(a.text()).toContain(UNKNOWN);
    const held = a.held(LIST, () => jsonResponse({items:[FOX,OWL]}));
    await a.catchUp();
    missing();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    held();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    a.shown.unmount();
  });
  it("review A 536: a live message must not defeat the update recovery read", async () => {
    const {UpdateNotice} = require("../src/session/updateNotice");
    const {UpdateContext} = require("../src/ui/updateContext");
    const {ApiError} = require("../src/api/errors");
    const follows = new UpdateNotice(async () => undefined);
    const bus = new EventBus();
    const listMessages = jest.fn().mockRejectedValueOnce(new ApiError("client_too_old",403)).mockResolvedValue({items:[]});
    const shown = mount(React.createElement(UpdateContext.Provider, { value:follows },
      React.createElement(ChatScreen, {api:{listMessages} as never, friendship:FOX as never, bus, me: ME, onBack: jest.fn(), onBlocked: jest.fn()})));
    follows.refused();
    await shown.pass(100);
    expect(shown.text()).toContain(errorText("client_too_old"));
    bus.publish({type:"chat.message",message:makeMessage("late","2026-12-25T00:00:00.000Z", FRIEND)} as never);
    await shown.pass(100);
    expect(shown.text()).toContain("hello late");
    await follows.counting(async () => undefined);
    await shown.pass(100);
    expect(follows.getState()).toBe("none");
    expect(shown.text()).not.toContain(errorText("client_too_old"));
    expect(listMessages).toHaveBeenCalledTimes(2);
    shown.unmount();
  });
});
