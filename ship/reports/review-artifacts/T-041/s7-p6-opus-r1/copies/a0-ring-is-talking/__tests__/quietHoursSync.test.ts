import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { QuietHoursSync } from "../src/session/quietHoursSync";
import { SessionStore } from "../src/session/sessionStore";
import { toUtcQuietHours } from "../src/viewmodel/quietHours";
import { INSTALL_ID, ME } from "../test-support/fixtures";
import { deferred, memoryStorage, sessionOf, statefulServer } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const LOCAL = { startLocalMinute: 22 * 60, endLocalMinute: 7 * 60 };
const WINTER = 300;
const SUMMER = 240;
const winterUtc = toUtcQuietHours(LOCAL, WINTER)!;
const summerUtc = toUtcQuietHours(LOCAL, SUMMER)!;
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function setup(offset: { value: number } = { value: SUMMER }) {
  const session = sessionOf("A", ME);
  const store = new SessionStore(memoryStorage(), () => INSTALL_ID);
  await store.save(session);
  await store.saveQuietWindow(session, { accountId: ME, ...LOCAL, confirmedUtc: winterUtc });
  const server = statefulServer({ receiveCalls: false, quietHours: winterUtc });
  const sync = new QuietHoursSync({ session, store, writer: new CallSettingsWriter(server.api), offsetMinutes: () => offset.value });
  const loads = jest.spyOn(store, "loadQuietWindow");
  /** The next settings read waits; `started` resolves once it is really in flight. */
  const gateNextRead = () => {
    const started = deferred();
    const release = deferred();
    const read = server.api.getCallSettings.getMockImplementation()!;
    server.api.getCallSettings.mockImplementationOnce(async () => {
      started.resolve();
      await release.promise;
      return await read();
    });
    return { started: started.promise, release: release.resolve };
  };
  return { session, store, server, sync, loads, gateNextRead, window: () => store.loadQuietWindow(session) };
}

describe("overlapping foreground resyncs (M2)", () => {
  it("two triggers in a row leave the repaired window remembered (reviewer probe)", async () => {
    const t = await setup();
    const gate = t.gateNextRead();
    const first = t.sync.resync();
    await gate.started;
    const second = t.sync.resync(); // a second 'active' event while the first is mid-flight
    gate.release();
    await Promise.all([first, second]);
    expect(t.server.state.current).toEqual({ receiveCalls: false, quietHours: summerUtc });
    expect(await t.window()).toEqual({ accountId: ME, ...LOCAL, confirmedUtc: summerUtc });
    expect(t.server.api.setCallSettings).toHaveBeenCalledTimes(1);
  });

  it("only one resync runs at a time", async () => {
    const t = await setup();
    const gate = t.gateNextRead();
    const first = t.sync.resync();
    await gate.started;
    const second = t.sync.resync();
    await tick();
    expect(t.server.api.getCallSettings).toHaveBeenCalledTimes(1); // the follow-up has not started
    gate.release();
    await Promise.all([first, second]);
  });

  it("three triggers during a run cause exactly two runs in total", async () => {
    const t = await setup();
    const gate = t.gateNextRead();
    const first = t.sync.resync();
    await gate.started;
    const all = [first, t.sync.resync(), t.sync.resync(), t.sync.resync()];
    gate.release();
    await Promise.all(all);
    expect(t.loads).toHaveBeenCalledTimes(2);
  });

  it("a later time-zone change is still repaired after an earlier repair", async () => {
    const offset = { value: SUMMER };
    const t = await setup(offset);
    await t.sync.resync();
    expect(t.server.state.current.quietHours).toEqual(summerUtc);
    offset.value = WINTER;
    await t.sync.resync();
    expect(t.server.state.current.quietHours).toEqual(winterUtc);
    expect(await t.window()).toMatchObject({ confirmedUtc: winterUtc });
  });

  it("the offset is re-read by the follow-up run", async () => {
    const offset = { value: SUMMER };
    const t = await setup(offset);
    const gate = t.gateNextRead();
    const first = t.sync.resync();
    await gate.started;
    offset.value = WINTER; // the phone changed time zone while run 1 was in flight
    const second = t.sync.resync();
    gate.release();
    await Promise.all([first, second]);
    expect(t.server.state.current.quietHours).toEqual(winterUtc);
  });

  it("the user's own save during a resync is not forgotten by it", async () => {
    const t = await setup();
    const gate = t.gateNextRead();
    const resync = t.sync.resync();
    await gate.started;
    const mine = { startLocalMinute: 23 * 60, endLocalMinute: 6 * 60 };
    const saved = t.sync.saveLocalWindow(mine);
    gate.release();
    await Promise.all([resync, saved]);
    const expected = toUtcQuietHours(mine, SUMMER)!;
    expect(t.server.state.current.quietHours).toEqual(expected);
    expect(await t.window()).toEqual({ accountId: ME, ...mine, confirmedUtc: expected });
  });

  it("turning quiet hours off forgets the window", async () => {
    const t = await setup();
    const result = await t.sync.saveLocalWindow(null);
    expect(result.settings.quietHours).toBeNull();
    expect(await t.window()).toBeNull();
  });

  it("detach cancels queued and running work: no server write and no storage write", async () => {
    const t = await setup();
    const saves = jest.spyOn(t.store, "saveQuietWindow");
    const gate = t.gateNextRead();
    const first = t.sync.resync();
    await gate.started;
    const second = t.sync.resync();
    t.sync.detach();
    gate.release();
    await Promise.all([first, second]);
    expect(t.server.api.setCallSettings).not.toHaveBeenCalled();
    expect(saves).not.toHaveBeenCalled();
    expect(t.server.api.getCallSettings).toHaveBeenCalledTimes(1); // the follow-up never even read
  });

  it("attach serves again after a detach (a development remount)", async () => {
    const t = await setup();
    t.sync.detach();
    t.sync.attach();
    await t.sync.resync();
    expect(t.server.state.current.quietHours).toEqual(summerUtc);
  });
});
