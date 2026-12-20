import { ApiClient } from "../src/api/client";
import { createCallApi } from "../src/calls/callApi";
import { CALL_ID, FRIENDSHIP, TOKEN, jsonResponse, makeCall } from "../test-support/fixtures";

function transport(responder: (init: RequestInit) => Response, markRejected = jest.fn()) {
  const seen = jest.fn(async (_url: string, init: RequestInit) => responder(init));
  const root = new ApiClient({
    baseUrl: "https://api.example.test",
    getToken: () => null,
    fetchImpl: seen as unknown as typeof fetch,
  });
  return { seen, api: createCallApi(root.forSession(TOKEN, { onUnauthorized: markRejected }), "test") };
}

it("negotiates every call REST reply and threads the pinned auth and abort signal", async () => {
  const accepted = makeCall({ state: "accepted" });
  const { api, seen } = transport((init) => {
    const marked = new Headers(init.headers).get("Call-View") === "2";
    return jsonResponse(marked ? { ...accepted, acceptedByThisSession: true } : accepted);
  });
  const signal = new AbortController().signal;
  await expect(api.create(FRIENDSHIP)).resolves.toMatchObject({ acceptedByThisSession: true });
  await expect(api.action(CALL_ID, "accept")).resolves.toMatchObject({ acceptedByThisSession: true });
  await expect(api.get(CALL_ID, signal)).resolves.toMatchObject({ acceptedByThisSession: true });
  expect(seen.mock.calls[2]?.[1].signal).toBe(signal);
  for (const [, init] of seen.mock.calls) {
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(new Headers(init.headers).get("Call-View")).toBe("2");
  }
});

it.each([{ acceptedByThisSession: "true" }, { extra: true }, { state: "ringing", acceptedByThisSession: false }])(
  "strictly rejects an invalid marked response %p",
  async (change) => {
    const { api } = transport(() => jsonResponse({ ...makeCall({ state: "accepted" }), ...change }));
    await expect(api.get(CALL_ID)).rejects.toMatchObject({ code: "invalid_response" });
  },
);

it("notifies the pinned scope of a 401 before body parsing", async () => {
  const rejected = jest.fn();
  const response = new Response(null, { status: 401 });
  let wasRejectedBeforeParsing = false;
  const body = jest.spyOn(response, "json").mockImplementation(async () => {
    wasRejectedBeforeParsing = rejected.mock.calls.some(([token]) => token === TOKEN);
    return { error: "unauthorized" };
  });
  const { api } = transport(() => response, rejected);
  await expect(api.get(CALL_ID)).rejects.toMatchObject({ status: 401 });
  expect(body).toHaveBeenCalled();
  expect(wasRejectedBeforeParsing).toBe(true);
});
