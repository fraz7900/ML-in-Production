import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { CALL_ID, FRIEND, FRIENDSHIP, TOKEN, jsonResponse, makeCall } from "../test-support/fixtures";

const LIVEKIT_JWT = "aaaa.bbbb.cccc";

function clientWith(responder: (url: string, init: RequestInit) => Response, token: string | null = TOKEN) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return responder(url, init);
  }) as unknown as typeof fetch;
  return { calls, client: new ApiClient({ baseUrl: "https://api.example.test", getToken: () => token, fetchImpl }) };
}

describe("API client response validation", () => {
  it("rejects a response with an extra key as invalid_response", async () => {
    const { client } = clientWith(() => jsonResponse({ ...makeCall(), extra: "x" }));
    await expect(client.startCall({ friendshipId: FRIENDSHIP })).rejects.toMatchObject({
      name: "ApiError",
      code: "invalid_response",
    });
  });

  it("rejects a discovery page that carries an extra key on a profile", async () => {
    const page = {
      items: [{ accountId: FRIEND, handle: "chai_lover", interests: [], languages: ["ur"], email: "a@b.c" }],
      nextCursor: null,
    };
    const { client } = clientWith(() => jsonResponse(page));
    await expect(client.discover({ languages: ["ur"] })).rejects.toBeInstanceOf(ApiError);
  });

  it("accepts a valid call response", async () => {
    const { client } = clientWith(() => jsonResponse(makeCall()));
    await expect(client.startCall({ friendshipId: FRIENDSHIP })).resolves.toMatchObject({ id: CALL_ID });
  });

  it("maps a strict { error } body to its code and never exposes the body", async () => {
    const { client } = clientWith(() => jsonResponse({ error: "not_warmed_up" }, 409));
    const error = await client.setCallConsent({ friendshipId: FRIENDSHIP, enabled: true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("not_warmed_up");
    expect((error as ApiError).message).toBe("not_warmed_up");
  });

  it.each([
    ["an extra key", { error: "not_warmed_up", detail: "secret" }],
    ["a non-string code", { error: 7 }],
    ["an array", [{ error: "not_warmed_up" }]],
    ["no body fields", {}],
  ])("treats an error body with %s as malformed (internal), never as its code (M3)", async (_name, body) => {
    const { client } = clientWith(() => jsonResponse(body, 409));
    await expect(client.setCallConsent({ friendshipId: FRIENDSHIP, enabled: true })).rejects.toMatchObject({
      code: "internal",
      status: 409,
      message: "internal",
    });
  });

  it.each([200, 201, 202])("rejects HTTP %i from block and report: only 204 No Content counts (M3)", async (status) => {
    const { client } = clientWith(() => jsonResponse({ blocked: false }, status));
    await expect(client.block({ accountId: FRIEND })).rejects.toMatchObject({ code: "invalid_response" });
    await expect(client.report({ targetAccountId: FRIEND, context: "chat", category: "harassment" })).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("turns an unknown error body into internal, and a network failure into network", async () => {
    const unknown = clientWith(() => jsonResponse({ error: "made_up" }, 500));
    await expect(unknown.client.listFriends()).rejects.toMatchObject({ code: "internal", status: 500 });
    const offline = new ApiClient({
      baseUrl: "https://api.example.test",
      getToken: () => TOKEN,
      fetchImpl: (async () => {
        throw new TypeError("offline");
      }) as unknown as typeof fetch,
    });
    await expect(offline.listFriends()).rejects.toMatchObject({ code: "network" });
  });
});

describe("API client requests", () => {
  it("validates request bodies with the shared strict schemas before sending", async () => {
    const { client, calls } = clientWith(() => jsonResponse({}));
    await expect(client.startCall({ friendshipId: FRIENDSHIP, extra: 1 })).rejects.toThrow();
    await expect(client.sendMessage({ friendshipId: FRIENDSHIP, text: "   " })).rejects.toThrow();
    await expect(client.register({ declaredAdult: false })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it("sends the bearer token in a header only, never in the URL", async () => {
    const { client, calls } = clientWith(() => jsonResponse({ items: [] }));
    await client.listFriends();
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0]!.url).not.toContain(TOKEN);
  });

  it("refuses authenticated calls before there is a session", async () => {
    const { client, calls } = clientWith(() => jsonResponse({ items: [] }), null);
    await expect(client.listFriends()).rejects.toMatchObject({ code: "unauthorized" });
    expect(calls).toHaveLength(0);
  });

  it("refuses discovery without a filter", async () => {
    const { client, calls } = clientWith(() => jsonResponse({ items: [], nextCursor: null }));
    await expect(client.discover({ interests: [], languages: [] })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it("takes the LiveKit token and server URL only from the token endpoint response", async () => {
    const { client, calls } = clientWith(() =>
      jsonResponse({ token: LIVEKIT_JWT, serverUrl: "wss://lk.example.com", expiresAt: "2026-12-16T12:10:00.000Z" }),
    );
    const room = await client.requestRoomToken({ callId: CALL_ID });
    expect(room).toEqual({ token: LIVEKIT_JWT, serverUrl: "wss://lk.example.com", expiresAt: "2026-12-16T12:10:00.000Z" });
    expect(calls[0]!.url).toBe(`https://api.example.test/v1/calls/${CALL_ID}/token`);
  });

  it("rejects a token response pointing at a non-wss or IP server in production", async () => {
    const bad = clientWith(() =>
      jsonResponse({ token: LIVEKIT_JWT, serverUrl: "ws://10.0.0.1:7880", expiresAt: "2026-12-16T12:10:00.000Z" }),
    );
    await expect(bad.client.requestRoomToken({ callId: CALL_ID })).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("sends block and report bodies exactly as the contract defines", async () => {
    const { client, calls } = clientWith(() => new Response(null, { status: 204 }));
    await client.block({ accountId: FRIEND });
    await client.report({ targetAccountId: FRIEND, context: "chat", category: "harassment" });
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ accountId: FRIEND });
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({
      targetAccountId: FRIEND,
      context: "chat",
      category: "harassment",
    });
  });
});
