import type { AccountId } from "@yaarian/shared";

import type { CallSettingsWriter } from "./callSettingsWriter";
import type { StoredQuietWindow } from "./sessionStore";
import { planQuietResync, type QuietResyncPlan } from "../viewmodel/quietHours";

export interface QuietResyncDeps {
  accountId: AccountId;
  store: {
    loadQuietWindow(): Promise<StoredQuietWindow | null>;
    saveQuietWindow(window: StoredQuietWindow | null): Promise<void>;
  };
  /** The session's writer: reads fresh server state and serializes with every other settings write. */
  writer: CallSettingsWriter;
  /** `new Date().getTimezoneOffset()`. */
  offsetMinutes: () => number;
  /** False once the session this run was started for has ended; checked before every effect. */
  isCurrent: () => boolean;
}

/**
 * Repairs the UTC quiet window after a time-zone or DST change, only while the server still holds the value
 * it confirmed for this account. A stale memory is erased; a window the server disabled is never re-enabled.
 * When the session changes the run stops: no server write and no storage write happens for a finished session.
 */
export async function runQuietResync({ accountId, store, writer, offsetMinutes, isCurrent }: QuietResyncDeps): Promise<void> {
  const remembered = await store.loadQuietWindow();
  if (remembered === null || !isCurrent()) return;
  const outcome: { plan: QuietResyncPlan } = { plan: { action: "none" } };
  const settings = await writer.update((fresh) => {
    if (!isCurrent()) return null;
    outcome.plan = planQuietResync(remembered, accountId, fresh.quietHours, offsetMinutes());
    return outcome.plan.action === "upload" ? { quietHours: outcome.plan.quietHours } : null;
  });
  const { plan } = outcome;
  if (!isCurrent() || plan.action === "none") return;
  if (plan.action === "forget") {
    await store.saveQuietWindow(null);
    return;
  }
  // Remember what the server confirmed now; if it did not keep quiet hours on, there is nothing to remember.
  await store.saveQuietWindow(settings.quietHours === null ? null : { ...remembered, confirmedUtc: settings.quietHours });
}
