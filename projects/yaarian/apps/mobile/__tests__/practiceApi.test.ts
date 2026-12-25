// T-041 S7 P1: the words and requests of practice calls. Nothing is shown yet.
import { TalkRefusalCode } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import { ApiError, errorCodeFromBody } from "../src/api/errors";
import { PRACTICE_SCREENS_ENABLED } from "../src/calls/rollout";
import { createPracticeApi, practiceFailure, PRACTICE_ANSWER_LIMIT_MS, type PracticeApi } from "../src/practice/practiceApi";
import { newRequestKey } from "../src/session/installId";
import { errorText } from "../src/viewmodel/errorText";
import { FRIEND, INSTALL_ID, ME, TOKEN, jsonResponse } from "../test-support/fixtures";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
const nativeUuid = (jest.requireMock("expo-crypto") as { randomUUID: jest.Mock }).randomUUID;

const ID = `treq_${"T".repeat(22)}`;
const talkRequest = {
  id: ID, kind: "practice", requester: ME, recipient: FRIEND, language: "ur", promptId: "practice_short",
  status: "pending", createdAt: "2026-12-16T12:00:00.000Z", expiresAt: "2026-12-16T12:01:00.000Z",
} as const;
const choice = { kind: "practice", to: FRIEND, language: "ur", promptId: "practice_short" } as const;

function harness(respond: (init: RequestInit) => Response | Promise<Response>) {
  const seen: { method: string; path: string; body: unknown; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    seen.push({ method: init.method!, path: new URL(url).pathname, body, init });
    return await respond(init);
  }) as unknown as typeof fetch;
  const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  return { seen, api: createPracticeApi(client) };
}

const failureOf = async (promise: Promise<unknown>): Promise<unknown> => await promise.then(() => "resolved", (error: unknown) => error);

const calls: readonly [string, (api: PracticeApi) => Promise<unknown>][] = [
  ["create", (api) => api.create({ ...choice, idempotencyKey: INSTALL_ID })],
  ["list", (api) => api.list()],
  ["one", (api) => api.one(ID)],
  ["action", (api) => api.act(ID, "cancel")],
  ["own state", (api) => api.ownState()],
];

describe("the five words of a refusal", () => {
  const texts: Record<TalkRefusalCode, string> = {
    not_available: "A practice call isn't possible right now.",
    email_not_confirmed: "Confirm your email to ask for practice calls and to be asked.",
    practice_off: "Practice calls are not available to you right now.",
    day_limit: "You have asked often in the last 24 hours. Please try again later.",
    person_limit: "You have already asked this person in the last 24 hours. Please try again later.",
  };

  it.each(TalkRefusalCode.options)("%s passes the decoder and has its own text", (word) => {
    expect(errorCodeFromBody({ error: word })).toBe(word);
    expect(errorText(word)).toBe(texts[word]);
  });

  it("refuses an unknown word, and a known word with an extra field", () => {
    expect(errorCodeFromBody({ error: "week_limit" })).toBe("internal");
    expect(errorCodeFromBody({ error: "day_limit", retryAt: "soon" })).toBe("internal");
  });
});

describe("requests", () => {
  it("creates with 201 and with a repeat's 200, sending exactly the contract's body", async () => {
    for (const status of [201, 200]) {
      const { api, seen } = harness(() => jsonResponse(talkRequest, status));
      await expect(api.create({ ...choice, idempotencyKey: INSTALL_ID })).resolves.toEqual(talkRequest);
      expect(seen[0]).toMatchObject({ method: "POST", path: "/v1/talk-requests", body: { ...choice, idempotencyKey: INSTALL_ID } });
    }
  });

  it("reads the list, one request and the own state", async () => {
    const list = harness(() => jsonResponse({ items: [talkRequest] }));
    await expect(list.api.list()).resolves.toEqual([talkRequest]);
    expect(list.seen[0]).toMatchObject({ method: "GET", path: "/v1/talk-requests" });
    const one = harness(() => jsonResponse(talkRequest));
    await expect(one.api.one(ID)).resolves.toEqual(talkRequest);
    expect(one.seen[0]).toMatchObject({ method: "GET", path: `/v1/talk-requests/${ID}` });
    const own = harness(() => jsonResponse({ state: "email_not_confirmed", requestsOn: false }));
    await expect(own.api.ownState()).resolves.toEqual({ state: "email_not_confirmed", requestsOn: false });
    expect(own.seen[0]).toMatchObject({ method: "GET", path: "/v1/me/practice" });
  });

  it.each(["decline", "cancel"] as const)("sends %s with the id in the path and in the body", async (action) => {
    const { api, seen } = harness(() => jsonResponse(talkRequest));
    await api.act(ID, action);
    expect(seen[0]).toMatchObject({ method: "POST", path: `/v1/talk-requests/${ID}/actions`, body: { requestId: ID, action } });
  });

  it("drops a field of a newer server from a request, and logs nothing", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => jest.spyOn(console, method));
    const newer = { ...talkRequest, note: "from a newer server" };
    await expect(harness(() => jsonResponse(newer)).api.one(ID)).resolves.toStrictEqual(talkRequest);
    await expect(harness(() => jsonResponse({ items: [newer], more: true })).api.list()).resolves.toStrictEqual([talkRequest]);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("logs nothing when a request fails or its reply is refused", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => jest.spyOn(console, method));
    await failureOf(harness(() => jsonResponse({ error: "internal" }, 503)).api.list().then(practiceFailure));
    practiceFailure(await failureOf(harness(() => jsonResponse({ error: "conflict" }, 409)).api.list()));
    await failureOf(harness(() => jsonResponse({ ...talkRequest, id: `treq_${"U".repeat(22)}` })).api.one(ID));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("reads a list of more than one request", async () => {
    const items = [talkRequest, { ...talkRequest, id: `treq_${"U".repeat(22)}` }];
    await expect(harness(() => jsonResponse({ items })).api.list()).resolves.toHaveLength(2);
  });

  it.each([
    ["one", { id: `treq_${"U".repeat(22)}` }, (api: PracticeApi) => api.one(ID)],
    ["act", { id: `treq_${"U".repeat(22)}` }, (api: PracticeApi) => api.act(ID, "cancel")],
    ...[{ recipient: `acct_${"Z".repeat(22)}` }, { language: "en" }, { promptId: "practice_together" }].map(
      (other) => ["create", other, (api: PracticeApi) => api.create({ ...choice, idempotencyKey: INSTALL_ID })] as const,
    ),
  ] as const)("%s refuses a reply about another request: %j", async (_name, other, run) => {
    const { api } = harness(() => jsonResponse({ ...talkRequest, ...other }));
    const error = await failureOf(run(api));
    expect(practiceFailure(error)).toEqual({ kind: "unreadable" });
  });

  it("sends nothing for a choice outside the contract", async () => {
    const { api, seen } = harness(() => jsonResponse(talkRequest, 201));
    await expect(api.create({ ...choice, idempotencyKey: INSTALL_ID, text: "hello" })).rejects.toThrow();
    expect(seen).toHaveLength(0);
  });
});

describe("how a failed request is judged", () => {
  const failed = async (status: number, body: unknown) => {
    const { api } = harness(() => jsonResponse(body, status));
    return practiceFailure(await failureOf(api.create({ ...choice, idempotencyKey: INSTALL_ID })));
  };

  it.each([
    [503, { error: "internal" }, { kind: "server" }],
    [503, "<html>", { kind: "server" }],
    [500, { error: "practice_off" }, { kind: "server" }],
    [409, { error: "not_available" }, { kind: "refused", word: "not_available" }],
    [429, { error: "person_limit" }, { kind: "refused", word: "person_limit" }],
    [409, { error: "conflict" }, { kind: "conflict" }],
    [409, { error: "a_later_word" }, { kind: "conflict" }],
    [429, { error: "rate_limited" }, { kind: "rate_limited" }],
    [404, { error: "not_found" }, { kind: "not_found" }],
    [400, { error: "invalid_request" }, { kind: "failed" }],
    [401, { error: "unauthorized" }, { kind: "failed" }], // our own server: the sign-in is over
    [401, "<html>", { kind: "no_answer" }], // somebody else's: it says nothing about us
    [403, { error: "forbidden" }, { kind: "failed" }],
    [408, "<html>", { kind: "failed" }],
    [413, "<html>", { kind: "failed" }],
    [426, "<html>", { kind: "failed" }],
    [201, { id: "no request" }, { kind: "unreadable" }],
    [200, "<html>", { kind: "unreadable" }],
    [204, undefined, { kind: "unreadable" }],
  ])("%i %j is %j", async (status, body, expected) => {
    await expect(failed(status, body)).resolves.toEqual(expected);
  });

  it("keeps the status of a 503", async () => {
    const { api } = harness(() => jsonResponse({ error: "internal" }, 503));
    await expect(api.list()).rejects.toMatchObject({ status: 503 });
  });

  it("calls no network and anything that is not an API error by their names", () => {
    expect(practiceFailure(new ApiError("network", 0))).toEqual({ kind: "no_answer" });
    expect(practiceFailure(new Error("bug"))).toEqual({ kind: "failed" });
  });
});

describe("a request without an answer", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each(calls)("%s is broken off after 10 s, not before", async (_name, run) => {
    const { api, seen } = harness(() => new Promise<Response>(() => undefined));
    let settled: unknown = "open";
    void failureOf(run(api)).then((value) => (settled = value));
    await jest.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe("open");
    await jest.advanceTimersByTimeAsync(1);
    expect(PRACTICE_ANSWER_LIMIT_MS).toBe(10_000);
    expect(settled).toMatchObject({ code: "network", status: 0 });
    expect(seen[0]!.init.signal!.aborted).toBe(true);
  });

  it("leaves no timer behind after an answer", async () => {
    await harness(() => jsonResponse({ items: [] })).api.list();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("the request key", () => {
  it("is the native v4 UUID, a new one for each tap", () => {
    const second = "22222222-2222-4222-8222-222222222222";
    nativeUuid.mockReturnValueOnce(INSTALL_ID).mockReturnValueOnce(second);
    expect([newRequestKey(), newRequestKey()]).toEqual([INSTALL_ID, second]);
  });

  it.each([
    ["throws", () => { throw new Error("no source"); }],
    ["gives no UUID", () => "not-a-uuid"],
    ["gives another version", () => "11111111-1111-1111-8111-111111111111"],
  ])("is none when the source %s, and then nothing is sent", async (_name, source) => {
    const key = newRequestKey(source);
    expect(key).toBeNull();
    const { api, seen } = harness(() => jsonResponse(talkRequest, 201));
    await expect(api.create({ ...choice, idempotencyKey: key })).rejects.toThrow();
    expect(seen).toHaveLength(0);
  });
});

it("keeps the practice screens switched off", () => {
  expect(PRACTICE_SCREENS_ENABLED).toBe(false);
});
