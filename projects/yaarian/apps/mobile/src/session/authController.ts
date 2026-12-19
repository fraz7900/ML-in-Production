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

/** Whether the signed-in session is on this phone's disk: `none` when signed out, `saved` for a restored session. */
export type SaveStatus = "none" | "pending" | "saved" | "failed";

export interface AuthView {
  state: AuthState;
  busy: boolean;
  /** An error for the registration screen. */
  error: string | null;
  /** A storage or session notice shown after sign-in or sign-out (while the save is pending or failed). */
  notice: string | null;
  /** The registration save, tracked per session (a stale completion never changes it). */
  saveStatus: SaveStatus;
}

/** What owns the session's synced objects (`ScopeOwner`): told when a session opens and when it ends. */
export interface SessionHooks {
  /** Called BEFORE the signed-in state is published, so the first signed-in render already has its scope. */
  opened(session: StoredSession): void;
  /** `rejected` must close the scope synchronously inside the call; `signOut` drains it. */
  ending(session: StoredSession, reason: "signOut" | "rejected"): Promise<void>;
}

const NO_HOOKS: SessionHooks = { opened: () => undefined, ending: () => Promise.resolve() };

export const STORAGE_SAVING_TEXT = "Saving your sign-in on this phone…";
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
  private view: AuthView = { state: { kind: "loading" }, busy: false, error: null, notice: null, saveStatus: "none" };
  /** Identifies the latest registration save: a completion of an earlier one changes nothing. */
  private saveGeneration = 0;
  private readonly listeners = new Set<Listener>();
  /** The session whose stored copy a pending sign-out is erasing (null: whatever is stored). */
  private ending: StoredSession | null = null;
  /** The latest persistence or cleanup this controller started (see `settled`). */
  private pending: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: SessionStore,
    private readonly registerApi: (request: RegisterRequest) => Promise<RegisterResponse>,
    private readonly now: () => Date = () => new Date(),
    private readonly hooks: SessionHooks = NO_HOOKS,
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
      if (session === null) {
        this.update({ state: { kind: "signedOut" } });
        return;
      }
      this.hooks.opened(session);
      this.saveGeneration += 1;
      this.update({ state: { kind: "signedIn", session }, saveStatus: "saved" }); // restored from disk: it is saved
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
      // Signed in at once (the scope first, so the first signed-in render has it). Saving is queued behind any
      // cleanup of an earlier session, so it must not hold the UI; the user is told it is pending, and if it fails.
      this.hooks.opened(session);
      const generation = (this.saveGeneration += 1);
      this.update({ state: { kind: "signedIn", session }, notice: STORAGE_SAVING_TEXT, saveStatus: "pending" });
      this.track(
        this.store.save(session).then(
          () => this.saveSettled(generation, sessionToken, "saved"),
          () => this.saveSettled(generation, sessionToken, "failed"),
        ),
      );
    } catch (failure) {
      this.update({ error: failure instanceof InstallIdUnavailableError ? INSTALL_ID_TEXT : messageFor(failure) });
    } finally {
      this.update({ busy: false });
    }
  }

  /** Only a save of the current registration may change the status or the notice. */
  private saveSettled(generation: number, sessionToken: string, outcome: "saved" | "failed"): void {
    if (generation !== this.saveGeneration || this.token() !== sessionToken) return;
    this.update(outcome === "saved" ? { saveStatus: "saved", notice: null } : { saveStatus: "failed", notice: STORAGE_SAVE_TEXT });
  }

  /**
   * Invalidates the token at once, then erases the stored session (queued behind any save still in flight) while the
   * scope drains. Registration is shown only after both settle; if the erase fails the user sees a warning and
   * `retrySignOut`.
   */
  async signOut(): Promise<void> {
    if (this.view.state.kind === "signingOut") return;
    this.ending = this.currentSession();
    await this.eraseStoredSession(this.ending);
  }

  /** Re-runs only the erase: the drain already ran once. */
  async retrySignOut(): Promise<void> {
    const { state } = this.view;
    if (state.kind === "signingOut" && state.failed) await this.eraseStoredSession(null);
  }

  /** `draining`: the session whose scope drains now (null: none, or already drained). Not ordered against the erase. */
  private async eraseStoredSession(draining: StoredSession | null): Promise<void> {
    this.update({ state: { kind: "signingOut", failed: false }, error: null, notice: null, saveStatus: "none" });
    const drained = draining === null ? Promise.resolve() : this.hooks.ending(draining, "signOut");
    const [erased] = await Promise.allSettled([this.track(this.store.clear(this.ending)), drained]); // a failed drain counts as settled
    if (erased.status === "fulfilled") {
      this.ending = null; // nothing left to retry
      this.update({ state: { kind: "signedOut" } });
    }
    else this.update({ state: { kind: "signingOut", failed: true }, error: STORAGE_CLEAR_TEXT });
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
    void this.hooks.ending(ending, "rejected").catch(() => undefined); // closes the scope synchronously: the token is dead, nothing drains
    this.update({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT, notice: null, saveStatus: "none" });
    try {
      await this.track(this.store.clear(ending));
    } catch {
      this.update({ error: `${SESSION_ENDED_TEXT} ${STORAGE_CLEAR_TEXT}` });
    }
  }
}
