/**
 * @jest-environment node
 *
 * PR #200 at 825d2610, fresh Opus round 5: the sign-out of #200 with the call room of #194. Real: AuthController,
 * ScopeOwner, ApiClient, call API, runtime, controller, media adapter, SDK room wrapper, livekit-client and the native
 * track class. Fake: fetch, storage, clock, the native module and the engine's network calls.
 */
import { createAudioQueue } from "../src/calls/audioQueue";
import { createCallApi } from "../src/calls/callApi";
import { createCallRuntime, type CallRuntime } from "../src/calls/callRuntime";
import type { CaptureTrack } from "../src/calls/mediaTypes";
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { SESSION_ENDED_TEXT, SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, jsonResponse, makeCall } from "../test-support/fixtures";
import { FakeAudioBridge } from "../test-support/mediaFakes";
import { app, Clock, DAY, iso, KEY, type Sent } from "../test-support/pr200";
import { loadSdk, type HarnessTrack, type SdkHarness } from "../test-support/sdkRoomHarness";
import { deferred, sessionOf } from "../test-support/storageFakes";

const sdk = loadSdk();
let serial = 0;
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 12; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

type Gate = ReturnType<typeof deferred<Response>>;

function world() {
  const log: string[] = [];
  const clock = new Clock();
  const gates: Record<string, Gate | undefined> = {};
  const reply = (sent: Sent): Promise<Response> => {
    const path = sent.url.replace("https://api.example.test", "");
    const action = typeof sent.init.body === "string" ? (JSON.parse(sent.init.body) as { action?: string }).action : undefined;
    const name = action ?? (path.endsWith("/token") ? "token" : path === "/v1/calls" ? "create" : path === "/v1/session/renew" ? "renew" : sent.method === "DELETE" ? "DELETE" : "get");
    const who = String((sent.init.headers as Record<string, string>)["Authorization"]).slice(-1);
    log.push(`${who}:${name}`);
    const call = makeCall({ createdAt: iso(clock.nowMs), ringExpiresAt: iso(clock.nowMs + 60_000), state: "accepted" });
    const normal = (): Response =>
      name === "DELETE" ? new Response(null, { status: 204 })
      : name === "renew" ? jsonResponse({ expiresAt: iso(clock.nowMs + 30 * DAY) })
      : name === "token" ? jsonResponse({ token: "aaa.bbb.ccc", serverUrl: "wss://rtc.example.test", expiresAt: iso(clock.nowMs + 30_000) })
      : jsonResponse(name === "end" ? { ...call, state: "ended" } : call);
    const gate = gates[name];
    return gate === undefined ? Promise.resolve(normal()) : gate.promise.then((given) => (log.push(`${who}:${name}:answered`), given));
  };
  const a = app({ seed: sessionOf("A", ME), clock, reply });
  const hold = (name: string): Gate => (gates[name] = deferred<Response>());
  const release = (name: string): void => void (gates[name] = undefined);

  /** The session's call runtime, as callScope.ts builds it, with capture on. */
  const calls = () => {
    const h = sdk.harness();
    const track = h.captureTrack(`r5-${(serial += 1)}`);
    let permission: Promise<"granted" | "denied"> = Promise.resolve("granted");
    let acquired: Promise<CaptureTrack | null> = Promise.resolve(track);
    const audio = createAudioQueue(new FakeAudioBridge(log));
    const runtime = a.owner.current()!.owned("calls", ({ api, bus }) =>
      createCallRuntime({
        api: createCallApi(api, { environment: "production", now: () => clock.nowMs }),
        bus,
        selfId: ME,
        environment: "production",
        blockPeer: async () => undefined,
        now: () => clock.nowMs,
        setTimer: clock.schedule,
        acceptEnabled: true,
        captureEnabled: true,
        native: {
          audio,
          capture: { requestPermission: () => permission, acquire: () => acquired },
          createRoom: () => createSdkMediaRoom(h.room, { schedule: clock.schedule }),
          sdk: { setLogLevel: () => undefined },
          guard: { isInstalled: () => true, protect: () => undefined },
        },
      }),
    ) as CallRuntime;
    return { h, track, runtime, setPermission: (p: typeof permission) => void (permission = p), setAcquired: (p: typeof acquired) => void (acquired = p) };
  };
  return { ...a, log, hold, release, calls };
}
type World = ReturnType<typeof world>;
type Calls = ReturnType<World["calls"]>;

const bus = (h: SdkHarness) => (h.room as unknown as { engine: { emit(event: string, ...args: unknown[]): boolean } }).engine;
const micOpen = (track: HarnessTrack): boolean => track.raw.readyState === "live";
const start = async (c: Calls) => {
  c.runtime.controller.start(FRIENDSHIP, FRIEND);
  await settle();
};

interface Case {
  name: string;
  /** Brings the call to the state; returns what is released only after the session is over. */
  arrange: (w: World, c: Calls) => Promise<(() => void) | void>;
  /** The room was handed to the SDK, so the teardown must ask it to disconnect. */
  entered: boolean;
  /** `end` was already in flight before the person signed out. */
  already?: boolean;
}

const cases: Case[] = [
  { name: "joining, token pending", entered: false, arrange: async (w, c) => { const g = w.hold("token"); await start(c); return () => g.resolve(jsonResponse({ token: "aaa.bbb.ccc", serverUrl: "wss://rtc.example.test", expiresAt: iso(w.clock.nowMs + 30_000) })); } },
  { name: "joining, connect pending", entered: true, arrange: async (_w, c) => { const g = deferred(); const real = c.h.room.connect.bind(c.h.room); c.h.room.connect = async (...args) => { await g.promise; return real(...args); }; await start(c); return () => g.resolve(); } },
  { name: "active, permission pending", entered: true, arrange: async (_w, c) => { const g = deferred<"granted" | "denied">(); c.setPermission(g.promise); await start(c); return () => g.resolve("granted"); } },
  { name: "active, microphone acquisition pending", entered: true, arrange: async (_w, c) => { const g = deferred<CaptureTrack | null>(); c.setAcquired(g.promise); await start(c); return () => g.resolve(c.track); } },
  ...(["createSender", "addTrack", "negotiate"] as const).map((step): Case => ({
    name: `active, publish pending in ${step}`, entered: true,
    arrange: async (_w, c) => { const g = c.h.hold(step); await start(c); expect(c.h.reached(step)).toBe(1); return () => g.resolve(); },
  })),
  { name: "active, published", entered: true, arrange: async (_w, c) => { await start(c); expect(c.runtime.controller.snapshot()).toMatchObject({ phase: "active", connected: true }); } },
  { name: "publish timed out after 8 s, `end` in flight", entered: true, already: true, arrange: async (w, c) => { const g = c.h.hold("addTrack"); await start(c); w.clock.advance(8_000); await settle(); return () => g.resolve(); } },
  { name: "publish revoked by the server while pending, `end` in flight", entered: true, already: true, arrange: async (_w, c) => { const g = c.h.hold("negotiate"); await start(c); bus(c.h).emit("localTrackUnpublished", { trackSid: "TR_1" }); g.resolve(); await settle(); } },
  { name: "room reconnecting, `end` in flight", entered: true, already: true, arrange: async (_w, c) => { await start(c); c.h.room.setAndEmitConnectionState("reconnecting"); await settle(); } },
  { name: "hung up by the person, `end` in flight", entered: true, already: true, arrange: async (_w, c) => { await start(c); const s = c.runtime.controller.snapshot(); c.runtime.controller.hangUp(s.gen, s.callId); } },
];

const acquiredBefore = (c: Case): boolean => !/token|connect|permission|acquisition/.test(c.name);

describe.each(cases)("$name", (item) => {
  async function ready() {
    const w = world();
    await w.auth.load();
    await settle();
    const c = w.calls();
    const end = w.hold("end");
    const late = await item.arrange(w, c);
    expect(w.log.filter((line) => line === "A:end")).toHaveLength(item.already === true ? 1 : 0);
    if (acquiredBefore(item) && item.already !== true) expect(micOpen(c.track)).toBe(true); // the test is not vacuous
    return { w, c, end, late: late ?? (() => undefined) };
  }

  test("sign-out: mic stopped and room left at once, one `end`, DELETE only after its answer, nothing revives", async () => {
    const { w, c, end, late } = await ready();
    const done = w.auth.signOut();
    // synchronous: the same turn as the tap
    if (acquiredBefore(item)) expect(micOpen(c.track)).toBe(false);
    if (item.entered) expect(c.h.log).toContain("room:disconnect");
    await settle();
    expect(w.log.filter((line) => line === "A:end")).toHaveLength(1);
    expect(w.log).not.toContain("A:DELETE");
    expect(w.auth.getView().state.kind).toBe("signingOut");
    const from = c.h.native.calls.length;
    late(); // the pending native or network work answers while the drain still waits
    await settle();
    expect(w.log).not.toContain("A:DELETE");
    end.resolve(jsonResponse(makeCall({ state: "ended" })));
    await settle();
    await done;
    expect(w.log.slice(w.log.indexOf("A:end")).filter((line) => line.startsWith("A:") && line !== "A:token:answered")).toEqual(["A:end", "A:end:answered", "A:DELETE"]);
    expect(w.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: null });
    expect(w.storage.data.has(KEY)).toBe(false);
    w.clock.advance(60_000);
    await settle();
    if (item.name !== "active, permission pending" && item.name !== "joining, token pending" && item.name !== "joining, connect pending") expect(micOpen(c.track)).toBe(false);
    expect(c.h.native.calls.slice(from)).not.toContain(`enabled:${c.track.id}:true`);
    expect(c.h.room.state).toBe(item.entered ? "disconnected" : c.h.room.state);
    expect(w.log.filter((line) => line.startsWith("A:")).at(-1)).toBe("A:DELETE");
  });

  test("a 401 (session ended by itself): mic stopped and room left in the same turn, nothing more is sent", async () => {
    const { w, c, end, late } = await ready();
    const before = w.log.filter((line) => line.startsWith("A:")).length;
    void w.auth.sessionRejected(sessionOf("A").sessionToken);
    if (acquiredBefore(item)) expect(micOpen(c.track)).toBe(false);
    if (item.entered) expect(c.h.log).toContain("room:disconnect");
    expect(w.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT });
    late();
    end.resolve(jsonResponse({ error: "unauthorized" }, 401)); // our server's 401: any other says nothing (384)
    await settle();
    w.clock.advance(60_000);
    await settle();
    expect(w.log.filter((line) => line.startsWith("A:") && !line.endsWith(":answered"))).toHaveLength(before);
    if (/acquisition/.test(item.name)) expect(micOpen(c.track)).toBe(false);
    if (item.entered) expect(c.h.room.state).toBe("disconnected");
  });
});

describe("the sign-out cannot hang or be skipped", () => {
  const live = async () => {
    const w = world();
    await w.auth.load();
    await settle();
    const c = w.calls();
    await start(c);
    expect(c.runtime.controller.snapshot().connected).toBe(true);
    return { w, c };
  };

  test("`end` and DELETE never answer: DELETE at 5 s, signed out at 10 s with the notice", async () => {
    const { w, c } = await live();
    w.hold("end");
    w.hold("DELETE");
    const done = w.auth.signOut();
    expect(micOpen(c.track)).toBe(false);
    await settle();
    w.clock.advance(4_999);
    await settle();
    expect(w.log).not.toContain("A:DELETE");
    w.clock.advance(1);
    await settle();
    expect(w.log).toContain("A:DELETE");
    w.clock.advance(5_000);
    await done;
    expect(w.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SIGN_OUT_UNCONFIRMED_TEXT });
  });

  test.each(["throws", "rejects", "never settles"])("SDK disconnect %s: `end`, then DELETE, then signed out", async (how) => {
    const { w, c } = await live();
    c.h.room.disconnect = () => {
      if (how === "throws") throw new Error("native");
      return how === "rejects" ? Promise.reject(new Error("native")) : new Promise(() => undefined);
    };
    const done = w.auth.signOut();
    expect(micOpen(c.track)).toBe(false);
    await done;
    expect(w.log.slice(-2)).toEqual(expect.arrayContaining(["A:DELETE"]));
    expect(w.log.indexOf("A:end")).toBeGreaterThan(-1);
    expect(w.log.indexOf("A:end")).toBeLessThan(w.log.indexOf("A:DELETE"));
    expect(w.auth.getView().state.kind).toBe("signedOut");
  });

  test.each([401, 409, 500])("`end` is answered %i: DELETE is still sent once and the person is signed out", async (status) => {
    const { w } = await live();
    const end = w.hold("end");
    const done = w.auth.signOut();
    await settle();
    // S3d (384): the 401 row carries our server's body, without which it would be an ordinary failed request.
    end.resolve(jsonResponse({ error: status === 401 ? "unauthorized" : status === 409 ? "conflict" : "internal" }, status));
    await done;
    expect(w.log.filter((line) => line === "A:DELETE")).toHaveLength(1);
    expect(w.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: null });
  });

  test("the renewal of the app start is answered 401 during a live call: mic closed before the state changes, no DELETE", async () => {
    const w = world();
    const renew = w.hold("renew");
    await w.auth.load();
    await settle();
    const c = w.calls();
    await start(c);
    expect(micOpen(c.track)).toBe(true);
    const openWhenSignedOut: boolean[] = [];
    w.auth.subscribe(() => void (w.auth.getView().state.kind === "signedOut" && openWhenSignedOut.push(micOpen(c.track))));
    renew.resolve(jsonResponse({ error: "unauthorized" }, 401));
    await settle();
    expect(openWhenSignedOut[0]).toBe(false);
    expect(c.h.room.state).toBe("disconnected");
    expect(w.log.filter((line) => /end|DELETE/.test(line))).toEqual([]);
  });

  test("signing out while the renewal is in flight during a call: its late answer brings nothing back", async () => {
    const w = world();
    const renew = w.hold("renew");
    await w.auth.load();
    await settle();
    const c = w.calls();
    await start(c);
    const done = w.auth.signOut();
    renew.resolve(jsonResponse({ expiresAt: iso(w.clock.nowMs + 30 * DAY) }));
    await done;
    await settle();
    expect(w.auth.getView().state.kind).toBe("signedOut");
    expect(w.storage.data.has(KEY)).toBe(false);
    expect(w.log.indexOf("A:end")).toBeLessThan(w.log.indexOf("A:DELETE"));
  });
});

describe("negative controls: the checks above can fail", () => {
  const live = async () => {
    const w = world();
    await w.auth.load();
    await settle();
    const c = w.calls();
    await start(c);
    return { w, c };
  };
  const hangUp = (c: Calls): void => {
    const s = c.runtime.controller.snapshot();
    c.runtime.controller.hangUp(s.gen, s.callId);
  };

  test("a runtime that does not wait for `end` lets DELETE overtake its answer", async () => {
    const { w, c } = await live();
    w.hold("end");
    c.runtime.finish = () => (hangUp(c), Promise.resolve());
    await w.auth.signOut();
    expect(w.log).toContain("A:DELETE");
    expect(w.log).not.toContain("A:end:answered");
  });

  test("a runtime that only closes sends no `end`", async () => {
    const { w, c } = await live();
    c.runtime.finish = () => (c.runtime.close(), Promise.resolve());
    await w.auth.signOut();
    expect(w.log).not.toContain("A:end");
  });

  test("a 401 whose scope does not close the runtime leaves the microphone open", async () => {
    const { w, c } = await live();
    c.runtime.close = () => undefined;
    void w.auth.sessionRejected(sessionOf("A").sessionToken);
    await settle();
    expect(micOpen(c.track)).toBe(true);
  });
});

describe("unknown fields in replies (#193, #196)", () => {
  test("a renewal reply with new fields still moves the expiry; the new fields and a foreign token are not stored", async () => {
    const w = world();
    const renew = w.hold("renew");
    await w.auth.load();
    await settle();
    const expiresAt = iso(w.clock.nowMs + 30 * DAY);
    renew.resolve(jsonResponse({ expiresAt, sessionToken: sessionOf("Z").sessionToken, extra: { deep: [1] } }));
    await settle();
    const expected = { ...sessionOf("A", ME), expiresAt };
    expect(w.auth.getView().state).toEqual({ kind: "signedIn", session: expected });
    expect(JSON.parse(w.storage.data.get(KEY)!)).toEqual(expected);
  });

  test.each([{}, { expiresAt: "soon" }, { expiresAt: null, extra: 1 }, []])("a renewal reply without a valid expiry changes nothing: %j", async (body) => {
    const w = world();
    const renew = w.hold("renew");
    await w.auth.load();
    await settle();
    renew.resolve(jsonResponse(body));
    await settle();
    expect(w.auth.getView().state).toEqual({ kind: "signedIn", session: sessionOf("A", ME) });
  });

  test("an `end` reply with new fields settles the drain", async () => {
    const w = world();
    await w.auth.load();
    await settle();
    await start(w.calls());
    const end = w.hold("end");
    const done = w.auth.signOut();
    end.resolve(jsonResponse({ ...makeCall({ state: "ended" }), extra: { a: 1 } }));
    await done;
    expect(w.log.slice(-1)).toEqual(["A:DELETE"]);
    expect(w.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: null });
  });
});

describe("nothing of the old account reaches the next one", () => {
  test("a publish and an `end` of A that answer after B registered change nothing for B, whose own call stays up", async () => {
    const w = world();
    await w.auth.load();
    await settle();
    const a = w.calls();
    const publish = a.h.hold("addTrack");
    await start(a);
    const end = w.hold("end");
    const done = w.auth.signOut();
    await settle();
    w.clock.advance(5_000); // the drain gives up on `end`; the publish timer (8 s) is still armed
    await settle();
    await done;
    await w.auth.register({ handle: "chai_lover", declaredAdult: true, acceptedTerms: true });
    if (w.auth.getView().state.kind !== "signedIn") throw new Error(`register: ${w.auth.getView().error}`);
    const b = w.calls();
    await start(b);
    expect(b.runtime.controller.snapshot()).toMatchObject({ phase: "active", connected: true, callId: CALL_ID });
    const sentByA = w.log.filter((line) => line.startsWith("A:")).length;
    publish.resolve();
    end.resolve(jsonResponse({ error: "unauthorized" }, 401)); // a late 401 with A's token
    await settle();
    w.clock.advance(8_000);
    await settle();
    expect(w.auth.getView().state).toMatchObject({ kind: "signedIn", session: { sessionToken: sessionOf("B").sessionToken } });
    expect(b.runtime.controller.snapshot()).toMatchObject({ phase: "active", connected: true });
    expect(micOpen(b.track)).toBe(true);
    expect(micOpen(a.track)).toBe(false);
    expect(a.h.room.state).toBe("disconnected");
    expect(w.log.filter((line) => line.startsWith("A:")).length).toBe(sentByA + 1); // only the answer itself
  });
});
