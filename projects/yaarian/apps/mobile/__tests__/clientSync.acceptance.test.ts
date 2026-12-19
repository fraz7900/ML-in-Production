/**
 * T-018 Phase 1 acceptance tests (design: docs/client-sync.md, section 8). Written before the implementation.
 * - `it.failing`: a reviewer scenario reproduced against the CURRENT code; it passes only while the bug exists.
 *   Phase 2 turns each into `it` in the slice that fixes it. The given/when/then and the final assertions may not
 *   be weakened; only the way the test reaches the session-owned objects may change.
 * - `it.todo`: an acceptance test for behaviour that has no code yet (it is specified in the design).
 */
import type { CallConsentState, CallSettings } from "@yaarian/shared";
import * as React from "react";
import { AppState } from "react-native";

import { SignedInApp } from "../src/SignedInApp";
import { SettingsScreen } from "../src/screens/SettingsScreen";
import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { QuietHoursSync } from "../src/session/quietHoursSync";
import { ConsentSync } from "../src/viewmodel/consentSync";
import { FRIENDSHIP, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { setLoaders, type LoaderBox } from "../test-support/uiHarness";
import { deferred, sessionOf, statefulServer } from "../test-support/storageFakes";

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

/** Consent with every PUT and GET answered by the test; starts loaded at `initial`. */
async function consentHarness(initial: CallConsentState) {
  const puts: { enabled: boolean; answer: ReturnType<typeof deferred<CallConsentState>> }[] = [];
  const gets: ReturnType<typeof deferred<CallConsentState>>[] = [];
  const api = {
    getCallConsent: jest.fn(() => {
      const answer = deferred<CallConsentState>();
      gets.push(answer);
      return answer.promise;
    }),
    setCallConsent: jest.fn((input: { enabled: boolean }) => {
      const answer = deferred<CallConsentState>();
      puts.push({ enabled: input.enabled, answer });
      return answer.promise;
    }),
  };
  const sync = new ConsentSync(api, FRIENDSHIP);
  const loading = sync.load();
  gets[0]!.resolve(initial);
  await loading;
  return { sync, puts, gets };
}

describe("A1-A2 consent intents survive the screen and lost replies (T-010.5 #1, #2)", () => {
  it.failing("A1 leaving chat while an enable reply is pending still sends the queued disable", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.sync.flip(false);
    t.sync.dispose(); // what ConsentToggle's effect cleanup does when the user leaves the chat
    t.puts[0]!.answer.resolve(consent(true));
    await settle();
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]);
  });

  it.failing("A2 an ambiguous enable plus a failed verification read never discards the newer disable", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.sync.flip(false);
    t.puts[0]!.answer.reject(new Error("connection reset")); // the server may have applied the enable
    await settle();
    t.gets[1]!.reject(new Error("offline")); // the verification read fails too: still uncertain
    await settle();
    expect(t.puts.map((put) => put.enabled)).toEqual([true, false]);
    t.puts[1]!.answer.resolve(consent(false));
    await settle();
    expect(t.sync.getSnapshot().view.checked).toBe(false);
    expect(t.sync.getSnapshot().server?.mine).toBe(false);
  });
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

  it("harness: the app opens the event socket through the mocked connectEvents", () => {
    mountApp();
    expect(mockSockets).toHaveLength(1);
  });

  it.failing("A3a every socket open, first and after a reconnect, re-reads friendships", () => {
    const { friends } = mountApp();
    mockSockets[0]!.onStatus("open");
    const afterFirstOpen = friends.reload.mock.calls.length;
    mockSockets[0]!.onStatus("closed");
    mockSockets[0]!.onStatus("open");
    expect(afterFirstOpen).toBeGreaterThanOrEqual(1);
    expect(friends.reload.mock.calls.length).toBeGreaterThan(afterFirstOpen);
  });

  it.failing("A3b returning to the foreground re-reads friendships", () => {
    const listeners: ((status: string) => void)[] = [];
    const spy = jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      listeners.push(listener as (status: string) => void);
      return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
    });
    try {
      const { friends } = mountApp();
      for (const listener of listeners) listener("active");
      expect(friends.reload).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it.todo("A3c a refresh re-reads incoming and outgoing requests even when the Requests tab is not mounted");
  it.todo("A3d a refresh re-reads the messages of the open chat and merges them by id without losing the draft");
  it.todo("A3e a refresh re-reads consent for every friendship with a view, a pending intent or an uncertain state");
  it.todo("A3f a refresh re-reads call settings and then runs one quiet-hours resync");
  it.todo("A3g triggers during a refresh coalesce into exactly one follow-up refresh");
  it.todo("A3h a refresh read that started before a write settled never replaces that write's confirmation");
});

describe("A4 an older settings snapshot never replaces a newer confirmation (T-010.5 #4)", () => {
  it.failing("A4 a delayed quiet-window save does not revert a newer receive-calls confirmation", async () => {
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
    (find("Receive calls").onValueChange as (value: boolean) => void)(true);
    await settle();
    expect(server.state.current.receiveCalls).toBe(true);
    saveGate.resolve();
    await settle();
    expect(shown.data).toMatchObject({ receiveCalls: true });
  });
});

describe("A5-A6 session generation and the sign-out drain (T-010.5 #5, #6; T-010.6 F-T-010-1)", () => {
  it.todo("A6a a mutation reply that arrives after sign-out is not applied and starts no further request");
  it.todo("A6b sign-out sends the latest pending consent disable before the stored session is erased");
  it.todo("A6c the sign-out drain is bounded: a hung request is abandoned after SIGN_OUT_DRAIN_MS and cleanup still runs");
  it.todo("A6d a 401 ends the session without a drain: queued intents are dropped, nothing more is sent");
  it.todo("A6e a quiet-window save confirmed after sign-out writes nothing to secure storage");
});

describe("A7 no automatic replay of non-idempotent POSTs (design section 4)", () => {
  it.todo("A7a an ambiguous chat send keeps the draft, marks it unconfirmed and resolves it by the next message read");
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
