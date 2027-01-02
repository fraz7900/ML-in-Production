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


const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const message = (key: string) => jsonResponse(makeMessage(key, "2026-12-27T00:00:00.000Z", ME));
const ok = () => new Response(null, { status: 204 });
const failed = () => jsonResponse({ error: "internal" }, 503);
const slow = () => jsonResponse({ error: "rate_limited" }, 429);
const send = async (a: Awaited<ReturnType<typeof app>>, key: string, reply: () => Response) => {
  const release = a.held(POST, reply);
  await a.type("hello " + key);
  await a.press("Send");
  return async () => {
    release();
    await a.shown.pass(100);
  };
};

import { ApiError } from "../src/api/errors";

it.each(["12", "21", "34", "43", "3412", "3421"])("release in one turn %s", async order => {
  const a = await app();
  try {
    await a.open();
    const finish: Record<string, () => void> = {};
    const spy = jest.spyOn(a.own, "sendMessage");
    for (const key of [...order].sort()) {
      spy.mockImplementationOnce(() => new Promise((resolve, reject) => {
        finish[key] = () => {
          if (key === "1") reject(new ApiError("rate_limited", 429));
          else if (key === "3") reject(new ApiError("not_friends", 409));
          else resolve(makeMessage("good" + key, "2026-12-27T00:00:00.000Z", ME) as never);
        };
      }));
      await a.type("words " + key);
      await a.press("Send");
    }
    expect(spy).toHaveBeenCalledTimes(order.length);
    for (const key of order) finish[key]!();
    await a.shown.pass(100);
    for (const key of ["2", "4"]) if (order.includes(key)) expect(a.text()).toContain("hello good" + key);
    expect(a.text().includes(errorText("rate_limited"))).toBe(order.endsWith("1"));
    expect(a.text().includes(errorText("not_friends"))).toBe(order.endsWith("3"));
  } finally { a.shown.unmount(); }
});

it.each([true, false])("equal wording, successful send before history recovers %s", async (clear) => {
  const a = await app();
  try {
    a.no(HISTORY, 503);
    await a.open();
    const lost = errorText("internal");
    expect(a.text()).toContain(lost);
    await (await send(a, "lost", failed))();
    expect(a.sent(POST)).toHaveLength(1);
    expect(a.text().split(lost)).toHaveLength(2);
    const succeed = async () => {
      await (await send(a, "again", () => message("again")))();
      expect(a.text()).toContain("hello again");
    };
    if (clear) await succeed();
    expect(a.text().split(lost)).toHaveLength(2);
    a.good(HISTORY, { items: [makeMessage("read", "2026-12-24T00:00:00.000Z", FRIEND)] });
    mockSockets.at(-1)!.onStatus("open");
    await a.shown.pass(200);
    expect(a.text()).toContain("hello read");
    expect(a.text().includes(lost)).toBe(!clear);
    if (!clear) await succeed();
    expect(a.text()).not.toContain(lost);
  } finally { a.shown.unmount(); }
});

it("rebuild during a pending send isolates old and new errors", async () => {
  const a = await app(true);
  try {
    await a.open();
    const old = await send(a, "old", failed);
    await (await send(a, "other", slow))();
    expect(a.text()).toContain(errorText("rate_limited"));
    await a.again();
    await a.open();
    expect(a.text()).not.toContain(errorText("rate_limited"));
    await (await send(a, "new", slow))();
    await old();
    expect(a.text()).not.toContain(errorText("internal"));
    expect(a.text()).toContain(errorText("rate_limited"));
    await (await send(a, "next", () => message("next")))();
    expect(a.text()).toContain("hello next");
    expect(a.text()).not.toContain(errorText("rate_limited"));
  } finally { a.shown.unmount(); }
});
