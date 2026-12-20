// Copy into apps/mobile/__tests__ and run Jest --runInBand --runTestsByPath __tests__/p2a-astra-repro.test.ts
import { ApiClient } from "../src/api/client";
import { createCallApi } from "../src/calls/callApi";
import { CALL_ID, FRIENDSHIP, TOKEN, jsonResponse, makeCall } from "../test-support/fixtures";

function pinned(reply: (headers: Headers) => Response) {
  const fetchImpl = (async (_input: unknown, init?: RequestInit) =>
    reply(new Headers(init?.headers))) as typeof fetch;
  return new ApiClient({ baseUrl: "https://api.example.test", getToken: () => null, fetchImpl }).forSession(TOKEN);
}
const env = { environment: "staging" } as const;

describe("F-T-015-401 projection", () => {
  for (const state of ["ringing", "declined", "expired", "cancelled", "ended"] as const) {
    it.each([true, false])(`rejects ${state} with marker %s`, async (marker) => {
      const api = createCallApi(pinned(() => jsonResponse({ ...makeCall({ state }), acceptedByThisSession: marker })), env);
      await expect(api.getCall(CALL_ID)).rejects.toMatchObject({ code: "invalid_response" });
    });
    it(`accepts unmarked ${state}`, async () => {
      const api = createCallApi(pinned(() => jsonResponse(makeCall({ state }))), env);
      expect((await api.getCall(CALL_ID)).acceptedByThisSession).toBeUndefined();
    });
  }
});

it("F-T-015-402 negotiates the literal view on every route and retains accept and GET proof", async () => {
  const seen: (string | null)[] = [];
  const api = createCallApi(pinned((headers) => {
    const version = headers.get("Call-View");
    seen.push(version);
    const accepted = makeCall({ state: "accepted" });
    return jsonResponse(version === "2" ? { ...accepted, acceptedByThisSession: true } : accepted);
  }), env);
  await api.createCall(FRIENDSHIP);
  const accept = await api.act(CALL_ID, "accept");
  const get = await api.getCall(CALL_ID);
  for (const action of ["decline", "cancel", "end"] as const) await api.act(CALL_ID, action);
  await expect(api.fetchRoomToken(CALL_ID)).rejects.toMatchObject({ kind: "invalid_response" });
  expect(seen).toEqual(Array(7).fill("2"));
  expect(accept.acceptedByThisSession).toBe(true);
  expect(get.acceptedByThisSession).toBe(true);
});

it("F-T-015-403 keeps pinned headers authoritative under case folding", async () => {
  let intact = false;
  const client = pinned((headers) => {
    intact = headers.get("authorization") === `Bearer ${TOKEN}` &&
      headers.get("accept") === "application/json" && headers.get("content-type") === "application/json";
    return new Response(null, { status: 204 });
  });
  await client.send({ method: "POST", path: "/probe", body: {}, response: null,
    headers: { authorization: "other", accept: "text/plain", "content-type": "text/plain" } });
  expect(intact).toBe(true);
});

it("F-T-015-404 distinguishes invalid local input from a retryable transport failure", async () => {
  let sent = 0;
  const api = createCallApi(pinned(() => { sent++; return jsonResponse({}); }), env);
  const kind = await api.fetchRoomToken("bad").then(() => "success", (error) => error.kind);
  expect(sent).toBe(0);
  expect(kind).not.toBe("network");
});

it("F-T-015-405 preserves the non-token error shape from 32ba781", async () => {
  const api = createCallApi(pinned(() => new Response(JSON.stringify({ error: "rate_limited" }), {
    status: 429, headers: { "Retry-After": "3" },
  })), env);
  const error = await api.getCall(CALL_ID).catch((caught: unknown) => caught);
  expect(error).toMatchObject({ status: 429, code: "rate_limited" });
  expect(error).not.toHaveProperty("retryAfter");
  expect(error).not.toHaveProperty("retryAfterSeconds");
});
