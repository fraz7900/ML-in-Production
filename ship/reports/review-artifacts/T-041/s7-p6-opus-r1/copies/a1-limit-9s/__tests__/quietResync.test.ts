import type { CallSettings, QuietHours } from "@yaarian/shared";


import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { runQuietResync } from "../src/session/quietResync";
import { SessionStore, StoredQuietWindow } from "../src/session/sessionStore";
import { planQuietResync, toUtcQuietHours, type RememberedQuietWindow } from "../src/viewmodel/quietHours";
import { INSTALL_ID, ME } from "../test-support/fixtures";
import { memoryStorage, sessionOf, statefulServer } from "../test-support/storageFakes";

const OTHER = "acct_ZZZZZZZZZZZZZZZZZZZZZZ";
const LOCAL = { startLocalMinute: 22 * 60, endLocalMinute: 7 * 60 };
const WINTER_OFFSET = 300; // UTC-5
const SUMMER_OFFSET = 240; // UTC-4 (DST)
const confirmed = toUtcQuietHours(LOCAL, WINTER_OFFSET)!;
const remembered = (overrides: Partial<RememberedQuietWindow> = {}): RememberedQuietWindow => ({
  accountId: ME,
  ...LOCAL,
  confirmedUtc: confirmed,
  ...overrides,
});

describe("planQuietResync (item 10)", () => {
  it("does nothing without a remembered window", () => {
    expect(planQuietResync(null, ME, confirmed, WINTER_OFFSET)).toEqual({ action: "none" });
  });

  it("does nothing while the offset is unchanged", () => {
    expect(planQuietResync(remembered(), ME, confirmed, WINTER_OFFSET)).toEqual({ action: "none" });
  });

  it("repairs the UTC window after a DST change while the server still holds the confirmed value", () => {
    expect(planQuietResync(remembered(), ME, confirmed, SUMMER_OFFSET)).toEqual({
      action: "upload",
      quietHours: toUtcQuietHours(LOCAL, SUMMER_OFFSET),
    });
  });

  it("never re-enables a window the server has disabled", () => {
    expect(planQuietResync(remembered(), ME, null, SUMMER_OFFSET)).toEqual({ action: "forget" });
  });

  it("drops the memory when the server holds a different window (changed from another device)", () => {
    const other: QuietHours = { startUtcMinute: 60, endUtcMinute: 120 };
    expect(planQuietResync(remembered(), ME, other, SUMMER_OFFSET)).toEqual({ action: "forget" });
  });

  it("drops a window remembered for another account", () => {
    expect(planQuietResync(remembered({ accountId: OTHER }), ME, confirmed, SUMMER_OFFSET)).toEqual({ action: "forget" });
  });
});

describe("runQuietResync (item 10)", () => {
  async function setup(serverInitial: CallSettings, stored: RememberedQuietWindow | null) {
    const storage = memoryStorage();
    const store = new SessionStore(storage, () => INSTALL_ID);
    const session = sessionOf("A", ME);
    await store.save(session);
    if (stored !== null) await store.saveQuietWindow(session, stored);
    const server = statefulServer(serverInitial);
    const writer = new CallSettingsWriter(server.api);
    const run = (offset: number) => runQuietResync({ session, store, writer, offsetMinutes: () => offset, isCurrent: () => true });
    return { store, session, server, run, window: () => store.loadQuietWindow(session) };
  }

  it("a server-disabled window is not re-enabled: no upload, the stale memory is erased", async () => {
    const s = await setup({ receiveCalls: true, quietHours: null }, remembered());
    await s.run(SUMMER_OFFSET);
    expect(s.server.api.setCallSettings).not.toHaveBeenCalled();
    expect(s.server.state.current).toEqual({ receiveCalls: true, quietHours: null });
    expect(await s.window()).toBeNull();
  });

  it("a DST repair uploads once, the server ends on the repaired window, and the local window is retained", async () => {
    const s = await setup({ receiveCalls: false, quietHours: confirmed }, remembered());
    await s.run(SUMMER_OFFSET);
    const repaired = toUtcQuietHours(LOCAL, SUMMER_OFFSET);
    expect(s.server.state.current).toEqual({ receiveCalls: false, quietHours: repaired });
    expect(await s.window()).toEqual({ accountId: ME, ...LOCAL, confirmedUtc: repaired });
    await s.run(SUMMER_OFFSET);
    expect(s.server.api.setCallSettings).toHaveBeenCalledTimes(1); // now in sync
    expect(await s.window()).toEqual({ accountId: ME, ...LOCAL, confirmedUtc: repaired }); // still remembered
    await s.run(WINTER_OFFSET); // a later time-zone change can repair it again
    expect(s.server.state.current.quietHours).toEqual(confirmed);
    expect(s.server.api.setCallSettings).toHaveBeenCalledTimes(2);
  });

  it("a memory bound to another account never touches this account's settings", async () => {
    const s = await setup({ receiveCalls: true, quietHours: confirmed }, null);
    await s.store.saveQuietWindow(sessionOf("A", OTHER), remembered({ accountId: OTHER })).catch(() => undefined);
    await s.run(SUMMER_OFFSET);
    expect(s.server.api.setCallSettings).not.toHaveBeenCalled();
    expect(s.server.state.current.quietHours).toEqual(confirmed);
  });

  it("the stored shape is strict and carries the account and the confirmed UTC value", () => {
    expect(StoredQuietWindow.safeParse(remembered()).success).toBe(true);
    expect(StoredQuietWindow.safeParse({ ...LOCAL }).success).toBe(false);
    expect(StoredQuietWindow.safeParse({ ...remembered(), extra: 1 }).success).toBe(false);
  });
});
