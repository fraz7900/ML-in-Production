import type { CallSettings } from "@yaarian/shared";

import type { CallSettingsWriter } from "./callSettingsWriter";
import type { StoredQuietWindow, StoredSession } from "./sessionStore";
import { planQuietResync, type QuietResyncPlan } from "../viewmodel/quietHours";

/** The storage the quiet-window logic needs; `SessionStore` implements it. */
export interface QuietWindowStore {
  loadQuietWindow(session: StoredSession): Promise<StoredQuietWindow | null>;
  /** False (nothing written) when the session is no longer the live one. */
  saveQuietWindow(session: StoredSession, window: StoredQuietWindow | null): Promise<boolean>;
}

export interface QuietResyncDeps {
  session: StoredSession;
  store: QuietWindowStore;
  /** The session's writer: reads fresh server state and serializes with every other settings write. */
  writer: CallSettingsWriter;
  /** `new Date().getTimezoneOffset()`. */
  offsetMinutes: () => number;
  /** False once the session this run was started for has ended; checked before every effect. */
  isCurrent: () => boolean;
}

/**
 * One whole resync: load the remembered window, compare it with the server's CURRENT quiet hours, write if a
 * time-zone or DST change moved the UTC window, and remember what the server confirmed. A window the server
 * disabled is never re-enabled. When the session ends the run stops: nothing is written for a finished session.
 * Callers must run it inside one queue (see `QuietHoursSync`), because it is read, decide, write, remember.
 */
export async function runQuietResync({ session, store, writer, offsetMinutes, isCurrent }: QuietResyncDeps): Promise<void> {
  const remembered = await store.loadQuietWindow(session);
  if (remembered === null || !isCurrent()) return;
  const outcome: { plan: QuietResyncPlan } = { plan: { action: "none" } };
  const settings: CallSettings = await writer.update((fresh) => {
    if (!isCurrent()) return null;
    outcome.plan = planQuietResync(remembered, session.accountId, fresh.quietHours, offsetMinutes());
    return outcome.plan.action === "upload" ? { quietHours: outcome.plan.quietHours } : null;
  });
  const { plan } = outcome;
  if (!isCurrent() || plan.action === "none") return;
  if (plan.action === "forget") {
    await store.saveQuietWindow(session, null);
    return;
  }
  // Remember what the server confirmed now; if it did not keep quiet hours on, there is nothing to remember.
  await store.saveQuietWindow(session, settings.quietHours === null ? null : { ...remembered, confirmedUtc: settings.quietHours });
}
