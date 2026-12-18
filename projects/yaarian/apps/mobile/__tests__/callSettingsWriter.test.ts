import type { CallSettings, QuietHours } from "@yaarian/shared";

import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { runQuietResync } from "../src/session/quietResync";
import type { StoredQuietWindow } from "../src/session/sessionStore";
import { toUtcQuietHours } from "../src/viewmodel/quietHours";
import { ME } from "../test-support/fixtures";

const LOCAL = { startLocalMinute: 22 * 60, endLocalMinute: 7 * 60 };
const WINTER = 300;
const SUMMER = 240;
const CONFIRMED = toUtcQuietHours(LOCAL, WINTER)!;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fakeServer(initial: CallSettings) {
  const state = { current: initial };
  const events: string[] = [];
  const api = {
    getCallSettings: jest.fn(async () => {
      events.push("get");
      return state.current;
    }),
    setCallSettings: jest.fn(async (input: { receiveCalls: boolean; quietHours: QuietHours | null }) => {
      events.push("set");
      state.current = { ...input };
      return state.current;
    }),
  };
  return { state, api, events };
}

describe("CallSettingsWriter (quiet hours: fresh server state, serialized writes)", () => {
  it("toggling receive-calls never restores quiet hours the server has disabled", async () => {
    const server = fakeServer({ receiveCalls: true, quietHours: null }); // disabled from another device
    const writer = new CallSettingsWriter(server.api);
    // The screen still believes quiet hours are on; it only says what it wants to change.
    await writer.update(() => ({ receiveCalls: false }));
    expect(server.api.setCallSettings).toHaveBeenCalledWith({ receiveCalls: false, quietHours: null });
  });

  it("saving quiet hours keeps the server's current receive-calls value", async () => {
    const server = fakeServer({ receiveCalls: false, quietHours: null });
    const writer = new CallSettingsWriter(server.api);
    await writer.update(() => ({ quietHours: CONFIRMED }));
    expect(server.api.setCallSettings).toHaveBeenCalledWith({ receiveCalls: false, quietHours: CONFIRMED });
  });

  it("turning quiet hours off writes null explicitly (null is a value, not 'unchanged')", async () => {
    const server = fakeServer({ receiveCalls: true, quietHours: CONFIRMED });
    await new CallSettingsWriter(server.api).update(() => ({ quietHours: null }));
    expect(server.state.current).toEqual({ receiveCalls: true, quietHours: null });
  });

  it("writes run one at a time, each after its own fresh read", async () => {
    const server = fakeServer({ receiveCalls: true, quietHours: CONFIRMED });
    const gate = deferred<void>();
    const slowGet = server.api.getCallSettings.getMockImplementation()!;
    server.api.getCallSettings.mockImplementationOnce(async () => {
      await gate.promise;
      return await slowGet();
    });
    const writer = new CallSettingsWriter(server.api);
    const first = writer.update(() => ({ receiveCalls: false }));
    const second = writer.update(() => ({ quietHours: null }));
    await Promise.resolve();
    expect(server.events).toEqual([]); // the first read is parked; the second has not even started
    gate.resolve();
    await Promise.all([first, second]);
    expect(server.events).toEqual(["get", "set", "get", "set"]);
    expect(server.state.current).toEqual({ receiveCalls: false, quietHours: null });
  });

  it("a failed write does not block the next one", async () => {
    const server = fakeServer({ receiveCalls: true, quietHours: null });
    server.api.setCallSettings.mockRejectedValueOnce(new Error("offline"));
    const writer = new CallSettingsWriter(server.api);
    await expect(writer.update(() => ({ receiveCalls: false }))).rejects.toThrow("offline");
    await expect(writer.update(() => ({ receiveCalls: false }))).resolves.toEqual({ receiveCalls: false, quietHours: null });
  });

  it("a null decision writes nothing", async () => {
    const server = fakeServer({ receiveCalls: true, quietHours: null });
    await new CallSettingsWriter(server.api).update(() => null);
    expect(server.api.setCallSettings).not.toHaveBeenCalled();
  });
});

describe("runQuietResync is cancelled with its session (no cross-account write)", () => {
  function setup(server: ReturnType<typeof fakeServer>, stored: StoredQuietWindow | null) {
    const memory = { saved: stored };
    const store = {
      loadQuietWindow: jest.fn(async () => memory.saved),
      saveQuietWindow: jest.fn(async (next: StoredQuietWindow | null) => {
        memory.saved = next;
      }),
    };
    return { store, memory, writer: new CallSettingsWriter(server.api) };
  }
  const remembered: StoredQuietWindow = { accountId: ME, ...LOCAL, confirmedUtc: CONFIRMED };

  it("a run whose session ended while the settings read was in flight writes nothing anywhere", async () => {
    const server = fakeServer({ receiveCalls: true, quietHours: CONFIRMED });
    const gate = deferred<void>();
    const slowGet = server.api.getCallSettings.getMockImplementation()!;
    server.api.getCallSettings.mockImplementationOnce(async () => {
      await gate.promise;
      return await slowGet();
    });
    const { store, writer } = setup(server, remembered);
    const session = { current: true };
    const run = runQuietResync({ accountId: ME, store, writer, offsetMinutes: () => SUMMER, isCurrent: () => session.current });
    await Promise.resolve();
    session.current = false; // signed out / another account signed in
    gate.resolve();
    await run;
    expect(server.api.setCallSettings).not.toHaveBeenCalled();
    expect(store.saveQuietWindow).not.toHaveBeenCalled();
  });

  it("a DST repair still uploads and remembers the confirmed value while the session is current", async () => {
    const server = fakeServer({ receiveCalls: false, quietHours: CONFIRMED });
    const { store, memory, writer } = setup(server, remembered);
    await runQuietResync({ accountId: ME, store, writer, offsetMinutes: () => SUMMER, isCurrent: () => true });
    expect(server.api.setCallSettings).toHaveBeenCalledWith({ receiveCalls: false, quietHours: toUtcQuietHours(LOCAL, SUMMER) });
    expect(memory.saved).toMatchObject({ accountId: ME, confirmedUtc: toUtcQuietHours(LOCAL, SUMMER) });
  });

  it("a window the server disabled is not re-enabled: no upload, the stale memory is erased", async () => {
    const server = fakeServer({ receiveCalls: true, quietHours: null });
    const { store, memory, writer } = setup(server, remembered);
    await runQuietResync({ accountId: ME, store, writer, offsetMinutes: () => SUMMER, isCurrent: () => true });
    expect(server.api.setCallSettings).not.toHaveBeenCalled();
    expect(memory.saved).toBeNull();
  });
});
