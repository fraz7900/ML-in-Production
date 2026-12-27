/**
 * Behavioural tests that drive the REAL controls and entry points (the Settings receive-calls handler, the
 * foreground-resync entry, the consent switch, the auth + storage flow) through a small adapter, so the same
 * file runs against both f9c3a08 and this branch. They fail on f9c3a08's behaviour (not just on a missing
 * module) and pass here. Components are driven through the hook shim (no renderer is declared).
 */
import * as React from "react";

import { ConsentToggle } from "../src/screens/ConsentToggle";
import { SessionScope } from "../src/sync/sessionScope";
import { SettingsScreen } from "../src/screens/SettingsScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { toUtcQuietHours } from "../src/viewmodel/quietHours";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { FRIENDSHIP, INSTALL_ID, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { useLoaderData } from "../test-support/uiHarness";
import { accountFor, deferred, memoryStorage, sessionOf, statefulServer, tokenFor } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).currentLoader(),
  messageFor: () => "failed",
}));

const later = () => new Promise((resolve) => setImmediate(resolve));
const LOCAL = { startLocalMinute: 22 * 60, endLocalMinute: 7 * 60 };
const WINTER = 300;
const SUMMER = 240;
const winterUtc = toUtcQuietHours(LOCAL, WINTER)!;
const summerUtc = toUtcQuietHours(LOCAL, SUMMER)!;

function findElement(node: unknown, match: (props: Record<string, unknown>) => boolean): React.ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, match);
      if (found !== null) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) return null;
  const props = node.props as Record<string, unknown>;
  return match(props) ? node : findElement(props.children, match);
}
const byLabel = (tree: unknown, label: string) => {
  const element = findElement(tree, (props) => props.accessibilityLabel === label);
  if (element === null) throw new Error(`no control labelled "${label}"`);
  return element.props as { onValueChange: (value: boolean) => void; value: boolean };
};

/** A module that exists only on this branch (absent on f9c3a08), or null. */
function optional<T>(load: () => T): T | null {
  try {
    return load();
  } catch {
    return null;
  }
}
const writerModule = optional(() => jest.requireActual("../src/session/callSettingsWriter") as typeof import("../src/session/callSettingsWriter"));
const syncModule = optional(() => jest.requireActual("../src/session/quietHoursSync") as typeof import("../src/session/quietHoursSync"));
const resyncModule = jest.requireActual("../src/session/quietResync") as {
  runQuietResync: (deps: unknown) => Promise<void>;
};

/** Quiet-window storage that works with both store signatures (the last argument is the window). */
function quietStore(initial: unknown) {
  const memory = { window: initial, saves: 0, saveGate: null as Promise<void> | null };
  return {
    memory,
    loadQuietWindow: async () => memory.window,
    saveQuietWindow: async (...args: unknown[]) => {
      memory.saves += 1;
      const gate = memory.saveGate;
      memory.saveGate = null;
      if (gate !== null) await gate;
      memory.window = args[args.length - 1];
      return true;
    },
  };
}

function settingsEnv(server: ReturnType<typeof statefulServer>, store = quietStore(null)) {
  const session = sessionOf("A", ME);
  const writer = writerModule === null ? undefined : new writerModule.CallSettingsWriter(server.api);
  const quietSync =
    syncModule === null ? undefined : new syncModule.QuietHoursSync({ session, store: store as never, writer: writer!, offsetMinutes: () => SUMMER });
  return { session, writer, quietSync, store };
}

describe("Settings receive-calls control (quiet-hours finding)", () => {
  function mountSettings(server: ReturnType<typeof statefulServer>) {
    const env = settingsEnv(server);
    const props = { api: server.api, writer: env.writer, quietSync: env.quietSync, store: env.store, accountId: ME, onSignOut: jest.fn() };
    return mountShimmed(SettingsScreen, props as unknown as Parameters<typeof SettingsScreen>[0]);
  }

  it("toggling receive-calls never restores quiet hours the server has disabled", async () => {
    const server = statefulServer({ receiveCalls: true, quietHours: null }); // disabled from another device
    useLoaderData({ receiveCalls: true, quietHours: winterUtc }); // this screen still shows them as on
    const screen = mountSettings(server);
    byLabel(screen.render(), "Receive calls").onValueChange(false);
    await later();
    expect(server.state.current).toEqual({ receiveCalls: false, quietHours: null });
  });

  it("two quick taps end on the LAST intention (writes are serialized)", async () => {
    const server = statefulServer({ receiveCalls: true, quietHours: null });
    useLoaderData({ receiveCalls: true, quietHours: null });
    const gate = deferred();
    server.api.setCallSettings.mockImplementationOnce(async (input) => {
      await gate.promise; // the first write is slow
      server.state.current = { ...input };
      return server.state.current;
    });
    const screen = mountSettings(server);
    byLabel(screen.render(), "Receive calls").onValueChange(false);
    await later();
    byLabel(screen.render(), "Receive calls").onValueChange(true);
    await later();
    gate.resolve();
    await later();
    await later();
    expect(server.api.setCallSettings).toHaveBeenCalledTimes(2);
    expect(server.state.current.receiveCalls).toBe(true);
  });
});

describe("foreground resync entry point (quiet-hours finding)", () => {
  /** Starts one foreground resync, the way the app does, for either revision. */
  function startResync(server: ReturnType<typeof statefulServer>, store: ReturnType<typeof quietStore>) {
    const env = settingsEnv(server, store);
    if (env.quietSync !== undefined) return () => env.quietSync!.resync();
    return () =>
      resyncModule.runQuietResync({ accountId: ME, store, api: server.api, offsetMinutes: () => SUMMER });
  }

  it("a second foreground resync that starts while the first is still saving does not forget the repaired window", async () => {
    const server = statefulServer({ receiveCalls: true, quietHours: winterUtc });
    const store = quietStore({ accountId: ME, ...LOCAL, confirmedUtc: winterUtc });
    const resync = startResync(server, store);
    const saveGate = deferred();
    store.memory.saveGate = saveGate.promise;
    const first = resync();
    for (let i = 0; i < 20 && store.memory.saves === 0; i += 1) await later(); // run 1 uploaded and is now saving
    expect(server.state.current.quietHours).toEqual(summerUtc);
    const readGate = deferred();
    const read = server.api.getCallSettings.getMockImplementation()!;
    server.api.getCallSettings.mockImplementationOnce(async () => {
      await readGate.promise; // run 2's settings read
      return await read();
    });
    const second = resync();
    await later();
    saveGate.resolve(); // run 1 remembers the repaired window ...
    await later();
    readGate.resolve(); // ... and only now does run 2 compare it with the server
    await Promise.all([first, second]);
    expect(server.state.current.quietHours).toEqual(summerUtc);
    expect(store.memory.window).toEqual({ accountId: ME, ...LOCAL, confirmedUtc: summerUtc });
  });

  it("a server-disabled window is not re-enabled by a resync", async () => {
    const server = statefulServer({ receiveCalls: true, quietHours: null });
    const store = quietStore({ accountId: ME, ...LOCAL, confirmedUtc: winterUtc });
    await startResync(server, store)();
    expect(server.state.current.quietHours).toBeNull();
    expect(store.memory.window).toBeNull();
  });
});

describe("consent switch (M4)", () => {
  const consent = (mine: boolean, mutual = false) => ({ friendshipId: FRIENDSHIP, warmedUp: true, mine, mutual });

  function mountConsent(initial: ReturnType<typeof consent>) {
    useLoaderData(initial); // the revision that loads through useLoader starts from this
    const puts: { enabled: boolean; answer: ReturnType<typeof deferred<ReturnType<typeof consent>>> }[] = [];
    const listeners: ((event: unknown) => void)[] = [];
    const api = {
      getCallConsent: jest.fn(async () => consent(initial.mine, initial.mutual)),
      setCallConsent: jest.fn((input: { enabled: boolean }) => {
        const answer = deferred<ReturnType<typeof consent>>();
        puts.push({ enabled: input.enabled, answer });
        return answer.promise;
      }),
    };
    const bus = { subscribe: (listener: (event: unknown) => void) => (listeners.push(listener), () => undefined) };
    const scope = new SessionScope({ api: api as never, bus: bus as never }); // the scope the screen gets its object from
    const screen = mountShimmed(ConsentToggle, { scope, friendship: { id: FRIENDSHIP, friendHandle: "chai_lover" } } as never);
    screen.render(); // mount: effects run (subscribe, first load)
    return { api, puts, listeners, screen };
  }

  /** Answers every pending request, newest first (so an older reply can arrive last), until none are left. */
  async function answerAll(puts: { enabled: boolean; answer: { resolve: (state: ReturnType<typeof consent>) => void } }[]) {
    const answered = new Set<unknown>();
    for (let round = 0; round < 10; round += 1) {
      await later();
      const pending = puts.filter((put) => !answered.has(put));
      if (pending.length === 0) return;
      for (const put of [...pending].reverse()) {
        answered.add(put);
        put.answer.resolve(consent(put.enabled, put.enabled));
      }
    }
  }

  it("enable then disable, with the older reply arriving last, ends OFF", async () => {
    const t = mountConsent(consent(false));
    await later();
    byLabel(t.screen.render(), "Calls with this friend").onValueChange(true);
    await later();
    byLabel(t.screen.render(), "Calls with this friend").onValueChange(false);
    await answerAll(t.puts);
    expect(byLabel(t.screen.render(), "Calls with this friend").value).toBe(false);
  });

  it("a consent.updated event between request and reply is not clobbered by the older reply", async () => {
    const t = mountConsent(consent(false));
    await later();
    byLabel(t.screen.render(), "Calls with this friend").onValueChange(true);
    await later();
    t.api.getCallConsent.mockImplementation(async () => consent(true, true)); // what the server says now
    for (const listener of t.listeners) listener({ type: "consent.updated", state: consent(true, true) });
    t.puts[0]!.answer.resolve(consent(true, false)); // an older view of the same change
    await later();
    await later();
    const tree = t.screen.render();
    const note = findElement(tree, (props) => props.text === "you can both call");
    expect(note).not.toBeNull();
  });
});

describe("storage across session generations (M3)", () => {
  const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };

  async function twoSessions() {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
    const store = new SessionStore(storage, () => INSTALL_ID);
    const queue = ["A", "B"];
    const register = jest.fn(async () => {
      const letter = queue.shift()!;
      return { ...sessionOf(letter), accountId: accountFor(letter), sessionToken: tokenFor(letter), ageAssurance: "declared" } as never;
    });
    const auth = new AuthController(store, register);
    await auth.load();
    const settled = async () => {
      await (auth as unknown as { settled?: () => Promise<void> }).settled?.();
    };
    return { storage, store, auth, settled };
  }

  it("a delayed delete from A does not erase B's saved session", async () => {
    const t = await twoSessions();
    await t.auth.register(FORM);
    await t.settled();
    const gate = deferred();
    t.storage.gates.set("delete yaarian.session", gate.promise);
    const pending = (t.auth.sessionRejected as (token: string) => Promise<void>)(tokenFor("A"));
    await t.auth.register(FORM); // B signs in while A's delete is stuck
    gate.resolve();
    await pending;
    await t.settled();
    expect(await t.store.load(new Date())).toMatchObject({ sessionToken: tokenFor("B") });
  });

  it("a delayed quiet-window save from A does not overwrite B's window", async () => {
    const t = await twoSessions();
    await t.auth.register(FORM);
    await t.settled();
    const A = sessionOf("A");
    const B = sessionOf("B");
    const save = (session: typeof A, letter: string) => {
      const window = { accountId: accountFor(letter), startLocalMinute: 1320, endLocalMinute: 420, confirmedUtc: winterUtc };
      const method = t.store.saveQuietWindow as unknown as (...args: unknown[]) => Promise<unknown>;
      return method.length >= 2 ? method.call(t.store, session, window) : method.call(t.store, window);
    };
    const load = (session: typeof A) => {
      const method = t.store.loadQuietWindow as unknown as (...args: unknown[]) => Promise<{ accountId: string } | null>;
      return method.length >= 1 ? method.call(t.store, session) : method.call(t.store);
    };
    const gate = deferred();
    t.storage.gates.set(`set yaarian.quietWindow${t.store.saveQuietWindow.length >= 2 ? `.${accountFor("A")}` : ""}`, gate.promise);
    const stuck = save(A, "A");
    await later();
    const cleared = (t.store.clear as unknown as (session: unknown) => Promise<void>).call(t.store, A);
    const bSession = t.store.save(B);
    const bWindow = save(B, "B");
    gate.resolve();
    await Promise.all([stuck, cleared, bSession, bWindow]);
    expect((await load(B))?.accountId).toBe(accountFor("B"));
  });
});
