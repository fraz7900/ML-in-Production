import { AccountId, DisplayHandle, InstallId, QuietHours, SessionToken, UtcTimestamp } from "@yaarian/shared";
import * as SecureStore from "expo-secure-store";
import { z } from "zod";

import { generateInstallId } from "./installId";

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
const QUIET_WINDOW_KEY = "yaarian.quietWindow";

const MINUTE_OF_DAY = z.int().min(0).max(1439);
/** The user's quiet hours in LOCAL minutes, bound to the account and the last server-confirmed UTC value. */
export const StoredQuietWindow = z.strictObject({
  accountId: AccountId,
  startLocalMinute: MINUTE_OF_DAY,
  endLocalMinute: MINUTE_OF_DAY,
  confirmedUtc: QuietHours,
});
export type StoredQuietWindow = z.infer<typeof StoredQuietWindow>;

/** Exactly what we persist: no email, phone, name or device data exists to store. */
export const StoredSession = z.strictObject({
  sessionToken: SessionToken,
  accountId: AccountId,
  handle: DisplayHandle,
  expiresAt: UtcTimestamp,
});
export type StoredSession = z.infer<typeof StoredSession>;

export class SessionStore {
  private readonly storage: SecretStorage;
  private readonly newInstallId: () => InstallId;

  constructor(storage: SecretStorage = secureStorage, newInstallId: () => InstallId = generateInstallId) {
    this.storage = storage;
    this.newInstallId = newInstallId;
  }

  /** The stored install id, minting and saving one on first launch. */
  async getOrCreateInstallId(): Promise<InstallId> {
    const existing = InstallId.safeParse(await this.storage.getItem(INSTALL_ID_KEY));
    if (existing.success) return existing.data;
    const created = this.newInstallId();
    await this.storage.setItem(INSTALL_ID_KEY, created);
    return created;
  }

  /** The saved session, or null when absent, corrupt or expired (a bad value is discarded). */
  async load(now: Date): Promise<StoredSession | null> {
    const raw = await this.storage.getItem(SESSION_KEY);
    if (raw === null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    const session = StoredSession.safeParse(parsed);
    if (!session.success || Date.parse(session.data.expiresAt) <= now.getTime()) {
      await this.clear();
      return null;
    }
    return session.data;
  }

  async save(session: StoredSession): Promise<void> {
    await this.storage.setItem(SESSION_KEY, JSON.stringify(StoredSession.parse(session)));
  }

  async clear(): Promise<void> {
    await this.storage.deleteItem(SESSION_KEY);
    await this.storage.deleteItem(QUIET_WINDOW_KEY);
  }

  async saveQuietWindow(window: StoredQuietWindow | null): Promise<void> {
    if (window === null) {
      await this.storage.deleteItem(QUIET_WINDOW_KEY);
      return;
    }
    await this.storage.setItem(QUIET_WINDOW_KEY, JSON.stringify(StoredQuietWindow.parse(window)));
  }

  async loadQuietWindow(): Promise<StoredQuietWindow | null> {
    const raw = await this.storage.getItem(QUIET_WINDOW_KEY);
    if (raw === null) return null;
    try {
      const parsed = StoredQuietWindow.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
