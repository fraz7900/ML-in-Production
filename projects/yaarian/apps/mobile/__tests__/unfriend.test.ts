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
    const chat = React.createElement(ChatScreen, { api: s.api.forSession(sessionOf("A").sessionToken), me: ME, friendship: FOX as never, bus: new EventBus(), onBack: jest.fn(), onBlocked: jest.fn() });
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
    tap(shown, "Remove friend");
    await shown.pass(1000);
    const [go] = reachable(shown, "Remove friend");
    up = true;
    for (const listener of heard) listener();
    go!.props.onClick!(EVENT); // already on its way when the call takes over
    await shown.pass(50);
    expect(s.sent(REMOVE)).toEqual([]);
    shown.unmount();
  });
});

describe("after the removal", () => {
  it("closes the chat, drops the friend and the half-written words at once, and says it once", async () => {
    const a = await app();
    rememberFriend(a.own, FRIEND as never, nextAskedReadSeq(a.own));
    rememberAsked(a.own, FRIEND as never, nextAskedReadSeq(a.own));
    await a.open();
    await a.type("half a sentence");
    a.held(LIST, () => jsonResponse({ items: [OWL] })); // the read that follows is not waited for
    const reads = a.sent(LIST).length;
    await a.remove();
    expect(a.sent(LIST).length).toBeGreaterThan(reads);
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

describe("the removal belongs to the sign-in (round 1 of the review)", () => {
  const ok = () => new Response(null, { status: 204 });
  const failed = () => jsonResponse({ error: "internal" }, 503);
  const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
  const linkOff = (shown: Shown) => shown.find("link", ({ props }) => props.label === "Remove friend" && props["kind"] === "link").props["disabled"];

  it("361: a chat opened again while it runs sends no second one; after the time limit it can", async () => {
    const a = await app();
    await a.open();
    a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    await a.open();
    expect(linkOff(a.shown)).toBe(true);
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(linkOff(a.shown)).toBe(false);
    a.held(REMOVE, ok);
    await a.remove();
    expect(a.sent(REMOVE)).toHaveLength(2);
    expect(a.text()).not.toContain(UNKNOWN); // gone from the start of the new try
    a.shown.unmount();
  });

  it("341, 342, 362: the failure has its own line and is spoken, also when the messages cannot be read", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    const a = await app();
    a.no(HISTORY, 503);
    await a.open();
    a.no(REMOVE, 503);
    await a.remove();
    expect(a.text()).toContain(errorText("internal"));
    expect(a.text()).toContain(UNKNOWN);
    expect(said.mock.calls.map(([line]) => line)).toContain(UNKNOWN);
    a.shown.unmount();
  });

  it("343: a failure after leaving the chat is said on Friends, and not again", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    answer();
    await a.shown.pass(100);
    expect(a.text()).toContain(UNKNOWN);
    await a.tab("Settings");
    await a.tab("Friends");
    expect(a.text()).not.toContain(UNKNOWN);
    await a.open();
    expect(a.text()).not.toContain(UNKNOWN);
    a.shown.unmount();
  });

  it("343: elsewhere it waits for that chat only, and goes when the person leaves it", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    await a.open("quiet_owl");
    answer();
    await a.shown.pass(100);
    expect(a.text()).not.toContain(UNKNOWN);
    await a.press("Back");
    expect(a.text()).not.toContain(UNKNOWN);
    await a.open();
    expect(a.text()).toContain(UNKNOWN);
    await a.press("Back");
    await a.open();
    expect(a.text()).not.toContain(UNKNOWN);
    a.shown.unmount();
  });

  it("363: a success is not said beside a new friendship with the same person", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [{ ...FOX, id: "fshp_HHHHHHHHHHHHHHHHHHHHHH" }, OWL] });
    await a.catchUp();
    answer();
    await a.shown.pass(100);
    expect(a.text()).toContain("calm_fox");
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("364: a late first success does not say it again", async () => {
    const a = await app();
    await a.open();
    const late = a.held(REMOVE, ok);
    await a.remove();
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    a.good(LIST, { items: [OWL] });
    await a.remove();
    expect(a.text()).toContain(REMOVED);
    await a.tab("Settings");
    await a.tab("Friends");
    late();
    await a.shown.pass(100);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("364: nor after the list had already closed the chat with these words", async () => {
    const a = await app();
    await a.open();
    const late = a.held(REMOVE, ok);
    await a.remove();
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    a.good(LIST, { items: [OWL] });
    await a.catchUp();
    expect(a.text()).toContain(REMOVED);
    await a.tab("Settings");
    await a.tab("Friends");
    late();
    await a.shown.pass(100);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("368: a message cannot undo that the chat is over while the request runs", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    a.no(HISTORY, 404);
    a.no(LIST, 503);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    mockSockets.at(-1)!.onEvent({ type: "chat.message", message: makeMessage("late", "2026-12-25T00:00:00.000Z", FRIEND) });
    await a.shown.pass(200);
    expect(a.text()).not.toContain("hello late");
    answer();
    await a.shown.pass(200);
    expect(a.buttons("Remove friend")).toEqual([]);
    expect(a.text()).toContain(REMOVED);
    a.shown.unmount();
  });

  it("344: a removed friendship is not where an accepted question lands", async () => {
    const a = await app();
    const asked = makeRequest({ introPromptId: "ask_song" });
    a.good("GET /v1/friend-requests", { items: [asked] });
    a.good(`POST /v1/friend-requests/${asked.id}/actions`, { ...asked, status: "accepted" });
    await a.open();
    await a.remove();
    await a.tab("Requests");
    await a.press("Accept");
    await a.shown.pass(200);
    expect(a.sent(`POST /v1/friend-requests/${asked.id}/actions`)).toHaveLength(1);
    expect(a.text()).not.toContain("hello abc");
    a.shown.unmount();
  });

  it.each([false, true])("346, 366: an open profile offers to ask again once the removal succeeds, and an older read cannot undo it (the next read fails: %s)", async (fails) => {
    const a = await app();
    const card = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
    a.good("GET /v1/discovery", { items: [card], nextCursor: null });
    a.good(`GET /v1/profiles/${FRIEND}`, card);
    // Asked before the friendship began, as on the server.
    a.good("GET /v1/friend-requests", { items: [makeRequest({ status: "accepted", createdAt: "2026-11-30T10:00:00.000Z" })] });
    const offered = () => a.shown.drawn().some(({ props }) => props["label"] === DISCOVERY_LABELS.sendRequest);
    await a.open();
    const answer = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    await a.tab("Find friends");
    await a.press("Music");
    await a.press("Browse");
    await a.press("calm_fox");
    await a.shown.pass(200);
    expect(offered()).toBe(false);
    const old = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    await a.catchUp();
    if (fails) a.no(LIST, 500);
    else a.good(LIST, { items: [OWL] });
    answer();
    await a.shown.pass(200);
    expect(offered()).toBe(true);
    old();
    await a.shown.pass(200);
    expect(offered()).toBe(true);
    a.shown.unmount();
  });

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

  it("368: a chat opened again starts as over and takes no message", async () => {
    const a = await app();
    const answer = await overThenBack(a, failed);
    a.no(HISTORY, 503);
    await a.open();
    late();
    await a.shown.pass(100);
    expect(a.text()).not.toContain("hello late");
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    a.shown.unmount();
  });

  it("368: a newer list with the friendship takes that back, also in the chat that is open again", async () => {
    const a = await app();
    await overThenBack(a, ok);
    a.no(HISTORY, 503);
    await a.open();
    a.good(LIST, { items: [FOX, OWL] });
    a.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
    await a.catchUp();
    late();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello abc");
    expect(a.text()).toContain("hello late");
    a.shown.unmount();
  });

  it("368: a friend who was suspended for a while can be written to again", async () => {
    const a = await app();
    const answer = await overThenBack(a, () => jsonResponse({ error: "conflict" }, 409));
    answer();
    await a.shown.pass(100);
    a.good(LIST, { items: [FOX, OWL] });
    a.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
    await a.catchUp();
    await a.open();
    late();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello abc");
    expect(a.text()).toContain("hello late");
    await a.type("are you there?");
    await a.press("Send");
    expect(a.sent(`POST /v1/friendships/${FRIENDSHIP}/messages`)).toHaveLength(1);
    a.shown.unmount();
  });

  it("383, 482: a late success keeps a request that was sent and a friend remembered since", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, ok);
    await a.remove();
    startSendingAsked(a.own, FRIEND as never); // sent while the removal still runs
    finishSendingAsked(a.own, FRIEND as never, true);
    rememberFriend(a.own, FRIEND as never, nextAskedReadSeq(a.own)); // 482: remembered since, it may be a new friendship
    answer();
    await a.shown.pass(100);
    expect(wasAsked(a.own, FRIEND as never)).toBe(true);
    expect(isKnownFriend(a.own, FRIEND as never)).toBe(true);
    a.shown.unmount();
  });

  it("382: a list without the friend turns the failure on Friends into the plain words, once", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).not.toContain(UNKNOWN);
    await a.tab("Settings");
    await a.tab("Friends");
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  // Round 3 of the review.
  it("441: words about a failure become the plain words only by a list asked for after it", async () => {
    const asked = makeRequest({ introPromptId: "ask_song" });
    const a = await app(false, (s) => {
      s.good(LIST, { items: [OWL] });
      s.good("GET /v1/friend-requests", { items: [asked] });
    });
    a.good(`POST /v1/friend-requests/${asked.id}/actions`, { ...asked, status: "accepted", friendship: FOX });
    a.no(LIST, 503);
    await a.tab("Requests");
    await a.press("Accept");
    await a.shown.pass(200);
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    await a.tab("Friends");
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("441: the plain words go when the list holds that same friendship", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("431: a mark from the screens before does not outlast the first newer list", async () => {
    const a = await app(true);
    const answer = await overThenBack(a, failed);
    answer();
    await a.shown.pass(100);
    a.good(LIST, { items: [FOX, OWL] });
    a.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
    await a.again();
    await a.open();
    expect(a.text()).toContain("hello abc");
    a.shown.unmount();
  });

  it("432: after a take-back, a read that fails says so", async () => {
    const a = await app();
    await overThenBack(a, ok);
    a.good(HISTORY, { items: [] });
    await a.open();
    a.no(HISTORY, 503);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.text()).toContain(errorText("internal"));
    a.shown.unmount();
  });

  it("382: a full list proves nothing", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: Array.from({ length: MAX_LIST_ITEMS }, (_, at) => ({ ...OWL, id: `fshp_${String(at).padStart(22, "0")}` })) });
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("382: a late success after the plain words says nothing again", async () => {
    const a = await app();
    await a.open();
    const late = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.tab("Settings");
    await a.tab("Friends");
    late();
    await a.shown.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  // D-649: the small points.
  it("the lines of the history and of the send stand together, and a good send takes only its own", async () => {
    const a = await app();
    const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
    const [lost, refused] = [errorText("internal"), errorText("rate_limited")];
    const answer = (body: unknown, status = 200) => a.held(POST, () => jsonResponse(body, status))();
    const send = async () => {
      await a.type("hello sent");
      await a.press("Send");
    };
    a.no(HISTORY, 503);
    await a.open();
    answer({ error: "rate_limited" }, 429);
    await send();
    expect(a.text()).toContain(lost);
    expect(a.text()).toContain(refused);
    answer(makeMessage("sent", "2026-12-27T00:00:00.000Z", ME));
    await send();
    late();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello late");
    expect(a.text()).toContain(lost);
    expect(a.text()).not.toContain(refused);
    answer({ error: "internal" }, 503);
    await send();
    expect(a.text().split(lost)).toHaveLength(2); // the same words stand once
    answer({ error: "rate_limited" }, 429);
    await send();
    expect(a.text()).toContain(lost);
    a.good(HISTORY, { items: [] });
    const reads = a.sent(HISTORY).length;
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.sent(HISTORY)).toHaveLength(reads + 1);
    expect(a.text()).not.toContain(lost); // a good read takes the history's line
    expect(a.text()).toContain(refused); // and only that one
    a.shown.unmount();
  });

  /** The chat of an unclear removal closes as gone, while the read of the friends asked for before that is still out. */
  const closedAsGone = async (late: unknown[]) => {
    const a = await app();
    a.no(REMOVE, 503);
    await a.open();
    await a.remove();
    a.no(LIST, 503);
    const before = a.held(LIST, () => jsonResponse({ items: late }));
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(a.buttons("calm_fox")).toEqual([]);
    before();
    await a.shown.pass(200);
    return a;
  };

  it("471: words about a closed chat are not taken away by a list asked for before it closed", async () => {
    const a = await closedAsGone([FOX, OWL]);
    expect(a.text()).toContain(REMOVED);
    expect(a.buttons("calm_fox")).toEqual([]); // 531
    await a.tab("Settings");
    await a.tab("Friends");
    expect(a.buttons("calm_fox")).toEqual([]);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("531: a late older list with a new friendship with that person shows it, and the words go", async () => {
    const a = await closedAsGone([{ ...FOX, id: "fshp_HHHHHHHHHHHHHHHHHHHHHH" }, OWL]);
    expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("517: the very next list asked for after the closing brings the friend back and takes the words", async () => {
    const a = await app();
    a.no(REMOVE, 503);
    await a.open();
    await a.remove();
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it.each([false, true])("491: a friend who showed again is removed with words again (the person moved on first: %s)", async (moved) => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    if (moved) {
      await a.tab("Settings");
      await a.tab("Friends");
    }
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.text()).not.toContain(REMOVED);
    await a.open();
    await a.remove();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    a.shown.unmount();
  });

  it("491: words taken back are said again by the late success of the same removal", async () => {
    const a = await app();
    await a.open();
    const success = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.text()).not.toContain(REMOVED);
    success();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    a.shown.unmount();
  });

  it("491: words that go for a new friendship stay said, so the old removal's late success is silent", async () => {
    const a = await app();
    await a.open();
    const success = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    a.good(LIST, { items: [{ ...FOX, id: "fshp_HHHHHHHHHHHHHHHHHHHHHH" }, OWL] });
    await a.catchUp();
    expect(a.text()).not.toContain(REMOVED);
    expect(removalsOf(a.own).get(FRIENDSHIP as never)?.said).toBe(true);
    success();
    await a.shown.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("472: a list asked for just before the failure does not count", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    const before = a.held(LIST, () => jsonResponse({ items: [OWL] }));
    await a.catchUp();
    a.no(LIST, 503);
    answer();
    await a.shown.pass(200);
    before();
    await a.shown.pass(200);
    expect(a.text()).toContain(UNKNOWN);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  it("481: a mark is started again in new screens while the removal still runs", async () => {
    const a = await app(true);
    for (let reads = 0; reads < 6; reads += 1) await a.catchUp();
    await overThenBack(a, failed);
    a.good(LIST, { items: [FOX, OWL] });
    a.good(HISTORY, { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] });
    await a.again();
    await a.open();
    expect(a.text()).toContain("hello abc");
    a.shown.unmount();
  });

  it("ends with the sign-in: a late answer changes nothing and says nothing", async () => {
    const a = await app(true);
    await a.open();
    const answer = a.held(REMOVE, ok);
    await a.remove();
    expect(removalsOf(a.scope!).size).toBe(1);
    a.scope!.close();
    const reads = a.sent(LIST).length;
    answer();
    await a.shown.pass(100);
    expect(removalsOf(a.scope!).size).toBe(0);
    expect(a.sent(LIST).length).toBe(reads);
    expect(a.text()).not.toContain(REMOVED);
    a.shown.unmount();
  });

  // D-652: older small faults.
  it.each([false, true])("533: a good send started earlier leaves the line of a later failed one (history failed: %s)", async (down) => {
    const a = await app();
    const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
    if (down) a.no(HISTORY, 503);
    await a.open();
    const send = async (words: string) => {
      await a.type(words);
      await a.press("Send");
    };
    const older = a.held(POST, () => jsonResponse({ error: "not_friends" }, 409));
    await send("hello older");
    const first = a.held(POST, () => jsonResponse(makeMessage("first", "2026-12-27T00:00:00.000Z", ME)));
    await send("hello first");
    a.held(POST, () => jsonResponse({ error: "rate_limited" }, 429))();
    await send("second");
    expect(a.text()).toContain(errorText("rate_limited"));
    older(); // fails late: it does not make the newer failure any older
    await a.shown.pass(100);
    first();
    await a.shown.pass(100);
    expect(a.text()).toContain("hello first");
    expect(a.text()).toContain(errorText("not_friends"));
    a.shown.unmount();
  });

  it("535: a list asked for before the plain words does not take them back", async () => {
    const a = await app();
    await a.open();
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    const missing = a.held(LIST, () => jsonResponse({ items: [OWL] }));
    answer();
    await a.shown.pass(100);
    const older = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    await a.catchUp();
    missing();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    older();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    expect(removalsOf(a.own).get(FRIENDSHIP as never)?.said).toBe(true); // a row that is not shown unsays nothing
    a.shown.unmount();
  });

  it.each(["a fourth message", "a confirmed removal", "nothing"])("576: a line taken away by %s takes the number of its send with it", async (by) => {
    const a = await app();
    const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
    await a.open();
    const good = (words: string) => () => jsonResponse(makeMessage(words, "2026-12-27T00:00:00.000Z", ME));
    const send = async (words: string, answer: () => Response) => {
      const settle = a.held(POST, answer);
      await a.type(words);
      await a.press("Send");
      return async () => {
        settle();
        await a.shown.pass(100);
      };
    };
    const first = await send("hello first", () => jsonResponse({ error: "rate_limited" }, 429));
    const second = await send("hello second", good("second"));
    await (await send("third", () => jsonResponse({ error: "not_friends" }, 409)))();
    expect(a.text()).toContain(errorText("not_friends"));
    if (by === "a fourth message") await (await send("fourth", good("fourth")))();
    if (by === "a confirmed removal") {
      a.held(REMOVE, ok);
      await a.remove();
    }
    if (by !== "nothing") expect(a.text()).not.toContain(errorText("not_friends"));
    await first();
    expect(a.text()).toContain(errorText("rate_limited"));
    await second();
    expect(a.text()).toContain("hello second");
    if (by === "nothing") expect(a.text()).toContain(errorText("rate_limited"));
    else expect(a.text()).not.toContain(errorText("rate_limited"));
    a.shown.unmount();
  });

  it("537: a late success says it for a friend who showed again, though the person had moved on", async () => {
    const a = await app();
    await a.open();
    const success = a.held(REMOVE, ok);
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
    success();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    a.shown.unmount();
  });

  /** The open chat closes as gone by its history; an older read of the friends stays out and the next ones fail. */
  const closeWithOlder = async (a: Awaited<ReturnType<typeof app>>) => {
    a.no(LIST, 503);
    const older = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    a.no(HISTORY, 404);
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    return async () => {
      older();
      await a.shown.pass(200);
    };
  };

  it("546: an older list does not bring back the row of a friend who removed me", async () => {
    const a = await app();
    await a.open();
    const older = await closeWithOlder(a);
    expect(a.text()).toContain(CHAT_GONE_TEXT);
    await older();
    expect(a.buttons("calm_fox")).toEqual([]);
    expect(a.buttons("quiet_owl")).toHaveLength(1);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.buttons("calm_fox")).toHaveLength(1);
    a.shown.unmount();
  });

  it("546: two chats closed, one older list from before both: neither row comes back, a newer one brings both", async () => {
    const a = await app();
    const rows = () => [a.buttons("calm_fox").length, a.buttons("quiet_owl").length];
    const older = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    await a.catchUp();
    a.no(LIST, 503);
    a.no(HISTORY, 404);
    a.no(`GET /v1/friendships/${SECOND}/messages`, 404);
    for (const name of ["calm_fox", "quiet_owl"]) {
      await a.open(name);
      await a.shown.pass(200);
    }
    older();
    await a.shown.pass(200);
    expect(rows()).toEqual([0, 0]);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(rows()).toEqual([1, 1]);
    a.shown.unmount();
  });
});
