// T-028 slice 3a (D-106, D-111): the v2 consent transport (REST and socket) against the backend's committed fixtures.
// Production opts into v2 explicitly; the v1 defaults of connectEvents and parseServerFrame stay as they are.
import { CallConsentConfirmErrorCode } from "@yaarian/shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { connectEvents, connectEventsV2, EVENTS_SUBPROTOCOL_V2, type SocketStatus } from "../src/events/eventSocket";
import { parseServerFrame, parseServerFrameV2 } from "../src/events/serverEvents";
import { TOKEN, jsonResponse } from "../test-support/fixtures";

const fixtures = JSON.parse(readFileSync(join(__dirname, "../../../services/backend/test-fixtures/consent-receipt-replies.json"), "utf8")) as {
  consentGet: { friendshipId: string; receipt: string; mine: boolean; mutual: boolean; warmedUp: boolean };
  consentConfirmed: { revision: number };
  consentUpdatedEvent: { v: number; eventId: string; type: string; offer: Record<string, unknown> };
};
const FRIENDSHIP_ID = fixtures.consentGet.friendshipId;
const OTHER_FRIENDSHIP = "fshp_ZZZZZZZZZZZZZZZZZZZZZZ";
const BASE = "https://api.example.test";

function clientWith(responder: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return responder(url, init);
  }) as unknown as typeof fetch;
  return { calls, client: new ApiClient({ baseUrl: BASE, getToken: () => TOKEN, fetchImpl }) };
}

type FakeSocket = {
  url: string;
  protocols: string[];
  protocol: string;
  onopen: (() => void) | null;
  onmessage: ((m: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close: jest.Mock;
};

function fakeFactory(selected?: string) {
  const sockets: FakeSocket[] = [];
  const create = (url: string, protocols: string[]) => {
    const socket: FakeSocket = { url, protocols, protocol: selected ?? protocols[0] ?? "", onopen: null, onmessage: null, onclose: null, onerror: null, close: jest.fn() };
    sockets.push(socket);
    return socket;
  };
  return { sockets, create };
}

const consoleSpies = () => (["log", "info", "warn", "error", "debug"] as const).map((method) => jest.spyOn(console, method).mockImplementation(() => undefined));

afterEach(() => jest.restoreAllMocks());

describe("v2 fixtures round-trip through REST and socket", () => {
  it("GET and PUT return the offer and POST confirm returns the revision, on exact v2 paths with exact request keys", async () => {
    const spies = consoleSpies();
    const { calls, client } = clientWith((url) =>
      url.endsWith("/confirm") ? jsonResponse(fixtures.consentConfirmed) : jsonResponse(fixtures.consentGet),
    );
    await expect(client.getCallConsentOffer(FRIENDSHIP_ID as never)).resolves.toEqual(fixtures.consentGet);
    await expect(client.setCallConsentOffer({ friendshipId: FRIENDSHIP_ID, enabled: true })).resolves.toEqual(fixtures.consentGet);
    await expect(client.confirmCallConsent(FRIENDSHIP_ID as never, fixtures.consentGet.receipt as never)).resolves.toEqual(fixtures.consentConfirmed);

    const path = `/v2/friendships/${FRIENDSHIP_ID}/call-consent`;
    expect(calls.map((call) => [call.init.method, call.url])).toEqual([
      ["GET", `${BASE}${path}`],
      ["PUT", `${BASE}${path}`],
      ["POST", `${BASE}${path}/confirm`],
    ]);
    expect(calls[0]!.init.body).toBeUndefined();
    expect(Object.keys(JSON.parse(String(calls[1]!.init.body))).sort()).toEqual(["enabled", "friendshipId"]);
    expect(JSON.parse(String(calls[2]!.init.body))).toEqual({ receipt: fixtures.consentGet.receipt });
    for (const call of calls) {
      expect(call.url).not.toContain("cr1_"); // a receipt is never put in a URL
      expect((call.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled(); // nor in a log line
  });

  it("the v2 socket offers exactly yaarian.v2 plus the token, never in the URL, and delivers the fixture event", () => {
    const spies = consoleSpies();
    const { sockets, create } = fakeFactory();
    const events: unknown[] = [];
    const stop = connectEventsV2({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: (e) => events.push(e), onStatus: jest.fn(), createSocket: create });
    expect(EVENTS_SUBPROTOCOL_V2).toBe("yaarian.v2");
    expect(sockets[0]!.protocols).toEqual(["yaarian.v2", TOKEN]);
    expect(sockets[0]!.url).toBe("wss://x.test/v1/events");
    sockets[0]!.onopen!();
    sockets[0]!.onmessage!({ data: JSON.stringify(fixtures.consentUpdatedEvent) });
    expect(events).toEqual([fixtures.consentUpdatedEvent]);
    expect(parseServerFrameV2(JSON.stringify(fixtures.consentUpdatedEvent))).toEqual({ kind: "event", event: fixtures.consentUpdatedEvent });
    stop();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("the v1 defaults are untouched: connectEvents offers yaarian.v1 and reports update_required for a v2 frame", () => {
    const { sockets, create } = fakeFactory();
    const statuses: SocketStatus[] = [];
    const stop = connectEvents({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: jest.fn(), onStatus: (s) => statuses.push(s), createSocket: create });
    expect(sockets[0]!.protocols).toEqual(["yaarian.v1", TOKEN]);
    expect(parseServerFrame(JSON.stringify(fixtures.consentUpdatedEvent))).toEqual({ kind: "update_required" });
    stop();
  });
});

describe("a wrong version fails closed; a revision on an offer is dropped (D-260)", () => {
  it("a v1 frame on the v2 parser asks for an update; a v2 consent frame with no receipt is ignored; unknown keys are dropped", () => {
    const v1 = { v: 1, eventId: fixtures.consentUpdatedEvent.eventId, type: "call.accepted", callId: "call_DDDDDDDDDDDDDDDDDDDDDD" };
    expect(parseServerFrameV2(JSON.stringify(v1))).toEqual({ kind: "update_required" });
    const withOffer = (offer: Record<string, unknown>) => JSON.stringify({ ...fixtures.consentUpdatedEvent, offer });
    // D-260: `revision` is not a key of an offer, so it is dropped like any other unknown key.
    const clean = { kind: "event", event: fixtures.consentUpdatedEvent };
    expect(parseServerFrameV2(withOffer({ ...fixtures.consentUpdatedEvent.offer, revision: 4 }))).toStrictEqual(clean);
    expect(parseServerFrameV2(withOffer({ ...fixtures.consentUpdatedEvent.offer, extra: 1 }))).toStrictEqual(clean);
    const noReceipt = Object.fromEntries(Object.entries(fixtures.consentUpdatedEvent.offer).filter(([key]) => key !== "receipt"));
    expect(parseServerFrameV2(withOffer(noReceipt))).toEqual({ kind: "ignored" });
    expect(parseServerFrameV2(JSON.stringify({ ...fixtures.consentUpdatedEvent, offer: undefined, state: { friendshipId: FRIENDSHIP_ID, warmedUp: true, mine: true, mutual: false } }))).toEqual({ kind: "ignored" });
    expect(parseServerFrameV2(42)).toEqual({ kind: "ignored" });
  });

  it("a connection whose selected subprotocol is not yaarian.v2 is closed and never trusted (no silent downgrade)", () => {
    const { sockets, create } = fakeFactory("yaarian.v1");
    const events: unknown[] = [];
    const statuses: SocketStatus[] = [];
    const stop = connectEventsV2({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: (e) => events.push(e), onStatus: (s) => statuses.push(s), createSocket: create });
    sockets[0]!.onopen!();
    expect(sockets[0]!.close).toHaveBeenCalled();
    expect(statuses).not.toContain("open");
    sockets[0]!.onmessage!({ data: JSON.stringify(fixtures.consentUpdatedEvent) });
    expect(events).toHaveLength(0);
    stop();
  });

  it("every reconnect offers yaarian.v2 again, and a version mismatch frame stops the socket for good", () => {
    jest.useFakeTimers();
    try {
      const { sockets, create } = fakeFactory();
      const statuses: SocketStatus[] = [];
      const stop = connectEventsV2({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: jest.fn(), onStatus: (s) => statuses.push(s), createSocket: create });
      sockets[0]!.onclose!();
      jest.advanceTimersByTime(6_000); // the first wait, with what chance adds to it (T-052 A7f)
      expect(sockets.map((socket) => socket.protocols[0])).toEqual(["yaarian.v2", "yaarian.v2"]);
      sockets[1]!.onopen!();
      sockets[1]!.onmessage!({ data: JSON.stringify({ v: 1, eventId: fixtures.consentUpdatedEvent.eventId, type: "error", code: "internal" }) });
      expect(statuses.at(-1)).toBe("update_required");
      sockets[1]!.onclose!();
      jest.advanceTimersByTime(60_000);
      expect(sockets).toHaveLength(2);
      stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it("a revision on an offer in a REST reply is dropped, never read (D-260)", async () => {
    const { client } = clientWith(() => jsonResponse({ ...fixtures.consentGet, revision: 4 }));
    await expect(client.getCallConsentOffer(FRIENDSHIP_ID as never)).resolves.toStrictEqual(fixtures.consentGet);
    await expect(client.setCallConsentOffer({ friendshipId: FRIENDSHIP_ID, enabled: true })).resolves.toStrictEqual(fixtures.consentGet);
  });
});

describe("wrong friendship never confirms", () => {
  it("an offer for another friendship in a GET or PUT reply is an invalid_response, so no receipt reaches a confirmation", async () => {
    const { client } = clientWith(() => jsonResponse({ ...fixtures.consentGet, friendshipId: OTHER_FRIENDSHIP }));
    await expect(client.getCallConsentOffer(FRIENDSHIP_ID as never)).rejects.toMatchObject({ code: "invalid_response" });
    await expect(client.setCallConsentOffer({ friendshipId: FRIENDSHIP_ID, enabled: true })).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("a malformed receipt is refused before any request is sent", async () => {
    const { calls, client } = clientWith(() => jsonResponse(fixtures.consentConfirmed));
    await expect(client.confirmCallConsent(FRIENDSHIP_ID as never, "cr1_short" as never)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it("a confirm reply with a non-positive or missing revision is an invalid_response; a stray key is dropped", async () => {
    const stray = clientWith(() => jsonResponse({ revision: 1, receipt: fixtures.consentGet.receipt })).client;
    await expect(stray.confirmCallConsent(FRIENDSHIP_ID as never, fixtures.consentGet.receipt as never)).resolves.toStrictEqual({ revision: 1 });
    for (const body of [{ revision: 0 }, { revision: 1.5 }, {}]) {
      const { client } = clientWith(() => jsonResponse(body));
      await expect(client.confirmCallConsent(FRIENDSHIP_ID as never, fixtures.consentGet.receipt as never)).rejects.toMatchObject({ code: "invalid_response" });
    }
  });
});

describe("errors parse strictly", () => {
  it.each(CallConsentConfirmErrorCode.options.map((code) => [code]))("the fixed confirm error code %s reaches the caller with its status", async (code) => {
    // Each word with the status the server sends it with: a word counts with no other one.
    const sent = { unauthorized: 401, rate_limited: 429, bad_request: 400, invalid_request: 400, not_found: 404, receipt_expired: 410 };
    const status = sent[code as keyof typeof sent] ?? 409;
    const { client } = clientWith(() => jsonResponse({ error: code }, status));
    const error = await client.confirmCallConsent(FRIENDSHIP_ID as never, fixtures.consentGet.receipt as never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code, status, message: code });
  });

  it.each([
    ["an unknown code", { error: "receipt_revoked" }],
    ["an extra key", { error: "conflict", receipt: fixtures.consentGet.receipt }],
    ["an array", [{ error: "conflict" }]],
  ])("%s is malformed (internal), and the body is never echoed", async (_name, body) => {
    const { client } = clientWith(() => jsonResponse(body, 409));
    const error = await client.confirmCallConsent(FRIENDSHIP_ID as never, fixtures.consentGet.receipt as never).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "internal", status: 409, message: "internal" });
    expect(JSON.stringify(error)).not.toContain("cr1_");
  });

  it("a 401 on a confirm is reported to the owner with the token that request carried", async () => {
    const onUnauthorized = jest.fn();
    const fetchImpl = (async () => jsonResponse({ error: "unauthorized" }, 401)) as unknown as typeof fetch;
    const client = new ApiClient({ baseUrl: BASE, getToken: () => TOKEN, fetchImpl, onUnauthorized });
    await expect(client.confirmCallConsent(FRIENDSHIP_ID as never, fixtures.consentGet.receipt as never)).rejects.toMatchObject({ code: "unauthorized" });
    expect(onUnauthorized).toHaveBeenCalledWith(TOKEN);
  });
});
