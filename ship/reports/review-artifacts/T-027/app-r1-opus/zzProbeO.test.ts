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

describe("what is said after a try", () => {
  it.each([
    ["an unclear answer", 503, UNKNOWN],
    ["a refusal", 409, errorText("internal")],
  ])("%s is said also in a chat whose messages could not be read", async (_name, status, said) => {
    const a = await app(({ good, no }) => {
      good(LIST, { items: [FOX, OWL] });
      no(HISTORY, 503);
    });
    a.answers.set(HISTORY, () => { throw new Error("offline"); });
    await a.press("calm_fox");
    expect(a.text()).toContain(errorText("network"));
    a.no(REMOVE, status);
    await a.remove();
    expect(a.sent(REMOVE)).toBe(1);
    expect(a.text()).toContain(said);
    a.shown.unmount();
  });

  it.each(["ios", "android"] as const)("a failure is said to a screen reader (%s)", async (os) => {
    jest.replaceProperty(Platform, "OS", os);
    const aloud = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    const a = await app();
    await a.press("calm_fox");
    a.no(REMOVE, 503);
    await a.remove();
    expect(a.text()).toContain(UNKNOWN);
    const live = a.shown.drawn().some((one) => one.words === UNKNOWN && one.props["accessibilityLiveRegion"] !== undefined);
    expect(live || aloud.mock.calls.some(([words]) => words === UNKNOWN)).toBe(true);
    a.shown.unmount();
  });

  it("a failure that comes after leaving the chat is said somewhere", async () => {
    const a = await app();
    await a.press("calm_fox");
    const release = a.held(REMOVE, () => jsonResponse({ error: "internal" }, 503));
    await a.remove();
    await a.press("Back");
    release();
    await a.shown.pass(100);
    expect(a.text()).toContain("calm_fox");
    expect(a.text()).toContain(UNKNOWN);
    a.shown.unmount();
  });
});

describe("while the request runs", () => {
  it("messages come in, and the chat goes on after a refusal", async () => {
    const a = await app();
    await a.press("calm_fox");
    const release = a.held(REMOVE, () => jsonResponse({ error: "internal" }, 409));
    await a.remove();
    await a.event({ type: "chat.message", message: makeMessage("live1", "2026-12-25T00:00:00.000Z", FRIEND) });
    expect(a.text()).toContain("hello live1");
    release();
    await a.shown.pass(100);
    await a.event({ type: "chat.message", message: makeMessage("live2", "2026-12-25T00:01:00.000Z", FRIEND) });
    expect(a.text()).toContain("hello live2");
    a.good(SEND, makeMessage("mine", "2026-12-25T00:02:00.000Z", ME));
    await a.type("hello mine");
    await a.press("Send");
    expect(a.sent(SEND)).toBe(1);
    expect(a.buttons("Report").length + a.buttons("Block").length).toBe(2);
    expect(a.buttons("Remove friend")).toHaveLength(1);
    a.shown.unmount();
  });

  it("a message event during and after the removal brings nobody back", async () => {
    const a = await app();
    await a.press("calm_fox");
    const release = a.held(REMOVE, gone204);
    await a.remove();
    const message = { type: "chat.message", message: makeMessage("live1", "2026-12-25T00:00:00.000Z", FRIEND) };
    await a.event(message);
    release();
    await a.shown.pass(100);
    await a.event(message);
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    a.shown.unmount();
  });

  it("the list and the history saw it first, then the 204 comes: the own words, never the gone ones", async () => {
    const a = await app();
    await a.press("calm_fox");
    const release = a.held(REMOVE, gone204);
    await a.remove();
    a.good(LIST, { items: [OWL] });
    a.answers.set(HISTORY, () => jsonResponse({ error: "not_found" }, 404));
    await a.reconnect();
    expect(a.text()).not.toContain(CHAT_GONE_TEXT);
    release();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).not.toContain(CHAT_GONE_TEXT);
    a.shown.unmount();
  });

  it("the same chat, left and opened again, closes with the answer", async () => {
    const a = await app();
    await a.press("calm_fox");
    const release = a.held(REMOVE, gone204);
    await a.remove();
    await a.press("Back");
    await a.press("calm_fox");
    expect(a.text()).toContain("hello abc");
    release();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).not.toContain("hello abc");
    a.shown.unmount();
  });
});

describe("the question", () => {
  it("a finger that came down with the question does not go on, however late it lifts", async () => {
    const a = await app();
    await a.press("calm_fox");
    await a.press("Remove friend");
    const go = a.shown.find("go", ({ props }) => props.label === "Remove friend" && props["kind"] === "danger").props as unknown as {
      onTouchStart: () => void; onTouchEnd: (e: object) => void; onPress: () => void;
    };
    go.onTouchStart();
    await a.shown.pass(2000);
    go.onTouchEnd({ nativeEvent: { touches: [] } });
    go.onPress();
    await a.shown.pass(20);
    expect(a.sent(REMOVE)).toBe(0);
    a.shown.unmount();
  });
});

describe("the friends list", () => {
  it("a failed read and a reconnect with an old answer bring nobody back; a new friendship shows at once", async () => {
    const a = await app();
    await a.press("calm_fox");
    a.no(LIST, 503);
    await a.remove();
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    expect(a.text()).toContain("quiet_owl");
    a.good(LIST, { items: [FOX, OWL] });
    await a.reconnect();
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    a.good(LIST, { items: [OWL, { ...FOX, id: "fshp_HHHHHHHHHHHHHHHHHHHHHH" }] });
    await a.event({ type: "friend.request.updated", request: makeRequest({ status: "accepted" }) });
    expect(a.text().replace(REMOVED, "")).toContain("calm_fox");
    a.shown.unmount();
  });

  it("a late 204 does not forget a request that was sent after the removal", async () => {
    const a = await app();
    await a.press("calm_fox");
    const release = a.held(REMOVE, gone204);
    await a.remove();
    a.good(LIST, { items: [OWL] });
    await a.shown.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    rememberAsked(a.own, FRIEND as never, 5);
    release();
    await a.shown.pass(100);
    expect(wasAsked(a.own, FRIEND as never)).toBe(true);
    a.shown.unmount();
  });
});

describe("the profile", () => {
  const OLD = makeRequest({ status: "accepted" });

  it("opened while the removal runs: after the 204 it offers to ask again", async () => {
    const a = await app(({ good }) => good(REQUESTS, { items: [OLD] }));
    await a.press("calm_fox");
    const release = a.held(REMOVE, gone204);
    await a.remove();
    await a.press("Back");
    await a.profile();
    expect(a.text()).toContain(CONNECTED);
    a.good(LIST, { items: [OWL] });
    release();
    await a.shown.pass(700);
    expect(isKnownFriend(a.own, FRIEND as never)).toBe(false);
    expect(a.text()).not.toContain(CONNECTED);
    expect(a.offered()).toBe(true);
    a.shown.unmount();
  });

  it("opened while the removal runs, closed and opened again: it offers to ask", async () => {
    const a = await app(({ good }) => good(REQUESTS, { items: [OLD] }));
    await a.press("calm_fox");
    const release = a.held(REMOVE, gone204);
    await a.remove();
    await a.press("Back");
    await a.profile();
    a.good(LIST, { items: [OWL] });
    release();
    await a.shown.pass(700);
    await a.press("Back");
    await a.shown.pass(700);
    await a.press("calm_fox");
    await a.shown.pass(700);
    expect(a.offered()).toBe(true);
    a.shown.unmount();
  });

  it("a waiting request of theirs is said while the friends list is still being read", async () => {
    const a = await app(({ good }) => good(REQUESTS, { items: [makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF" }), OLD] }));
    a.held(LIST, () => jsonResponse({ items: [OWL] }));
    await a.profile();
    expect(a.offered()).toBe(false);
    a.shown.unmount();
  });

  it("opened again after that: it offers to ask", async () => {
    const a = await app(({ good }) => good(REQUESTS, { items: [OLD] }));
    await a.press("calm_fox");
    a.good(LIST, { items: [OWL] });
    await a.remove();
    await a.profile();
    expect(a.offered()).toBe(true);
    a.shown.unmount();
  });

  it("a friend is not offered to ask while the friends list is still being read", async () => {
    const a = await app(({ good }) => good(REQUESTS, { items: [OLD] }));
    a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    await a.profile();
    expect(a.offered()).toBe(false);
    a.shown.unmount();
  });

  it("a 409 beside an old accepted request says the neutral line, and the next read offers again", async () => {
    const a = await app(({ good }) => {
      good(REQUESTS, { items: [OLD] });
      good(LIST, { items: [OWL] });
    });
    await a.profile();
    expect(a.offered()).toBe(true);
    a.answers.set("POST /v1/friend-requests", () => jsonResponse({ error: "conflict" }, 409));
    await a.press(DISCOVERY_LABELS.sendRequest);
    await a.shown.pass(200);
    expect(a.text()).toContain(CONNECTED);
    expect(a.offered()).toBe(false);
    await a.reconnect();
    expect(a.offered()).toBe(true);
    expect(a.text()).not.toContain(CONNECTED);
    a.shown.unmount();
  });
});
