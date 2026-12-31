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

describe("the question", () => {
  it("sends DELETE with no body, the sign-in only in the header", async () => {
    const a = await app();
    await a.open();
    await a.remove();
    const [call] = a.sent(REMOVE);
    expect(a.sent(REMOVE)).toHaveLength(1);
    expect(call!.init.body).toBeUndefined();
    expect(call!.url).toBe(`${ORIGIN}/v1/friendships/${FRIENDSHIP}`);
    expect((call!.init.headers as Record<string, string>)["Authorization"]).toBe(`Bearer ${sessionOf("A").sessionToken}`);
    expect(call!.url).not.toContain(TOKEN);
    a.shown.unmount();
  });

  it("says what will happen, and keep or the back key send nothing", async () => {
    const a = await app();
    await a.open();
    await a.press("Remove friend");
    expect(a.text()).toContain("Remove calm_fox?");
    for (const line of QUESTION) expect(a.text()).toContain(line);
    expect(a.text()).not.toContain("hello abc");
    await a.press("Keep");
    expect(a.text()).toContain("hello abc");
    await a.press("Remove friend");
    expect(backs.at(-1)!()).toBe(true);
    await a.shown.pass(20);
    expect(a.text()).not.toContain("Remove calm_fox?");
    expect(a.sent(REMOVE)).toEqual([]);
    a.shown.unmount();
  });

  it("goes on neither at once nor a second time", async () => {
    const a = await app();
    a.held(REMOVE, () => new Response(null, { status: 204 }));
    await a.open();
    await a.press("Remove friend");
    await a.press("Remove friend"); // the second tap of a double tap
    expect(a.sent(REMOVE)).toEqual([]);
    await a.shown.pass(1000);
    const [go] = a.buttons("Remove friend");
    go!.props.onClick!(EVENT);
    go!.props.onClick!(EVENT);
    await a.shown.pass(20);
    expect(a.sent(REMOVE)).toHaveLength(1);
    const link = a.shown.find("link", ({ props }) => props.label === "Remove friend" && props["kind"] === "link");
    expect(link.props["disabled"]).toBe(true);
    a.shown.unmount();
  });

  it("is not offered beside the Block question or in the report of a message", async () => {
    const a = await app();
    await a.open();
    await a.press("Block");
    expect(a.text()).toContain(BLOCK_CONFIRM_TEXT);
    expect(a.buttons("Remove friend")).toEqual([]);
    await a.press("Go back");
    expect(a.buttons("Remove friend")).toHaveLength(1);
    await a.press("Report message");
    expect(a.buttons("Remove friend")).toEqual([]);
    a.shown.unmount();
  });

  it("closes, with nothing sent, when a call covers the chat, and no live call leaves the link in reach", async () => {
    const s = server();
    let up = false;
    const heard: (() => void)[] = [];
    const calls = {
      snapshot: () => (up ? { phase: "active", overlay: true } : { phase: "idle", overlay: false }),
      subscribe: (listener: () => void) => (heard.push(listener), () => undefined),
    };
    const chat = React.createElement(ChatScreen, { api: s.api, me: ME, friendship: FOX as never, bus: new EventBus(), onBack: jest.fn(), onBlocked: jest.fn() });
    const shown = mount(React.createElement(Underneath, { calls: calls as never, children: chat }));
    await shown.pass(50);
    const link = () => reachable(shown, "Remove friend")[0];
    tap(shown, "Remove friend");
    await shown.pass(50);
    expect(shown.text()).toContain("Remove calm_fox?");
    up = true;
    for (const listener of heard) listener();
    await shown.pass(50);
    expect(link()).toBeUndefined();
    up = false;
    for (const listener of heard) listener();
    await shown.pass(50);
    expect(shown.text()).not.toContain("Remove calm_fox?");
    expect(link()).toBeDefined();
    expect(s.sent(REMOVE)).toEqual([]);
    shown.unmount();
  });
});

describe("after the removal", () => {
  it("closes the chat, drops the friend and the half-written words at once, and says it once", async () => {
    const a = await app();
    rememberFriend(a.own, FRIEND as never, 1);
    rememberAsked(a.own, FRIEND as never, 1);
    await a.open();
    await a.type("half a sentence");
    a.held(LIST, () => jsonResponse({ items: [OWL] })); // the read that follows is not waited for
    await a.remove();
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).toContain("quiet_owl");
    expect(a.text()).not.toContain("half a sentence");
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    expect(a.text()).not.toContain(CHAT_GONE_TEXT);
    expect(isKnownFriend(a.own, FRIEND as never)).toBe(false);
    expect(wasAsked(a.own, FRIEND as never)).toBe(false);
    await a.tab("Settings");
    await a.tab("Friends");
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("is not undone by a read of the list that was under way", async () => {
    const a = await app();
    await a.open();
    const old = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    await a.catchUp();
    a.held(LIST, () => jsonResponse({ items: [OWL] }));
    await a.remove();
    old();
    await a.shown.pass(100);
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    a.shown.unmount();
  });

  it.each([
    [403, errorText("internal"), 0],
    [503, UNKNOWN, 1],
  ])("keeps the friend after a %i", async (status, said, again) => {
    const a = await app();
    await a.open();
    const reads = a.sent(LIST).length;
    a.no(REMOVE, status);
    await a.remove();
    expect(a.text()).toContain(said);
    expect(a.sent(LIST).length - reads).toBe(again);
    await a.press("Back");
    expect(a.text()).toContain("calm_fox");
    a.shown.unmount();
  });

  it("treats no answer as unknown, and a late success still drops the friend", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, () => new Response(null, { status: 204 }));
    await a.remove();
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(UNKNOWN);
    answer();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    a.shown.unmount();
  });

  it("says nothing on another screen, and leaves another chat alone", async () => {
    const tabbed = await app();
    await tabbed.open();
    const first = tabbed.held(REMOVE, () => new Response(null, { status: 204 }));
    await tabbed.remove();
    await tabbed.press("Back");
    await tabbed.tab("Settings");
    first();
    await tabbed.shown.pass(100);
    await tabbed.tab("Friends");
    expect(tabbed.text()).not.toContain("calm_fox");
    expect(tabbed.text()).not.toContain(REMOVED);
    tabbed.shown.unmount();

    const other = await app();
    await other.open();
    const second = other.held(REMOVE, () => new Response(null, { status: 204 }));
    await other.remove();
    await other.press("Back");
    await other.open("quiet_owl");
    second();
    await other.shown.pass(100);
    expect(other.text()).toContain("quiet_owl");
    expect(other.text()).not.toContain(REMOVED);
    await other.press("Back");
    expect(other.text()).not.toContain("calm_fox");
    other.shown.unmount();
  });

  it("says it on Friends when the answer comes there", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, () => new Response(null, { status: 204 }));
    await a.remove();
    await a.press("Back");
    answer();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    a.shown.unmount();
  });

  it("does not close as gone while the request runs, and uses its own words when the list shows it after all", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, () => jsonResponse({ error: "internal" }, 503));
    await a.remove();
    a.good(LIST, { items: [OWL] });
    await a.catchUp();
    expect(a.text()).toContain("hello abc");
    answer();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).not.toContain(CHAT_GONE_TEXT);
    a.shown.unmount();
  });

  it("still says that the chat is gone when the friend removed me, also after a refused try", async () => {
    const a = await app();
    await a.open();
    a.no(REMOVE, 403);
    await a.remove();
    a.good(LIST, { items: [OWL] });
    await a.catchUp();
    expect(a.text()).toContain(CHAT_GONE_TEXT);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });
});
