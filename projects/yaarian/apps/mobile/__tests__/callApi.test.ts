import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { RoomTokenError, createCallApi } from "../src/calls/callApi";
import { CALL_ID, FRIENDSHIP, TOKEN, jsonResponse, makeCall } from "../test-support/fixtures";

const BASE = "https://api.example.test";

interface Seen {
  url: string;
  init: RequestInit;
}

function harness(responder: (seen: Seen) => Response | Promise<Response>, onUnauthorized?: (token: string) => void) {
  const seen: Seen[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const entry = { url, init };
    seen.push(entry);
    return await responder(entry);
  }) as unknown as typeof fetch;
  const client = new ApiClient({ baseUrl: BASE, getToken: () => TOKEN, fetchImpl, ...(onUnauthorized ? { onUnauthorized } : {}) });
  return { seen, api: createCallApi(client, { environment: "staging" }) };
}

const headerOf = (init: RequestInit, name: string): string | undefined => (init.headers as Record<string, string>)[name];

/** Every request whose reply is a call. */
const cases: readonly [string, (api: ReturnType<typeof harness>["api"]) => Promise<unknown>][] = [
  ["create", (api) => api.createCall(FRIENDSHIP)],
  ["get (poll, refresh and corrective reads)", (api) => api.getCall(CALL_ID)],
  ["accept", (api) => api.act(CALL_ID, "accept")],
  ["decline", (api) => api.act(CALL_ID, "decline")],
  ["cancel", (api) => api.act(CALL_ID, "cancel")],
  ["end", (api) => api.act(CALL_ID, "end")],
];

describe("call REST adapter: Call-View on every request (F-T-015-302, F-T-015-204)", () => {
  const call = makeCall();
  it.each(cases)("sends Call-View: 2 on %s", async (_name, run) => {
    const { seen, api } = harness(() => jsonResponse(call));
    await run(api);
    expect(seen).toHaveLength(1);
    expect(headerOf(seen[0]!.init, "Call-View")).toBe("2");
    expect(headerOf(seen[0]!.init, "Authorization")).toBe(`Bearer ${TOKEN}`);
  });

  it("sends Call-View: 2 on the room-token request too", async () => {
    const { seen, api } = harness(() => jsonResponse({}));
    await api.fetchRoomToken(CALL_ID).catch(() => undefined);
    expect(headerOf(seen[0]!.init, "Call-View")).toBe("2");
  });

  it("does not add the header to requests that are not call requests", async () => {
    const seen: Seen[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => (seen.push({ url, init }), jsonResponse({ items: [] }))) as unknown as typeof fetch;
    await new ApiClient({ baseUrl: BASE, getToken: () => TOKEN, fetchImpl }).listFriends();
    expect(headerOf(seen[0]!.init, "Call-View")).toBeUndefined();
  });
});

describe("call REST adapter: paths, methods and bodies", () => {
  it("creates a call with only the friendship id", async () => {
    const { seen, api } = harness(() => jsonResponse(makeCall(), 201));
    await api.createCall(FRIENDSHIP);
    expect(seen[0]!.url).toBe(`${BASE}/v1/calls`);
    expect(seen[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ friendshipId: FRIENDSHIP });
  });

  it("reads one call by id with GET and no body", async () => {
    const { seen, api } = harness(() => jsonResponse(makeCall()));
    await api.getCall(CALL_ID);
    expect(seen[0]!.url).toBe(`${BASE}/v1/calls/${CALL_ID}`);
    expect(seen[0]!.init.method).toBe("GET");
    expect(seen[0]!.init.body).toBeUndefined();
  });

  it("sends an action with the call id and the action name", async () => {
    const { seen, api } = harness(() => jsonResponse(makeCall({ state: "accepted" })));
    await api.act(CALL_ID, "accept");
    expect(seen[0]!.url).toBe(`${BASE}/v1/calls/${CALL_ID}/actions`);
    expect(seen[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ callId: CALL_ID, action: "accept" });
  });

  it("requests a room token with a bodyless POST", async () => {
    const { seen, api } = harness(() => jsonResponse({}));
    await api.fetchRoomToken(CALL_ID).catch(() => undefined);
    expect(seen[0]!.url).toBe(`${BASE}/v1/calls/${CALL_ID}/token`);
    expect(seen[0]!.init.method).toBe("POST");
    expect(seen[0]!.init.body).toBeUndefined();
    expect(headerOf(seen[0]!.init, "Content-Type")).toBeUndefined();
  });

  it("rejects a malformed call id before sending anything", async () => {
    const { seen, api } = harness(() => jsonResponse(makeCall()));
    await expect(api.getCall("../token")).rejects.toThrow();
    await expect(api.act("nope", "end")).rejects.toThrow();
    expect(seen).toHaveLength(0);
  });
});

describe("call REST adapter: the marked projection", () => {
  it("reports no ownership evidence for an unmarked (legacy) reply", async () => {
    const { api } = harness(() => jsonResponse(makeCall({ state: "accepted" })));
    const view = await api.act(CALL_ID, "accept");
    expect(view.call.state).toBe("accepted");
    expect(view.acceptedByThisSession).toBeUndefined();
  });

  it.each([true, false])("passes a marker of %s through and keeps the call strict", async (marker) => {
    const { api } = harness(() => jsonResponse({ ...makeCall({ state: "accepted" }), acceptedByThisSession: marker }));
    const view = await api.getCall(CALL_ID);
    expect(view.acceptedByThisSession).toBe(marker);
    expect(view.call).toEqual(makeCall({ state: "accepted" }));
  });

  it.each([["a string", "yes"], ["null", null], ["a number", 1]])("rejects a marker that is %s", async (_name, marker) => {
    const { api } = harness(() => jsonResponse({ ...makeCall({ state: "accepted" }), acceptedByThisSession: marker }));
    await expect(api.getCall(CALL_ID)).rejects.toMatchObject({ code: "invalid_response" });
  });

  /** Unknown keys that look like the marker or carry it one level down. */
  const NEIGHBOURS = { extra: 1, AcceptedByThisSession: true, acceptedByThisSessionId: "s", session: { acceptedByThisSession: true } };

  it.each(cases)("drops unknown keys on %s, and they neither set nor hide the marker (D-260)", async (_name, run) => {
    const accepted = makeCall({ state: "accepted" });
    for (const marker of [undefined, true, false]) {
      const sent = { ...accepted, ...NEIGHBOURS, ...(marker === undefined ? {} : { acceptedByThisSession: marker }) };
      const { api } = harness(() => jsonResponse(sent));
      await expect(run(api)).resolves.toStrictEqual({ call: accepted, acceptedByThisSession: marker });
    }
  });

  it.each([
    ["a wrong type", { state: "accepted", acceptedByThisSession: "yes" }],
    ["null", { state: "accepted", acceptedByThisSession: null }],
    ["on a ringing call", { state: "ringing", acceptedByThisSession: false }],
  ])("still rejects a marker that is %s beside unknown keys", async (_name, change) => {
    const { api } = harness(() => jsonResponse({ ...makeCall(), ...change, ...NEIGHBOURS }));
    await expect(api.getCall(CALL_ID)).rejects.toMatchObject({ code: "invalid_response" });
  });
});

describe("call REST adapter: cancellation and the 401 fence", () => {
  it("passes the abort signal to fetch for reads and token requests", async () => {
    const { seen, api } = harness(() => jsonResponse(makeCall()));
    const controller = new AbortController();
    await api.getCall(CALL_ID, controller.signal);
    await api.fetchRoomToken(CALL_ID, controller.signal).catch(() => undefined);
    expect(seen[0]!.init.signal).toBe(controller.signal);
    expect(seen[1]!.init.signal).toBe(controller.signal);
  });

  it("turns an aborted fetch into a network error", async () => {
    const controller = new AbortController();
    const { api } = harness(() => {
      controller.abort();
      throw new DOMException("aborted", "AbortError");
    });
    await expect(api.getCall(CALL_ID, controller.signal)).rejects.toMatchObject({ code: "network" });
  });

  // S3d, turned (384): it expected the owner to hear it before the body was read. The body now says whose 401 it is.
  it("384: reports our 401 to the owner after its body is read and before the caller has the reply", async () => {
    const order: string[] = [];
    const response = jsonResponse({ error: "unauthorized" }, 401);
    const read = response.text.bind(response);
    response.text = async () => (order.push("body"), await read());
    const { api } = harness(() => response, (token) => order.push(`401:${token}`));
    await expect(api.act(CALL_ID, "end").catch((failure: unknown) => (order.push("caller"), Promise.reject(failure)))).rejects.toBeInstanceOf(ApiError);
    expect(order).toEqual(["body", `401:${TOKEN}`, "caller"]);
  });
});

describe("call REST adapter: Retry-After only on the token request", () => {
  const limited = (retryAfter: string | null) => () =>
    new Response(JSON.stringify({ error: "rate_limited" }), {
      status: 429,
      headers: { "Content-Type": "application/json", ...(retryAfter === null ? {} : { "Retry-After": retryAfter }) },
    });

  it.each([["3", 3], ["0", 0], ["120", 120], ["3600", 3600]])("exposes a delay of %s seconds", async (header, seconds) => {
    const { api } = harness(limited(header));
    await expect(api.fetchRoomToken(CALL_ID)).rejects.toMatchObject({ kind: "http", status: 429, retryAfterSeconds: seconds });
  });

  it.each([["absent", null], ["text", "soon"], ["negative", "-1"], ["fractional", "1.5"], ["a date", "Wed, 21 Oct 2026 07:28:00 GMT"], ["over the cap", "3601"], ["huge", "99999999"], ["empty", ""]])(
    "treats an %s hint as no usable hint",
    async (_name, header) => {
      const { api } = harness(limited(header));
      await expect(api.fetchRoomToken(CALL_ID)).rejects.toMatchObject({ kind: "http", status: 429, retryAfterSeconds: null });
    },
  );

  it("never exposes the header through the other call requests", async () => {
    const { api } = harness(limited("3"));
    const error = await api.getCall(CALL_ID).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toHaveProperty("retryAfter");
    expect(error).not.toHaveProperty("retryAfterSeconds");
  });

  it("maps a transport failure and a schema failure to their own kinds", async () => {
    const down = harness(() => {
      throw new TypeError("offline");
    });
    const failure = await down.api.fetchRoomToken(CALL_ID).catch((caught: unknown) => caught);
    expect(failure).toBeInstanceOf(RoomTokenError);
    expect(failure).toMatchObject({ kind: "network" });
    const bad = harness(() => jsonResponse({ token: "x" }));
    await expect(bad.api.fetchRoomToken(CALL_ID)).rejects.toMatchObject({ kind: "invalid_response" });
  });
});

describe("pinned request headers stay authoritative (F-T-015-403)", () => {
  it("drops mixed-case and upper-case spellings of the pinned names and folds duplicate extras", async () => {
    const seen: Headers[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => (seen.push(new Headers(init.headers)), new Response(null, { status: 204 }))) as unknown as typeof fetch;
    const client = new ApiClient({ baseUrl: BASE, getToken: () => TOKEN, fetchImpl });
    await client.send({
      method: "POST",
      path: "/probe",
      body: {},
      response: null,
      headers: { Authorization: "other", ACCEPT: "text/plain", "Content-TYPE": "text/plain", "X-Extra": "1", "x-extra": "2" },
    });
    expect(seen[0]!.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(seen[0]!.get("accept")).toBe("application/json");
    expect(seen[0]!.get("content-type")).toBe("application/json");
    expect(seen[0]!.get("x-extra")).toBe("2");
  });
});
