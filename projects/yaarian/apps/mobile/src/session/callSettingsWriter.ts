import type { CallSettings, QuietHours } from "@yaarian/shared";

export interface CallSettingsApi {
  getCallSettings(): Promise<CallSettings>;
  setCallSettings(input: { receiveCalls: boolean; quietHours: QuietHours | null }): Promise<CallSettings>;
}

/** The fields a caller wants to change; anything left out keeps the SERVER's current value. */
export type CallSettingsPatch = Partial<{ receiveCalls: boolean; quietHours: QuietHours | null }>;

/**
 * Decides, from the settings the server holds RIGHT NOW, what to change. Return null to write nothing.
 * It runs inside the write queue, so it never sees a state that an earlier queued write is about to change.
 */
export type CallSettingsDecision = (fresh: CallSettings) => CallSettingsPatch | null;

/**
 * Serializes every write to `/v1/me/call-settings` and bases each one on a fresh read. `PUT` replaces the
 * whole object, so writing a value remembered from an older read would silently undo a change made elsewhere
 * (for example turning receive-calls on must never switch back on quiet hours the server has disabled).
 * Create one writer per signed-in session over a client pinned to that session's token.
 */
export class CallSettingsWriter {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly api: CallSettingsApi) {}

  /** Resolves to what the server holds afterwards (the unchanged fresh read when the decision was null). */
  update(decide: CallSettingsDecision): Promise<CallSettings> {
    const run = async (): Promise<CallSettings> => {
      const fresh = await this.api.getCallSettings();
      const patch = decide(fresh);
      if (patch === null) return fresh;
      return await this.api.setCallSettings({
        receiveCalls: patch.receiveCalls ?? fresh.receiveCalls,
        quietHours: patch.quietHours === undefined ? fresh.quietHours : patch.quietHours,
      });
    };
    const result = this.tail.then(run, run);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
