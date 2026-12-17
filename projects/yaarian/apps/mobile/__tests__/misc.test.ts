import { connectEvents, type SocketStatus } from "../src/events/eventSocket";
import { eventsUrl, parseServerFrame } from "../src/events/serverEvents";
import { generateInstallId, InstallIdUnavailableError } from "../src/session/installId";
import { SessionStore, type SecretStorage } from "../src/session/sessionStore";
import {
  formatClock,
  localMinuteToUtc,
  parseClock,
  resyncQuietHours,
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

  it("re-syncs when the offset changes (DST) and stays quiet otherwise", () => {
    const window = { startLocalMinute: 1320, endLocalMinute: 420 };
    const server = toUtcQuietHours(window, 300);
    expect(resyncQuietHours(window, server, 300)).toBeNull();
    expect(resyncQuietHours(window, server, 240)).toEqual(toUtcQuietHours(window, 240));
    expect(resyncQuietHours(null, server, 240)).toBeNull();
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

  it("drops an expired or corrupt session", async () => {
    const storage = memoryStorage();
    const store = new SessionStore(storage, () => INSTALL_ID);
    await store.save(session);
    expect(await store.load(new Date("2027-02-01T00:00:00Z"))).toBeNull();
    storage.data.set("yaarian.session", "not json");
    expect(await store.load(new Date("2026-12-16T00:00:00Z"))).toBeNull();
    expect(storage.data.has("yaarian.session")).toBe(false);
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

  // A stand-in for a native function: a bound function stringifies as "function () { [native code] }".
  const nativeLike = (fill: number) => ((array: Uint8Array) => array.fill(fill)).bind(null) as (array: Uint8Array) => Uint8Array;

  it("builds a UUID v4 from a native getRandomValues", () => {
    expect(generateInstallId({ getRandomValues: nativeLike(7) })).toBe("07070707-0707-4707-8707-070707070707");
  });

  it("never uses crypto.randomUUID, which @livekit/react-native shims with Math.random (M1)", () => {
    const randomUUID = jest.fn(() => INSTALL_ID);
    const id = generateInstallId({ randomUUID, getRandomValues: nativeLike(9) } as never);
    expect(randomUUID).not.toHaveBeenCalled();
    expect(id).not.toBe(INSTALL_ID);
    expect(() => generateInstallId({ randomUUID } as never)).toThrow(InstallIdUnavailableError);
  });

  it("rejects a JavaScript getRandomValues shim (as livekit installs), without calling Math.random", () => {
    const mathRandom = jest.spyOn(Math, "random");
    // Same shape as the livekit shim: a JS function that fills bytes from Math.random.
    const shim = (array: Uint8Array) => {
      for (let i = 0; i < array.length; i += 1) array[i] = Math.floor(Math.random() * 256);
      return array;
    };
    mathRandom.mockClear();
    expect(() => generateInstallId({ getRandomValues: shim })).toThrow(InstallIdUnavailableError);
    expect(mathRandom).not.toHaveBeenCalled();
    mathRandom.mockRestore();
  });

  it("fails clearly, with no weaker fallback, when the runtime has no secure source", () => {
    const mathRandom = jest.spyOn(Math, "random");
    expect(() => generateInstallId({})).toThrow(InstallIdUnavailableError);
    expect(() => generateInstallId(null)).toThrow(InstallIdUnavailableError);
    expect(mathRandom).not.toHaveBeenCalled();
    mathRandom.mockRestore();
  });
});

describe("event socket", () => {
  afterEach(() => jest.useRealTimers());

  type FakeSocket = {
    url: string;
    protocols: string[];
    onopen: (() => void) | null;
    onmessage: ((m: { data: unknown }) => void) | null;
    onclose: (() => void) | null;
    onerror: (() => void) | null;
    close: () => void;
  };

  function fakeFactory() {
    const sockets: FakeSocket[] = [];
    const create = (url: string, protocols: string[]) => {
      const socket: FakeSocket = { url, protocols, onopen: null, onmessage: null, onclose: null, onerror: null, close: jest.fn() };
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
    expect(sockets[0]!.protocols).toEqual([TOKEN]);
    expect(sockets[0]!.url).not.toContain(TOKEN);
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
    jest.advanceTimersByTime(1000);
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
