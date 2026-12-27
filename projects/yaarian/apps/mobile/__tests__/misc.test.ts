jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));

import { connectEvents, type SocketStatus } from "../src/events/eventSocket";
import { eventsUrl, parseServerFrame } from "../src/events/serverEvents";
import { generateInstallId, InstallIdUnavailableError } from "../src/session/installId";
import { SessionStore, type SecretStorage } from "../src/session/sessionStore";
import {
  formatClock,
  localMinuteToUtc,
  parseClock,
  toLocalWindow,
  toUtcQuietHours,
} from "../src/viewmodel/quietHours";
import { INSTALL_ID, ME, TOKEN } from "../test-support/fixtures";

function memoryStorage(): SecretStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => void data.set(key, value),
    deleteItem: async (key) => void data.delete(key),
  };
}

describe("quiet hours", () => {
  it("converts local to UTC minutes using the timezone offset (UTC-5 is +300)", () => {
    expect(localMinuteToUtc(22 * 60, 300)).toBe(3 * 60);
    expect(toUtcQuietHours({ startLocalMinute: 22 * 60, endLocalMinute: 7 * 60 }, 300)).toEqual({
      startUtcMinute: 180,
      endUtcMinute: 720,
    });
    expect(localMinuteToUtc(60, -330)).toBe(1440 - 270);
  });

  it("round-trips and rejects an empty window", () => {
    const window = { startLocalMinute: 1320, endLocalMinute: 420 };
    expect(toLocalWindow(toUtcQuietHours(window, 300)!, 300)).toEqual(window);
    expect(toUtcQuietHours({ startLocalMinute: 60, endLocalMinute: 60 }, 0)).toBeNull();
  });

  it("formats and parses clock text", () => {
    expect(formatClock(1325)).toBe("22:05");
    expect(parseClock("22:05")).toBe(1325);
    expect(parseClock("25:00")).toBeNull();
  });
});

describe("session storage", () => {
  const session = { sessionToken: TOKEN, accountId: ME, handle: "chai_lover", expiresAt: "2027-01-01T00:00:00.000Z" };

  it("round-trips a session and keeps only the contract fields", async () => {
    const storage = memoryStorage();
    const store = new SessionStore(storage, () => INSTALL_ID);
    await store.save(session);
    expect(await store.load(new Date("2026-12-16T00:00:00Z"))).toEqual(session);
    expect(Object.keys(JSON.parse(storage.data.get("yaarian.session")!)).sort()).toEqual([
      "accountId",
      "expiresAt",
      "handle",
      "sessionToken",
    ]);
  });

  it("keeps an expired session (hint only) and never drops one that cannot be read", async () => {
    const storage = memoryStorage();
    const store = new SessionStore(storage, () => INSTALL_ID);
    await store.save(session);
    expect(await store.load(new Date("2027-02-01T00:00:00Z"))).toEqual(session);
    storage.data.set("yaarian.session", "not json");
    await expect(store.load(new Date("2026-12-16T00:00:00Z"))).rejects.toThrow(); // the person is asked (F-T-048-421)
    expect(storage.data.get("yaarian.session")).toBe("not json");
  });

  it("mints the install id once and reuses it", async () => {
    const storage = memoryStorage();
    let minted = 0;
    const store = new SessionStore(storage, () => {
      minted += 1;
      return INSTALL_ID;
    });
    expect(await store.getOrCreateInstallId()).toBe(INSTALL_ID);
    expect(await store.getOrCreateInstallId()).toBe(INSTALL_ID);
    expect(minted).toBe(1);
  });

  it("takes the id from expo-crypto's native randomUUID (item 3)", () => {
    const { randomUUID } = jest.requireMock("expo-crypto") as { randomUUID: jest.Mock };
    randomUUID.mockReturnValueOnce(INSTALL_ID);
    expect(generateInstallId()).toBe(INSTALL_ID);
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it("fails closed when expo-crypto throws, without touching Math.random or crypto (item 3)", () => {
    const { randomUUID } = jest.requireMock("expo-crypto") as { randomUUID: jest.Mock };
    randomUUID.mockImplementationOnce(() => {
      throw new Error("native module missing");
    });
    const mathRandom = jest.spyOn(Math, "random");
    const jsRandomUUID = jest.fn(() => INSTALL_ID);
    (globalThis as { crypto?: unknown }).crypto = { randomUUID: jsRandomUUID, getRandomValues: jest.fn() };
    expect(() => generateInstallId()).toThrow(InstallIdUnavailableError);
    expect(mathRandom).not.toHaveBeenCalled();
    expect(jsRandomUUID).not.toHaveBeenCalled();
    mathRandom.mockRestore();
    delete (globalThis as { crypto?: unknown }).crypto;
  });

  it("never trusts a bound JavaScript shim of crypto.getRandomValues, which stringifies as native code", () => {
    const { randomUUID } = jest.requireMock("expo-crypto") as { randomUUID: jest.Mock };
    randomUUID.mockImplementationOnce(() => {
      throw new Error("native module missing");
    });
    const shimCalls = jest.fn();
    const shim = ((array: Uint8Array) => {
      shimCalls();
      return array.fill(7);
    }).bind(null); // toString() contains "[native code]", the check the review bypassed
    expect(Function.prototype.toString.call(shim)).toContain("[native code]");
    (globalThis as { crypto?: unknown }).crypto = { getRandomValues: shim, randomUUID: () => INSTALL_ID };
    expect(() => generateInstallId()).toThrow(InstallIdUnavailableError);
    expect(shimCalls).not.toHaveBeenCalled();
    delete (globalThis as { crypto?: unknown }).crypto;
  });

  it("fails closed when the native value is not a valid install id", () => {
    expect(() => generateInstallId(() => "not-a-uuid")).toThrow(InstallIdUnavailableError);
    expect(() => generateInstallId(() => undefined as unknown as string)).toThrow(InstallIdUnavailableError);
  });
});

describe("event socket", () => {
  afterEach(() => jest.useRealTimers());

  type FakeSocket = {
    url: string;
    protocols: string[];
    protocol: string;
    onopen: (() => void) | null;
    onmessage: ((m: { data: unknown }) => void) | null;
    onclose: (() => void) | null;
    onerror: (() => void) | null;
    close: () => void;
  };

  function fakeFactory() {
    const sockets: FakeSocket[] = [];
    const create = (url: string, protocols: string[]) => {
      const socket: FakeSocket = { url, protocols, protocol: protocols[0] ?? "", onopen: null, onmessage: null, onclose: null, onerror: null, close: jest.fn() };
      sockets.push(socket);
      return socket;
    };
    return { sockets, create };
  }

  it("authenticates through the subprotocol header, never the URL", () => {
    const { sockets, create } = fakeFactory();
    connectEvents({
      url: eventsUrl("https://api.example.test/", "/v1/events"),
      token: TOKEN,
      onEvent: jest.fn(),
      onStatus: jest.fn(),
      createSocket: create,
    });
    expect(sockets[0]!.url).toBe("wss://api.example.test/v1/events");
    expect(sockets[0]!.protocols).toEqual(["yaarian.v1", TOKEN]);
    expect(sockets[0]!.url).not.toContain(TOKEN);
  });

  it("trusts only a connection whose selected subprotocol is yaarian.v1 (item 11)", () => {
    jest.useFakeTimers();
    const { sockets, create } = fakeFactory();
    const events: unknown[] = [];
    const statuses: SocketStatus[] = [];
    const stop = connectEvents({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: (e) => events.push(e), onStatus: (s) => statuses.push(s), createSocket: create });
    sockets[0]!.protocol = ""; // the server selected nothing, or echoed the token
    sockets[0]!.onopen!();
    expect(sockets[0]!.close).toHaveBeenCalled();
    expect(statuses).not.toContain("open");
    sockets[0]!.protocol = TOKEN;
    sockets[0]!.onmessage!({ data: JSON.stringify({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "call.accepted", callId: "call_DDDDDDDDDDDDDDDDDDDDDD" }) });
    expect(events).toHaveLength(0);
    stop();
  });

  it("delivers valid events, ignores junk, and reconnects with backoff", () => {
    jest.useFakeTimers();
    const { sockets, create } = fakeFactory();
    const events: unknown[] = [];
    const statuses: SocketStatus[] = [];
    const stop = connectEvents({
      url: "wss://x.test/v1/events",
      token: TOKEN,
      onEvent: (e) => events.push(e),
      onStatus: (s) => statuses.push(s),
      createSocket: create,
    });
    sockets[0]!.onopen!();
    sockets[0]!.onmessage!({ data: "garbage" });
    sockets[0]!.onmessage!({
      data: JSON.stringify({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "call.accepted", callId: "call_DDDDDDDDDDDDDDDDDDDDDD" }),
    });
    expect(events).toHaveLength(1);
    sockets[0]!.onclose!();
    jest.advanceTimersByTime(6_000); // the first wait, with what chance adds to it (T-052 A7f)
    expect(sockets).toHaveLength(2);
    stop();
    sockets[1]!.onclose!();
    jest.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
    expect(statuses).toContain("closed");
  });

  it("asks for an update on a protocol version mismatch and ignores unknown event types", () => {
    const wrongVersion = JSON.stringify({ v: 2, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "error", code: "internal" });
    expect(parseServerFrame(wrongVersion)).toEqual({ kind: "update_required" });
    expect(parseServerFrame(JSON.stringify({ v: 1, type: "unknown.event" }))).toEqual({ kind: "ignored" });
    expect(parseServerFrame(42)).toEqual({ kind: "ignored" });
  });
});
