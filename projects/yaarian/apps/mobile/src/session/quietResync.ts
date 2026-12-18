import type { AccountId, CallSettings, QuietHours } from "@yaarian/shared";

import type { StoredQuietWindow } from "./sessionStore";
import { planQuietResync } from "../viewmodel/quietHours";

export interface QuietResyncDeps {
  accountId: AccountId;
  store: {
    loadQuietWindow(): Promise<StoredQuietWindow | null>;
    saveQuietWindow(window: StoredQuietWindow | null): Promise<void>;
  };
  api: {
    getCallSettings(): Promise<CallSettings>;
    setCallSettings(input: { receiveCalls: boolean; quietHours: QuietHours | null }): Promise<CallSettings>;
  };
  /** `new Date().getTimezoneOffset()`. */
  offsetMinutes: () => number;
}

/**
 * Repairs the UTC quiet window after a time-zone or DST change, only while the server still holds the value
 * it confirmed for this account. A stale memory is erased; a window the server disabled is never re-enabled.
 */
export async function runQuietResync({ accountId, store, api, offsetMinutes }: QuietResyncDeps): Promise<void> {
  const remembered = await store.loadQuietWindow();
  if (remembered === null) return;
  const server = await api.getCallSettings();
  const plan = planQuietResync(remembered, accountId, server.quietHours, offsetMinutes());
  if (plan.action === "none") return;
  if (plan.action === "forget") {
    await store.saveQuietWindow(null);
    return;
  }
  const saved = await api.setCallSettings({ receiveCalls: server.receiveCalls, quietHours: plan.quietHours });
  // Remember what the server confirmed now; if it did not keep quiet hours on, there is nothing to remember.
  await store.saveQuietWindow(saved.quietHours === null ? null : { ...remembered, confirmedUtc: saved.quietHours });
}
