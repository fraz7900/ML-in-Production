/**
 * T-018 Phase 1 acceptance tests (design: docs/client-sync.md, section 7). Written before the implementation.
 * - `stillBroken(...)`: wraps only the final invariant of a reviewer scenario reproduced against the CURRENT code.
 *   Setup and prerequisites are ordinary assertions; Phase 2 removes the wrapper in the slice that fixes it. The
 *   given/when/then and the invariants may not be weakened; only the way the test reaches the objects may change.
 * - `it.todo`: an acceptance test for behaviour that has no code yet (it is specified in the design).
 * - plain `it`: an invariant that already holds and must stay green.
 */
import type { CallConsentState, CallSettings } from "@yaarian/shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
  it("A1 leaving chat while an enable reply is pending still sends the queued disable", async () => {
    const t = await consentHarness(consent(false));
    t.sync.flip(true);
    await later();
    t.sync.flip(false);
    expect(t.puts).toHaveLength(1);
    t.sync.dispose(); // what ConsentToggle's effect cleanup does when the user leaves the chat
    t.puts[0]!.answer.resolve(consent(true));
    await settle();
    stillBroken(() => expect(t.puts.map((put) => put.enabled)).toEqual([true, false]));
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
    stillBroken(() => expect(t.puts.map((put) => put.enabled)).toEqual([true, false]));
  });

  it.todo("A2b after A2 the disable PUT succeeds OFF: the view shows OFF with 'checking' and a verification GET is sent; a failed GET or one that started during a write keeps 'checking'; only an accepted GET clears it and its value is shown");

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
    t.puts[0]!.answer.resolve(consent(true));
    await settle();
    t.sync.flip(false);
    await later();
    t.puts[1]!.answer.resolve(consent(false));
    await settle();
    expect(t.sync.getSnapshot().server?.mine).toBe(false);
    t.sync.onEvent(consent(true)); // the enable's event, delayed past the disable (its own event was lost)
    await settle();
    stillBroken(() => expect(t.sync.getSnapshot().server?.mine).toBe(false));
  });

  it.todo("A4c a refused older consent or settings request retires only its own entries: a newer pending entry is still sent");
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
  it.todo("A5d while the registration save is pending, signed in shows the storage notice; saved clears it, failed keeps it");
  it.todo("A5e (if D-024 defers F-T-010-6) a replaced cleanup record never revives a rejected account after restart");
  it.todo("A5f (if D-024 defers F-T-010-7) a legacy quiet-only cleanup record never erases the shared session");
  it.todo("A6a a mutation reply that arrives after the scope closed is not applied and starts no further request");
  it.todo("A6b enable in flight and disable pending at sign-out: the disable is sent once, after the enable settles, within SIGN_OUT_DRAIN_MS, even if local cleanup already finished; registration waits for both");
  it.todo("A6c the sign-out drain is bounded: a hung request is abandoned after SIGN_OUT_DRAIN_MS and cleanup still runs");
  it.todo("A6d a 401 outside sign-out, or during the drain, ends the session: pending entries are dropped, nothing more is sent");
  it.todo("A6e a quiet-window save confirmed after sign-out writes nothing to secure storage");
});

describe("F-T-018-12, -13, -14: read order, idle-only retire, hint-only events (T-018.2, design section 2)", () => {
  it("F12 (F-T-018-12 trace) an initial GET that finishes after a refresh GET never overwrites the newer confirmation", async () => {
    const t = await consentHarness(consent(false));
    const initial = t.sync.load(); // the initial load's GET captures mutual=false
    const refresh = t.sync.load(); // the friend enables; the socket-open refresh's GET sees mutual=true
    expect(t.gets).toHaveLength(3);
    t.gets[2]!.resolve(consent(false, true));
    await refresh;
    t.gets[1]!.resolve(consent(false, false)); // the older GET finishes last
    await initial;
    expect(t.sync.getSnapshot().server?.mutual).toBe(true);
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
  it.todo("F14a (F-T-018-14, after OQ-1) OFF loaded, enable in flight, event ON+mutual, then reply ON not mutual: before the GET the snapshot is the reply with 'checking'; after the GET answers ON+mutual it shows 'you can both call'");
  it.todo("F14b (F-T-018-14, after OQ-2) ambiguous enable, reconcile GET in flight, event ON+mutual, then that GET answers OFF: OFF is discarded, a third GET is sent and its ON+mutual is applied");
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
    rule("A reply (read or write) is applied only if its `seq` is greater than `appliedSeq`");
    expect(readCase(true)).toBe(true);
  });

  it("case 2, F12: under rule 3 as written the initial GET finishing last is discarded", () => {
    rule("nothing was in flight at its start and `epoch` is unchanged at its end");
    rule("the initial load and every refresh read take a `seq`");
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

  it("case 6, F14: M4 is reconciled in the design and its tests are left unchanged for disposition", () => {
    rule("a live event is never written into `confirmed`");
    rule("OQ-1** `consentSync.test.ts:114`");
    rule("OQ-2** `consentSync.test.ts:141`");
    const m4 = readFileSync(join(__dirname, "consentSync.test.ts"), "utf8");
    expect(m4).toContain("expect(t.sync.getSnapshot().server).toEqual(state(true, true)); // not replaced by the reply");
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
