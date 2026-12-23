/** PR #200 round 1 (Opus): behaviour that holds. Real SessionStore, ScopeOwner, ApiClient and call runtime. */
import { createAudioQueue } from "../src/calls/audioQueue";
import { createCallRuntime } from "../src/calls/callRuntime";
import { SessionStore, type StoredSession } from "../src/session/sessionStore";
import { FakeApi, FakeClock as CallClock, incoming, ringing, settle, view } from "../test-support/callFakes";
import { INSTALL_ID, ME, jsonResponse } from "../test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush } from "../test-support/mediaFakes";
import { app, BASE, Clock, DAY, HOUR, hangs, iso, KEY } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const NEW = iso(BASE + 30 * DAY);
const A: StoredSession = { ...sessionOf("A"), expiresAt: iso(BASE + 10 * DAY) };
const B = sessionOf("B");
const tokenOnDisk = (data: Map<string, string>) => (data.has(KEY) ? (JSON.parse(data.get(KEY)!) as StoredSession).sessionToken : null);
const later = () => new Promise((resolve) => setImmediate(resolve));
const unhandled: unknown[] = [];
const note = (reason: unknown) => void unhandled.push(reason);
beforeAll(() => void process.on("unhandledRejection", note));
afterAll(async () => {
  await later();
  process.off("unhandledRejection", note);
  expect(unhandled).toEqual([]);
});

describe("late store writes", () => {
  it("W1 sign-out while the expiry write is held: the late write lands first, then the erase; nothing comes back", async () => {
    const h = app({ seed: A });
    const gate = deferred();
    h.storage.gates.set(`set ${KEY}`, gate.promise);
    await h.auth.load();
    await flush();
    expect(h.storage.log).toContain(`set ${KEY}`); // the write has started and is held
    const out = h.auth.signOut();
    await flush();
    expect(h.auth.token()).toBeNull();
    expect(h.deletes()).toBe(1); // the server call does not wait for the store
    gate.resolve();
    await out;
    expect(h.storage.data.has(KEY)).toBe(false);
    expect(await new SessionStore(h.storage, () => INSTALL_ID).load()).toBeNull();
  });

  it("W2 updateExpiry held, then clear(A) and save(B): B is on disk", async () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(A) });
    const store = new SessionStore(storage, () => INSTALL_ID);
    await store.load();
    const gate = deferred();
    storage.gates.set(`set ${KEY}`, gate.promise);
    const all = [store.updateExpiry(A.sessionToken, NEW), Promise.resolve()];
    await flush();
    const rest = [store.clear(A), store.save(B)];
    gate.resolve();
    await Promise.all([...all, ...rest]);
    expect(tokenOnDisk(storage.data)).toBe(tokenFor("B"));
  });

  it("W3 updateExpiry still queued when A ends writes nothing", async () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(A) });
    const store = new SessionStore(storage, () => INSTALL_ID);
    await store.load();
    const gate = deferred();
    storage.gates.set(`get yaarian.quietWindow.${A.accountId}`, gate.promise);
    const earlier = store.loadQuietWindow(A); // an earlier storage task holds the queue
    await flush();
    const late = store.updateExpiry(A.sessionToken, NEW);
    const cleared = store.clear(A);
    const saved = store.save(B);
    gate.resolve();
    await earlier;
    await expect(late).resolves.toBe(false);
    await Promise.all([cleared, saved]);
    expect(storage.log.filter((line) => line === `set ${KEY}`)).toHaveLength(1);
    expect(tokenOnDisk(storage.data)).toBe(tokenFor("B"));
  });

  it("W4 a 401 ends A while its expiry write is held and B registers: B is on disk", async () => {
    const h = app({ seed: A });
    const gate = deferred();
    h.storage.gates.set(`set ${KEY}`, gate.promise);
    await h.auth.load();
    await flush();
    void h.auth.sessionRejected(A.sessionToken);
    await h.auth.register(REGISTER_FORM);
    gate.resolve();
    await h.auth.settled();
    await later();
    expect(tokenOnDisk(h.storage.data)).toBe(tokenFor("B"));
    expect(h.auth.token()).toBe(tokenFor("B"));
  });

  it("W5 a failed expiry write keeps the token on disk and in memory", async () => {
    const h = app({ seed: A });
    h.storage.setItem = async () => {
      throw new Error("keystore");
    };
    await h.auth.load();
    await flush();
    await h.auth.settled();
    expect(h.auth.token()).toBe(A.sessionToken);
    expect(JSON.parse(h.storage.data.get(KEY)!)).toEqual(A);
    expect(h.auth.getView()).toMatchObject({ error: null, notice: null });
  });

  it("W7 an ownerless cleanup record is pinned before updateExpiry writes, so a restart keeps B", async () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(A) });
    const real = { get: storage.getItem, set: storage.setItem, del: storage.deleteItem };
    const fail = async () => { throw new Error("keystore"); };
    const store = new SessionStore(storage, () => INSTALL_ID);
    storage.getItem = fail; // "start over" with an unreadable store leaves an ownerless record ...
    storage.deleteItem = fail; // ... and the erase fails too
    await expect(store.clear(null)).rejects.toThrow();
    storage.setItem = fail;
    await expect(store.save(B)).rejects.toThrow();
    Object.assign(storage, { getItem: real.get, setItem: real.set, deleteItem: real.del });
    await expect(store.updateExpiry(B.sessionToken, NEW)).resolves.toBe(true);
    expect((await new SessionStore(storage, () => INSTALL_ID).load())?.sessionToken).toBe(tokenFor("B"));
  });

  it("W6 fuzz: ended sessions never return, live saved sessions never vanish, with random delays, failures and renewals", async () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= 4000; seed += 1) {
      let x = seed * 2654435761;
      const rnd = () => {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        return (x >>> 0) / 2 ** 32;
      };
      const storage = memoryStorage({ [KEY]: JSON.stringify(A) });
      const real = { get: storage.getItem, set: storage.setItem, del: storage.deleteItem };
      const failRate = seed % 2 === 0 ? 0 : 0.2;
      const slow = async <T,>(run: () => Promise<T>): Promise<T> => {
        for (let i = Math.floor(rnd() * 4); i > 0; i -= 1) await Promise.resolve();
        if (rnd() < failRate) throw new Error("storage");
        return run();
      };
      const store = new SessionStore(storage, () => INSTALL_ID);
      await store.load();
      storage.getItem = (key) => slow(() => real.get(key));
      storage.setItem = (key, value) => slow(() => real.set(key, value));
      storage.deleteItem = (key) => slow(() => real.del(key));
      let current: StoredSession | null = A;
      let letter = 0;
      const saved = new Map<string, boolean>([[A.sessionToken, true]]);
      const erased = new Set<string>();
      const work: Promise<unknown>[] = [];
      for (let step = 0; step < 8; step += 1) {
        const pick = rnd();
        if (current !== null && pick < 0.45) work.push(store.updateExpiry(current.sessionToken, NEW).then((ok) => ok, () => false));
        else if (current !== null && pick < 0.75) {
          const ended: StoredSession = current;
          current = null;
          work.push(store.clear(ended).then(() => erased.add(ended.sessionToken), () => undefined));
        } else if (current === null) {
          const next = sessionOf("BCDEFGHIJ"[letter++]!);
          current = next;
          saved.set(next.sessionToken, false);
          work.push(store.save(next).then(() => saved.set(next.sessionToken, true), () => undefined));
        }
        if (rnd() < 0.5) for (let i = Math.floor(rnd() * 12); i > 0; i -= 1) await Promise.resolve();
      }
      await Promise.all(work);
      Object.assign(storage, { getItem: real.get, setItem: real.set, deleteItem: real.del });
      const restored = (await new SessionStore(storage, () => INSTALL_ID).load())?.sessionToken ?? null;
      if (restored !== null && erased.has(restored)) problems.push(`${seed}: erased session returned`);
      if (current !== null && saved.get(current.sessionToken) === true && restored !== current.sessionToken) problems.push(`${seed}: live session lost`);
    }
    expect(problems).toEqual([]);
  });
});

describe("a hanging act against the real scope and a fake clock", () => {
  async function inCall(hang: "accept" | "end") {
    const h = app({ seed: { ...A, expiresAt: iso(BASE + 25 * DAY) }, reply: hangs });
    await h.auth.load();
    const calls = new CallClock();
    const api = new FakeApi([], { mode: "auto", now: calls.now });
    const room = new FakeRoom([]);
    const capture = new FakeCapture([]);
    const runtime = createCallRuntime({
      api, bus: { subscribe: () => () => undefined }, selfId: ME, environment: "production", blockPeer: async () => undefined,
      native: { audio: createAudioQueue(new FakeAudioBridge([])), capture, createRoom: () => room, sdk: { setLogLevel: () => undefined }, guard: { isInstalled: () => true, protect: () => undefined } },
      now: calls.now, setTimer: calls.setTimer, acceptEnabled: true, captureEnabled: true,
    });
    h.owner.current()!.owned("calls", () => runtime);
    const call = incoming(calls);
    runtime.controller.handleEvent(ringing(call));
    runtime.controller.accept(runtime.controller.snapshot().gen, call.id);
    await settle();
    if (hang === "end") {
      api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
      await flush();
    }
    return { h, api, room, runtime };
  }

  it.each(["accept", "end"] as const)("H1 a hung %s: local stop is synchronous, DELETE at 5 s, signed out at 10 s", async (hang) => {
    const { h, api, room, runtime } = await inCall(hang);
    if (hang === "end") expect(room.connected).toBe(true);
    const out = h.auth.signOut();
    // Same tick as the button press: nothing was awaited.
    expect(runtime.controller.snapshot().phase).toBe("idle");
    if (hang === "end") expect(room.disconnects).toBe(1);
    expect(api.of(hang === "end" ? "end" : "decline")).toHaveLength(1);
    await flush();
    expect(h.storage.data.has(KEY)).toBe(false);
    h.clock.advance(4_999);
    await flush();
    expect(h.deletes()).toBe(0);
    h.clock.advance(1);
    await flush();
    expect(h.deletes()).toBe(1);
    h.clock.advance(4_999);
    await flush();
    expect(h.auth.getView().state.kind).toBe("signingOut");
    h.clock.advance(1);
    await out;
    expect(h.auth.getView().state.kind).toBe("signedOut");
    expect(h.deletes()).toBe(1);
  });
});

describe("sign-out and renewal limits", () => {
  it("S1 a failed erase that is retried twice sends one DELETE in total", async () => {
    const h = app({ seed: sessionOf("A") });
    h.clock.nowMs = Date.parse("2098-12-10T00:00:00.000Z");
    await h.auth.load();
    const del = h.storage.deleteItem;
    h.storage.deleteItem = async () => { throw new Error("no"); };
    await h.auth.signOut();
    await h.auth.retrySignOut();
    await h.auth.signOut();
    expect(h.auth.getView().state).toEqual({ kind: "signingOut", failed: true });
    h.storage.deleteItem = del;
    await h.auth.retrySignOut();
    expect(h.auth.getView().state.kind).toBe("signedOut");
    expect(h.deletes()).toBe(1);
  });

  it("S2 a late 401 or 200 for A's renewal, or A's late DELETE reply, never touches B", async () => {
    for (const status of [200, 401]) {
      const gate = deferred<Response>();
      const h = app({ seed: A, reply: async (r) => (r.method === "DELETE" ? new Response(null, { status: 204 }) : gate.promise) });
      await h.auth.load();
      await h.auth.signOut();
      await h.auth.register(REGISTER_FORM);
      gate.resolve(status === 200 ? jsonResponse({ expiresAt: NEW }, 200) : jsonResponse({ error: "unauthorized" }, 401));
      await flush();
      await h.auth.settled();
      expect(h.auth.getView().state).toEqual({ kind: "signedIn", session: B }); // not A's new expiry either
      expect(JSON.parse(h.storage.data.get(KEY)!)).toEqual(B);
    }
  });

  it("S3 clock jumps: forward an hour allows one more attempt, backward never locks renewal out", async () => {
    const h = app({ seed: A, reply: async () => new Response(null, { status: 503 }) });
    await h.auth.load();
    await flush();
    h.auth.onForeground();
    await flush();
    expect(h.renewals()).toBe(1);
    h.clock.nowMs -= 400 * DAY;
    h.auth.onForeground();
    await flush();
    expect(h.renewals()).toBe(2);
    h.auth.onForeground();
    await flush();
    expect(h.renewals()).toBe(2);
    h.clock.nowMs += HOUR;
    h.auth.onForeground();
    await flush();
    expect(h.renewals()).toBe(3);
    expect(h.auth.token()).toBe(A.sessionToken);
  });
  it("S4 exact limits on foreground (after start always tries once, F-T-033-204): 20 d no, 20 d - 1 ms yes, 31 d no, 31 d + 1 ms yes", async () => {
    for (const [left, count] of [[20 * DAY, 0], [20 * DAY - 1, 1], [31 * DAY, 0], [31 * DAY + 1, 1]] as const) {
      const h = app({ seed: { ...A, expiresAt: iso(BASE + HOUR + left) }, clock: new Clock(), reply: async () => new Response(null, { status: 503 }) });
      await h.auth.load();
      await flush();
      expect(h.renewals()).toBe(1); // app start always tries once (F-T-033-204)
      h.clock.advance(HOUR);
      h.auth.onForeground();
      await flush();
      expect([left, h.renewals() - 1]).toEqual([left, count]);
    }
  });
});
