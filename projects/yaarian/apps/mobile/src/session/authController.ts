import type { RegisterRequest, RegisterResponse } from "@yaarian/shared";

import { messageFor } from "../hooks/useLoader";
import type { RegisterForm } from "../viewmodel/register";
import { buildRegisterRequest } from "../viewmodel/register";
import { InstallIdUnavailableError } from "./installId";
import type { SessionStore, StoredSession } from "./sessionStore";

export type AuthState =
  | { kind: "loading" }
  /** The secure store could not be read: recoverable with a retry or by starting over. */
  | { kind: "storageError" }
  | { kind: "signedOut" }
  | { kind: "signedIn"; session: StoredSession };

export interface AuthView {
  state: AuthState;
  busy: boolean;
  /** An error for the registration screen. */
  error: string | null;
  /** A storage or session notice shown after sign-in or sign-out. */
  notice: string | null;
}

export const STORAGE_READ_TEXT = "Yaarian couldn't read your saved sign-in from this phone's secure storage.";
export const STORAGE_SAVE_TEXT = "You're signed in, but this phone couldn't save it, so you may need to sign in again next time.";
export const STORAGE_CLEAR_TEXT = "You're signed out here, but this phone couldn't delete the saved sign-in. It may come back next time.";
export const INSTALL_ID_TEXT = "This device can't create a secure install id, so Yaarian can't register here.";
export const SESSION_ENDED_TEXT = "Your sign-in is no longer valid. Please register again.";

type Listener = () => void;

/**
 * Framework-free owner of the sign-in state. The app is rendered from `getView()`; tests drive it directly.
 * Every path out of a session (sign out, a 401 from the server) ends it in memory first, whatever the
 * secure store does, so the user is never trapped on a session that no longer works.
 */
export class AuthController {
  private view: AuthView = { state: { kind: "loading" }, busy: false, error: null, notice: null };
  private readonly listeners = new Set<Listener>();

  constructor(
    private readonly store: SessionStore,
    private readonly registerApi: (request: RegisterRequest) => Promise<RegisterResponse>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  getView = (): AuthView => this.view;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The token for the API client; null unless signed in. */
  token = (): string | null => (this.view.state.kind === "signedIn" ? this.view.state.session.sessionToken : null);

  private update(patch: Partial<AuthView>): void {
    this.view = { ...this.view, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  async load(): Promise<void> {
    this.update({ state: { kind: "loading" } });
    try {
      const session = await this.store.load(this.now());
      this.update({ state: session === null ? { kind: "signedOut" } : { kind: "signedIn", session } });
    } catch {
      this.update({ state: { kind: "storageError" } });
    }
  }

  async register(form: RegisterForm): Promise<void> {
    this.update({ busy: true, error: null });
    try {
      const request = buildRegisterRequest(form, await this.store.getOrCreateInstallId());
      if (request === null) return;
      const { accountId, handle, sessionToken, expiresAt } = await this.registerApi(request);
      const session = { accountId, handle, sessionToken, expiresAt };
      let notice: string | null = null;
      try {
        await this.store.save(session);
      } catch {
        notice = STORAGE_SAVE_TEXT;
      }
      this.update({ state: { kind: "signedIn", session }, notice });
    } catch (failure) {
      this.update({ error: failure instanceof InstallIdUnavailableError ? INSTALL_ID_TEXT : messageFor(failure) });
    } finally {
      this.update({ busy: false });
    }
  }

  /** Always ends the session in memory; a failure to erase the stored copy is reported, not hidden. */
  async signOut(): Promise<void> {
    this.update({ state: { kind: "signedOut" }, error: null, notice: null });
    try {
      await this.store.clear();
    } catch {
      this.update({ error: STORAGE_CLEAR_TEXT });
    }
  }

  /**
   * The server answered 401 to a request that carried `rejectedToken`. Only a rejection of the CURRENT session
   * ends it (revoked, expired on the server): a late 401 for an earlier account's token, or a repeated 401
   * after the session already ended, is a no-op and never clears a newer session.
   */
  async sessionRejected(rejectedToken: string): Promise<void> {
    if (this.view.state.kind !== "signedIn" || this.view.state.session.sessionToken !== rejectedToken) return;
    this.update({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT, notice: null });
    try {
      await this.store.clear();
    } catch {
      this.update({ error: `${SESSION_ENDED_TEXT} ${STORAGE_CLEAR_TEXT}` });
    }
  }
}
