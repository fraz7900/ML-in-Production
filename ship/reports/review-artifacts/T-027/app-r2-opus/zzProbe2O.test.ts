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

describe("P1 a new friend, while an accepted request of an earlier friendship is still listed", () => {
  /** We were friends once; that is over and I see the offer. I send, stay on the profile, and they accept. */
  const askedAgain = async () => {
    const a = await app({ [LIST]: { items: [OWL] }, [REQUESTS]: { items: [OLD] } });
    await a.profile();
    expect(a.offered()).toBe(true);
    a.good(ASK, NEW);
    await a.press(DISCOVERY_LABELS.sendRequest);
    await a.pass(200);
    expect(a.sent(ASK)).toBe(1);
    expect(a.offered()).toBe(false);
    a.good(REQUESTS, { items: [{ ...NEW, status: "accepted" }, OLD] });
    return a;
  };

  it("is not offered to ask when the read of the friends fails on the return", async () => {
    const a = await askedAgain();
    a.no(LIST, 503);
    await a.reconnect();
    const offered = a.offered();
    await a.press("Block");
    const warned = a.text().includes(BLOCK_CHAT_TEXT);
    a.end();
    expect({ offered, warned }).toEqual({ offered: false, warned: true });
  });

  it("is not offered to ask while the read of the friends is slow on the return", async () => {
    const a = await askedAgain();
    a.good(LIST, { items: [FOX_AGAIN, OWL] }); // the server knows it; only this one answer is slow
    const release = a.held(LIST, () => jsonResponse({ items: [FOX_AGAIN, OWL] }));
    await a.reconnect();
    const during = a.offered();
    release();
    await a.pass(200);
    const after = a.offered();
    a.end();
    expect({ during, after }).toEqual({ during: false, after: false });
  });

  it("control: after a removal of my own in this sign-in the old request is out, and nothing is offered", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.press("calm_fox");
    a.good(LIST, { items: [OWL] });
    await a.remove();
    await a.profile();
    expect(a.offered()).toBe(true);
    a.good(ASK, NEW);
    await a.press(DISCOVERY_LABELS.sendRequest);
    await a.pass(200);
    a.good(REQUESTS, { items: [{ ...NEW, status: "accepted" }, OLD] });
    a.no(LIST, 503);
    await a.reconnect();
    expect(a.offered()).toBe(false);
    a.end();
  });

  it("control: told by a live event while the read of the friends fails, nothing is offered", async () => {
    const a = await askedAgain();
    a.no(LIST, 503);
    await a.event({ type: "friend.request.updated", request: { ...NEW, status: "accepted" } });
    expect(a.offered()).toBe(false);
    a.end();
  });

  it("a tap on the wrong offer: the server refuses it, and the neutral line comes", async () => {
    const a = await askedAgain();
    a.no(LIST, 503);
    await a.reconnect();
    a.answers.set(ASK, () => jsonResponse({ error: "conflict" }, 409));
    if (a.offered()) await a.press(DISCOVERY_LABELS.sendRequest);
    await a.pass(200);
    expect(a.text()).toContain(CONNECTED);
    expect(a.offered()).toBe(false);
    a.end();
  });

  it("control: with both reads answered they are a friend at once", async () => {
    const a = await askedAgain();
    a.good(LIST, { items: [FOX_AGAIN, OWL] });
    await a.reconnect();
    expect(a.offered()).toBe(false);
    expect(a.text()).toContain(CONNECTED);
    a.end();
  });

  it("control: a profile opened after the acceptance does not offer while the list is slow", async () => {
    const a = await askedAgain();
    await a.press("Back");
    a.held(LIST, () => jsonResponse({ items: [FOX_AGAIN, OWL] }));
    await a.press("calm_fox");
    await a.pass(700);
    expect(a.offered()).toBe(false);
    a.end();
  });
});

describe("P2 a late 204 after I have asked again", () => {
  it("does not offer a second request, with the profile open and the requests read slow or failing", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.press("calm_fox");
    const late = a.held(REMOVE, ok);
    await a.remove();
    a.good(LIST, { items: [OWL] });
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.profile();
    expect(a.offered()).toBe(true);
    a.good(ASK, NEW);
    await a.press(DISCOVERY_LABELS.sendRequest);
    await a.pass(200);
    expect(a.text()).toContain("Friend request sent.");
    a.no(REQUESTS, 503);
    late();
    await a.pass(200);
    const offered = a.offered();
    a.good(REQUESTS, { items: [NEW, OLD] });
    await a.reconnect();
    const later = a.offered();
    a.end();
    expect({ offered, later }).toEqual({ offered: false, later: false });
  });
});

describe("P3 the failure said on Friends", () => {
  it("goes when the list then shows that the friend was removed after all", async () => {
    const a = await app();
    await a.press("calm_fox");
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    answer();
    await a.pass(200);
    const words = a.text();
    a.end();
    expect(words.replace(UNKNOWN, "").replace(REMOVED, "")).not.toContain("calm_fox"); // gone from the list
    expect(words).not.toContain(UNKNOWN);
  });
});

describe("P4 two removals at the same time", () => {
  const both = async (first: () => Response, second: () => Response) => {
    const a = await app();
    await a.press("calm_fox");
    const one = a.held(REMOVE, first);
    await a.remove();
    await a.press("Back");
    await a.press("quiet_owl");
    const two = a.held(`DELETE /v1/friendships/${SECOND}`, second);
    await a.remove();
    expect([a.sent(REMOVE), a.sent(`DELETE /v1/friendships/${SECOND}`)]).toEqual([1, 1]);
    return { a, one, two };
  };
  it("the first ends while the second chat is open: that chat stays; then the second closes with its words", async () => {
    const { a, one, two } = await both(ok, ok);
    one();
    await a.pass(100);
    expect(a.linkOff()).toBe(true);
    expect(a.text()).not.toContain(REMOVED);
    two();
    await a.pass(100);
    expect(a.text()).toContain(OWL_REMOVED);
    expect(a.text().replace(OWL_REMOVED, "")).not.toContain("quiet_owl");
    expect(a.text()).not.toContain("calm_fox");
    a.end();
  });
  it("one fails, the other succeeds: each keeps its own", async () => {
    const { a, one, two } = await both(failed, ok);
    one();
    await a.pass(100);
    expect(a.text()).not.toContain(UNKNOWN);
    two();
    await a.pass(100);
    expect(a.text()).toContain(OWL_REMOVED);
    await a.press("calm_fox");
    expect(a.text()).toContain(UNKNOWN);
    a.end();
  });
});

describe("P5 removed, a friend again, removed again", () => {
  it("each has its request and its words, and the profile offers after each", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.press("calm_fox");
    a.good(LIST, { items: [OWL] });
    await a.remove();
    expect(a.text()).toContain(REMOVED);
    a.good(LIST, { items: [FOX_AGAIN, OWL] });
    a.good(REQUESTS, { items: [{ ...NEW, status: "accepted" }, OLD] });
    await a.event({ type: "friend.request.updated", request: { ...NEW, status: "accepted" } });
    expect(a.text()).toContain("calm_fox");
    expect(a.text()).not.toContain(REMOVED);
    await a.profile();
    expect(a.offered()).toBe(false);
    await a.press("Back");
    await a.press("Friends");
    await a.press("calm_fox");
    a.no(LIST, 503); // from here on only the app's own memory knows
    await a.remove();
    expect(a.sent(`DELETE /v1/friendships/${THIRD}`)).toBe(1);
    expect(a.text()).toContain(REMOVED);
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    await a.press("Find friends");
    await a.press("Music");
    await a.press("Browse");
    await a.pass(700);
    await a.press("calm_fox");
    await a.pass(700);
    expect(a.offered()).toBe(true);
    a.end();
  });
});

describe("P6 the signed-in app is built again while it runs", () => {
  it.each([false, true])("one request, and the answer still counts (scope: %s)", async (withScope) => {
    const a = await app({}, withScope);
    await a.press("calm_fox");
    const answer = a.held(REMOVE, ok);
    await a.remove();
    await a.again();
    await a.press("calm_fox");
    expect(a.linkOff()).toBe(true);
    answer();
    await a.pass(100);
    expect(a.sent(REMOVE)).toBe(1);
    expect(a.text()).toContain(REMOVED);
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    a.end();
  });
});

describe("P7 over while it runs", () => {
  it.each([[403, CHAT_GONE_TEXT], [503, REMOVED]])("then a %i: the chat closes with the right words, and nothing more is sent", async (status, said) => {
    const a = await app();
    await a.press("calm_fox");
    const answer = a.held(REMOVE, () => jsonResponse({ error: "internal" }, status));
    await a.remove();
    a.good(LIST, { items: [OWL] });
    a.no(HISTORY, 404);
    await a.reconnect();
    await a.type("still here?");
    await a.press("Send");
    expect(a.sent(HISTORY.replace("GET", "POST"))).toBe(0);
    answer();
    await a.pass(100);
    expect(a.text()).toContain(said);
    expect(a.text()).not.toContain(UNKNOWN);
    a.end();
  });
});

describe("P8 tries that cross", () => {
  it("a late success of the first while the second runs closes once; the answer of the second changes nothing", async () => {
    const a = await app();
    await a.press("calm_fox");
    const first = a.held(REMOVE, ok);
    await a.remove();
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    const second = a.held(REMOVE, failed);
    await a.remove();
    first();
    await a.pass(100);
    expect(a.text()).toContain(REMOVED);
    second();
    await a.pass(100);
    expect(a.text()).toContain(REMOVED);
    expect(a.text()).not.toContain(UNKNOWN);
    a.end();
  });
  it("a late success of the first after the second was refused still removes", async () => {
    const a = await app();
    await a.press("calm_fox");
    const first = a.held(REMOVE, ok);
    await a.remove();
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    a.no(REMOVE, 403);
    await a.remove();
    first();
    await a.pass(100);
    expect(a.text()).toContain(REMOVED);
    expect(a.text().replace(REMOVED, "")).not.toContain("calm_fox");
    a.end();
  });
});

describe("P9 the other person removed me", () => {
  it.each([["still listed", [OLD]], ["no longer listed", []]])("an open profile offers after the next reads (accepted request %s)", async (_name, items) => {
    const a = await app({ [REQUESTS]: { items } });
    await a.profile();
    expect(a.offered()).toBe(false);
    a.good(LIST, { items: [OWL] });
    await a.reconnect();
    await a.reconnect();
    expect(a.offered()).toBe(true);
    a.end();
  });
});

describe("P10 366 adapted: the session's own old read instead of the profile's", () => {
  it("an old list that began before the removal cannot bring the friend back to the profile", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.press("calm_fox");
    const reply = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    const stale = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    await a.event({ type: "block.applied", accountId: OWL.friend });
    await a.profile();
    a.good(LIST, { items: [OWL] });
    reply();
    await a.pass(500);
    expect(a.offered()).toBe(true);
    stale();
    await a.pass(500);
    expect(a.offered()).toBe(true);
    a.end();
  });
});

describe("P11 no loop", () => {
  it.each([["fails", 503], ["is good", 200]])("an open profile reads the friends at most once more when the read %s", async (_name, status) => {
    const a = await app({ [LIST]: { items: [OWL] }, [REQUESTS]: { items: [OLD] } });
    if (status !== 200) a.no(LIST, status);
    const before = a.sent(LIST);
    await a.profile();
    await a.pass(120_000);
    expect(a.sent(LIST) - before).toBeLessThanOrEqual(1);
    a.end();
  });
});
