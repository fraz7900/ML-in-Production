import { AccountId, DisplayHandle, InstallId, QuietHours, SessionToken, UtcTimestamp } from "@yaarian/shared";
import * as SecureStore from "expo-secure-store";
import { z } from "zod";

import { generateInstallId } from "./installId";
import { SerialQueue } from "./serialQueue";

/** The only storage the app uses for identity: expo-secure-store (Keychain / Keystore). */
export interface SecretStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export const secureStorage: SecretStorage = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItem: (key) => SecureStore.deleteItemAsync(key),
};

const SESSION_KEY = "yaarian.session";
const INSTALL_ID_KEY = "yaarian.installId";
/** A durable "cleanup in progress" intent: a restart completes it before any stored session is restored. */
const CLEANUP_KEY = "yaarian.cleanup";
const QUIET_WINDOW_PREFIX = "yaarian.quietWindow.";
/** The characters SecureStore accepts in a key; an account id always matches. */
const KEY_SAFE = /^[A-Za-z0-9._-]+$/;

/** The remembered quiet window is namespaced by account, so one account's data can never be another's. */
function quietKey(accountId: string): string {
  if (!KEY_SAFE.test(accountId)) throw new Error("invalid account id for a storage key");
  return `${QUIET_WINDOW_PREFIX}${accountId}`;
}

const MINUTE_OF_DAY = z.int().min(0).max(1439);
/** The user's quiet hours in LOCAL minutes, bound to the account and the last server-confirmed UTC value. */
export const StoredQuietWindow = z.strictObject({
  accountId: AccountId,
  startLocalMinute: MINUTE_OF_DAY,
  endLocalMinute: MINUTE_OF_DAY,
  confirmedUtc: QuietHours,
});
export type StoredQuietWindow = z.infer<typeof StoredQuietWindow>;

/** `ownerToken` names the session being ended (null: whatever is stored): a cleanup only erases data still belonging to it. */
const CleanupIntent = z.strictObject({ sessionKey: z.boolean(), ownerToken: z.string().nullable(), quietAccountId: z.string().regex(KEY_SAFE).nullable() });
type CleanupIntent = z.infer<typeof CleanupIntent>;

/** Exactly what we persist: no email, phone, name or device data exists to store. */
export const StoredSession = z.strictObject({
  sessionToken: SessionToken,
  accountId: AccountId,
  handle: DisplayHandle,
  expiresAt: UtcTimestamp,
});
export type StoredSession = z.infer<typeof StoredSession>;

/**
 * Identity storage. EVERY operation runs through one queue, in call order, so storage work that belongs to an
 * earlier session (its cleanup, its quiet-window write) always finishes before anything a newer session
 * persists, and can never touch the newer session's data:
 * - `live` is the session this store currently serves. It changes synchronously, when `save`/`clear` are CALLED,
 *   so a queued task can tell whether it still belongs to the live session.
 * - `clear(A)` while B is already live skips the session key (it is B's now) and deletes only A's own window.
 * - `saveQuietWindow(A, ...)` after A stopped being live writes nothing.
 */
export class SessionStore {
  private readonly storage: SecretStorage;
  private readonly newInstallId: () => InstallId;
  private readonly queue = new SerialQueue();
  private installId: Promise<InstallId> | null = null;
  private live: StoredSession | null = null;

  constructor(storage: SecretStorage = secureStorage, newInstallId: () => InstallId = generateInstallId) {
    this.storage = storage;
    this.newInstallId = newInstallId;
  }

  /** The stored install id, minting and saving one on first launch (never queued behind session cleanup). */
  getOrCreateInstallId(): Promise<InstallId> {
    if (this.installId === null) {
      const pending = this.readOrMintInstallId();
      this.installId = pending;
      pending.catch(() => {
        if (this.installId === pending) this.installId = null; // a failure is retried, not remembered
      });
    }
    return this.installId;
  }

  private async readOrMintInstallId(): Promise<InstallId> {
    const existing = InstallId.safeParse(await this.storage.getItem(INSTALL_ID_KEY));
    if (existing.success) return existing.data;
    const created = this.newInstallId();
    await this.storage.setItem(INSTALL_ID_KEY, created);
    return created;
  }

  /** The saved session, or null when absent, corrupt or expired (a bad value is discarded). */
  load(now: Date): Promise<StoredSession | null> {
    return this.queue.run(async () => {
      await this.completePendingCleanup(); // a failure rejects: nothing is restored while a cleanup is unfinished
      const raw = await this.storage.getItem(SESSION_KEY);
      if (raw === null) return null;
      const parsed = parseJson(raw);
      const session = StoredSession.safeParse(parsed);
      if (!session.success || Date.parse(session.data.expiresAt) <= now.getTime()) {
        await this.deleteKeys(true, accountIdOf(parsed));
        return null;
      }
      this.live = session.data;
      return session.data;
    });
  }

  /** `live` is set at call time (even if the write later fails): the session exists in memory either way. */
  save(session: StoredSession): Promise<void> {
    const valid = StoredSession.parse(session);
    this.live = valid;
    return this.queue.run(async () => {
      // A save that has not started when its session ends (sign-out, rejection) is dropped: it must never put
      // a token on disk after the user signed out.
      if (this.live?.sessionToken !== valid.sessionToken) return;
      await this.storage.setItem(SESSION_KEY, JSON.stringify(valid));
    });
  }

  /**
   * Ends `session` (null: whatever is stored, the "start over" path). Always erases that session's own data.
   * The shared session key is erased only if the session is still the live one.
   */
  clear(session: StoredSession | null): Promise<void> {
    const live = this.live;
    const owns = session === null || live === null || live.sessionToken === session.sessionToken;
    if (owns) this.live = null;
    const survivorAccount = owns || live === null ? null : live.accountId;
    return this.queue.run(async () => {
      const { accountId, sessionToken } = session ?? (await this.storedIdentity());
      const intent: CleanupIntent = { sessionKey: owns, ownerToken: sessionToken, quietAccountId: accountId === survivorAccount ? null : accountId };
      // Intent first (best effort: a store that cannot write it is reported through the deletes below), so a
      // restart at any later point finishes this cleanup instead of restoring the session.
      await this.storage.setItem(CLEANUP_KEY, JSON.stringify(intent)).catch(() => undefined);
      await this.deleteKeys(intent.sessionKey, intent.quietAccountId);
      await this.storage.deleteItem(CLEANUP_KEY); // a failure leaves the intent for the retry or the next start
    });
  }

  /** Runs inside the queue. An unreadable intent is treated as "erase the stored session". */
  private async completePendingCleanup(): Promise<void> {
    const raw = await this.storage.getItem(CLEANUP_KEY);
    if (raw === null) return;
    const parsed = CleanupIntent.safeParse(parseJson(raw));
    const intent = parsed.success ? parsed.data : { sessionKey: true, ownerToken: null, quietAccountId: null };
    // A newer session may have been saved since: the shared key is erased only while it still holds the ending one.
    const eraseSession = intent.sessionKey && (await this.sessionKeyHeldBy(intent.ownerToken));
    await this.deleteKeys(eraseSession, intent.quietAccountId);
    await this.storage.deleteItem(CLEANUP_KEY);
  }

  /** Best effort: "start over" must still delete the session key when the store cannot be READ. */
  private async storedIdentity(): Promise<{ accountId: string | null; sessionToken: string | null }> {
    try {
      const stored = parseJson(await this.storage.getItem(SESSION_KEY));
      const token = (stored as { sessionToken?: unknown } | undefined)?.sessionToken;
      return { accountId: accountIdOf(stored), sessionToken: typeof token === "string" ? token : null };
    } catch {
      return { accountId: null, sessionToken: null };
    }
  }

  /** True when the stored session is `ownerToken`'s (or `ownerToken` is null, or the value is unusable anyway). */
  private async sessionKeyHeldBy(ownerToken: string | null): Promise<boolean> {
    const raw = await this.storage.getItem(SESSION_KEY);
    if (raw === null) return false;
    const stored = StoredSession.safeParse(parseJson(raw));
    return ownerToken === null || !stored.success || stored.data.sessionToken === ownerToken;
  }

  /** Deletes what was asked for; every delete is attempted, and the first failure is reported. */
  private async deleteKeys(sessionKey: boolean, quietAccountId: string | null): Promise<void> {
    const failures: unknown[] = [];
    const attempt = async (key: () => string) => {
      try {
        await this.storage.deleteItem(key());
      } catch (failure) {
        failures.push(failure);
      }
    };
    if (sessionKey) await attempt(() => SESSION_KEY);
    if (quietAccountId !== null) await attempt(() => quietKey(quietAccountId));
    if (failures.length > 0) throw failures[0];
  }

  /** False (and nothing is written) when `session` is no longer the live session. */
  saveQuietWindow(session: StoredSession, window: StoredQuietWindow | null): Promise<boolean> {
    return this.queue.run(async () => {
      if (this.live?.sessionToken !== session.sessionToken) return false;
      const key = quietKey(session.accountId);
      if (window === null) {
        await this.storage.deleteItem(key);
        return true;
      }
      const valid = StoredQuietWindow.parse(window);
      if (valid.accountId !== session.accountId) throw new Error("quiet window belongs to another account");
      await this.storage.setItem(key, JSON.stringify(valid));
      return true;
    });
  }

  loadQuietWindow(session: StoredSession): Promise<StoredQuietWindow | null> {
    return this.queue.run(async () => {
      const raw = await this.storage.getItem(quietKey(session.accountId));
      if (raw === null) return null;
      const parsed = StoredQuietWindow.safeParse(parseJson(raw));
      return parsed.success && parsed.data.accountId === session.accountId ? parsed.data : null;
    });
  }
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** The account id inside a stored session, when it still parses well enough to name one. */
function accountIdOf(value: unknown): string | null {
  const id = (value as { accountId?: unknown } | undefined)?.accountId;
  return typeof id === "string" && KEY_SAFE.test(id) ? id : null;
}
