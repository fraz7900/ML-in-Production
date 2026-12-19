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
  /** Sign-out is erasing the stored session; registration is shown only once that settles (`failed`: it did not). */
  | { kind: "signingOut"; failed: boolean }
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
  /** The session whose stored copy a pending sign-out is erasing (null: whatever is stored). */
  private ending: StoredSession | null = null;
  /** The latest persistence or cleanup this controller started (see `settled`). */
  private pending: Promise<unknown> = Promise.resolve();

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

  /** Resolves when every storage operation started so far has finished (the UI never waits on it). */
  settled = async (): Promise<void> => {
    await this.pending;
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
    if (this.view.state.kind === "signingOut") return; // never start a session while the old one is being erased
    this.update({ busy: true, error: null });
    try {
      const request = buildRegisterRequest(form, await this.store.getOrCreateInstallId());
      if (request === null) return;
      const { accountId, handle, sessionToken, expiresAt } = await this.registerApi(request);
      const session = { accountId, handle, sessionToken, expiresAt };
      // Signed in at once. Saving is queued behind any cleanup of an earlier session, so it must not hold the
      // UI; if it fails the user is told, but only while this session is still the current one.
      this.update({ state: { kind: "signedIn", session }, notice: null });
      this.track(
        this.store.save(session).catch(() => {
          if (this.token() === sessionToken) this.update({ notice: STORAGE_SAVE_TEXT });
        }),
      );
    } catch (failure) {
      this.update({ error: failure instanceof InstallIdUnavailableError ? INSTALL_ID_TEXT : messageFor(failure) });
    } finally {
      this.update({ busy: false });
    }
  }

  /**
   * Invalidates the token at once, then erases the stored session (queued behind any save still in flight).
   * Registration is shown only after that settles; if it fails the user sees a warning and `retrySignOut`.
   */
  async signOut(): Promise<void> {
    if (this.view.state.kind === "signingOut") return;
    this.ending = this.currentSession();
    await this.eraseStoredSession();
  }

  async retrySignOut(): Promise<void> {
    const { state } = this.view;
    if (state.kind === "signingOut" && state.failed) await this.eraseStoredSession();
  }

  private async eraseStoredSession(): Promise<void> {
    this.update({ state: { kind: "signingOut", failed: false }, error: null, notice: null });
    try {
      await this.track(this.store.clear(this.ending));
      this.update({ state: { kind: "signedOut" } });
    } catch {
      this.update({ state: { kind: "signingOut", failed: true }, error: STORAGE_CLEAR_TEXT });
    }
  }

  private currentSession(): StoredSession | null {
    return this.view.state.kind === "signedIn" ? this.view.state.session : null;
  }

  private track<T>(operation: Promise<T>): Promise<T> {
    this.pending = operation.catch(() => undefined);
    return operation;
  }

  /**
   * The server answered 401 to a request that carried `rejectedToken`. Only a rejection of the CURRENT session
   * ends it (revoked, expired on the server): a late 401 for an earlier account's token, or a repeated 401
   * after the session already ended, is a no-op and never clears a newer session.
   */
  async sessionRejected(rejectedToken: string): Promise<void> {
    if (this.view.state.kind !== "signedIn" || this.view.state.session.sessionToken !== rejectedToken) return;
    const ending = this.view.state.session;
    this.update({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT, notice: null });
    try {
      await this.track(this.store.clear(ending));
    } catch {
      this.update({ error: `${SESSION_ENDED_TEXT} ${STORAGE_CLEAR_TEXT}` });
    }
  }
}
