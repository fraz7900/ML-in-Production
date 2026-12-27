import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { createAudioQueue } from "../src/calls/audioQueue";
import { createCallRuntime } from "../src/calls/callRuntime";
import {
  AuthController,
  SESSION_ENDED_TEXT,
  SIGN_OUT_UNCONFIRMED_TEXT,
  STORAGE_CLEAR_TEXT,
  type SessionApi,
} from "../src/session/authController";
import { SessionStore, type StoredSession } from "../src/session/sessionStore";
import { ScopeOwner, SessionScope } from "../src/sync/sessionScope";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { FakeApi, FakeClock as CallFakeClock, incoming, ringing, settle, view } from "../test-support/callFakes";
import { INSTALL_ID, ME, jsonResponse } from "../test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush, type Log } from "../test-support/mediaFakes";
import { accountFor, deferred, memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const SESSION_KEY = "yaarian.session";
const BASE_MS = Date.parse("2026-12-22T12:00:00.000Z");
const isoAt = (offsetMs: number) => new Date(BASE_MS + offsetMs).toISOString();
const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };

class FakeClock {
  nowMs = BASE_MS;
  monotonicMs = 0;
  private nextId = 1;
  private readonly timers = new Map<number, { at: number; run: () => void }>();

  now = (): Date => new Date(this.nowMs);

  schedule = (run: () => void, delayMs: number): (() => void) => {
    const id = this.nextId++;
    this.timers.set(id, { at: this.nowMs + delayMs, run });
    return () => {
      this.timers.delete(id);
    };
  };

  advance(ms: number): void {
    this.nowMs += ms;
    this.monotonicMs += ms;
    const due = [...this.timers.entries()].filter(([, t]) => t.at <= this.nowMs).sort((a, b) => a[1].at - b[1].at);
    for (const [id, timer] of due) {
      if (!this.timers.has(id)) continue;
      this.timers.delete(id);
      timer.run();
    }
  }
}

interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  hasBody: boolean;
}

function makeHarness(options: {
  seed?: StoredSession;
  fetchImpl?: (url: string, init: RequestInit | undefined, recorded: RecordedRequest) => Promise<Response>;
  register?: () => Promise<never>;
} = {}) {
  const clock = new FakeClock();
  const requests: RecordedRequest[] = [];
  const seed = options.seed;
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    ...(seed === undefined ? {} : { [SESSION_KEY]: JSON.stringify(seed) }),
  });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const recorded: RecordedRequest = {
      url,
      method: init?.method ?? "GET",
      headers,
      body: init?.body,
      hasBody: init !== undefined && "body" in init && init.body !== undefined,
    };
    requests.push(recorded);
    if (options.fetchImpl !== undefined) return options.fetchImpl(url, init, recorded);
    return jsonResponse({ expiresAt: isoAt(365 * DAY_MS) }, 200);
  }) as unknown as typeof fetch;

  let controller: AuthController | null = null;
  const rejected = (token: string) => void controller?.sessionRejected(token);
  const client = new ApiClient({
    baseUrl: "https://api.example.test",
    getToken: () => controller?.token() ?? null,
    onUnauthorized: rejected,
    fetchImpl,
  });
  const owner = new ScopeOwner(client, rejected, clock.schedule);
  const sessionApi: SessionApi = {
    renewSession: (token, signal) => client.forSession(token, { onUnauthorized: () => undefined }).renewSession(signal),
    deleteSession: (token, signal) => client.forSession(token, { onUnauthorized: () => undefined }).deleteSession(signal),
  };
  const register = options.register ?? (async () => ({ ...sessionOf("B"), ageAssurance: "declared" }) as never);
  controller = new AuthController(store, register, clock.now, owner, {
    api: sessionApi,
    schedule: clock.schedule,
    monotonicNow: () => clock.monotonicMs,
  });
  return { clock, requests, storage, store, client, owner, controller };
}

describe("T-033 S3: stored expiry is only a hint", () => {
  it("keeps an expired stored session, renews it at start, and updates stored expiry", async () => {
    const expired: StoredSession = { ...sessionOf("A"), expiresAt: isoAt(-2 * DAY_MS) };
    const renewedAt = isoAt(365 * DAY_MS);
    const h = makeHarness({
      seed: expired,
      fetchImpl: async () => jsonResponse({ expiresAt: renewedAt }, 200),
    });
    await h.controller.load();
    expect(h.controller.getView().state).toMatchObject({ kind: "signedIn", session: expired });
    await flush();
    expect(h.requests.filter((r) => r.url.endsWith("/v1/session/renew"))).toHaveLength(1);
    await h.controller.settled();
    const stored = JSON.parse(h.storage.data.get(SESSION_KEY)!) as StoredSession;
    expect(stored).toEqual({ ...expired, expiresAt: renewedAt });
    expect(h.controller.getView().state).toMatchObject({ kind: "signedIn", session: { ...expired, expiresAt: renewedAt } });
  });

  it("ends the session when renewal answers 401", async () => {
    const expired: StoredSession = { ...sessionOf("A"), expiresAt: isoAt(-DAY_MS) };
    const h = makeHarness({
      seed: expired,
      fetchImpl: async () => jsonResponse({ error: "unauthorized" }, 401),
    });
    await h.controller.load();
    await flush();
    await h.controller.settled();
    expect(h.controller.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT });
    expect(h.storage.data.has(SESSION_KEY)).toBe(false);
  });

  it("keeps an expired stored session when there is no network", async () => {
    const expired: StoredSession = { ...sessionOf("A"), expiresAt: isoAt(-DAY_MS) };
    const h = makeHarness({
      seed: expired,
      fetchImpl: async () => {
        throw new TypeError("offline");
      },
    });
    await h.controller.load();
    await flush();
    await h.controller.settled();
    expect(h.controller.getView()).toMatchObject({ state: { kind: "signedIn", session: expired }, error: null, notice: null });
    expect(JSON.parse(h.storage.data.get(SESSION_KEY)!)).toEqual(expired);
  });
});

describe("T-033 S3: renewal schedule and guards", () => {
  it("renews once at start whatever expiry says (F-T-033-204), and on foreground under 364d or over 366d (not at 364d)", async () => {
    const fail503 = async () => new Response(null, { status: 503 });
    const under = makeHarness({ seed: { ...sessionOf("A"), expiresAt: isoAt(363 * DAY_MS) }, fetchImpl: fail503 });
    await under.controller.load();
    await flush();
    expect(under.requests).toHaveLength(1);
    under.clock.advance(HOUR_MS);
    under.controller.onForeground();
    await flush();
    expect(under.requests).toHaveLength(2);

    const ok = makeHarness({ seed: { ...sessionOf("A"), expiresAt: isoAt(364 * DAY_MS + HOUR_MS) }, fetchImpl: fail503 });
    await ok.controller.load();
    await flush();
    expect(ok.requests).toHaveLength(1); // start always tries once (F-T-033-204)
    ok.clock.advance(HOUR_MS);
    ok.controller.onForeground();
    await flush();
    expect(ok.requests).toHaveLength(1); // 364d left on foreground: no renewal

    const ahead = makeHarness({ seed: { ...sessionOf("A"), expiresAt: isoAt(367 * DAY_MS) }, fetchImpl: fail503 });
    await ahead.controller.load();
    await flush();
    expect(ahead.requests).toHaveLength(1);
    ahead.clock.advance(HOUR_MS);
    ahead.controller.onForeground();
    await flush();
    expect(ahead.requests).toHaveLength(2);
  });

  it("sends once for two simultaneous triggers and at most once an hour", async () => {
    const gate = deferred<Response>();
    let calls = 0;
    const h = makeHarness({
      seed: { ...sessionOf("A"), expiresAt: isoAt(10 * DAY_MS) },
      fetchImpl: async () => {
        calls += 1;
        return gate.promise;
      },
    });
    await h.controller.load();
    h.controller.onForeground();
    await flush();
    expect(calls).toBe(1);
    gate.resolve(jsonResponse({ expiresAt: isoAt(10 * DAY_MS) }, 200)); // the hour applies after a success (D-339)
    await flush();
    h.clock.advance(HOUR_MS - 1);
    h.controller.onForeground();
    await flush();
    expect(calls).toBe(1);
    h.clock.advance(1);
    h.controller.onForeground();
    await flush();
    expect(calls).toBe(2);
  });

  it("ignores a renewal reply arriving after sign-out or after another account signed in", async () => {
    const renewGate = deferred<Response>();
    const h = makeHarness({
      seed: { ...sessionOf("A"), expiresAt: isoAt(10 * DAY_MS) },
      fetchImpl: async (url) => {
        if (url.endsWith("/v1/session/renew")) return renewGate.promise;
        return new Response(null, { status: 204 });
      },
    });
    await h.controller.load();
    await flush();
    expect(h.requests.filter((r) => r.url.endsWith("/v1/session/renew"))).toHaveLength(1);
    await h.controller.signOut();
    await h.controller.register(FORM);
    await h.controller.settled();
    renewGate.resolve(jsonResponse({ expiresAt: isoAt(365 * DAY_MS) }, 200));
    await flush();
    await h.controller.settled();
    const stored = JSON.parse(h.storage.data.get(SESSION_KEY)!) as StoredSession;
    expect(stored.accountId).toBe(accountFor("B"));
    expect(h.controller.token()).toBe(tokenFor("B"));
  });

  it("ignores a wrong renewal reply and drops unknown extra fields (D-260)", async () => {
    const seed = { ...sessionOf("A"), expiresAt: isoAt(10 * DAY_MS) };
    const bad = makeHarness({ seed, fetchImpl: async () => jsonResponse({ expiresAt: 12345 }, 200) });
    await bad.controller.load();
    await flush();
    await bad.controller.settled();
    expect(JSON.parse(bad.storage.data.get(SESSION_KEY)!)).toEqual(seed);
    expect(bad.controller.getView().error).toBeNull();

    const renewedAt = isoAt(365 * DAY_MS);
    const extra = makeHarness({
      seed,
      fetchImpl: async () => jsonResponse({ expiresAt: renewedAt, extraField: "ignored" }, 200),
    });
    await extra.controller.load();
    await flush();
    await extra.controller.settled();
    const stored = JSON.parse(extra.storage.data.get(SESSION_KEY)!) as Record<string, unknown>;
    expect(stored).toEqual({ ...seed, expiresAt: renewedAt });
    expect("extraField" in stored).toBe(false);
  });
});

describe("T-033 S3: request shape and privacy", () => {
  it("sends POST /v1/session/renew and DELETE /v1/session with Authorization only, no body, no content-type", async () => {
    const h = makeHarness({
      seed: { ...sessionOf("A"), expiresAt: isoAt(10 * DAY_MS) },
      fetchImpl: async (url) => (url.endsWith("/v1/session") ? new Response(null, { status: 204 }) : jsonResponse({ expiresAt: isoAt(365 * DAY_MS) }, 200)),
    });
    await h.controller.load();
    await flush();
    await h.controller.signOut();
    expect(h.requests).toHaveLength(2);
    const [renew, del] = h.requests as [RecordedRequest, RecordedRequest];
    expect(renew.method).toBe("POST");
    expect(renew.url).toBe("https://api.example.test/v1/session/renew");
    expect(renew.headers.Authorization).toBe(`Bearer ${tokenFor("A")}`);
    expect(renew.hasBody).toBe(false);
    expect(Object.keys(renew.headers).some((k) => k.toLowerCase() === "content-type")).toBe(false);

    expect(del.method).toBe("DELETE");
    expect(del.url).toBe("https://api.example.test/v1/session");
    expect(del.headers.Authorization).toBe(`Bearer ${tokenFor("A")}`);
    expect(del.hasBody).toBe(false);
    expect(Object.keys(del.headers).some((k) => k.toLowerCase() === "content-type")).toBe(false);
  });

  it("never logs the token to console or puts it in error text", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const h = makeHarness({
        seed: { ...sessionOf("A"), expiresAt: isoAt(-DAY_MS) },
        fetchImpl: async () => {
          throw new Error(`boom ${tokenFor("A")}`);
        },
      });
      await h.controller.load();
      await flush();
      await h.controller.signOut();
      const allOutput = [...errorSpy.mock.calls, ...warnSpy.mock.calls, ...logSpy.mock.calls].flat().join(" ");
      expect(allOutput).not.toContain(tokenFor("A"));
      expect(h.controller.getView().error ?? "").not.toContain(tokenFor("A"));
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
      logSpy.mockRestore();
    }
  });
});

describe("T-033 S3: sign-out ordering, timeout, and offline notice", () => {
  it("waits for the call runtime hang-up request to settle before sending DELETE, while erasing immediately", async () => {
    const log: Log = [];
    const callClock = new CallFakeClock();
    const callApi = new FakeApi(log, { mode: "auto", now: callClock.now });
    const room = new FakeRoom(log);
    const capture = new FakeCapture(log);
    const bridge = new FakeAudioBridge(log);
    const scope = new SessionScope({ api: callApi as never, bus: { subscribe: () => () => undefined } as never });
    const runtime = createCallRuntime({
      api: callApi,
      bus: { subscribe: () => () => undefined },
      selfId: ME,
      environment: "production",
      blockPeer: async () => undefined,
      native: {
        audio: createAudioQueue(bridge),
        capture,
        createRoom: () => room,
        sdk: { setLogLevel: () => undefined },
        guard: { isInstalled: () => true, protect: () => undefined },
      },
      now: callClock.now,
      setTimer: callClock.setTimer,
      acceptEnabled: true,
    });
    scope.owned("calls", () => runtime);
    const call = incoming(callClock);
    runtime.controller.handleEvent(ringing(call));
    runtime.controller.accept(runtime.controller.snapshot().gen, call.id);
    await settle();
    callApi.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await flush();

    const endGate = deferred<ReturnType<typeof view>>();
    const origAct = callApi.act.bind(callApi);
    let hangUpSettled = false;
    callApi.act = async (callId, action, signal) => {
      if (action === "end") {
        log.push("hangup:start");
        const result = await endGate.promise;
        hangUpSettled = true;
        log.push("hangup:settled");
        return result;
      }
      return origAct(callId, action, signal);
    };

    const clock = new FakeClock();
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(sessionOf("A")) });
    const store = new SessionStore(storage, () => INSTALL_ID);
    const deleteEvents: string[] = [];
    const controller = new AuthController(
      store,
      async () => {
        throw new Error("unused");
      },
      clock.now,
      {
        opened: () => undefined,
        ending: () => scope.drain(),
      },
      {
        api: {
          renewSession: async () => ({ expiresAt: isoAt(365 * DAY_MS) }),
          deleteSession: async () => {
            deleteEvents.push(hangUpSettled ? "delete:after-hangup" : "delete:before-hangup");
            log.push("delete:sent");
          },
        },
        schedule: clock.schedule,
      },
    );
    await controller.load();
    const signingOut = controller.signOut();
    await flush();
    // Erase completed WITHOUT waiting for hang-up or DELETE; room already left immediately.
    expect(storage.data.has(SESSION_KEY)).toBe(false);
    expect(room.disconnects).toBe(1);
    expect(deleteEvents).toEqual([]);

    endGate.resolve(view({ ...call, state: "ended" }, true));
    await signingOut;
    expect(deleteEvents).toEqual(["delete:after-hangup"]);
  });

  it("aborts DELETE after 5 seconds when the server hangs and shows the offline line", async () => {
    const h = makeHarness({
      seed: sessionOf("A"),
      fetchImpl: async (_url, init) =>
        await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    });
    await h.controller.load();
    const p = h.controller.signOut();
    await flush();
    expect(h.storage.data.has(SESSION_KEY)).toBe(false);
    h.clock.advance(5_000);
    await p;
    expect(h.controller.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SIGN_OUT_UNCONFIRMED_TEXT });
  });

  it("shows no offline line on 401 and lets erase failure message win", async () => {
    const unauth = makeHarness({
      seed: sessionOf("A"),
      fetchImpl: async () => jsonResponse({ error: "unauthorized" }, 401),
    });
    await unauth.controller.load();
    await unauth.controller.signOut();
    expect(unauth.controller.getView()).toMatchObject({ state: { kind: "signedOut" }, error: null });

    const bothFail = makeHarness({
      seed: sessionOf("A"),
      fetchImpl: async () => {
        throw new ApiError("network", 0);
      },
    });
    await bothFail.controller.load();
    bothFail.storage.deleteItem = async () => {
      throw new Error("delete failed");
    };
    await bothFail.controller.signOut();
    expect(bothFail.controller.getView()).toMatchObject({ state: { kind: "signingOut", failed: true }, error: STORAGE_CLEAR_TEXT });
  });

  it("sends only one DELETE request when sign-out is pressed twice", async () => {
    const deleteGate = deferred<Response>();
    const h = makeHarness({
      seed: sessionOf("A"),
      fetchImpl: async () => deleteGate.promise,
    });
    await h.controller.load();
    const first = h.controller.signOut();
    const second = h.controller.signOut();
    await flush();
    expect(h.requests.filter((r) => r.method === "DELETE" && r.url.endsWith("/v1/session"))).toHaveLength(1);
    deleteGate.resolve(new Response(null, { status: 204 }));
    await Promise.all([first, second]);
    expect(h.controller.getView()).toMatchObject({ state: { kind: "signedOut" }, error: null });
  });
});
