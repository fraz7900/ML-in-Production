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

/**
 * Device-only (D-114, F-T-014-301): iOS keychain `WHEN_UNLOCKED_THIS_DEVICE_ONLY` keeps every item out of backups and
 * iCloud keychain sync, so a restored backup cannot carry a session token to a second phone. Android has no such per-item
 * flag: its keystore-wrapped store is kept out of Auto Backup by `android.allowBackup: false` in the app config.
 */
const DEVICE_ONLY = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY } as const;

export const secureStorage: SecretStorage = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, DEVICE_ONLY),
  deleteItem: (key) => SecureStore.deleteItemAsync(key),
};

const SESSION_KEY = "yaarian.session";
const INSTALL_ID_KEY = "yaarian.installId";
/** Present once the items written by an earlier build were rewritten device-only. */
const DEVICE_ONLY_MARKER_KEY = "yaarian.storage.deviceOnly";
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

const KeySafeId = z.string().regex(KEY_SAFE);
/**
 * The cleanup record. `ownerTokens` lists the ended session tokens that may still be on disk; `quietAccountId` is the
 * newest ended account and `earlierQuietAccountIds` the older ones whose quiet window may remain. An earlier build wrote
 * a singular `ownerToken` (null or absent: no owner), still read here.
 */
const CleanupRecord = z.object({
  sessionKey: z.boolean(),
  ownerTokens: z.array(z.string()).optional(),
  ownerToken: z.string().nullable().optional(),
  quietAccountId: KeySafeId.nullable(),
  earlierQuietAccountIds: z.array(KeySafeId).optional(),
});

/**
 * A record in working form: no owner means "whatever is stored". A record that does not parse reads like that for an
 * ending the person asks for, and erases nothing by itself at a start (F-T-048-422).
 */
interface Cleanup {
  sessionKey: boolean;
  owners: readonly string[];
  quietAccountIds: readonly string[];
}

/** What is known of the session being ended (either may be unknown on the "start over" path). */
interface EndedIdentity {
  accountId: string | null;
  sessionToken: string | null;
}

const UNREADABLE = Symbol("unreadable cleanup record");
const ERASE_STORED_SESSION: Cleanup = { sessionKey: true, owners: [], quietAccountIds: [] };
function parseCleanup(raw: string): Cleanup {
  const parsed = CleanupRecord.safeParse(parseJson(raw));
  if (!parsed.success) return ERASE_STORED_SESSION;
  const { sessionKey, ownerTokens, ownerToken, quietAccountId, earlierQuietAccountIds } = parsed.data;
  const owners = ownerTokens ?? (ownerToken == null ? [] : [ownerToken]);
  const quietAccountIds = [...(quietAccountId === null ? [] : [quietAccountId]), ...(earlierQuietAccountIds ?? [])];
  return { sessionKey, owners, quietAccountIds };
}

function serializeCleanup({ sessionKey, owners, quietAccountIds }: Cleanup): string {
  return JSON.stringify({ sessionKey, ownerTokens: owners, quietAccountId: quietAccountIds[0] ?? null, earlierQuietAccountIds: quietAccountIds.slice(1) });
}

/** Exactly what we persist: no email, phone, name or device data exists to store. */
export const StoredSession = z.strictObject({
  sessionToken: SessionToken,
  accountId: AccountId,
  handle: DisplayHandle,
  expiresAt: UtcTimestamp,
});
export type StoredSession = z.infer<typeof StoredSession>;
/** What is read back: a field that this build does not know is dropped, not fatal (F-T-048-421). */
const ReadSession = z.object(StoredSession.shape);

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
  /** Bumped synchronously on every `save`/`clear` that changes `live`, so an earlier `load` never restores `live`. */
  private liveEpoch = 0;
  /** A cleanup record may be on disk (one was started here and not finished): a save pins an owner-less one first. */
  private recordMayRemain = false;

  /** Only the real secure store has items from an earlier build to rewrite. */
  private readonly migratesDeviceOnly: boolean;

  constructor(storage: SecretStorage = secureStorage, newInstallId: () => InstallId = generateInstallId, migrateDeviceOnly: boolean = storage === secureStorage) {
    this.storage = storage;
    this.newInstallId = newInstallId;
    this.migratesDeviceOnly = migrateDeviceOnly;
  }

  /**
   * Rewrites the items an earlier build stored without the device-only option (session, install id, the session
   * account's quiet window), unchanged in value, then writes the marker LAST so an interrupted run is retried. A failure
   * never blocks the restore: the next launch tries again.
   */
  private async migrateToDeviceOnly(): Promise<void> {
    if (!this.migratesDeviceOnly) return;
    try {
      if ((await this.storage.getItem(DEVICE_ONLY_MARKER_KEY)) !== null) return;
      const sessionRaw = await this.storage.getItem(SESSION_KEY);
      const accountId = accountIdOf(parseJson(sessionRaw));
      const keys = [SESSION_KEY, INSTALL_ID_KEY, ...(accountId === null ? [] : [quietKey(accountId)])];
      for (const key of keys) {
        const value = key === SESSION_KEY ? sessionRaw : await this.storage.getItem(key);
        if (value !== null) await this.storage.setItem(key, value);
      }
      await this.storage.setItem(DEVICE_ONLY_MARKER_KEY, "1");
    } catch {
      // Retried on the next launch; the restore below does not depend on it.
    }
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

  /**
   * The saved session, or null when there is none (stored expiry is only a hint). A value that cannot be understood
   * fails the load and stays: it goes only when the person gives it up (F-T-048-421).
   */
  load(now?: Date): Promise<StoredSession | null> {
    void now;
    const epoch = this.liveEpoch;
    return this.queue.run(async () => {
      await this.completePendingCleanup(); // a failure rejects: nothing is restored while a cleanup is unfinished
      await this.migrateToDeviceOnly();
      const raw = await this.storage.getItem(SESSION_KEY);
      if (this.liveEpoch !== epoch) return null; // a save/clear started while this read was in flight
      if (raw === null) return null;
      const session = ReadSession.safeParse(parseJson(raw));
      if (!session.success) throw new Error("the stored session cannot be understood");
      this.live = session.data;
      return session.data;
    });
  }

  /** Updates `expiresAt` next to the same token, only while that session is still live. */
  updateExpiry(sessionToken: string, expiresAt: string): Promise<boolean> {
    return this.queue.run(async () => {
      if (this.live?.sessionToken !== sessionToken) return false;
      const updated = StoredSession.parse({ ...this.live, expiresAt });
      this.live = updated;
      if (this.recordMayRemain) await this.pinOwnerlessRecord();
      await this.storage.setItem(SESSION_KEY, JSON.stringify(updated));
      return true;
    });
  }

  /** `live` is set at call time (even if the write later fails): the session exists in memory either way. */
  save(session: StoredSession): Promise<void> {
    const valid = StoredSession.parse(session);
    this.live = valid;
    this.liveEpoch += 1;
    return this.queue.run(async () => {
      // A save that has not started when its session ends (sign-out, rejection) is dropped: it must never put
      // a token on disk after the user signed out.
      if (this.live?.sessionToken !== valid.sessionToken) return;
      if (this.recordMayRemain) await this.pinOwnerlessRecord(); // a failure fails the save: the user is told, the new session is never at risk
      await this.storage.setItem(SESSION_KEY, JSON.stringify(valid));
    });
  }

  /**
   * An "erase whatever is stored" record (no owner) must not outlive the session it was written for: before a new
   * session replaces the stored one, the record is pinned to the token stored NOW (nothing stored: nothing to erase).
   */
  private async pinOwnerlessRecord(): Promise<void> {
    const record = await this.readRecord();
    if (record === UNREADABLE) throw new Error("the cleanup record cannot be read");
    if (record === null || !record.sessionKey || record.owners.length > 0) return;
    const stored = await this.storedToken();
    if (stored === undefined) throw new Error("the stored session cannot be read");
    await this.storage.setItem(CLEANUP_KEY, serializeCleanup(stored === null ? { ...record, sessionKey: false } : { ...record, owners: [stored] }));
  }

  /**
   * Ends `session` (null: whatever is stored, the "start over" path). Always erases that session's own data.
   * A cleanup never replaces an unfinished record, it merges into it (F-T-010-6): the record lists every ended token
   * and account that may still be on disk, and clear and replay apply it with one routine (`applyCleanup`).
   */
  clear(session: StoredSession | null): Promise<void> {
    const live = this.live;
    const owns = session === null || live === null || live.sessionToken === session.sessionToken;
    if (owns) {
      this.live = null;
      this.liveEpoch += 1;
    }
    const survivor = this.live; // the session this cleanup must leave alone (null when it ends the live one)
    return this.queue.run(async () => {
      this.recordMayRemain = true; // until applyCleanup has deleted the record
      const merged = await this.mergeIntoRecord(session ?? (await this.storedIdentity()), owns, survivor);
      // Record first (best effort: a store that cannot write it is reported through the deletes below), so a
      // restart at any later point finishes this cleanup instead of restoring the session.
      await this.storage.setItem(CLEANUP_KEY, serializeCleanup(merged)).catch(() => undefined);
      await this.applyCleanup(merged, owns);
    });
  }

  /**
   * Runs inside the queue. A mark that cannot be read erases nothing (F-T-048-422). With a sign-in beside it the load
   * fails, so the person decides; with none it waits until a save pins it to what is stored then.
   */
  private async completePendingCleanup(): Promise<void> {
    this.recordMayRemain = true;
    const raw = await this.storage.getItem(CLEANUP_KEY);
    if (raw === null) this.recordMayRemain = false;
    else if (CleanupRecord.safeParse(parseJson(raw)).success) {
      await this.refuseSilentErase(raw);
      await this.applyCleanup(parseCleanup(raw), false);
    } else if ((await this.storage.getItem(SESSION_KEY)) !== null) throw new Error("the cleanup mark cannot be understood");
  }

  /**
   * At a start nothing erases in silence what it cannot tell apart (F-T-048-476): a sign-in that is damaged, beside a
   * mark that names others, or any sign-in beside a later build's mark that names nobody this build can read.
   */
  private async refuseSilentErase(raw: string): Promise<void> {
    const mark = parseCleanup(raw);
    const stored = await this.storage.getItem(SESSION_KEY);
    if (stored === null || !mark.sessionKey) return;
    const later = Object.keys(parseJson(raw) as object).some((key) => !(key in CleanupRecord.shape));
    const unclear = mark.owners.length === 0 ? later : !ReadSession.safeParse(parseJson(stored)).success;
    if (unclear) throw new Error("the cleanup mark does not say that this sign-in ended");
  }

  /**
   * The one routine for clear and replay. The shared session key is erased when the cleanup ends the live session, and
   * otherwise only while it holds a listed token (a newer session may have been saved since) or cannot be parsed.
   * Every listed quiet window is deleted before the record is.
   */
  private async applyCleanup(cleanup: Cleanup, endsLiveSession: boolean): Promise<void> {
    const eraseSession = cleanup.sessionKey && (endsLiveSession || (await this.sessionKeyHeldBy(cleanup.owners)));
    await this.deleteKeys(eraseSession, cleanup.quietAccountIds);
    await this.storage.deleteItem(CLEANUP_KEY); // a failure leaves the record for the retry or the next start
    this.recordMayRemain = false;
  }

  /**
   * The record to write: the old one (if any) plus the ending session. `owners` keeps the ending token and, if the old
   * record covered it and it is not the survivor's, the stored one: an ended token is never written again (`save` drops
   * sessions that are not live), so only the stored one can still matter. That bounds the list at two tokens.
   */
  private async mergeIntoRecord(ending: EndedIdentity, owns: boolean, survivor: StoredSession | null): Promise<Cleanup> {
    const old = await this.readRecord();
    if (old === UNREADABLE) {
      // What the old record held is unknown, so the new one says "erase whatever is stored" rather than drop that work
      // (F-T-023-302). It cannot do that while another session is live: the cleanup fails and is retried instead.
      if (survivor !== null) throw new Error("the cleanup record cannot be read");
      // With no survivor a readable stored token is an ended one: list it, so a session saved later stays protected
      // (F-T-023-401). Only when the stored value itself cannot be read is the record left without an owner; `save`
      // pins such a record to the then-stored token before it writes a new session.
      const stored = await this.storedToken();
      const owners = stored === undefined ? [] : unique([ending.sessionToken, stored]);
      return { sessionKey: true, owners, quietAccountIds: unique([ending.accountId]) };
    }
    const stored = await this.storedToken();
    const covered = old !== null && old.sessionKey && typeof stored === "string" && (old.owners.length === 0 || old.owners.includes(stored));
    const kept = stored === undefined ? (old?.owners ?? []) : covered && stored !== survivor?.sessionToken ? [stored] : [];
    // An ending session whose token is unknown (start over with an unreadable store) leaves no owner: erase whatever is stored (F-T-023-301).
    // So does an old "erase whatever is stored" record while the stored token is still unreadable and no session is live:
    // narrowing it to the ending token would uncover the session it was written for (F-T-023-601). `save` pins it later.
    const keepsWildcard = stored === undefined && survivor === null && old !== null && old.sessionKey && old.owners.length === 0;
    const owners = ending.sessionToken === null || keepsWildcard ? [] : unique([ending.sessionToken, ...kept]);
    const quietAccountIds = unique([ending.accountId, ...(old?.quietAccountIds ?? [])]).filter((id) => id !== survivor?.accountId);
    return { sessionKey: owns || (old?.sessionKey ?? false), owners, quietAccountIds };
  }

  /** The unfinished record, if any; one transient read failure is retried (F-T-023-303), a second one is `UNREADABLE`. */
  private async readRecord(): Promise<Cleanup | null | typeof UNREADABLE> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const raw = await this.storage.getItem(CLEANUP_KEY);
        return raw === null ? null : parseCleanup(raw);
      } catch {
        // try once more
      }
    }
    return UNREADABLE;
  }

  /** The stored token; null when absent or unparseable (the routine erases an unparseable value anyway); undefined when unreadable. */
  private async storedToken(): Promise<string | null | undefined> {
    try {
      const raw = await this.storage.getItem(SESSION_KEY);
      const stored = raw === null ? null : ReadSession.safeParse(parseJson(raw));
      return stored?.success ? stored.data.sessionToken : null;
    } catch {
      return undefined;
    }
  }

  /** Best effort: "start over" must still delete the session key when the store cannot be READ. */
  private async storedIdentity(): Promise<EndedIdentity> {
    try {
      const stored = parseJson(await this.storage.getItem(SESSION_KEY));
      const token = (stored as { sessionToken?: unknown } | undefined)?.sessionToken;
      return { accountId: accountIdOf(stored), sessionToken: typeof token === "string" ? token : null };
    } catch {
      return { accountId: null, sessionToken: null };
    }
  }

  /** True when the stored session is a listed token's (or no token is listed, or the value is unusable anyway). */
  private async sessionKeyHeldBy(owners: readonly string[]): Promise<boolean> {
    const raw = await this.storage.getItem(SESSION_KEY);
    if (raw === null) return false;
    const stored = ReadSession.safeParse(parseJson(raw));
    return owners.length === 0 || !stored.success || owners.includes(stored.data.sessionToken);
  }

  /** Deletes what was asked for; every delete is attempted, and the first failure is reported. */
  private async deleteKeys(sessionKey: boolean, quietAccountIds: readonly string[]): Promise<void> {
    const failures: unknown[] = [];
    const attempt = async (key: () => string) => {
      try {
        await this.storage.deleteItem(key());
      } catch (failure) {
        failures.push(failure);
      }
    };
    if (sessionKey) await attempt(() => SESSION_KEY);
    for (const accountId of quietAccountIds) await attempt(() => quietKey(accountId));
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

/** The values that are not null, each once, in order. */
function unique(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => value !== null))];
}

/** The account id inside a stored session, when it still parses well enough to name one. */
function accountIdOf(value: unknown): string | null {
  const id = (value as { accountId?: unknown } | undefined)?.accountId;
  return typeof id === "string" && KEY_SAFE.test(id) ? id : null;
}
