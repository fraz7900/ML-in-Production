/** Reviewer O, T-027 app part, narrow pass (D-644): probes. Names say what should hold; a red one is a finding or a note. */
import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";
import { BackHandler } from "react-native";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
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
const SEND = `POST /v1/friendships/${FRIENDSHIP}/messages`;
const SECOND = "fshp_GGGGGGGGGGGGGGGGGGGGGG";
const THIRD = "fshp_HHHHHHHHHHHHHHHHHHHHHH";
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const OWL = { ...FOX, id: SECOND, friend: "acct_FFFFFFFFFFFFFFFFFFFFFF", friendHandle: "quiet_owl" };
const FOX_AGAIN = { ...FOX, id: THIRD, since: "2026-12-20T10:00:00.000Z" };
const REMOVED = "calm_fox is not your friend any more.";
const UNKNOWN = "We don't know if calm_fox was removed. Please try again.";
const CONNECTED = "You're already connected, or a request is open. Look under Requests and Chats.";
const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
const OLD = makeRequest({ status: "accepted", createdAt: "2026-11-30T10:00:00.000Z" });
const NEW = makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF", from: ME, to: FRIEND, createdAt: "2026-12-19T10:00:00.000Z" });
const HELLO = { items: [makeMessage("abc", "2026-12-24T00:00:00.000Z", FRIEND)] };
const ok = () => new Response(null, { status: 204 });
const failed = () => jsonResponse({ error: "internal" }, 503);
const refused = () => jsonResponse({ error: "conflict" }, 409);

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
  good(HISTORY, HELLO);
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
  const late = () => event({ type: "chat.message", message: makeMessage("late", "2026-12-25T00:00:00.000Z", FRIEND) });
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
  /** The friend stands in the list on "Friends", apart from what is said about them. */
  const rowOfFox = () => shown.text().replaceAll(REMOVED, "").replaceAll(UNKNOWN, "").includes("calm_fox");
  /** In the chat with the friend: its message box is there. */
  const inChat = () => shown.drawn().some(({ props }) => props.label === "Message" && typeof props.onChangeText === "function");
  /** The removal runs, the chat learns that it is over (404, list fails), and is left. */
  const overThenBack = async (answer: () => Response) => {
    await press("calm_fox");
    const release = held(REMOVE, answer);
    await remove();
    no(HISTORY, 404);
    no(LIST, 503);
    await reconnect();
    await press("Back");
    return release;
  };
  return {
    pass: (ms: number) => shown.pass(ms), end: () => shown.unmount(), text: () => shown.text(), problems: () => shown.problems,
    again, scope, own, good, no, held, answers, press, buttons, remove, type, event, late, reconnect, profile, offered, sent, rowOfFox, inChat, overThenBack,
  };
}

describe("Q1 a chat that is really over stays closed", () => {
  it.each([["running", ok], ["then unclear", failed], ["then refused", refused]])("opened again as over: history 200 and a list that never comes show, take and send nothing (%s)", async (when, answer) => {
    const a = await app();
    const release = await a.overThenBack(answer);
    a.good(HISTORY, HELLO);
    await a.press("calm_fox");
    expect(a.inChat()).toBe(true);
    await a.late();
    expect(a.text()).not.toContain("hello");
    await a.type("still here?");
    await a.press("Send");
    expect(a.sent(SEND)).toBe(0);
    await a.reconnect(); // the list still fails
    expect(a.text()).not.toContain("hello");
    if (when !== "running") {
      release();
      await a.pass(200);
      expect(a.inChat()).toBe(false);
      expect(a.text()).toContain(when === "then refused" ? CHAT_GONE_TEXT : REMOVED);
      expect(a.text()).not.toContain(UNKNOWN);
      expect(a.rowOfFox()).toBe(false);
    }
    a.end();
  });

  it("a list that was asked for before the 404 and answers after it takes nothing back", async () => {
    const a = await app();
    await a.press("calm_fox");
    a.held(REMOVE, ok);
    await a.remove();
    const old = a.held(LIST, () => jsonResponse({ items: [FOX, OWL] }));
    a.no(HISTORY, 404);
    await a.reconnect();
    a.no(LIST, 503);
    await a.press("Back");
    await a.press("calm_fox");
    a.good(HISTORY, HELLO);
    old();
    await a.pass(200);
    await a.late();
    expect(a.text()).not.toContain("hello");
    a.end();
  });

  it("with a report form open: the 404 leaves the form only, and a later message or a good list does not bring the chat back", async () => {
    const a = await app({}, true);
    await a.press("calm_fox");
    await a.press("Report message");
    a.no(HISTORY, 404);
    a.no(LIST, 503);
    await a.reconnect();
    a.good(HISTORY, HELLO);
    a.good(LIST, { items: [FOX, OWL] });
    await a.late();
    await a.reconnect();
    await a.late();
    expect(a.inChat()).toBe(false);
    expect(a.text()).not.toContain("hello late");
    a.end();
  });

  it("an answer to a message that was sent before the end is known is not shown after it", async () => {
    const a = await app();
    await a.press("calm_fox");
    a.held(REMOVE, ok);
    await a.remove();
    const sent = a.held(SEND, () => jsonResponse(makeMessage("mine", "2026-12-26T00:00:00.000Z", ME), 201));
    a.answers.has(SEND);
    await a.type("one more");
    await a.press("Send");
    a.no(HISTORY, 404);
    a.no(LIST, 503);
    await a.reconnect();
    sent();
    await a.pass(200);
    expect(a.text()).not.toContain("hello mine");
    a.end();
  });
});

describe("Q2 nobody stays hidden once a newer list holds them", () => {
  it.each([["refused", refused], ["unclear", failed]])("in the same app (%s)", async (_, answer) => {
    const a = await app();
    (await a.overThenBack(answer))();
    await a.pass(100);
    a.good(LIST, { items: [FOX, OWL] });
    a.good(HISTORY, HELLO);
    await a.reconnect();
    await a.press("calm_fox");
    await a.pass(200);
    expect(a.text()).toContain("hello abc");
    a.end();
  });

  it.each([["refused", refused, 0], ["refused", refused, 12], ["unclear", failed, 12]])("when the signed-in app was built again in the same sign-in (%s, after %i earlier returns)", async (_, answer, returns) => {
    const a = await app({}, true);
    for (let one = 0; one < returns; one += 1) await a.reconnect();
    (await a.overThenBack(answer))();
    await a.pass(100);
    a.good(LIST, { items: [FOX, OWL] }); // suspended for a while, and back
    a.good(HISTORY, HELLO);
    await a.again();
    expect(a.rowOfFox()).toBe(true);
    let taps = 0;
    const said: string[] = [];
    while (taps < 40) {
      taps += 1;
      await a.press("calm_fox");
      await a.pass(200);
      if (a.inChat()) break;
      said.push(a.text().includes(REMOVED) ? "removed" : a.text().includes(CHAT_GONE_TEXT) ? "gone" : "nothing");
    }
    a.end();
    expect({ taps, said }).toEqual({ taps: 1, said: [] });
  });
});

describe("Q3 after a take-back", () => {
  it("a chat whose messages then cannot be read says so, and is not simply empty", async () => {
    const a = await app();
    await a.overThenBack(ok);
    a.good(HISTORY, HELLO); // the friend is back; the list is still failing
    await a.press("calm_fox");
    a.no(HISTORY, 503);
    a.good(LIST, { items: [FOX, OWL] });
    await a.reconnect();
    const empty = a.inChat() && !a.text().includes("hello abc") && !/went wrong|try again/i.test(a.text());
    a.good(HISTORY, HELLO);
    await a.reconnect();
    const later = a.text().includes("hello abc");
    a.end();
    expect({ empty, later }).toEqual({ empty: false, later: true });
  });
});

describe("Q4 the words on Friends", () => {
  it("a full list without the friend proves nothing", async () => {
    const a = await app();
    await a.press("calm_fox");
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: Array.from({ length: 200 }, (_, at) => ({ ...OWL, id: `fshp_${String(at).padStart(22, "0")}`, friend: `acct_${String(at).padStart(22, "0")}` })) });
    answer();
    await a.pass(200);
    const words = a.text();
    a.end();
    expect(words).toContain(UNKNOWN);
    expect(words).not.toContain(REMOVED);
  });

  it("an older list that never held the new friendship proves nothing", async () => {
    // A question is accepted, its chat opens at once; every read of the friends since then has failed.
    const asked = makeRequest({ introPromptId: "ask_song" });
    const a = await app({ [LIST]: { items: [OWL] }, [REQUESTS]: { items: [asked] } });
    a.good(`POST ${REQUESTS.slice(4)}/${asked.id}/actions`, { ...asked, status: "accepted", friendship: FOX });
    a.no(LIST, 503);
    await a.press("Requests");
    await a.pass(200);
    await a.press("Accept");
    await a.pass(200);
    expect(a.inChat()).toBe(true);
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    await a.press("Friends");
    answer();
    await a.pass(200);
    const words = a.text();
    a.good(LIST, { items: [OWL, FOX] }); // it was not removed
    await a.reconnect();
    const later = a.text();
    a.end();
    expect({ claimed: words.includes(REMOVED), unknown: words.includes(UNKNOWN) }).toEqual({ claimed: false, unknown: true });
    expect(later).not.toContain(REMOVED);
  });

  it("the plain words do not stand beside the same friend when a later list holds them again", async () => {
    const a = await app();
    await a.press("calm_fox");
    const answer = a.held(REMOVE, failed);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    answer();
    await a.pass(200);
    expect(a.text()).toMatch(/calm_fox/);
    a.good(LIST, { items: [FOX, OWL] });
    await a.reconnect();
    const both = a.rowOfFox() && a.text().includes(REMOVED);
    a.end();
    expect(both).toBe(false);
  });

  it("a late 204 after the plain words says nothing again", async () => {
    const a = await app();
    await a.press("calm_fox");
    const answer = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    await a.pass(SAFETY_ANSWER_LIMIT_MS);
    expect(a.text()).toContain(REMOVED);
    await a.press("Settings");
    await a.press("Friends");
    answer();
    await a.pass(200);
    expect(a.text()).not.toContain("calm_fox");
    a.end();
  });
});

describe("Q5 the profile", () => {
  it.each([["fails", true], ["is good", false]])("visited and left while the removal runs, opened again after the success: the offer is there (the read of the requests %s)", async (_, fails) => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.press("calm_fox");
    const answer = a.held(REMOVE, ok);
    await a.remove();
    await a.press("Back");
    await a.profile();
    expect(a.offered()).toBe(false);
    await a.press("Back");
    a.good(LIST, { items: [OWL] });
    answer();
    await a.pass(200);
    if (fails) a.no(REQUESTS, 503);
    await a.press("calm_fox");
    await a.pass(700);
    const offered = a.offered();
    const connected = a.text().includes(CONNECTED);
    a.good(REQUESTS, { items: [OLD] });
    await a.reconnect();
    const later = a.offered();
    a.end();
    expect({ offered, connected, later }).toEqual({ offered: true, connected: false, later: true });
  });

  it("a request sent from the open profile while the removal runs stays, with its line, when the success comes and every read fails", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.press("calm_fox");
    const late = a.held(REMOVE, ok);
    await a.remove();
    a.good(LIST, { items: [OWL] });
    await a.press("Back");
    await a.pass(100);
    await a.profile();
    expect(a.offered()).toBe(true);
    const sending = a.held(ASK, () => jsonResponse(NEW, 201));
    await a.press(DISCOVERY_LABELS.sendRequest);
    a.no(REQUESTS, 503);
    a.no(LIST, 503);
    late(); // while the request itself is still on its way
    await a.pass(200);
    sending();
    await a.pass(200);
    expect(a.sent(ASK)).toBe(1);
    expect(a.offered()).toBe(false);
    expect(a.text()).toMatch(/Friend request sent|You've sent a request/);
    a.end();
  });

  it("a refused request (409) and then the success: with a failing read nothing false is said", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.press("calm_fox");
    const late = a.held(REMOVE, ok);
    await a.remove();
    a.good(LIST, { items: [OWL] });
    await a.press("Back");
    await a.profile();
    a.answers.set(ASK, refused);
    a.no(REQUESTS, 503);
    await a.press(DISCOVERY_LABELS.sendRequest);
    await a.pass(200);
    expect(a.text()).toContain(CONNECTED);
    late();
    await a.pass(200);
    const claims = a.text().includes("You've sent a request");
    a.good(REQUESTS, { items: [OLD] });
    await a.reconnect();
    const later = a.offered();
    a.end();
    expect({ claims, later }).toEqual({ claims: false, later: true });
  });

  it("the friends are read once for each newest accepted request, over many returns", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.profile();
    const start = a.sent(LIST);
    for (let one = 0; one < 5; one += 1) await a.reconnect();
    expect(a.sent(LIST) - start).toBe(5); // the return's own read, nothing more
    a.good(REQUESTS, { items: [{ ...NEW, status: "accepted" }, OLD] });
    const next = a.sent(LIST);
    for (let one = 0; one < 5; one += 1) await a.reconnect();
    expect(a.sent(LIST) - next).toBe(6);
    await a.pass(120_000);
    expect(a.sent(LIST) - next).toBe(6);
    a.end();
  });

  it("the end of the sign-in with the profile open after a removal starts no reads", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } }, true);
    await a.press("calm_fox");
    a.good(LIST, { items: [OWL] });
    await a.remove();
    await a.profile();
    expect(a.offered()).toBe(true);
    const before = [a.sent(LIST), a.sent(REQUESTS)];
    a.scope!.close();
    await a.pass(500);
    const after = [a.sent(LIST), a.sent(REQUESTS)];
    a.end();
    expect(after).toEqual(before);
  });

  it("a second friendship removed as well: the kept requests of both are out", async () => {
    const a = await app({ [REQUESTS]: { items: [OLD] } });
    await a.press("calm_fox");
    a.good(LIST, { items: [OWL] });
    await a.remove();
    a.good(LIST, { items: [FOX_AGAIN, OWL] });
    a.good(REQUESTS, { items: [{ ...NEW, status: "accepted" }, OLD] });
    await a.reconnect();
    await a.press("calm_fox");
    const answer = a.held(`DELETE /v1/friendships/${THIRD}`, ok);
    await a.remove();
    await a.press("Back");
    await a.profile();
    expect(a.offered()).toBe(false);
    a.no(LIST, 503);
    a.no(REQUESTS, 503);
    answer();
    await a.pass(200);
    expect(a.offered()).toBe(true);
    a.end();
  });
});
