/**
 * T-018 Phase 1 acceptance tests (design: docs/client-sync.md, section 7). Written before the implementation.
 * - `stillBroken(...)`: wraps only the final invariant of a reviewer scenario reproduced against the CURRENT code.
 *   Setup and prerequisites are ordinary assertions; Phase 2 removes the wrapper in the slice that fixes it. The
 *   given/when/then and the invariants may not be weakened; only the way the test reaches the objects may change.
 * - `it.todo`: an acceptance test for behaviour that has no code yet (it is specified in the design).
 * - `it.failing`: an executable reproduction of a deferred finding (A5e-f, D-024); it flips to `it` in the slice named.
 * - plain `it`: an invariant that already holds and must stay green.
 */
import type { CallConsentState, CallSettings } from "@yaarian/shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { AppState } from "react-native";

import { ApiError } from "../src/api/errors";
import { SignedInApp } from "../src/SignedInApp";
import { SettingsScreen } from "../src/screens/SettingsScreen";
import { AuthController, SESSION_ENDED_TEXT, STORAGE_SAVE_TEXT, STORAGE_SAVING_TEXT } from "../src/session/authController";
import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { QuietHoursSync } from "../src/session/quietHoursSync";
import { SessionStore } from "../src/session/sessionStore";
import { SIGN_OUT_DRAIN_MS } from "../src/sync/sessionScope";
import { CONFIRM_TIMEOUT_MS } from "../src/sync/confirmQueue";
import { ConsentSync, consentSyncFor } from "../src/viewmodel/consentSync";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { FRIENDSHIP, INSTALL_ID, ME } from "../test-support/fixtures";
import { loadedHarness, type Answer } from "../test-support/receiptHarness";
import { mountShimmed } from "../test-support/reactShim";
import { REGISTER_FORM, consentFake, manualSchedule, rootOf, routedClient, signedInApp } from "../test-support/scopeHarness";
import { setLoaders, type LoaderBox } from "../test-support/uiHarness";
import { deferred, memoryStorage, sessionOf, statefulServer, type MemoryStorage } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const mockSockets: { onStatus: (status: string) => void }[] = [];
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onStatus: (status: string) => void }) => (mockSockets.push(options), () => undefined),
}));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).nextLoader(),
  messageFor: () => "failed",
}));

const later = () => new Promise((resolve) => setImmediate(resolve));
const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i += 1) await later();
};
/** Passes only while `check` fails as a Jest assertion; any other exception fails the test (F-T-018-10). */
function stillBroken(check: () => void): void {
  let failure: unknown = null;
  try {
    check();
  } catch (error) {
    failure = error;
  }
  expect(failure).toHaveProperty("matcherResult");
}
const consent = (mine: boolean, mutual = false): CallConsentState => ({ friendshipId: FRIENDSHIP, warmedUp: true, mine, mutual }) as CallConsentState;

/** A loader whose `set` really replaces the data, and whose `reload` is counted. */
function box(data: unknown): LoaderBox & { errorCode: null; reload: jest.Mock } {
  const loader = {
    data,
    error: null,
    errorCode: null,
    set: (next: unknown) => {
      loader.data = typeof next === "function" ? (next as (current: unknown) => unknown)(loader.data) : next;
    },
    reload: jest.fn(),
  };
  return loader;
}

/**
 * Consent on receipt-confirmed offers (T-028 slice 3b, D-106): every PUT and GET is answered by the test with a state that
 * the fake server turns into an offer, and each offer is confirmed by its own POST (on settle unless the test holds it).
 */
async function consentHarness(initial: CallConsentState, options: Parameters<typeof loadedHarness>[1] = {}) {
  const harness = await loadedHarness(initial, options);
  // A live view of the answers; an object-literal getter would be evaluated once by the spread transform.
  return Object.defineProperty({ ...harness }, "gets", { get: () => harness.gets.map((get) => get.answer), enumerable: true }) as unknown as Omit<typeof harness, "gets"> & {
    readonly gets: Answer[];
  };
}

describe("A1-A2 consent intents survive the screen and lost replies (T-010.5 #1, #2)", () => {
  it("A1 leaving chat while an enable reply is pending still sends the queued disable", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.sync.flip(false);
    expect(t.puts).toHaveLength(1);
    t.sync.dispose(); // what ConsentToggle's effect cleanup does when the user leaves the chat
    t.puts[0]!.answer.resolve(consent(true));
    await settle();
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]);
  });

  it("A2 an ambiguous enable plus a failed verification read never discards the newer disable", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.sync.flip(false);
    t.puts[0]!.answer.reject(new Error("connection reset")); // the server may have applied the enable
    await settle();
    expect(t.gets).toHaveLength(2); // the verification read was sent
    t.gets[1]!.reject(new Error("offline")); // and fails too: still uncertain
    await settle();
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]);
  });

  it("A2b after A2 the disable PUT succeeds OFF: still 'checking' until an accepted GET, whose value is then shown (F-T-018-1)", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.sync.flip(false);
    t.puts[0]!.answer.reject(new Error("connection reset"));
    await settle();
    t.gets[1]!.reject(new Error("offline")); // the first verification read fails: still uncertain
    await settle();
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]);
    t.puts[1]!.answer.resolve(consent(false));
    await settle();
    expect(t.sync.getSnapshot().view.checked).toBe(false);
    expect(t.sync.getSnapshot().checking).toBe(true); // a write reply alone never clears the doubt
    expect(t.gets).toHaveLength(3); // and a verification read is sent
    t.gets[2]!.reject(new Error("offline")); // a failed read keeps "checking"
    await settle();
    expect(t.sync.getSnapshot().checking).toBe(true);

    t.sync.flip(true); // a read that STARTS during a write is discarded and keeps "checking" too
    await later();
    const duringWrite = t.sync.load();
    t.puts[2]!.answer.resolve(consent(true));
    await settle();
    t.gets[3]!.resolve(consent(false));
    await duringWrite;
    await settle();
    expect(t.sync.getSnapshot()).toMatchObject({ checking: true, server: consent(true) });

    t.gets.at(-1)!.resolve(consent(true, true)); // the read sent after the write: accepted, its value is shown
    await settle();
    expect(t.sync.getSnapshot().checking).toBe(false);
    expect(t.sync.getSnapshot().view.note).toBe("you can both call");
  });

  it("A3h a GET that starts during a PUT and returns after its confirmation never replaces it (F-T-018-2)", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    const refreshing = t.sync.load(); // a refresh read starts while the enable is in flight
    expect(t.gets).toHaveLength(2);
    t.puts[0]!.answer.resolve(consent(true));
    await settle();
    t.gets[1]!.resolve(consent(false)); // captured before the enable committed
    await refreshing;
    await settle();
    expect(t.sync.getSnapshot().server?.mine).toBe(true);
    expect(t.sync.getSnapshot().view.checked).toBe(true);
  });

  it("A8 a delayed consent ON event never undoes a newer confirmed disable (F-T-018-3)", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    const enable = t.server.issue(consent(true)); // the receipt of the original PUT, which its echo shares
    t.puts[0]!.answer.resolve(enable);
    await settle();
    t.sync.flip(false);
    await later();
    t.puts[1]!.answer.resolve(consent(false));
    await settle();
    expect(t.sync.getSnapshot().server?.mine).toBe(false);
    const posts = t.posts.length;
    t.event(enable); // the enable's event, delayed past the disable: the same receipt, already confirmed (D-111)
    await settle();
    expect(t.sync.getSnapshot().server?.mine).toBe(false); // deduplicated: it changes nothing
    expect(t.gets).toHaveLength(1); // two GETs become one: no read is queued
    expect(t.posts).toHaveLength(posts); // and no extra POST
  });

  it("A8b (D-111) a delayed ON event with a DISTINCT stale receipt conflicts; one fresh read then decides", async () => {
    const t = await consentHarness(consent(false));
    const stale = t.server.issue(consent(true)); // issued at the base the confirmed disable later replaces
    t.sync.flip(true);
    await later();
    t.puts[0]!.answer.resolve(consent(true));
    await settle();
    t.sync.flip(false);
    await later();
    t.puts[1]!.answer.resolve(consent(false));
    await settle();
    t.event(stale);
    await settle();
    expect(t.posts.at(-1)!.error).toMatchObject({ code: "conflict", status: 409 });
    expect(t.sync.getSnapshot().server?.mine).toBe(false);
    expect(t.gets).toHaveLength(2); // the conflict owes one fresh read
    t.gets[1]!.resolve(consent(false));
    await settle();
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(false), checking: false });
  });

  it("A4c a refused older consent request retires only its own entry: a newer pending entry, even with the same value, is still sent", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true); // generation 1, sent
    await later();
    t.sync.flip(false);
    t.sync.flip(true); // generation 3: the same value as the request in flight
    t.puts[0]!.answer.reject(new ApiError("not_warmed_up", 409)); // the older request is refused (certain)
    await settle();
    expect(t.puts.map((put) => put.enabled)).toEqual([true, true]); // retired by generation, not by value
    expect(t.gets).toHaveLength(1); // a refusal is certain: no verification read
    t.puts[1]!.answer.resolve(consent(true));
    await settle();
    expect(t.sync.getSnapshot()).toMatchObject({ checking: false, server: consent(true) });
  });
  it.todo("A4c (call settings half, slice 4) a refused older settings request retires only its own entries: a newer pending entry is still sent");
});

describe("A3 REST refresh on WebSocket (re)connect and app foreground (T-010.5 #3)", () => {
  function mountApp() {
    mockSockets.length = 0;
    const friends = box({ items: [] });
    setLoaders([friends, box({ interests: [], languages: [] }), box({ handle: "chai_lover" })]);
    const api = { forSession: () => ({}) };
    const props = { api, session: sessionOf("A", ME), wsOrigin: "ws://127.0.0.1:3000", onSignOut: jest.fn() };
    const screen = mountShimmed(SignedInApp, props as unknown as Parameters<typeof SignedInApp>[0]);
    screen.render();
    return { friends, screen };
  }

  it("A3a every socket open, first and after a reconnect, re-reads friendships", async () => {
    const { friends } = mountApp();
    const reloads = () => friends.reload.mock.calls.length;
    const beforeOpen = reloads();
    mockSockets[0]!.onStatus("open");
    await settle();
    const afterOpen = reloads();
    mockSockets[0]!.onStatus("closed");
    await settle();
    const beforeReopen = reloads(); // counted just before the trigger, so a reload on close does not count
    mockSockets[0]!.onStatus("open");
    await settle();
    stillBroken(() => {
      expect(afterOpen).toBeGreaterThan(beforeOpen);
      expect(reloads()).toBeGreaterThan(beforeReopen);
    });
  });

  it("A3b returning to the foreground re-reads friendships", async () => {
    const listeners: ((status: string) => void)[] = [];
    const spy = jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      listeners.push(listener as (status: string) => void);
      return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
    });
    try {
      const { friends } = mountApp();
      const beforeActive = friends.reload.mock.calls.length;
      for (const listener of listeners) listener("active");
      await settle();
      stillBroken(() => {
        expect(spy).toHaveBeenCalledWith("change", expect.any(Function)); // today: no AppState listener at all
        expect(friends.reload.mock.calls.length).toBeGreaterThan(beforeActive);
      });
    } finally {
      spy.mockRestore();
    }
  });

  it.todo("A3c a refresh re-reads incoming and outgoing requests even when the Requests tab is not mounted");
  it.todo("A3d a refresh re-reads the messages of the open chat and merges them by id without losing the draft");
  it.todo("A3e a refresh re-reads consent for every friendship with a view, a pending intent or an uncertain state");
  it.todo("A3f a refresh re-reads call settings and then runs one quiet-hours resync");
  it.todo("A3g triggers during a refresh coalesce into exactly one follow-up refresh");
});

describe("A4 an older settings snapshot never replaces a newer confirmation (T-010.5 #4)", () => {
  it("A4 a delayed quiet-window save does not revert a newer receive-calls confirmation", async () => {
    const server = statefulServer({ receiveCalls: false, quietHours: null });
    const shown = box({ receiveCalls: false, quietHours: null } satisfies CallSettings);
    setLoaders([shown]);
    const saveGate = deferred();
    const store = {
      saves: 0,
      loadQuietWindow: async () => null,
      saveQuietWindow: async () => {
        store.saves += 1;
        await saveGate.promise; // remembering the window on this phone is slow
        return true;
      },
    };
    const writer = new CallSettingsWriter(server.api);
    const quietSync = new QuietHoursSync({ session: sessionOf("A", ME), store, writer, offsetMinutes: () => 0 });
    const props = { api: server.api, writer, quietSync, onSignOut: jest.fn() };
    const screen = mountShimmed(SettingsScreen, props as unknown as Parameters<typeof SettingsScreen>[0]);
    const find = (label: string) => findProps(screen.render(), (p) => p.label === label || p.accessibilityLabel === label);

    (find("Save quiet hours").onPress as () => void)();
    for (let i = 0; i < 20 && store.saves === 0; i += 1) await later(); // server write done, remembering is pending
    expect(store.saves).toBe(1); // the save gate was reached
    (find("Receive calls").onValueChange as (value: boolean) => void)(true);
    await settle();
    expect(server.state.current.receiveCalls).toBe(true);
    saveGate.resolve();
    await settle();
    stillBroken(() => expect(shown.data).toMatchObject({ receiveCalls: true }));
  });

  it.todo("A4b with quiet save Q1 in flight the user turns receive-calls OFF, then sets quiet hours Q2 and leaves: the server ends with receiveCalls false and Q2 (explicit null quiet hours is kept as a value)");
});

describe("A5-A6 session generation and the sign-out drain (T-010.5 #5, #6; T-010.6 F-T-010-1)", () => {
  describe("A5d the registration save is tracked per generation (F-T-018-8)", () => {
    const REGISTERED = sessionOf("A");
    const registering = (storage: MemoryStorage, accounts = [REGISTERED]) => {
      let next = 0;
      return new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...accounts[next++]!, ageAssurance: "declared" }) as never);
    };
    const SAVE_KEY = "set yaarian.session";

    it("while the save is pending the signed-in app shows an info notice that claims no failure; saved clears it", async () => {
      const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
      const gate = deferred();
      storage.gates.set(SAVE_KEY, gate.promise);
      const app = registering(storage);
      await app.load();
      expect(app.getView().saveStatus).toBe("none");
      await app.register(REGISTER_FORM);
      expect(app.getView().state.kind).toBe("signedIn");
      expect(app.getView()).toMatchObject({ saveStatus: "pending", notice: STORAGE_SAVING_TEXT });
      gate.resolve();
      await app.settled();
      expect(app.getView()).toMatchObject({ saveStatus: "saved", notice: null });
    });

    it("a failed save keeps the error notice", async () => {
      const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
      storage.setItem = async () => {
        throw new Error("save");
      };
      const app = registering(storage);
      await app.load();
      await app.register(REGISTER_FORM);
      await app.settled();
      expect(app.getView()).toMatchObject({ saveStatus: "failed", notice: STORAGE_SAVE_TEXT });
    });

    it("a session restored from storage counts as saved", async () => {
      const app = registering(memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(REGISTERED) }));
      await app.load();
      expect(app.getView()).toMatchObject({ state: { kind: "signedIn" }, saveStatus: "saved", notice: null });
    });

    it("7 an older session's save that completes after sign-out and a new registration changes nothing for the new one", async () => {
      const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
      const olderSave = deferred();
      const newerSave = deferred();
      storage.gates.set(SAVE_KEY, olderSave.promise);
      const app = registering(storage, [sessionOf("A"), sessionOf("B")]);
      await app.load();
      await app.register(REGISTER_FORM); // A: its save is under way, held
      await later();
      void app.sessionRejected(sessionOf("A").sessionToken); // A ends (its cleanup queues behind the held save)
      storage.gates.set(SAVE_KEY, newerSave.promise);
      await app.register(REGISTER_FORM); // B: its save queues behind A's
      expect(app.getView()).toMatchObject({ saveStatus: "pending", notice: STORAGE_SAVING_TEXT });
      olderSave.reject(new Error("A's save failed"));
      await settle();
      expect(app.getView()).toMatchObject({ saveStatus: "pending", notice: STORAGE_SAVING_TEXT }); // not A's failure text
      newerSave.resolve();
      await app.settled();
      expect(app.getView()).toMatchObject({ saveStatus: "saved", notice: null });
    });

    it("the storage banner is an info notice while pending and an error notice when failed, on every signed-in screen", () => {
      setLoaders([box({ items: [] }), box({ interests: [], languages: [] }), box({ handle: "chai_lover" })]);
      const render = (notice: string, noticeTone: "info" | "error") =>
        mountShimmed(SignedInApp, {
          api: { forSession: () => ({}) },
          session: sessionOf("A", ME),
          wsOrigin: "ws://127.0.0.1:3000",
          onSignOut: jest.fn(),
          notice,
          noticeTone,
        } as unknown as Parameters<typeof SignedInApp>[0]).render();
      expect(findProps(render(STORAGE_SAVING_TEXT, "info"), (p) => p.text === STORAGE_SAVING_TEXT)).toMatchObject({ tone: "info" });
      expect(findProps(render(STORAGE_SAVE_TEXT, "error"), (p) => p.text === STORAGE_SAVE_TEXT)).toMatchObject({ tone: "error" });
    });
  });
  describe("A5e-A5f D-024 deferrals F-T-010-6 and F-T-010-7 (fixed in slice 2 by the cleanup-record merge)", () => {
    const A = sessionOf("A");
    const B = sessionOf("B");
    const SESSION_KEY = "yaarian.session";
    const INTENT_KEY = "yaarian.cleanup";
    const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
    const appOver = (storage: MemoryStorage) =>
      new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...B, ageAssurance: "declared" }) as never);
    const seeded = () => memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A) });

    /** A restart: a new process over exactly what the store held; resolves to the restored account or the state kind. */
    async function restartOver(storage: MemoryStorage): Promise<string> {
      const copy = memoryStorage(Object.fromEntries(storage.data));
      const app = appOver(copy);
      await app.load();
      expect(copy.data.has(INTENT_KEY)).toBe(false);
      const state = app.getView().state;
      return state.kind === "signedIn" ? state.session.accountId : state.kind;
    }

    /** A is rejected (401) while its session delete fails once: the cleanup intent stays and A stays on disk. */
    async function rejectAWithFailedDelete(storage: MemoryStorage, app: AuthController): Promise<void> {
      await app.load();
      const realDelete = storage.deleteItem;
      storage.deleteItem = async (key) => {
        if (key === SESSION_KEY) throw new Error("transient");
        return realDelete(key);
      };
      await app.sessionRejected(A.sessionToken);
      storage.deleteItem = realDelete;
      expect(storage.data.has(INTENT_KEY)).toBe(true);
      expect(JSON.parse(storage.data.get(SESSION_KEY)!).accountId).toBe(A.accountId);
    }

    // Reviewer reproductions: round3.FEjUnOzs/variants.test.ts -t 'revive rejected' and legacy.test.ts (F-T-010-6, -7).
    it.each(["signOut", "401"])("A5e F-T-010-6 B %s while A's delete is pending and B's save is queued must not revive rejected A", async (action) => {
      const storage = seeded();
      const app = appOver(storage);
      const first = deferred();
      const second = deferred();
      await app.load();
      storage.gates.set(`delete ${SESSION_KEY}`, first.promise);
      const rejected = app.sessionRejected(A.sessionToken);
      await later();
      expect(storage.log.at(-1)).toBe(`delete ${SESSION_KEY}`);
      expect(storage.data.has(INTENT_KEY)).toBe(true);
      expect(app.getView().state.kind).toBe("signedOut");
      await app.register(FORM);
      expect(app.getView().state.kind).toBe("signedIn");
      storage.gates.set(`delete ${SESSION_KEY}`, second.promise);
      const ending = action === "401" ? app.sessionRejected(B.sessionToken) : app.signOut();
      first.reject(new Error("one transient A delete failure"));
      await rejected;
      await later();
      expect(storage.log.filter((op) => op === `delete ${SESSION_KEY}`)).toHaveLength(2);
      expect(storage.log).not.toContain(`set ${SESSION_KEY}`);
      expect(JSON.parse(storage.data.get(INTENT_KEY)!).quietAccountId).toBe(B.accountId);
      expect(JSON.parse(storage.data.get(SESSION_KEY)!).accountId).toBe(A.accountId);
      const restored = await restartOver(storage); // the restart happens at the second session delete
      second.resolve();
      await ending;
      expect(restored).toBe("signedOut");
    });

    it("A5e F-T-010-6 A's delete and B's save fail, then a restart during B's sign-out must not revive rejected A", async () => {
      const storage = seeded();
      const app = appOver(storage);
      const gate = deferred();
      await rejectAWithFailedDelete(storage, app);
      const realSet = storage.setItem;
      storage.setItem = async (key, value) => {
        if (key === SESSION_KEY) throw new Error("save");
        return realSet(key, value);
      };
      await app.register(FORM);
      await app.settled();
      storage.gates.set(`delete ${SESSION_KEY}`, gate.promise);
      const pending = app.signOut();
      await later();
      expect(storage.log.at(-1)).toBe(`delete ${SESSION_KEY}`);
      expect(JSON.parse(storage.data.get(INTENT_KEY)!).quietAccountId).toBe(B.accountId);
      const restored = await restartOver(storage);
      gate.resolve();
      await pending;
      expect(restored).toBe("signedOut");
    });

    it("A5f F-T-010-7 a legacy quiet-only cleanup record never erases the shared session", async () => {
      const quietKey = `yaarian.quietWindow.${A.accountId}`;
      const storage = memoryStorage({
        [INTENT_KEY]: JSON.stringify({ sessionKey: false, quietAccountId: A.accountId }),
        [SESSION_KEY]: JSON.stringify(B),
        [quietKey]: "{}",
      });
      const restored = await new SessionStore(storage).load(new Date("2026-12-19"));
      expect({ restored: restored?.accountId, oldQuiet: storage.data.has(quietKey) }).toEqual({ restored: B.accountId, oldQuiet: false });
    });
  });
  describe("A6a-A6d the session scope and the sign-out drain (design section 6)", () => {
    /** A signed-in app over the real client, its scope owning a loaded consent resource (OFF) with an enable in flight and a disable pending. */
    async function onWire() {
      const wire = routedClient();
      const t = await signedInApp(wire.client);
      const sync = consentSyncFor(t.scope(), FRIENDSHIP)!;
      const loading = sync.load();
      wire.reply(wire.gets()[0]!, consent(false));
      await loading;
      sync.flip(true);
      await later();
      sync.flip(false);
      return { ...t, wire, sync };
    }
    /** The same over a fake api: the root hands out the fake the test answers. */
    async function onFake(options: Parameters<typeof signedInApp>[1] = {}) {
      const fake = consentFake();
      const t = await signedInApp(rootOf(fake.api), options);
      const sync = consentSyncFor(t.scope(), FRIENDSHIP)!;
      const loading = sync.load();
      fake.gets[0]!.resolve(consent(false));
      await loading;
      sync.flip(true);
      await later();
      sync.flip(false);
      return { ...t, fake, sync };
    }

    it("A6a a mutation reply that arrives after the scope closed is not applied and starts no further request", async () => {
      const t = await onFake();
      t.scope().close();
      t.fake.puts[0]!.answer.resolve(consent(true));
      await settle();
      expect(t.fake.puts).toHaveLength(1); // the pending disable is dropped, nothing new starts
      expect(t.fake.gets).toHaveLength(1);
      expect(t.sync.getSnapshot().server).toEqual(consent(false)); // the late reply was not applied
    });

    it("A6b enable in flight and disable pending at sign-out: the disable is sent once, after the enable settles, within SIGN_OUT_DRAIN_MS, even if local cleanup already finished; registration waits for both", async () => {
      const timers = manualSchedule();
      const t = await onFake({ schedule: timers.schedule });
      const signingOut = t.app.signOut();
      await later();
      await t.app.settled(); // local cleanup has finished
      expect(t.storage.data.has("yaarian.session")).toBe(false);
      expect(t.app.getView().state.kind).toBe("signingOut"); // the drain is still waiting for the enable
      expect(timers.live(SIGN_OUT_DRAIN_MS)).toBe(1);
      t.fake.puts[0]!.answer.resolve(consent(true));
      await settle();
      expect(t.fake.puts.map((put) => put.enabled)).toEqual([true, false]); // sent once, after the enable settled
      expect(t.app.getView().state.kind).toBe("signingOut");
      t.fake.puts[1]!.answer.resolve(consent(false));
      await signingOut;
      expect(t.app.getView().state.kind).toBe("signedOut");
      expect(t.fake.puts).toHaveLength(2);
      expect(timers.live(SIGN_OUT_DRAIN_MS)).toBe(0); // the timer is cleared when the drain settles
    });

    it("A6c the sign-out drain is bounded: a hung request is abandoned after SIGN_OUT_DRAIN_MS and cleanup still runs", async () => {
      const timers = manualSchedule();
      const t = await onFake({ schedule: timers.schedule });
      const signingOut = t.app.signOut();
      await later();
      await t.app.settled();
      expect(t.app.getView().state.kind).toBe("signingOut");
      timers.fire(SIGN_OUT_DRAIN_MS);
      await signingOut;
      expect(t.app.getView().state.kind).toBe("signedOut");
      expect(t.storage.data.has("yaarian.session")).toBe(false);
      t.fake.puts[0]!.answer.resolve(consent(true)); // the abandoned request answers late
      await settle();
      expect(t.fake.puts).toHaveLength(1);
      expect(t.scope().state).toBe("closed");
    });

    it("A6d a 401 outside sign-out ends the session: the scope closes before the next pending entry is sent", async () => {
      const t = await onWire();
      const wire = t.wire;
      wire.unauthorized(wire.puts()[0]!);
      await settle();
      expect(wire.puts()).toHaveLength(1);
      expect(t.scope().state).toBe("closed");
      expect(t.app.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT });
    });

    it("A6d a 401 during the drain ends it at once: pending entries are dropped and registration follows cleanup", async () => {
      const t = await onWire();
      const wire = t.wire;
      const signingOut = t.app.signOut();
      await t.app.settled();
      wire.unauthorized(wire.puts()[0]!);
      await signingOut;
      expect(wire.puts()).toHaveLength(1);
      expect(t.app.getView().state.kind).toBe("signedOut");
    });
  });
  it.todo("A6e a quiet-window save confirmed after sign-out writes nothing to secure storage");
});

describe("F-T-018-12, -13, -14: read order, idle-only retire, hint-only events (T-018.2, design section 2)", () => {
  it("F12 (F-T-018-12 trace) an initial GET that finishes after a refresh GET never overwrites the newer confirmation", async () => {
    const t = await consentHarness(consent(false));
    const initial = t.sync.load(); // the initial load's GET captures mutual=false
    const refresh = t.sync.load(); // the friend enables; the socket-open refresh's GET sees mutual=true
    expect(t.gets).toHaveLength(3);
    t.gets[2]!.resolve(consent(true, true)); // a valid state (F-T-018-305: mutual needs mine)
    await refresh;
    t.gets[1]!.resolve(consent(true, false)); // the older GET finishes last
    await initial;
    expect(t.sync.getSnapshot().server?.mutual).toBe(true);
  });

  it.each([true, false])("F12 (F-T-018-305) a fresh sync with two reads, newest answering first = %s: the newest read wins", async (newestFirst) => {
    const gets: ReturnType<typeof deferred<CallConsentState>>[] = [];
    const api = {
      getCallConsent: jest.fn(() => (gets.push(deferred<CallConsentState>()), gets.at(-1)!.promise)),
      setCallConsent: jest.fn(),
    };
    const sync = new ConsentSync(api as never, FRIENDSHIP);
    const loads = [sync.load(), sync.load()]; // the initial load and a refresh, both with mine=true
    for (const index of newestFirst ? [1, 0] : [0, 1]) {
      gets[index]!.resolve(consent(true, index === 1));
      await loads[index];
      if (index === 1) expect(sync.getSnapshot().server).toEqual(consent(true, true));
    }
    expect(sync.getSnapshot().server).toEqual(consent(true, true));
  });

  it("F13a (F-T-018-13 trace A1) confirmed OFF, send ON, intend OFF before the reply: the disable is still sent", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.sync.flip(false); // equal to the OLD confirmation, but a write is in flight: it must not be retired
    t.puts[0]!.answer.resolve(consent(true));
    await settle();
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]);
  });

  it.todo("F13b (F-T-018-13 trace A4b variant) quiet hours null, save Q1 in flight, user sets quiet hours back to null before the reply: after Q1 confirms, a write with quietHours null is still sent");
  it("F14a (F-T-018-14, D-040) OFF loaded, enable in flight, event ON+mutual, then reply ON not mutual: the event confirms nothing, the reply shows with 'checking', the GET decides", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.hold();
    t.event(consent(true, true));
    expect(t.sync.getSnapshot().server).toEqual(consent(false)); // the event is an offer: nothing confirmed until its POST succeeds
    expect(t.sync.getSnapshot().checking).toBe(true);
    t.puts[0]!.answer.resolve(consent(true));
    await settle();
    t.posts[1]!.confirm(); // D-111: Y is confirmed first...
    await settle();
    t.posts[2]!.confirm(); // ...and the earlier PUT's X conflicts
    await settle();
    expect(t.gets).toHaveLength(2);
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(true, true), checking: true }); // the intermediate X is now Y
    expect(t.sync.getSnapshot().view).toMatchObject({ checked: true, note: null, canCall: false });
    t.release();
    t.gets[1]!.resolve(consent(true, true));
    await settle();
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(true, true), checking: false });
    expect(t.sync.getSnapshot().view.note).toBe("you can both call");
  });

  it("F14b (F-T-018-14, D-040) ambiguous enable, reconcile GET in flight, event ON+mutual, then that GET answers OFF: OFF is discarded, a third GET decides", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.puts[0]!.answer.reject(new Error("offline"));
    await settle();
    expect(t.gets).toHaveLength(2);
    t.event(consent(true, true)); // D-111: confirmed first; the older read's receipt then conflicts
    t.gets[1]!.resolve(consent(false));
    await settle();
    expect(t.gets).toHaveLength(3);
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(true, true), checking: true });
    t.gets[2]!.resolve(consent(true, true));
    await settle();
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(true, true), checking: false });
  });
});

describe("F-T-018-303 events without a revision: conflicting hints keep the verification read (D-039)", () => {
  it("trace 1: a delayed matching echo of my own enable, after another session's disable, does not skip verification", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.event(consent(false)); // another session's disable, delivered first: confirmed even though it is equal (D-111)
    const echo = t.event(consent(true, true)); // the delayed echo of my own enable (it was mutual at the time)
    t.puts[0]!.answer.resolve(echo); // the identical PUT reply shares its receipt: deduplicated
    await settle();
    expect(t.posts).toHaveLength(3); // the initial read, the disable and the echo; the PUT reply adds none
    expect(t.posts.at(-1)!.error).toMatchObject({ code: "conflict", status: 409 }); // the old ON echo conflicts
    expect(t.gets).toHaveLength(2); // the stale echo owes one read of the server
    expect(t.sync.getSnapshot().checking).toBe(true);
    t.gets[1]!.resolve(consent(false)); // the disable was delivered
    await settle();
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(false), checking: false });
    expect(t.sync.getSnapshot().view).toMatchObject({ checked: false, note: null, canCall: false });
  });

  it("trace 2: an ON hint starts a read; an OFF event equal to the cached OFF still invalidates that read", async () => {
    const t = await consentHarness(consent(false));
    t.hold();
    t.event(consent(true)); // idle, differs from the cached OFF: an offer whose POST is held (no read is needed)
    await settle();
    expect(t.posts.filter((post) => !post.settled)).toHaveLength(1); // D-111: one pending POST replaces the second GET
    t.event(consent(false)); // another session reverses; equals the cached OFF but not the pending offer
    const other = t.server.issue(consent(false)); // and that other session has already confirmed its OFF
    t.server.confirm(other.receipt);
    t.posts.find((post) => !post.settled)!.confirm(); // so the held ON conflicts against the confirmed OFF
    await settle();
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(false), checking: true }); // not applied
    expect(t.gets).toHaveLength(2); // one read that started after the reversal remains
    t.release();
    t.gets[1]!.resolve(consent(false));
    await settle();
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(false), checking: false });
  });

  // F-T-028-1812: the first version never committed the OFF: the given-up ON POST raises the recovery read, which covers
  // the OFF queued behind it, so "posts.at(-1).confirm()" was the stalled ON POST and the server stayed at revision 2.
  // Now the recovery GET carries the server's OFF and its own POST commits it as revision 3, as the comments claimed.
  it("trace 2b (D-111) a delayed ON success after a higher OFF never rolls the confirmed OFF back", async () => {
    const clock = manualSchedule();
    const t = await consentHarness(consent(false), { schedule: clock.schedule });
    t.hold();
    t.event(consent(true));
    const on = t.posts.find((post) => !post.settled)!;
    on.commit(); // the ON is durable (revision 2) but its reply is delayed
    t.event(consent(false)); // a higher OFF, issued after the ON committed, queued behind the ON POST
    clock.fire(CONFIRM_TIMEOUT_MS); // the ON POST is given up on; the recovery read covers the queued OFF
    await settle();
    expect(t.gets).toHaveLength(2);
    t.gets[1]!.resolve(consent(false)); // the recovery read answers the server's OFF
    await settle();
    expect(t.posts.find((post) => !post.settled && post !== on)!.confirm()).toBe(3); // the OFF commits as revision 3
    await settle();
    expect(t.server.revision).toBe(3);
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(false), checking: false }); // and is applied
    on.reply(); // the late, lower ON success arrives
    await settle();
    expect(t.sync.getSnapshot().server).toEqual(consent(false)); // never rolled back
    expect(t.sync.getSnapshot()).toMatchObject({ server: consent(false), checking: false });
  });
});

describe("R2 reviewer design traces (r2-design.test.cjs), adapted to section 2 rules 3-5 (F-T-018-12, -13, -14)", () => {
  const doc = readFileSync(join(__dirname, "../docs/client-sync.md"), "utf8").replace(/\s+/g, " ");
  const rule = (quote: string) => expect(doc).toContain(quote);

  /** Two GETs at the same epoch with no write; the refresh (seq 2) answers before the initial load (seq 1). */
  function readCase(watermark: boolean): boolean | null {
    let confirmed: boolean | null = null;
    let appliedSeq = 0;
    for (const read of [{ seq: 2, value: true }, { seq: 1, value: false }]) {
      if (watermark && read.seq <= appliedSeq) continue;
      [confirmed, appliedSeq] = [read.value, read.seq];
    }
    return confirmed;
  }

  /** The reviewer's pump: intend(first) is sent, intend(last) arrives before its reply. `idleOnly` = rule 5. */
  function flipCase<T>(initial: T, first: T, last: T, idleOnly: boolean): T[] {
    type Entry = { value: T; gen: number };
    const r = { confirmed: initial, inFlight: null as Entry | null, desired: null as Entry | null, gen: 0, sent: [] as T[] };
    const dispatch = () => {
      if (r.desired !== null && r.desired.value === r.confirmed && (!idleOnly || r.inFlight === null)) r.desired = null;
      if (r.inFlight !== null || r.desired === null) return;
      r.inFlight = r.desired;
      r.sent.push(r.desired.value);
    };
    const intend = (value: T) => {
      r.desired = { value, gen: (r.gen += 1) };
      dispatch();
    };
    intend(first);
    intend(last);
    const settled = r.inFlight!; // the first reply confirms the value sent
    r.confirmed = settled.value;
    if (r.desired?.gen === settled.gen) r.desired = null; // retire by generation (rule 2)
    r.inFlight = null;
    dispatch();
    return r.sent;
  }

  it("case 1, control (1dc3f57 stamps): a sequence check keeps the refresh's newer value", () => {
    rule("A confirmation is applied only if its revision is greater than the confirmed revision"); // D-111: the matched confirmation replaces the seq quotation
    expect(readCase(true)).toBe(true);
  });

  it("case 2, F12: under rule 3 as written the initial GET finishing last is discarded", () => {
    rule("a read whose receipt names a stale base conflicts and one fresh read decides"); // D-111: the stale-base conflict
    rule("the initial load and every refresh read are confirmed by their own POST"); // D-111: the fresh read
    expect(readCase(true)).toBe(true);
    expect(readCase(false)).toBe(false); // the ef70df6 epoch-only wording admitted the older GET
  });

  it("case 3, F13 A1: confirmed OFF, send ON, intend OFF: the disable is sent after the ON reply", () => {
    rule("A desired entry is compared with `confirmed` only when the resource is about to dispatch with nothing in flight");
    expect(flipCase(false, true, false, true)).toEqual([true, false]);
    expect(flipCase(false, true, false, false)).toEqual([true]); // the ef70df6 wording lost the reversal
  });

  it("case 4, F13 A4b variant: quiet hours null, send Q1, back to null: the null is sent", () => {
    rule("only the entries whose `gen` equals the one sent");
    expect(flipCase<string | null>(null, "Q1", null, true)).toEqual(["Q1", null]);
  });

  it("case 5, control: equal values are retired only at idle dispatch, against the new confirmation", () => {
    expect(flipCase(false, true, true, true)).toEqual([true]);
  });

  it("case 6, F14 (D-040, F-T-018-304): M4 is reconciled in the design; the two replaced assertions and F14a-b exercise the before and after states", () => {
    rule("an offer is never written into `confirmed` before its own successful confirmation");
    rule("an uncontested event needs exactly one POST and no read"); // rules the design mutant (r3-mutant.py) removes
    rule("Before the fresh read is confirmed, `confirmed` is the last confirmed value"); // D-111: pre-confirm M4
    rule("OQ-1** `consentSync.test.ts:114`");
    rule("OQ-2** `consentSync.test.ts:141`");
    const m4 = readFileSync(join(__dirname, "consentSync.test.ts"), "utf8");
    expect(m4).not.toContain("toEqual(state(true, true)); // not replaced by the reply"); // the old event-confirms-it assertion
    expect(m4).toContain("D-040 (F-T-018-301)");
    expect(m4).toContain("D-040 (F-T-018-302)");
    expect(m4).toContain("toEqual(state(true, false));"); // the reply, not the event, before the verifying read
  });
});

describe("A7 no automatic replay of non-idempotent POSTs (design section 3)", () => {
  it.todo("A7a an ambiguous chat send keeps the draft and stays 'may not have been sent' after the next read, whether or not a message with the same text from me appears");
});

function findProps(node: unknown, match: (props: Record<string, unknown>) => boolean): Record<string, unknown> {
  const found = search(node, match);
  if (found === null) throw new Error("no matching control");
  return found;
}

function search(node: unknown, match: (props: Record<string, unknown>) => boolean): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = search(child, match);
      if (found !== null) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) return null;
  const props = node.props as Record<string, unknown>;
  return match(props) ? props : search(props.children, match);
}
