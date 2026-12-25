// T-041 S7 P2a: the app can read a practice call. Nothing is shown and nothing is joined.
import { ApiClient } from "../src/api/client";
import { createCallApi, createPracticeCallApi, type PracticeCallApi } from "../src/calls/callApi";
import { matchesIdentity, matchesPracticeIdentity, type CallIdentity } from "../src/calls/callEvidence";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeCall } from "../test-support/fixtures";

const REQUEST_ID = `treq_${"T".repeat(22)}`;
const OTHER_REQUEST_ID = `treq_${"U".repeat(22)}`;
const OTHER_CALL_ID = `call_${"Z".repeat(22)}`;
const practiceCall = {
  id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
} as const;

function harness(reply: unknown) {
  const seen: { method: string; path: string; body: unknown; headers: Record<string, string> }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    seen.push({ method: init.method!, path: new URL(url).pathname, body, headers: init.headers as Record<string, string> });
    return jsonResponse(reply);
  }) as unknown as typeof fetch;
  const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  return { seen, client, api: createPracticeCallApi(client) };
}

type Run = (api: PracticeCallApi) => ReturnType<PracticeCallApi["get"]>;
const accept: Run = (api) => api.accept(REQUEST_ID);
const get: Run = (api) => api.get(CALL_ID);
const end: Run = (api) => api.end(CALL_ID);
const requests = [["accept", accept], ["get", get], ["end", end]] as const;

describe("practice call requests", () => {
  it.each([
    [accept, "POST", `/v1/talk-requests/${REQUEST_ID}/actions`, { requestId: REQUEST_ID, action: "accept" }],
    [get, "GET", `/v1/calls/${CALL_ID}`, undefined],
    [end, "POST", `/v1/calls/${CALL_ID}/actions`, { callId: CALL_ID, action: "end" }],
  ])("sends the marked view's header: %#", async (run, method, path, body) => {
    const { api, seen } = harness(practiceCall);
    await run(api);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method, path, body });
    expect(seen[0]!.headers["Call-View"]).toBe("2");
  });

  it.each(requests)("%s reads a call with a field of a newer server and drops it", async (_name, run) => {
    const { api } = harness({ ...practiceCall, note: "from a newer server" });
    const { kind, ...rest } = practiceCall;
    await expect(run(api)).resolves.toStrictEqual({ call: { kind, ...rest }, acceptedByThisSession: undefined });
  });

  it.each([true, false, undefined])("keeps the marker %s as it came", async (marker) => {
    const reply = marker === undefined ? practiceCall : { ...practiceCall, acceptedByThisSession: marker };
    const view = await harness(reply).api.accept(REQUEST_ID);
    expect(view.acceptedByThisSession).toBe(marker);
    expect(view.call).not.toHaveProperty("acceptedByThisSession");
  });

  it.each([
    ["accept", { requestId: OTHER_REQUEST_ID }, accept],
    ["get", { id: OTHER_CALL_ID }, get],
    ["end", { id: OTHER_CALL_ID }, end],
  ] as const)("%s refuses a reply about something else: %j", async (_name, other, run) => {
    await expect(run(harness({ ...practiceCall, ...other }).api)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it.each(requests)("%s refuses a friend call, and the friend's read refuses a practice call", async (_name, run) => {
    await expect(run(harness(makeCall()).api)).rejects.toMatchObject({ code: "invalid_response" });
    const friendApi = createCallApi(harness(practiceCall).client, { environment: "staging" });
    await expect(friendApi.getCall(CALL_ID)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("hands the caller's signal to fetch", async () => {
    const seen: (AbortSignal | null | undefined)[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      seen.push(init.signal);
      return jsonResponse(practiceCall);
    }) as unknown as typeof fetch;
    const api = createPracticeCallApi(new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl }));
    const { signal } = new AbortController();
    await api.accept(REQUEST_ID, signal);
    await api.get(CALL_ID, signal);
    await api.end(CALL_ID, signal);
    expect(seen).toEqual([signal, signal, signal]);
  });

  it("sends nothing for an id outside the contract", async () => {
    const { api, seen } = harness(practiceCall);
    for (const run of [() => api.accept("../x"), () => api.get("../x"), () => api.end("../x")]) await expect(run()).rejects.toThrow();
    expect(seen).toHaveLength(0);
  });
});

describe("which call a practice call is", () => {
  const expected: CallIdentity = { callId: CALL_ID, callerId: FRIEND, calleeId: ME, friendshipId: null, requestId: REQUEST_ID };

  it("is the expected one, also before the call id is known", () => {
    expect(matchesPracticeIdentity(practiceCall, expected)).toBe(true);
    expect(matchesPracticeIdentity(practiceCall, { ...expected, callId: null })).toBe(true);
  });

  it.each([
    { requestId: OTHER_REQUEST_ID },
    { requestId: undefined },
    { callId: OTHER_CALL_ID },
    { callerId: ME },
    { calleeId: FRIEND },
  ])("is not this call: %j", (other) => {
    expect(matchesPracticeIdentity(practiceCall, { ...expected, ...other })).toBe(false);
  });

  it("is never taken for a friend call", () => {
    const friend = makeCall();
    const slot = { ...expected, callId: friend.id, callerId: friend.caller, calleeId: friend.callee };
    expect(matchesIdentity(friend, slot)).toBe(false);
    expect(matchesIdentity(friend, { ...slot, friendshipId: FRIENDSHIP })).toBe(true);
  });
});
