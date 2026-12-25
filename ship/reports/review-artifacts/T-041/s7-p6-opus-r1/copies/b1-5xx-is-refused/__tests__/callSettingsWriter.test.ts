import type { CallSettings, QuietHours } from "@yaarian/shared";

import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { runQuietResync } from "../src/session/quietResync";
import { SessionStore, type StoredQuietWindow } from "../src/session/sessionStore";
import { toUtcQuietHours } from "../src/viewmodel/quietHours";
import { INSTALL_ID, ME } from "../test-support/fixtures";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

const LOCAL = { startLocalMinute: 22 * 60, endLocalMinute: 7 * 60 };
const WINTER = 300;
const SUMMER = 240;
const CONFIRMED = toUtcQuietHours(LOCAL, WINTER)!;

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
  const remembered: StoredQuietWindow = { accountId: ME, ...LOCAL, confirmedUtc: CONFIRMED };

  it("a run whose session ended while its settings read was in flight writes nothing anywhere", async () => {
    const store = new SessionStore(memoryStorage(), () => INSTALL_ID);
    const session = sessionOf("A", ME);
    await store.save(session);
    await store.saveQuietWindow(session, remembered);
    const server = fakeServer({ receiveCalls: true, quietHours: CONFIRMED });
    const started = deferred();
    const release = deferred();
    const read = server.api.getCallSettings.getMockImplementation()!;
    server.api.getCallSettings.mockImplementationOnce(async () => {
      started.resolve(); // the explicit signal: the GET is really in flight
      await release.promise;
      return await read();
    });
    const saveSpy = jest.spyOn(store, "saveQuietWindow");
    const current = { value: true };
    const run = runQuietResync({
      session,
      store,
      writer: new CallSettingsWriter(server.api),
      offsetMinutes: () => SUMMER,
      isCurrent: () => current.value,
    });
    await started.promise;
    expect(server.api.getCallSettings).toHaveBeenCalledTimes(1);
    current.value = false; // signed out / another account signed in
    release.resolve();
    await run;
    expect(server.api.setCallSettings).not.toHaveBeenCalled();
    expect(saveSpy).not.toHaveBeenCalled();
  });
});
