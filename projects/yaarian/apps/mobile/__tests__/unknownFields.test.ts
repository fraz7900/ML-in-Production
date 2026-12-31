// T-042 (D-260): the app drops unknown keys in server replies and events, at every depth, before the strict check.
// The tables below cover every ApiClient method, call adapter method, REST path and event type; a new one fails here.
import { SERVER_EVENT_TYPES, ServerEvent, ServerEventV2 } from "@yaarian/shared";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { z } from "zod";

import { ApiClient } from "../src/api/client";
import { PATHS } from "../src/api/endpoints";
import { createCallApi, createPracticeCallApi, type CallApi, type PracticeCallApi } from "../src/calls/callApi";
import { EventBus, type BusEvent } from "../src/events/bus";
import { connectEvents, type SocketStatus } from "../src/events/eventSocket";
import { parseServerFrame, parseServerFrameV2 } from "../src/events/serverEvents";
import { createPracticeApi, type PracticeApi } from "../src/practice/practiceApi";
import * as serverData from "../src/serverData";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { CALL_ID, FRIEND, FRIENDSHIP, INSTALL_ID, ME, TOKEN, jsonResponse, makeCall, makeMessage, makeRequest } from "../test-support/fixtures";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { memoryStorage } from "../test-support/storageFakes";

type Path = readonly (string | number)[];
type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);

/** Every value inside `value` with its path, the root first. */
function walk(value: unknown, path: Path = []): { path: Path; value: unknown }[] {
  const entries: [string | number, unknown][] = Array.isArray(value)
    ? value.map((item, index) => [index, item])
    : isNode(value)
      ? Object.entries(value)
      : [];
  return [{ path, value }, ...entries.flatMap(([key, item]) => walk(item, [...path, key]))];
}

const REMOVE = Symbol("remove");

/** A copy of `value` with the value at `path` replaced by `change(it)`; `REMOVE` drops the key. */
function changed(value: unknown, path: Path, change: (found: unknown) => unknown): unknown {
  const [head, ...rest] = path;
  if (head === undefined) return change(value);
  if (Array.isArray(value)) return value.map((item, index) => (index === head ? changed(item, rest, change) : item));
  return Object.fromEntries(
    Object.entries(value as Node).flatMap(([key, item]) => {
      if (key !== head) return [[key, item]];
      const next = changed(item, rest, change);
      return next === REMOVE ? [] : [[key, next]];
    }),
  );
}

/** Keys no contract has, named like private data; `__proto__` is an own property here, as JSON.parse makes it. */
const EXTRAS: Node = {
  email: "leak@example.test",
  ip: "203.0.113.7",
  zzzFuture: { email: "nested@example.test", list: [{ ip: "198.51.100.9" }] },
  ["__proto__"]: { phone: "leak-proto@example.test" },
};
const LEAKS = /example\.test|203\.0\.113|198\.51\.100|zzzFuture/;

const withExtras = (node: unknown): unknown => Object.fromEntries([...Object.entries(node as Node), ...Object.entries(EXTRAS)]);

const nodePaths = (value: unknown): Path[] => walk(value).filter((found) => isNode(found.value)).map((found) => found.path);

/** Extra keys at every object, deepest first, so that earlier paths stay valid. */
const everywhere = (value: unknown): unknown =>
  [...nodePaths(value)].reverse().reduce<unknown>((current, path) => changed(current, path, withExtras), value);

function wrongType(value: unknown): unknown {
  if (typeof value === "string") return 7;
  if (typeof value === "number") return "1";
  if (typeof value === "boolean") return "true";
  if (value === null) return 7;
  return Array.isArray(value) ? {} : [];
}

/** Every required key removed and every value given a wrong type, one change at a time. */
function breakages(reply: unknown, optional: readonly string[] = []): [string, unknown][] {
  return walk(reply)
    .filter((found) => found.path.length > 0)
    .flatMap(({ path }) => {
      const name = path.join(".");
      const removed: [string, unknown][] =
        typeof path[path.length - 1] === "string" && !optional.includes(name)
          ? [[`without ${name}`, changed(reply, path, () => REMOVE)]]
          : [];
      return [...removed, [`wrong type at ${name}`, changed(reply, path, wrongType)] as [string, unknown]];
    });
}

const NOW = Date.parse("2026-12-16T12:00:00.000Z");

function clientFor(body: unknown, urls: string[] = [], status = 200): ApiClient {
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    return jsonResponse(body, status);
  }) as unknown as typeof fetch;
  return new ApiClient({ baseUrl: "https://api.example.invalid", getToken: () => TOKEN, fetchImpl });
}

const profile = { accountId: FRIEND, handle: "chai_lover", interests: ["cricket"], languages: ["ur"] };
const request = makeRequest({ introPromptId: "practise_language", introLanguage: "ur" });
const message = makeMessage("A", "2026-12-16T12:00:00.000Z");
const friendship = {
  id: FRIENDSHIP,
  friend: FRIEND,
  friendHandle: "chai_lover",
  since: "2026-12-16T09:00:00.000Z",
  opener: { askedBy: FRIEND, introPromptId: "ask_tea" },
};
const consent = { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true, revision: 3 };
const receipt = `cr1_${"a".repeat(341)}A`;
const offer = { friendshipId: FRIENDSHIP, mine: true, mutual: false, warmedUp: true, receipt };
const settings = { receiveCalls: true, quietHours: { startUtcMinute: 1320, endUtcMinute: 360 }, revision: 2 };
const settingsInput = { receiveCalls: true, quietHours: null };
const consentInput = { friendshipId: FRIENDSHIP, enabled: true };

interface ReplyCase {
  run: (client: ApiClient) => Promise<unknown>;
  reply: unknown;
  /** Key paths the contract lets the server leave out. */
  optional?: readonly string[];
}

const REPLIES: Record<string, ReplyCase> = {
  register: {
    run: (c) => c.register({ installId: INSTALL_ID, clientVersion: "1.0.0", handle: "chai_lover", declaredAdult: true, acceptedTermsVersion: "2026-12-16" }),
    reply: { accountId: ME, handle: "chai_lover", sessionToken: TOKEN, expiresAt: "2099-01-01T00:00:00.000Z", ageAssurance: "declared" },
  },
  renewSession: {
    run: (c) => c.renewSession(),
    reply: { expiresAt: "2099-02-01T00:00:00.000Z" },
  },
  deleteAccount: { run: (c) => c.deleteAccount(), reply: { eraseBy: "2027-01-24T12:00:00.000Z" } },
  getAccountStatus: { run: (c) => c.getAccountStatus(), reply: { status: "suspended", until: "2026-12-30T10:00:00.000Z", reason: "spam" } },
  discover: { run: (c) => c.discover({ languages: ["ur"] }), reply: { items: [profile, { ...profile, accountId: ME }], nextCursor: null } },
  getCatalog: { run: (c) => c.getCatalog(), reply: { interests: ["cricket"], languages: ["ur"] } },
  getMyProfile: { run: (c) => c.getMyProfile(), reply: profile },
  getProfile: { run: (c) => c.getProfile(FRIEND as never), reply: profile },
  saveMyProfile: { run: (c) => c.saveMyProfile({ interests: [], languages: ["ur"] }), reply: profile },
  sendFriendRequest: { run: (c) => c.sendFriendRequest({ to: FRIEND, introPromptId: "hi_connect" }), reply: request },
  listFriendRequests: { run: (c) => c.listFriendRequests(), reply: { items: [request] } },
  actOnFriendRequest: {
    run: (c) => c.actOnFriendRequest({ requestId: request.id, action: "accept" }),
    reply: { ...request, status: "accepted", friendship: { ...friendship, friend: request.from } },
    optional: ["friendship", "friendship.opener"],
  },
  listFriends: { run: (c) => c.listFriends(), reply: { items: [friendship] }, optional: ["items.0.opener"] },
  listMessages: { run: (c) => c.listMessages(FRIENDSHIP as never), reply: { items: [message] } },
  sendMessage: { run: (c) => c.sendMessage({ friendshipId: FRIENDSHIP, text: "hi" }), reply: message },
  getCallConsent: { run: (c) => c.getCallConsent(FRIENDSHIP as never), reply: consent, optional: ["revision"] },
  setCallConsent: { run: (c) => c.setCallConsent(consentInput), reply: consent, optional: ["revision"] },
  getCallConsentOffer: { run: (c) => c.getCallConsentOffer(FRIENDSHIP as never), reply: offer },
  setCallConsentOffer: { run: (c) => c.setCallConsentOffer(consentInput), reply: offer },
  confirmCallConsent: { run: (c) => c.confirmCallConsent(FRIENDSHIP as never, receipt as never), reply: { revision: 1 } },
  getCallSettings: { run: (c) => c.getCallSettings(), reply: settings, optional: ["revision"] },
  setCallSettings: { run: (c) => c.setCallSettings(settingsInput), reply: settings, optional: ["revision"] },
};

/** 204 endpoints: there is no body to read. */
const NO_BODY: Record<string, (client: ApiClient) => Promise<unknown>> = {
  deleteSession: (c) => c.deleteSession(),
  block: (c) => c.block({ accountId: FRIEND }),
  unfriend: (c) => c.unfriend(FRIENDSHIP as never, () => undefined),
  report: (c) => c.report({ targetAccountId: FRIEND, context: "profile", category: "spam_or_scam" }),
};

const callApi = (client: ApiClient) => createCallApi(client, { environment: "production", now: () => NOW });

const accepted = makeCall({ state: "accepted" });
const MARKED = ["acceptedByThisSession"];

const CALL_REPLIES: Record<keyof CallApi, ReplyCase> = {
  createCall: { run: (c) => callApi(c).createCall(FRIENDSHIP), reply: makeCall() },
  getCall: { run: (c) => callApi(c).getCall(CALL_ID), reply: { ...accepted, acceptedByThisSession: true }, optional: MARKED },
  act: { run: (c) => callApi(c).act(CALL_ID, "accept"), reply: { ...accepted, acceptedByThisSession: false }, optional: MARKED },
  fetchRoomToken: {
    run: (c) => callApi(c).fetchRoomToken(CALL_ID),
    reply: { token: "aaa.bbb.ccc", serverUrl: "wss://lk.example.invalid", expiresAt: "2026-12-16T12:00:30.000Z" },
  },
};

const EVENT_ID = `evt_${"H".repeat(22)}`;
const ringing = makeCall();
const callEvent = (type: string) => ({ event: { type, callId: CALL_ID } });
const talkRequest = {
  id: `treq_${"T".repeat(22)}`, kind: "practice", requester: FRIEND, recipient: ME, language: "ur", promptId: "practice_short",
  status: "pending", createdAt: "2026-12-16T12:00:00.000Z", expiresAt: "2026-12-16T12:01:00.000Z",
};

const practiceApi = (client: ApiClient) => createPracticeApi(client);
const talkCreate = { kind: "practice", to: FRIEND, language: "ur", promptId: "practice_short", idempotencyKey: INSTALL_ID };

const PRACTICE_REPLIES: Record<keyof PracticeApi, ReplyCase> = {
  create: { run: (c) => practiceApi(c).create(talkCreate), reply: { ...talkRequest, requester: ME, recipient: FRIEND } },
  list: { run: (c) => practiceApi(c).list(), reply: { items: [talkRequest] } },
  one: { run: (c) => practiceApi(c).one(talkRequest.id), reply: talkRequest },
  act: { run: (c) => practiceApi(c).act(talkRequest.id, "cancel"), reply: talkRequest },
  // `requestsOn` may be missing: a server from before the switch (S6e1).
  ownState: { run: (c) => practiceApi(c).ownState(), reply: { state: "ready", requestsOn: true }, optional: ["requestsOn"] },
  setRequests: { run: (c) => practiceApi(c).setRequests(true), reply: { state: "ready", requestsOn: true }, optional: ["requestsOn"] },
};

const practiceCall = {
  id: CALL_ID, kind: "practice", requestId: talkRequest.id, caller: FRIEND, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z", acceptedByThisSession: true,
};

const PRACTICE_CALL_REPLIES: Record<keyof PracticeCallApi, ReplyCase> = {
  accept: { run: (c) => createPracticeCallApi(c).accept(talkRequest.id), reply: practiceCall, optional: MARKED },
  get: { run: (c) => createPracticeCallApi(c).get(CALL_ID), reply: practiceCall, optional: MARKED },
  end: { run: (c) => createPracticeCallApi(c).end(CALL_ID), reply: practiceCall, optional: MARKED },
};

// The practice adapters share method names with the others (`act`, `get`, `end`): prefixed, so that no row replaces another.
const prefixed = (prefix: string, table: Record<string, ReplyCase>) =>
  Object.entries(table).map(([name, reply]): [string, ReplyCase] => [`${prefix} ${name}`, reply]);
const ALL_REPLIES: [string, ReplyCase][] = [
  ...Object.entries({ ...REPLIES, ...CALL_REPLIES }),
  ...prefixed("practice", PRACTICE_REPLIES),
  ...prefixed("practice call", PRACTICE_CALL_REPLIES),
];

interface EventCase {
  event: Node;
  optional?: readonly string[];
}

const EVENTS: Record<string, EventCase> = {
  "friend.request.received": { event: { type: "friend.request.received", request } },
  "friend.request.updated": { event: { type: "friend.request.updated", request } },
  "talk.request.received": { event: { type: "talk.request.received", request: talkRequest } },
  "talk.request.updated": { event: { type: "talk.request.updated", request: { ...talkRequest, status: "closed" } } },
  "chat.message": { event: { type: "chat.message", message } },
  "consent.updated": { event: { type: "consent.updated", state: consent }, optional: ["state.revision"] },
  "call_settings.updated": { event: { type: "call_settings.updated", settings }, optional: ["settings.revision"] },
  "call.ringing": { event: { type: "call.ringing", call: ringing } },
  "call.accepted": callEvent("call.accepted"),
  "call.declined": callEvent("call.declined"),
  "call.expired": callEvent("call.expired"),
  "call.cancelled": callEvent("call.cancelled"),
  "call.ended": { event: { type: "call.ended", callId: CALL_ID, reason: "hangup" } },
  "block.applied": { event: { type: "block.applied", accountId: FRIEND } },
  error: { event: { type: "error", code: "internal", refEventId: EVENT_ID }, optional: ["refEventId"] },
};

const VERSIONS = [
  { v: 1, parse: parseServerFrame as (data: unknown) => unknown, cases: EVENTS, schema: ServerEvent },
  {
    v: 2,
    parse: parseServerFrameV2 as (data: unknown) => unknown,
    cases: { ...EVENTS, "consent.updated": { event: { type: "consent.updated", offer } } } as Record<string, EventCase>,
    schema: ServerEventV2,
  },
];

const eventRows = VERSIONS.flatMap(({ v, parse, cases }) =>
  Object.entries(cases).map(([type, found]) => ({ name: `v${v} ${type}`, parse, optional: found.optional, frame: { v, eventId: EVENT_ID, ...found.event } as Node })),
);

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("the tables cover everything the app reads from the server", () => {
  it("has a row for every case of every table", () => {
    const tables = [REPLIES, CALL_REPLIES, PRACTICE_REPLIES, PRACTICE_CALL_REPLIES];
    const cases = tables.reduce((sum, table) => sum + Object.keys(table).length, 0);
    expect(new Set(ALL_REPLIES.map(([name]) => name)).size).toBe(cases);
  });

  it("has a case for every ApiClient endpoint method", () => {
    const transport = ["constructor", "forSession", "request", "send"];
    const client = clientFor({}) as unknown as Node;
    const own = Object.getOwnPropertyNames(client).filter((name) => typeof client[name] === "function");
    const methods = [...Object.getOwnPropertyNames(ApiClient.prototype), ...own].filter((name) => !transport.includes(name));
    expect(methods.sort()).toEqual([...Object.keys(REPLIES), ...Object.keys(NO_BODY)].sort());
  });

  it("has a case for every call adapter method", () => {
    const methods = Object.keys(callApi(clientFor({})));
    expect(methods.sort()).toEqual(Object.keys(CALL_REPLIES).sort());
  });

  it("has a case for every practice adapter method", () => {
    const methods = Object.keys(practiceApi(clientFor({})));
    expect(methods.sort()).toEqual(Object.keys(PRACTICE_REPLIES).sort());
    expect(Object.keys(createPracticeCallApi(clientFor({}))).sort()).toEqual(Object.keys(PRACTICE_CALL_REPLIES).sort());
  });

  it("requests every REST path (the events path is the socket)", async () => {
    const urls: string[] = [];
    for (const { run, reply } of Object.values({ ...REPLIES, ...PRACTICE_REPLIES })) await run(clientFor(reply, urls));
    for (const run of Object.values(NO_BODY)) await run(clientFor(undefined, urls, 204));
    const paths = urls.map((url) => new URL(url).pathname);
    const unrequested = Object.entries(PATHS)
      .filter(([name]) => name !== "events")
      .filter(([, path]) => {
        const pattern = new RegExp(`^${typeof path === "function" ? (path as (id: string) => string)("[^/]+") : path}$`);
        return !paths.some((requested) => pattern.test(requested));
      });
    expect(unrequested).toEqual([]);
  });

  it("has a case for every event type of both protocol versions", () => {
    for (const { cases, schema } of VERSIONS) {
      const inSchema = (schema.options as unknown as { shape: { type: { value: string } } }[]).map((option) => option.shape.type.value);
      expect(Object.keys(cases).sort()).toEqual(inSchema.sort());
      expect(Object.keys(cases).sort()).toEqual([...SERVER_EVENT_TYPES].sort());
    }
  });
});

describe.each(ALL_REPLIES)("%s reply", (_name, { run, reply, optional }) => {
  it("parses as before with extra keys at every depth, and keeps no trace of them", async () => {
    const clean = await run(clientFor(reply));
    for (const path of nodePaths(reply)) {
      const result = await run(clientFor(changed(reply, path, withExtras)));
      expect(result).toStrictEqual(clean);
      expect(JSON.stringify(result)).not.toMatch(LEAKS);
    }
    await expect(run(clientFor(everywhere(reply)))).resolves.toStrictEqual(clean);
  });

  it("is still refused with a required key missing or a wrong type, with and without extra keys", async () => {
    const broken = breakages(reply, optional);
    expect(broken.length).toBeGreaterThan(0);
    for (const [change, body] of broken) {
      for (const sent of isNode(body) ? [body, everywhere(body)] : [body]) {
        const outcome = await run(clientFor(sent)).then(
          () => "accepted",
          () => "refused",
        );
        expect([change, outcome]).toEqual([change, "refused"]);
      }
    }
  });
});

describe.each(eventRows)("$name event", ({ frame, parse, optional }) => {
  it("parses as before with extra keys at every depth, and keeps no trace of them", () => {
    const clean = parse(JSON.stringify(frame));
    expect(clean).toStrictEqual({ kind: "event", event: frame });
    for (const path of nodePaths(frame)) expect(parse(JSON.stringify(changed(frame, path, withExtras)))).toStrictEqual(clean);
    expect(parse(JSON.stringify(everywhere(frame)))).toStrictEqual(clean);
  });

  it("is still not delivered with a required key missing or a wrong type", () => {
    for (const [change, body] of breakages(frame, optional)) {
      for (const sent of [body, everywhere(body)]) {
        const { kind } = parse(JSON.stringify(sent)) as { kind: string };
        expect([change, kind === "event"]).toEqual([change, false]);
      }
    }
  });
});

describe("rules that span fields still hold after dropping", () => {
  it.each([
    ["mutual consent without my own", "getCallConsent", { ...consent, mine: false }],
    ["consent before warm-up", "getCallConsent", { ...consent, mutual: false, warmedUp: false }],
    ["an offer mutual without my own", "getCallConsentOffer", { ...offer, mine: false, mutual: true }],
    ["an offer for another friendship", "getCallConsentOffer", { ...offer, friendshipId: `fshp_${"Z".repeat(22)}` }],
    ["a request to oneself", "sendFriendRequest", { ...request, to: request.from }],
    ["a missing intro placeholder", "sendFriendRequest", { ...request, introPromptId: "shared_interest" }],
    ["equal quiet-hour ends", "getCallSettings", { ...settings, quietHours: { startUtcMinute: 5, endUtcMinute: 5 } }],
    ["a room server that is not wss", "fetchRoomToken", { token: "a.b.c", serverUrl: "ws://lk.example.invalid", expiresAt: "2026-12-16T12:00:30.000Z" }],
    ["a friendship whose friend is not the sender", "actOnFriendRequest", { ...request, status: "accepted", friendship: { ...friendship, friend: request.to } }],
  ])("%s is refused with extra keys present", async (_name, method, body) => {
    const { run } = Object.fromEntries(ALL_REPLIES)[method]!;
    await expect(run(clientFor(everywhere(body)))).rejects.toBeDefined();
  });

  it("a call.ringing event for a call that is not ringing is not delivered", () => {
    const frame = { v: 1, eventId: EVENT_ID, type: "call.ringing", call: makeCall({ state: "accepted" }) };
    expect(parseServerFrame(JSON.stringify(everywhere(frame)))).toStrictEqual({ kind: "ignored" });
  });

  it("acceptedByThisSession is still refused on a call that is not accepted", async () => {
    const body = everywhere({ ...makeCall(), acceptedByThisSession: true });
    await expect(callApi(clientFor(body)).getCall(CALL_ID)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("an unknown value in a known field stays an error", () => {
    const frame = { v: 1, eventId: EVENT_ID, type: "call.ended", callId: CALL_ID, reason: "kicked" };
    expect(parseServerFrame(JSON.stringify(everywhere(frame)))).toStrictEqual({ kind: "ignored" });
  });

  it("an error body with an extra key stays `internal`", async () => {
    const error = await clientFor({ error: "conflict", zzzFuture: 1 }, [], 409).getMyProfile().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "internal", status: 409 });
  });
});

describe("values that the reply tables do not hold are still checked", () => {
  const plain = Object.fromEntries(Object.entries(request).filter(([key]) => key !== "introLanguage"));
  const byInterest = { ...plain, introPromptId: "shared_interest", introInterest: "cricket" };
  const forbidden = { ...byInterest, introPromptId: "hi_connect" };
  const requestFrame = (v: number, sent: unknown) => ({ v, eventId: EVENT_ID, type: "friend.request.updated", request: sent });

  it("keeps an interest prompt and refuses an interest on a prompt without one", async () => {
    const listed = clientFor(everywhere({ items: [byInterest] })).listFriendRequests();
    await expect(listed).resolves.toStrictEqual({ items: [byInterest] });
    await expect(clientFor(everywhere({ items: [forbidden] })).listFriendRequests()).rejects.toMatchObject({ code: "invalid_response" });
    for (const { v, parse } of VERSIONS) {
      const frame = requestFrame(v, byInterest);
      expect(parse(JSON.stringify(everywhere(frame)))).toStrictEqual({ kind: "event", event: frame });
      expect(parse(JSON.stringify(everywhere(requestFrame(v, forbidden))))).toStrictEqual({ kind: "ignored" });
    }
  });

  it("keeps a next cursor and refuses an invalid one", async () => {
    const body = { items: [profile], nextCursor: "abc" };
    await expect(clientFor(everywhere(body)).discover({ languages: ["ur"] })).resolves.toStrictEqual(body);
    const invalid = clientFor(everywhere({ ...body, nextCursor: " " })).discover({ languages: ["ur"] });
    await expect(invalid).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("refuses a settings revision of zero in replies and events", async () => {
    const zero = { ...settings, revision: 0 };
    await expect(clientFor(everywhere(zero)).getCallSettings()).rejects.toMatchObject({ code: "invalid_response" });
    await expect(clientFor(everywhere(zero)).setCallSettings(settingsInput)).rejects.toMatchObject({ code: "invalid_response" });
    for (const { v, parse } of VERSIONS) {
      const frame = { v, eventId: EVENT_ID, type: "call_settings.updated", settings: zero };
      expect(parse(JSON.stringify(everywhere(frame)))).toStrictEqual({ kind: "ignored" });
    }
  });
});

describe("an unknown event type", () => {
  it("leaves the socket open, and the next known event is handled", () => {
    const events: unknown[] = [];
    const statuses: SocketStatus[] = [];
    const socket = {
      protocol: "yaarian.v1",
      onopen: null as (() => void) | null,
      onmessage: null as ((m: { data: unknown }) => void) | null,
      onclose: null as (() => void) | null,
      onerror: null as (() => void) | null,
      close: jest.fn(),
    };
    const stop = connectEvents({ url: "wss://x.invalid/v1/events", token: TOKEN, onEvent: (e) => events.push(e), onStatus: (s) => statuses.push(s), createSocket: () => socket });
    socket.onopen!();
    socket.onmessage!({ data: JSON.stringify({ v: 1, eventId: EVENT_ID, type: "club.invited", club: { name: "x" } }) });
    expect(socket.close).not.toHaveBeenCalled();
    socket.onmessage!({ data: JSON.stringify({ v: 1, eventId: EVENT_ID, type: "call.accepted", callId: CALL_ID, zzzFuture: 1 }) });
    expect(events).toStrictEqual([{ v: 1, eventId: EVENT_ID, type: "call.accepted", callId: CALL_ID }]);
    expect(statuses).toEqual(["connecting", "open"]);
    stop();
  });
});

describe("a dropped key named like private data", () => {
  const consoleSpies = () => (["log", "info", "warn", "error", "debug"] as const).map((method) => jest.spyOn(console, method).mockImplementation(() => undefined));
  const expectSilent = (spies: ReturnType<typeof consoleSpies>) => {
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  };

  it.each(ALL_REPLIES)("%s reply writes nothing to the console, accepted or refused", async (_name, { run, reply, optional }) => {
    const spies = consoleSpies();
    await run(clientFor(everywhere(reply)));
    for (const [, body] of breakages(reply, optional)) await run(clientFor(everywhere(body))).catch(() => undefined);
    expectSilent(spies);
  });

  it.each(eventRows)("$name event writes nothing to the console, delivered or refused", ({ frame, parse, optional }) => {
    const spies = consoleSpies();
    parse(JSON.stringify(everywhere(frame)));
    for (const [, body] of breakages(frame, optional)) parse(JSON.stringify(everywhere(body)));
    expectSilent(spies);
  });

  it("the room token is in no error and no log when its reply is refused", async () => {
    const spies = consoleSpies();
    const reply = CALL_REPLIES.fetchRoomToken.reply as Node;
    const refused: [string, unknown][] = [
      ["invalid_response", { ...reply, serverUrl: "ws://lk.example.invalid" }],
      ["lifetime", { ...reply, expiresAt: "2026-12-16T12:05:00.000Z" }],
    ];
    for (const [kind, body] of refused) {
      const error = await callApi(clientFor(everywhere(body))).fetchRoomToken(CALL_ID).catch((e: unknown) => e);
      expect(error).toMatchObject({ kind });
      const { message: text, stack, ...fields } = error as Error;
      expect(`${text}${stack}${JSON.stringify(fields)}`).not.toMatch(/aaa\.bbb\.ccc|leak@|zzzFuture/);
    }
    expectSilent(spies);
  });

  it("reaches no store, no view state, no subscriber and no log", async () => {
    const spies = consoleSpies();
    const storage = memoryStorage();
    const client = clientFor(everywhere(REPLIES.register!.reply));
    const app = new AuthController(new SessionStore(storage, () => INSTALL_ID), (body) => client.register(body));
    await app.load();
    await app.register(REGISTER_FORM);
    await app.settled();
    expect(app.getView().state.kind).toBe("signedIn");
    expect(storage.data.size).toBeGreaterThan(1);
    expect(JSON.stringify([...storage.data])).not.toMatch(LEAKS);
    expect(JSON.stringify(app.getView())).not.toMatch(LEAKS);

    const bus = new EventBus();
    const seen: BusEvent[] = [];
    bus.subscribe((event) => seen.push(event));
    const parsed = parseServerFrame(JSON.stringify(everywhere({ v: 1, eventId: EVENT_ID, type: "chat.message", message })));
    if (parsed.kind === "event") bus.publish(parsed.event);
    expect(seen).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toMatch(LEAKS);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("is not named by the error of a reply that is refused anyway", async () => {
    const spies = consoleSpies();
    const body = everywhere({ accountId: FRIEND, handle: 7 });
    const error = await clientFor(body).getMyProfile().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "invalid_response" });
    const { message: text, stack, ...fields } = error as Error;
    expect(`${text}${stack}${JSON.stringify(fields)}`).not.toMatch(/leak@|203\.0\.113|zzzFuture|email/);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

/** Schema nodes the dropping cannot handle, or that the fixture never reaches (so extra keys are never tried there). */
function gaps(schema: z.core.$ZodType, value: unknown, path = "$"): string[] {
  const def = schema._zod.def as unknown as {
    type: string;
    shape: Record<string, z.core.$ZodType>;
    catchall?: z.core.$ZodType;
    element: z.core.$ZodType;
    innerType: z.core.$ZodType;
    in: z.core.$ZodType;
    discriminator?: string;
    options: z.core.$ZodType[];
  };
  switch (def.type) {
    case "object":
      if (def.catchall?._zod.def.type !== "never") return [`${path}: not a strict object`];
      if (!isNode(value)) return [`${path}: no object in the fixture`];
      return Object.entries(def.shape).flatMap(([key, child]) => gaps(child, value[key], `${path}.${key}`));
    case "array":
      return Array.isArray(value) && value.length > 0
        ? value.flatMap((item, index) => gaps(def.element, item, `${path}.${index}`))
        : [`${path}: no list item in the fixture`];
    case "optional":
    case "nullable":
      return gaps(def.innerType, value, path);
    case "pipe":
      return ["string", "object"].includes(def.in._zod.def.type) ? gaps(def.in, value, path) : [`${path}: unsupported pipe`];
    case "union": {
      const { discriminator } = def;
      if (discriminator === undefined) return [`${path}: unsupported plain union`];
      const option = def.options.find((candidate) => {
        const field = (candidate._zod.def as z.core.$ZodObjectDef).shape[discriminator]!;
        return isNode(value) && z.core.safeParse(field, value[discriminator]).success;
      });
      return option === undefined ? [`${path}: no union option for the fixture`] : gaps(option, value, path);
    }
    case "string":
    case "number":
    case "boolean":
    case "enum":
    case "literal":
      return [];
    default:
      return [`${path}: unsupported ${def.type}`];
  }
}

describe("every schema the app reads can be handled", () => {
  it.each(ALL_REPLIES)("%s uses only handled constructs, and its fixture reaches every object", async (_name, { run, reply }) => {
    const spy = jest.spyOn(serverData, "parseServerData");
    await run(clientFor(reply));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(gaps(spy.mock.calls[0]![0], reply)).toEqual([]);
  });

  it.each(eventRows)("$name uses only handled constructs, and its fixture reaches every object", ({ frame }) => {
    expect(gaps(frame.v === 1 ? ServerEvent : ServerEventV2, frame)).toEqual([]);
  });

  it("the check itself reports what it cannot handle", () => {
    const item = z.strictObject({ a: z.string() });
    expect(gaps(z.union([item, z.strictObject({ b: z.string() })]), { a: "x" })).toEqual(["$: unsupported plain union"]);
    expect(gaps(z.record(z.string(), item), {})).toEqual(["$: unsupported record"]);
    expect(gaps(z.strictObject({ list: z.array(item) }), { list: [] })).toEqual(["$.list: no list item in the fixture"]);
    expect(gaps(z.strictObject({ inner: item.nullable() }), { inner: null })).toEqual(["$.inner: no object in the fixture"]);
    expect(gaps(z.looseObject({}), {})).toEqual(["$: not a strict object"]);
  });

  it("a plain union of objects is not guessed: an extra key there is still refused", () => {
    const union = z.union([z.strictObject({ a: z.string() }), z.strictObject({ a: z.string(), b: z.string().optional() })]);
    expect(serverData.parseServerData(union, { a: "1", b: "2" })).toStrictEqual({ ok: true, data: { a: "1", b: "2" } });
    expect(serverData.parseServerData(union, { a: "1", b: "2", x: 1 })).toStrictEqual({ ok: false });
  });

  it("walks into the input of a transform: unknown keys are dropped there, the known part stays strict", () => {
    const schema = z.strictObject({ a: z.string() }).transform(({ a }) => ({ upper: a.toUpperCase() }));
    expect(serverData.parseServerData(schema, { a: "x", extra: 1 })).toStrictEqual({ ok: true, data: { upper: "X" } });
    expect(serverData.parseServerData(schema, { a: 7, extra: 1 })).toStrictEqual({ ok: false });
  });
});

describe("server data is read in one place", () => {
  const root = join(__dirname, "../src");

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
  }

  /** Files with a matching call, found with the TypeScript parser so that comments and layout cannot hide one. */
  function filesCalling(matches: (name: string, args: ts.NodeArray<ts.Expression>) => boolean): string[] {
    return sourceFiles(root).filter((file) => {
      const visit = (node: ts.Node): boolean =>
        (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && matches(node.expression.name.text, node.arguments)) ||
        (ts.forEachChild(node, (child) => visit(child) || undefined) ?? false);
      return visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true));
    }).map((file) => relative(root, file));
  }

  it("only the API client reads a response body", () => {
    expect(filesCalling((name) => name === "json" || name === "text")).toEqual(["api/client.ts"]);
  });

  it("only the call and practice adapters pass their own reply schemas to the client", () => {
    const sendsSchema = (name: string, args: ts.NodeArray<ts.Expression>) =>
      name === "send" &&
      args.some((arg) => ts.isObjectLiteralExpression(arg) && arg.properties.some((property) => property.name?.getText() === "response"));
    expect(filesCalling(sendsSchema).sort()).toEqual(["calls/callApi.ts", "practice/practiceApi.ts"]);
  });
});

describe("a reply over the length limit is not parsed", () => {
  const rawClient = (text: string) =>
    new ApiClient({
      baseUrl: "https://api.example.invalid",
      getToken: () => TOKEN,
      fetchImpl: (async () => new Response(text, { status: 200 })) as unknown as typeof fetch,
    });
  /** `body` as JSON of exactly `length` characters, padded inside an unknown key. */
  const padded = (body: Node, length: number): string => {
    const empty = JSON.stringify({ ...body, pad: "" });
    return JSON.stringify({ ...body, pad: "a".repeat(length - empty.length) });
  };
  const settingsReply = { receiveCalls: true, quietHours: null };
  const accepted = { v: 1, eventId: EVENT_ID, type: "call.accepted", callId: CALL_ID };

  it("reads a reply up to the limit and refuses a longer one", async () => {
    await expect(rawClient(padded(settingsReply, serverData.MAX_REPLY_CHARS)).getCallSettings()).resolves.toStrictEqual(settingsReply);
    await expect(rawClient(padded(settingsReply, serverData.MAX_REPLY_CHARS + 1)).getCallSettings()).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("reads a frame up to the limit and ignores a longer one", () => {
    expect(parseServerFrame(padded(accepted, serverData.MAX_FRAME_CHARS))).toStrictEqual({ kind: "event", event: accepted });
    expect(parseServerFrame(padded(accepted, serverData.MAX_FRAME_CHARS + 1))).toStrictEqual({ kind: "ignored" });
  });

  /** The longest wire form of `body`: every character of every string and key written as a `\u` escape. */
  const fullyEscaped = (body: unknown): string =>
    JSON.stringify(body).replace(/"(?:[^"\\]|\\.)*"/g, (quoted) => {
      const escaped = Array.from(JSON.parse(quoted) as string, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
      return `"${escaped.join("")}"`;
    });

  it("still reads the largest valid message list and message frame, fully escaped", async () => {
    const longId = "a".repeat(64);
    const largest = { ...message, id: `msg_${longId}`, friendshipId: `fshp_${longId}`, from: `acct_${longId}`, text: "\u0001".repeat(1000) };
    const items = Array.from({ length: 200 }, () => largest);
    await expect(rawClient(fullyEscaped({ items })).listMessages(FRIENDSHIP as never)).resolves.toStrictEqual({ items });
    const frame = { v: 1, eventId: EVENT_ID, type: "chat.message", message: largest };
    expect(parseServerFrame(fullyEscaped(frame))).toStrictEqual({ kind: "event", event: frame });
  });

  it("never walks into an unknown value, however deep", async () => {
    const depth = 100_000;
    const text = `{"receiveCalls":true,"quietHours":null,"deep":${"[".repeat(depth)}${"]".repeat(depth)}}`;
    await expect(rawClient(text).getCallSettings()).resolves.toStrictEqual(settingsReply);
  });
});
