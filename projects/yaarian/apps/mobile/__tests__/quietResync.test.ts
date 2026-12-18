import type { CallSettings, QuietHours } from "@yaarian/shared";

import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import { runQuietResync } from "../src/session/quietResync";
import { StoredQuietWindow } from "../src/session/sessionStore";
import { planQuietResync, toUtcQuietHours, type RememberedQuietWindow } from "../src/viewmodel/quietHours";
import { ME } from "../test-support/fixtures";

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
  function setup(server: CallSettings, stored: RememberedQuietWindow | null) {
    let saved: StoredQuietWindow | null = stored;
    const store = {
      loadQuietWindow: jest.fn(async () => saved),
      saveQuietWindow: jest.fn(async (next: StoredQuietWindow | null) => {
        saved = next;
      }),
    };
    const api = {
      getCallSettings: jest.fn(async () => server),
      setCallSettings: jest.fn(async (input: { receiveCalls: boolean; quietHours: QuietHours | null }) => ({ ...server, ...input })),
    };
    return { store, api, saved: () => saved };
  }
  const run = (s: ReturnType<typeof setup>, offset: number) =>
    runQuietResync({ accountId: ME, store: s.store, writer: new CallSettingsWriter(s.api), offsetMinutes: () => offset, isCurrent: () => true });

  it("a server-disabled window is not re-enabled: no upload, the stale memory is erased", async () => {
    const s = setup({ receiveCalls: true, quietHours: null }, remembered());
    await run(s, SUMMER_OFFSET);
    expect(s.api.setCallSettings).not.toHaveBeenCalled();
    expect(s.saved()).toBeNull();
  });

  it("a DST repair uploads once and remembers the value the server confirmed", async () => {
    const s = setup({ receiveCalls: false, quietHours: confirmed }, remembered());
    await run(s, SUMMER_OFFSET);
    expect(s.api.setCallSettings).toHaveBeenCalledWith({ receiveCalls: false, quietHours: toUtcQuietHours(LOCAL, SUMMER_OFFSET) });
    expect(s.saved()).toMatchObject({ accountId: ME, confirmedUtc: toUtcQuietHours(LOCAL, SUMMER_OFFSET) });
    await run(s, SUMMER_OFFSET);
    expect(s.api.setCallSettings).toHaveBeenCalledTimes(1); // now in sync
  });

  it("a memory bound to another account never touches this account's settings", async () => {
    const s = setup({ receiveCalls: true, quietHours: confirmed }, remembered({ accountId: OTHER }));
    await run(s, SUMMER_OFFSET);
    expect(s.api.setCallSettings).not.toHaveBeenCalled();
    expect(s.saved()).toBeNull();
  });

  it("the stored shape is strict and carries the account and the confirmed UTC value", () => {
    expect(StoredQuietWindow.safeParse(remembered()).success).toBe(true);
    expect(StoredQuietWindow.safeParse({ ...LOCAL }).success).toBe(false);
    expect(StoredQuietWindow.safeParse({ ...remembered(), extra: 1 }).success).toBe(false);
  });
});
