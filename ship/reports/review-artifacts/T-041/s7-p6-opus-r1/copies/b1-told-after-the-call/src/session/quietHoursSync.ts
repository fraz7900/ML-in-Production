import type { CallSettings } from "@yaarian/shared";

import type { CallSettingsWriter } from "./callSettingsWriter";
import { runQuietResync, type QuietWindowStore } from "./quietResync";
import { SerialQueue } from "./serialQueue";
import type { StoredSession } from "./sessionStore";
import { toUtcQuietHours, type LocalQuietWindow } from "../viewmodel/quietHours";

export interface QuietHoursSyncDeps {
  session: StoredSession;
  store: QuietWindowStore;
  writer: CallSettingsWriter;
  offsetMinutes: () => number;
}

export interface QuietSaveResult {
  /** What the server holds after the save. */
  settings: CallSettings;
  /** False when this phone could not remember the window for time-zone changes (the server save still worked). */
  remembered: boolean;
}

/**
 * Everything that reads or writes the quiet window for ONE signed-in session, in one queue: the foreground
 * resync and the user's own save can never interleave, so a resync can never forget a window the user just
 * saved, and two overlapping resyncs cannot undo each other.
 */
export class QuietHoursSync {
  private readonly queue = new SerialQueue();
  /** The resync that is queued but has not started; later triggers join it instead of queueing another. */
  private waiting: Promise<void> | null = null;
  private current = true;

  constructor(private readonly deps: QuietHoursSyncDeps) {}

  /** Starts serving (again): the screen that owns this object is on screen. */
  attach(): void {
    this.current = true;
  }

  /** Cancels queued and running work: it stops before its next effect. */
  detach(): void {
    this.current = false;
  }

  /**
   * Coalesced: a trigger while a run is in progress queues exactly ONE follow-up (which re-reads the offset and
   * the server, so a later time-zone change is still repaired); further triggers join that follow-up.
   */
  resync(): Promise<void> {
    if (this.waiting !== null) return this.waiting;
    const run = this.queue.run(async () => {
      this.waiting = null;
      if (!this.current) return;
      await runQuietResync({ ...this.deps, isCurrent: () => this.current });
    });
    this.waiting = run;
    return run;
  }

  /** The user's own save (`null` turns quiet hours off): server write, then remembering it, as one queue task. */
  saveLocalWindow(window: LocalQuietWindow | null): Promise<QuietSaveResult> {
    return this.queue.run(async () => {
      const { session, store, writer, offsetMinutes } = this.deps;
      const quietHours = window === null ? null : toUtcQuietHours(window, offsetMinutes());
      if (window !== null && quietHours === null) throw new Error("quiet window start and end must differ");
      const settings = await writer.update(() => ({ quietHours }));
      const remember =
        window === null || settings.quietHours === null
          ? null
          : { accountId: session.accountId, ...window, confirmedUtc: settings.quietHours };
      try {
        return { settings, remembered: await store.saveQuietWindow(session, remember) };
      } catch {
        return { settings, remembered: false };
      }
    });
  }
}
