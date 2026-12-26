import type { AccountDeleted, AccountStatusView, RegisterRequest, RegisterResponse, RenewSessionResponse } from "@yaarian/shared";

import { ApiError, ExistingAccountError, wordOf } from "../api/errors";
import { chance } from "../chance";
import { messageFor } from "../hooks/useLoader";
import { defaultSchedule } from "../sync/resource";
import { SESSION_ENDED_TEXT, SIGN_OUT_UNCONFIRMED_TEXT, STORAGE_CLEAR_TEXT, STORAGE_SAVE_TEXT, STORAGE_SAVING_TEXT } from "../viewmodel/accountTexts";
import { DELETED_UNERASED_TEXT, deletedText } from "../viewmodel/deletionTexts";
import { CODE_MISSING_TEXT, CODE_REFUSED_TEXT } from "../viewmodel/invitationTexts";
import type { RegisterForm } from "../viewmodel/register";
import { buildRegisterRequest, registerErrorText } from "../viewmodel/register";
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

export type BarredStatus = Exclude<AccountStatusView, { status: "active" }>;

/** The signed-in account is suspended or banned (T-053): the app shows that and nothing else. */
export interface Barred {
  /** What the server last said; null while it has said nothing yet. */
  status: BarredStatus | null;
  /** The last question got no answer. */
  unanswered: boolean;
}

export interface AuthView {
  state: AuthState;
  barred: Barred | null;
  /** The registration was refused for want of an invitation code, so the screen asks for one (T-051 H11). */
  invited: boolean;
  busy: boolean;
  /** An error for the registration screen. */
  error: string | null;
  /** `error` is no error: it says that the account is deleted (T-052). */
  goodNews: boolean;
  /** A storage or session notice shown after sign-in or sign-out (while the save is pending or failed). */
  notice: string | null;
  /** The registration save, tracked per session (a stale completion never changes it). */
  saveStatus: SaveStatus;
  /** The account's deletion (T-052): its request is out, or it ended and nobody knows what the server did. */
  deletion: "sending" | "unknown" | null;
}

/** What owns the session's synced objects (`ScopeOwner`): told when a session opens and when it ends. */
export interface SessionHooks {
  /** Called BEFORE the signed-in state is published, so the first signed-in render already has its scope. */
  opened(session: StoredSession): void;
  /** `rejected` must close the scope synchronously inside the call; `signOut` drains it. */
  ending(session: StoredSession, reason: "signOut" | "rejected"): Promise<void>;
  /** A suspension begins (`on`: close what runs, synchronously) or is over. */
  suspend?(on: boolean): void;
}

/** Server-side session calls pinned to the given token. */
export interface SessionApi {
  renewSession(token: string, signal?: AbortSignal): Promise<RenewSessionResponse>;
  deleteSession(token: string, signal: AbortSignal): Promise<void>;
  accountStatus?(token: string, signal: AbortSignal): Promise<AccountStatusView>;
  deleteAccount?(token: string, signal: AbortSignal): Promise<AccountDeleted>;
}

export interface AuthControllerOptions {
  api?: SessionApi;
  schedule?: (run: () => void, delayMs: number) => () => void;
  /** Elapsed time clock (ms) for the hourly renewal limit; defaults to `performance.now()`. */
  monotonicNow?: () => number;
  /** Source of chance in [0, 1) for the waiting times. */
  chance?: () => number;
}

const NO_HOOKS: SessionHooks = { opened: () => undefined, ending: () => Promise.resolve() };
const TIMEOUT = Symbol("timeout");
const DAY_MS = 24 * 60 * 60 * 1000;
/** Fewer days left than this: renew, so about once a day of use (D-339). */
const RENEW_BELOW_MS = 364 * DAY_MS;
const RENEW_ABOVE_MS = 366 * DAY_MS;
/** How long an attempt blocks the next one after a success. */
const RENEW_COOLDOWN_MS = 60 * 60 * 1000;
/** The same after anything else: no answer, a time-out, a 4xx or 5xx, an unreadable reply (D-339). */
const RENEW_RETRY_MS = 15 * 1000;
/** When the app checks again by itself: a second after the retry wait, so a timer that fires early is not held back. */
const RENEW_CHECK_MS = RENEW_RETRY_MS + 1000;
/** Up to this much is added by chance, so that phones that lost the server together do not ask together (F-T-048-442). */
const RENEW_SPREAD_MS = 14_000;
const RENEW_TIMEOUT_MS = 10_000;
const SIGN_OUT_DELETE_TIMEOUT_MS = 5_000;
/** A registration without an answer is given up then; the server ends its own work after 5 seconds. */
const REGISTER_TIMEOUT_MS = 10_000;
const DELETE_ACCOUNT_TIMEOUT_MS = 10_000;
/** A phone that is still clearing after this long after a deletion shows the server's date meanwhile (F-T-052-253). */
const ERASE_WAIT_MS = 10_000;
/** A sign of life asked sooner than this after a deletion was given up may have overtaken it (F-T-052-143). */
const DELETION_DOUBT_MS = 30_000;
// While the events connection is refused (F-T-048-491): how often, the spread by chance, and how soon a return asks again.
const WATCH_EVERY_MS = 5 * 60 * 1000;
const WATCH_SPREAD_MS = 2 * 60 * 1000;
const WATCH_ON_RETURN_MS = 60 * 1000;
/** The first question waits up to this long, so that phones refused at once do not all ask in one second (F-T-052-290). */
const WATCH_FIRST_SPREAD_MS = 10 * 1000;
/** With another question out, the rule looks again this much later. */
const WATCH_BUSY_MS = 5 * 1000;

/** A 401 with our server's own body. The client reports any other 401 as an unreachable server (F-T-033-384). */
const isServerUnauthorized = (failure: unknown): boolean =>
  failure instanceof ApiError && failure.status === 401 && failure.code === "unauthorized";

/**
 * Runs a server call with a hard deadline covering the whole operation, body included.
 * At the deadline it aborts the signal and resolves to `TIMEOUT` immediately; any late
 * settlement is ignored without unhandled rejections.
 */
async function withDeadline<T>(
  schedule: (run: () => void, delayMs: number) => () => void,
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T | typeof TIMEOUT> {
  const abort = new AbortController();
  let cancel: () => void = () => undefined;
  const timeout = new Promise<typeof TIMEOUT>((resolve) => {
    cancel = schedule(() => {
      abort.abort();
      resolve(TIMEOUT);
    }, timeoutMs);
  });
  let task: Promise<T>;
  try {
    task = run(abort.signal);
  } catch (error) {
    cancel();
    throw error;
  }
  task.catch(() => undefined); // prevent unhandled rejection if task rejects after the deadline wins
  try {
    return await Promise.race([task, timeout]);
  } finally {
    cancel();
  }
}

export { SESSION_ENDED_TEXT, SIGN_OUT_UNCONFIRMED_TEXT, STORAGE_CLEAR_TEXT, STORAGE_SAVE_TEXT, STORAGE_SAVING_TEXT };
export const INSTALL_ID_TEXT = "This device can't create a secure install id, so Yaarian can't register here.";

type Listener = () => void;

/**
 * Framework-free owner of the sign-in state. The app is rendered from `getView()`; tests drive it directly.
 * Every path out of a session (sign out, a 401 from the server) ends it in memory first, whatever the
 * secure store does, so the user is never trapped on a session that no longer works.
 */
export class AuthController {
  private view: AuthView = { state: { kind: "loading" }, barred: null, invited: false, busy: false, error: null, notice: null, saveStatus: "none", deletion: null, goodNews: false };
  /** While a deletion is out: our server has said meanwhile, to another request, that the sign-in is over. */
  private rejectionHeld = false;
  /** Grows with each deletion request and each end without an answer: an older good answer ends no newer doubt. */
  private deletionEra = 0;
  /** When the last deletion request was given up, on the elapsed clock. */
  private givenUpAt = 0;
  /** The sign-in that our server refused while the person wished to delete: `Not now` gives it up (F-T-052-144). */
  private refused: string | null = null;
  /** How often `Not now` was said: each screen that shows the question closes it then (F-T-052-272). */
  private forgettings = 0;
  forgottenCount = (): number => this.forgettings;
  /** `eraseBy` of an account that the server deleted: the first screen says it once the phone is clear of it. */
  private farewell: string | null = null;
  /** The questions about the account, numbered as asked. */
  private asked = 0;
  /** An answer to a question below this number counts for nothing: a newer answer, or a newer refusal, was heard. */
  private countsFrom = 0;
  private static readonly DOUBT_RETRY_MS = [5_000, 15_000] as const;

  /** Advances on every accepted connection or active status answer; ignores older 403 suspended replies (F-T-048-565, 662). */
  private liftMark = 0;
  /** Question number (`this.asked`) when the latest doubtful 403 arrived; only a question sent after it ends doubt. */
  private doubtSince: number | null = null;
  private doubtAttempt = 0;
  private doubtTimer: (() => void) | null = null;
  /** Identifies the latest registration save: a completion of an earlier one changes nothing. */
  private saveGeneration = 0;
  private readonly listeners = new Set<Listener>();
  /** The session whose stored copy a pending sign-out is erasing (null: whatever is stored). */
  private ending: StoredSession | null = null;
  /** The latest persistence or cleanup this controller started (see `settled`). */
  private pending: Promise<unknown> = Promise.resolve();
  /** Tracks the in-flight renewal attempt identity (single-flight per controller). */
  private renewAttempt: object | null = null;
  /** The last renewal attempt for the current session: when it was made, on both clocks, and how long it blocks. */
  private lastRenewAttempt: { elapsedMs: number; dateMs: number; waitMs: number } | null = null;
  /** A trigger arrived while an attempt was running: check once more when it ends (F-T-033-364). */
  private returnedDuringAttempt = false;
  /** Set while the events connection is refused or lost: the sign-in's status is asked again and again (D-351). */
  private watch: { token: string; cancel: () => void; elapsedMs: number; dateMs: number; dueMs: number; retriedNoAnswer: boolean } | null = null;
  /** When the last status question went out (both clocks); belongs to the current sign-in (F-T-048-536, 539). */
  private lastAsked: { elapsedMs: number; dateMs: number } | null = null;
  /** The status questions that have no answer yet, whoever asked. */
  private questionsOut = 0;
  private readonly chance: () => number;
  /** Cancels the check the controller set for itself after an unanswered attempt (harmless when none is pending). */
  private cancelCheck: () => void = () => undefined;
  /** Coalesces overlapping `load()` calls (F-T-033-244). */
  private loading: Promise<void> | null = null;
  /** Bumped whenever a load, sign-out or rejection supersedes an earlier restore. */
  private sessionEpoch = 0;
  /** Kept across failed-erase retries until `signedOut` is published (F-T-033-202). */
  private signOutUnconfirmed = false;
  private readonly sessionApi: SessionApi | undefined;
  private readonly schedule: (run: () => void, delayMs: number) => () => void;
  private readonly monotonicNow: () => number;

  constructor(
    private readonly store: SessionStore,
    private readonly registerApi: (
      request: RegisterRequest,
      closeAccount?: string,
      invitation?: string,
      signal?: AbortSignal,
    ) => Promise<RegisterResponse>,
    private readonly now: () => Date = () => new Date(),
    private readonly hooks: SessionHooks = NO_HOOKS,
    options: AuthControllerOptions = {},
  ) {
    this.sessionApi = options.api;
    this.schedule = options.schedule ?? defaultSchedule;
    this.monotonicNow = options.monotonicNow ?? (() => performance.now());
    this.chance = options.chance ?? chance;
  }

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

  /**
   * A deletion that nobody knows the end of, after our server has refused the key: from here only the person's own tap
   * asks anything, as every question's 401 would send the deletion again (F-T-048-507).
   */
  private keyDead(): boolean {
    return this.refused !== null && this.view.deletion === "unknown";
  }

  private update(patch: Partial<AuthView>): void {
    this.view = { ...this.view, ...patch };
    // The watch lives only while its sign-in counts as good: signed out, suspended, deleted or refused ends it.
    if (this.watch !== null && (this.view.barred !== null || this.keyDead() || this.token() !== this.watch.token)) this.endWatch();
    for (const listener of [...this.listeners]) listener();
  }

  /** The first read of the saved sign-in. A later one goes through `retryLoad`. */
  load(): Promise<void> {
    if (this.loading !== null) return this.loading;
    let resolveDone!: () => void;
    let rejectDone!: (error: unknown) => void;
    const run = new Promise<void>((resolve, reject) => {
      resolveDone = resolve;
      rejectDone = reject;
    });
    // Set before `performLoad` publishes `loading` so a synchronous retry joins this load (F-T-033-282).
    this.loading = run;
    void this.performLoad(run).then(resolveDone, rejectDone);
    return run;
  }

  private async performLoad(run: Promise<void>): Promise<void> {
    const epoch = (this.sessionEpoch += 1);
    try {
      this.update({ state: { kind: "loading" }, barred: null });
    } catch (error) {
      // A throwing subscriber fails this load only: the next one reads again (F-T-033-304), and the screen offers
      // "Try again" instead of a spinner without end (F-T-033-365).
      if (this.loading === run) this.loading = null;
      if (this.sessionEpoch === epoch) this.update({ state: { kind: "storageError" } });
      throw error;
    }
    try {
      const session = await this.store.load(this.now());
      if (this.sessionEpoch !== epoch) return;
      if (session === null) {
        if (this.loading === run) this.loading = null;
        this.update({ state: { kind: "signedOut" } });
        return;
      }
      this.hooks.opened(session);
      if (this.sessionEpoch !== epoch) return;
      this.saveGeneration += 1;
      this.resetRenewal();
      this.signOutUnconfirmed = false;
      if (this.loading === run) this.loading = null;
      this.update({ state: { kind: "signedIn", session }, saveStatus: "saved" }); // restored from disk: it is saved
      void this.maybeRenew(true); // always try once at app start regardless of stored expiry (F-T-033-204)
    } catch {
      if (this.sessionEpoch !== epoch) return;
      // Clear before publishing `storageError` so a synchronous retry starts one new load (F-T-033-282).
      if (this.loading === run) this.loading = null;
      this.update({ state: { kind: "storageError" } });
    } finally {
      if (this.loading === run) this.loading = null;
    }
  }

  // Every action decides for itself, in the step in which it starts, whether the present state allows it, and does
  // nothing otherwise (481, 482): a screen's button can be out of date, and two screens can be there at once.

  /** Reads the saved sign-in again, only where the last read failed: never over a sign-out or an erase. */
  retryLoad(): Promise<void> {
    return this.view.state.kind === "storageError" ? this.load() : Promise.resolve();
  }

  /**
   * Triggered when the app returns to the foreground and when the event socket opens. Never blocks or shows errors.
   * A saved sign-in that could not be read is read again (502): a first read while the phone is locked can fail.
   */
  onForeground(): void {
    if (this.view.state.kind === "storageError") return void this.load().catch(() => undefined);
    if (this.view.barred !== null && !this.keyDead()) void this.checkAccount();
    const { watch } = this;
    const past = (from: number, now: number) => now - from > WATCH_ON_RETURN_MS; // either clock: one may stand in sleep
    const since = (from: number, now: number) => now - from >= WATCH_ON_RETURN_MS;
    const floor = this.lastAsked;
    const cooled = floor === null || since(floor.elapsedMs, this.monotonicNow()) || since(floor.dateMs, this.now().getTime());
    if (watch !== null && cooled && (past(watch.elapsedMs, this.monotonicNow()) || past(watch.dateMs, this.now().getTime()))) {
      void this.askWhileRefused();
    }
    void this.maybeRenew(false);
  }

  /** The events connection was accepted: the server is in reach, so a renewal that is due may go, and this counts as a proof (F-T-048-492, 565). */
  connectionAccepted(): void {
    this.countsFrom = this.asked + 1;
    this.liftMark += 1;
    void this.maybeRenew(false);
  }

  /**
   * The one rule for an events connection that is not to be had (D-351, F-T-048-491, 508, 536, 539):
   * - If a connection that had been accepted is lost (`accepted`), however short it stood, the status is asked after
   *   0 to 10 seconds, but never less than 60 seconds after the last question on this sign-in (either clock reaching
   *   60 s clears the floor). If a watch is already waiting longer than that, its question is put forward.
   * - After the third refused connection (`!accepted`), the status is asked after 0 to 10 seconds.
   * In both cases, subsequent questions come every 5 to 7 minutes, and at a return to the app after 60 seconds; never
   * while another question is out. A connection that has stood ends the watch.
   */
  connectionRefused(token: string, accepted = false): void {
    if (this.token() !== token || this.view.barred !== null || this.keyDead()) return;
    if (this.watch !== null) {
      if (!accepted) return;
      const wait = this.acceptedLossWait();
      if (this.watch.dueMs <= this.monotonicNow() + wait) return;
      this.watch.cancel();
      this.scheduleWatch(this.watch, wait);
      return;
    }
    const wait = accepted ? this.acceptedLossWait() : Math.floor(this.chance() * WATCH_FIRST_SPREAD_MS);
    this.watch = { token, cancel: () => undefined, elapsedMs: 0, dateMs: 0, dueMs: 0, retriedNoAnswer: false };
    this.scheduleWatch(this.watch, wait);
  }

  private acceptedLossWait(): number {
    const spread = Math.floor(this.chance() * WATCH_FIRST_SPREAD_MS);
    if (this.lastAsked === null) return spread;
    const elapsedAgo = this.monotonicNow() - this.lastAsked.elapsedMs;
    const dateAgo = this.now().getTime() - this.lastAsked.dateMs;
    if (elapsedAgo >= WATCH_ON_RETURN_MS || dateAgo >= WATCH_ON_RETURN_MS) return spread;
    const floor = Math.min(WATCH_ON_RETURN_MS - elapsedAgo, WATCH_ON_RETURN_MS - dateAgo);
    return Math.max(spread, floor);
  }

  private scheduleWatch(watch: NonNullable<AuthController["watch"]>, delayMs: number): void {
    watch.dueMs = this.monotonicNow() + delayMs;
    if (delayMs === 0) void this.askWhileRefused();
    else watch.cancel = this.schedule(() => void this.askWhileRefused(), delayMs);
  }

  /** The connection has stood: the watch ends. */
  connectionOpened(): void {
    this.endWatch();
  }

  private endWatch(): void {
    this.watch?.cancel();
    this.watch = null;
  }

  private async askWhileRefused(): Promise<void> {
    const { watch } = this;
    if (watch === null) return;
    watch.cancel();
    if (this.questionsOut > 0) {
      this.scheduleWatch(watch, WATCH_BUSY_MS);
      return;
    }
    watch.elapsedMs = this.monotonicNow();
    watch.dateMs = this.now().getTime();
    this.scheduleWatch(watch, WATCH_EVERY_MS + Math.floor(this.chance() * WATCH_SPREAD_MS));
    const answered = await this.askAccount();
    // A watch question with no answer is retried once after 60 s; if that fails too, the 5..7 min wait holds (A7i).
    if (!answered && !watch.retriedNoAnswer && this.watch === watch && this.view.barred === null && !this.keyDead()) {
      watch.retriedNoAnswer = true;
      watch.cancel();
      this.scheduleWatch(watch, WATCH_ON_RETURN_MS);
    } else if (answered && this.watch === watch) {
      watch.retriedNoAnswer = false;
    }
  }

  /** Current lift mark, so a slow request refused later can be ignored once a newer active state holds (F-T-048-565). */
  currentAsked(): number {
    return this.liftMark;
  }

  private endDoubt(): void {
    this.doubtTimer?.();
    this.doubtTimer = null;
    this.doubtSince = null;
    this.doubtAttempt = 0;
  }

  private requestDoubtCheck(): void {
    this.doubtTimer?.();
    this.doubtTimer = null;
    this.doubtSince = this.asked;
    if (this.questionsOut > 0) return;
    void this.askAccount(true);
  }

  /**
   * Our server answered 403 `suspended` to a request that carried `token` (T-053). The key stays. Everything that runs is
   * closed before this returns, and the server is asked for more. A refusal from a request sent before the latest proof
   * (F-T-048-565, 662) does not bar at once: it asks the status immediately (5 s / 15 s retry on no answer).
   */
  suspended(token: string, asked?: number): void {
    if (this.token() !== token || this.view.barred !== null) return;
    if (asked !== undefined && asked < this.liftMark) {
      this.doubtAttempt = 0;
      this.requestDoubtCheck();
      return;
    }
    this.endDoubt();
    this.countsFrom = this.asked + 1; // what was asked before this refusal opens nothing
    this.bar(null);
    void this.checkAccount();
  }

  /**
   * Asks the server how the account stands: after its 403, on "Check again", at a return to the app (while barred, or
   * after 60 s during a watch), after a renewal (while barred), after an accepted events connection is lost (0 to 10 s,
   * never less than 60 s after the last question on this sign-in, either clock), or after the third refused connection
   * (0 to 10 s, then every 5 to 7 minutes). Never two watch questions at once. An answer asked before a connection was
   * accepted opens or bars nothing. Only the server's word bars or opens, never the phone's clock. No answer, or a
   * server without this route, changes nothing about that.
   */
  async checkAccount(): Promise<void> {
    await this.askAccount();
  }

  private async askAccount(fromDoubt = false): Promise<boolean> {
    const token = this.token();
    const read = this.sessionApi?.accountStatus?.bind(this.sessionApi);
    if (token === null || read === undefined) return false;
    const asked = (this.asked += 1);
    this.lastAsked = { elapsedMs: this.monotonicNow(), dateMs: this.now().getTime() };
    const era = this.eraOfLife();
    let answer: AccountStatusView | typeof TIMEOUT;
    this.questionsOut += 1;
    try {
      answer = await withDeadline(this.schedule, RENEW_TIMEOUT_MS, (signal) => read(token, signal));
    } catch (failure) {
      if (isServerUnauthorized(failure)) {
        await this.sessionRejected(token);
        return false;
      }
      answer = TIMEOUT; // no answer, whatever the reason
    } finally {
      this.questionsOut -= 1;
    }
    // Only an answer outdates an older question; a failure speaks for the newest one alone (F-T-053-137).
    const clearsDoubt = this.doubtSince !== null && asked > this.doubtSince;
    if (this.token() !== token || (answer === TIMEOUT ? asked !== this.asked : asked < this.countsFrom)) {
      // If a different sign-in's question ended while the current sign-in has a doubt, re-ask with the current key (F-T-048-692).
      if (this.doubtSince !== null && this.questionsOut === 0 && this.token() !== null && this.view.barred === null && !this.keyDead()) {
        void this.askAccount(true);
      }
      return answer !== TIMEOUT;
    }
    if (answer !== TIMEOUT) {
      this.countsFrom = asked;
      if (clearsDoubt) this.endDoubt();
    }
    if (answer !== TIMEOUT && answer.status === "active") {
      this.liftMark += 1;
      this.accountAlive(era);
    }
    const { barred } = this.view;
    if (answer === TIMEOUT) {
      if (barred !== null) this.update({ barred: { ...barred, unanswered: true } });
      else if ((fromDoubt || clearsDoubt) && !this.keyDead()) {
        const delay = AuthController.DOUBT_RETRY_MS[this.doubtAttempt];
        if (delay !== undefined) {
          this.doubtAttempt += 1;
          this.doubtTimer?.();
          this.doubtTimer = this.schedule(() => {
            this.doubtTimer = null;
            if (this.view.barred === null && !this.keyDead()) this.requestDoubtCheck();
          }, delay);
        } else {
          this.endDoubt();
        }
      }
    } else if (answer.status !== "active") {
      this.bar(answer);
    } else if (barred !== null) {
      this.hooks.suspend?.(false);
      this.update({ barred: null });
    }
    if (this.doubtSince !== null && this.doubtTimer === null && this.questionsOut === 0 && this.token() === token && this.view.barred === null && !this.keyDead()) {
      void this.askAccount(true);
    }
    return answer !== TIMEOUT;
  }

  private bar(status: BarredStatus | null): void {
    if (this.view.barred === null) this.hooks.suspend?.(true);
    this.update({ barred: { status, unanswered: false } });
  }

  /**
   * A 401 that was not our server's answered a request carrying `token` (F-T-033-384). The renewal asks our server
   * itself whether the sign-in still holds, due or not, under its usual limits: one at a time, 15 seconds after no
   * answer, an hour after a success. An earlier account's token asks nothing.
   */
  checkSignIn(token: string): void {
    if (this.token() === token) void this.maybeRenew(true);
  }

  private needsRenewal(expiresAt: string, nowMs: number): boolean {
    const remaining = Date.parse(expiresAt) - nowMs;
    return !(remaining >= RENEW_BELOW_MS && remaining <= RENEW_ABOVE_MS);
  }

  /**
   * The wait after the last attempt is over when EITHER clock says so (F-T-033-302, D-330). The elapsed clock can
   * stand still while the phone sleeps, so the date counts too: without it a mostly sleeping phone can miss its last
   * renewal. A date set back cannot block for good: the elapsed clock still counts (F-T-033-245), and the date clock
   * loses a day at the most, because a last attempt dated further ahead than that is moved to now (F-T-033-361).
   * A date set forward allows one attempt more.
   */
  private isHeldBack(nowMs: number, elapsedMs: number): boolean {
    const last = this.lastRenewAttempt;
    if (last === null) return false;
    const dateMs = last.dateMs - nowMs > DAY_MS ? nowMs : last.dateMs;
    this.lastRenewAttempt = { ...last, dateMs };
    return elapsedMs - last.elapsedMs < last.waitMs && nowMs - dateMs < last.waitMs;
  }

  /** A new session starts with no attempt made, none running, and no status-question timestamp. */
  private resetRenewal(): void {
    this.renewAttempt = null;
    this.lastRenewAttempt = null;
    this.lastAsked = null;
    this.liftMark = 0;
    this.endDoubt();
  }

  /**
   * After an attempt without a success the controller looks again by itself (D-335, D-339): a phone that comes online
   * within the wait, with the app open, may give no other trigger. One check at a time, only while the sign-in needs
   * renewing; `maybeRenew` checks every condition when it fires, so a timer that is late does no harm.
   */
  private checkAgainLater(): void {
    if (this.lastRenewAttempt?.waitMs !== RENEW_RETRY_MS || this.view.state.kind !== "signedIn") return;
    if (!this.needsRenewal(this.view.state.session.expiresAt, this.now().getTime())) return;
    this.cancelCheck = this.schedule(() => void this.maybeRenew(false), RENEW_CHECK_MS + Math.floor(this.chance() * RENEW_SPREAD_MS));
  }

  /** This attempt succeeded: it blocks for the hour, unless a newer session has replaced it. */
  private holdForTheHour(attempt: object): void {
    if (this.renewAttempt !== attempt || this.lastRenewAttempt === null) return;
    this.lastRenewAttempt = { ...this.lastRenewAttempt, waitMs: RENEW_COOLDOWN_MS };
  }

  private async maybeRenew(force: boolean): Promise<void> {
    if (this.sessionApi === undefined || this.view.state.kind !== "signedIn" || this.keyDead()) return;
    if (this.renewAttempt !== null) {
      this.returnedDuringAttempt = true;
      return;
    }
    const nowMs = this.now().getTime();
    const elapsedMs = this.monotonicNow();
    if (this.isHeldBack(nowMs, elapsedMs)) return;
    const { session } = this.view.state;
    if (!force && !this.needsRenewal(session.expiresAt, nowMs)) return;

    const attempt = {};
    this.renewAttempt = attempt;
    this.returnedDuringAttempt = false;
    this.cancelCheck(); // this attempt takes the place of the pending check
    this.lastRenewAttempt = { elapsedMs, dateMs: nowMs, waitMs: RENEW_RETRY_MS };
    const generation = this.saveGeneration;
    const token = session.sessionToken;
    const era = this.eraOfLife();
    try {
      const result = await withDeadline(this.schedule, RENEW_TIMEOUT_MS, (signal) => this.sessionApi!.renewSession(token, signal));
      if (result === TIMEOUT) return;
      this.holdForTheHour(attempt);
      if (this.saveGeneration !== generation || this.view.state.kind !== "signedIn" || this.view.state.session.sessionToken !== token) {
        return;
      }
      const { expiresAt } = result;
      this.accountAlive(era);
      this.update({ state: { kind: "signedIn", session: { ...this.view.state.session, expiresAt } } });
      if (this.view.barred !== null) void this.checkAccount();
      this.track(
        this.store
          .updateExpiry(token, expiresAt)
          .then((wrote) => {
            if (!wrote) return;
            if (this.saveGeneration !== generation || this.view.state.kind !== "signedIn" || this.view.state.session.sessionToken !== token) {
              return;
            }
            if (this.view.saveStatus === "failed") {
              this.update({ saveStatus: "saved", notice: null });
            }
          })
          .catch(() => undefined),
      );
    } catch (failure) {
      // Only our own server's word ends the session, here as for every request (D-339, D-348): a 401 from a proxy or a
      // captive portal, or one whose body never ends, is no useful answer. A dead session that lives on a little does
      // no harm; a live one that is erased is lost.
      if (isServerUnauthorized(failure)) await this.sessionRejected(token);
    } finally {
      if (this.renewAttempt === attempt) {
        this.renewAttempt = null;
        this.checkAgainLater();
        // Not made superfluous by the check above: a return during an attempt is used at once, not after the wait.
        if (this.returnedDuringAttempt) void this.maybeRenew(false);
      }
    }
  }

  /** Ends the sign-in of a registration that answered after it was given up. Best effort: nothing waits for it. */
  private endUnwanted(sent: Promise<RegisterResponse>): void {
    const api = this.sessionApi;
    if (api === undefined) return;
    void sent
      .then((late) => withDeadline(this.schedule, SIGN_OUT_DELETE_TIMEOUT_MS, (signal) => api.deleteSession(late.sessionToken, signal)))
      .catch(() => undefined); // no late answer, or no server: the next registration replaces the account
  }

  /**
   * One registration at a time, and only when signed out: never over a session, a read or an erase (481).
   * Resolves to the value of `Existing-Account` when the server asks about the phone's account, else null. The
   * value is the caller's to keep, and `closeAccount` sends it back after the person's yes.
   */
  async register(form: RegisterForm, closeAccount?: string, invitation?: string): Promise<string | null> {
    if (this.view.state.kind !== "signedOut" || this.view.busy) return null;
    try {
      this.update({ busy: true, error: null, goodNews: false });
      const request = buildRegisterRequest(form, await this.store.getOrCreateInstallId());
      if (request === null) return null;
      let sent: Promise<RegisterResponse> | undefined;
      const answer = await withDeadline(this.schedule, REGISTER_TIMEOUT_MS, (signal) => {
        sent = this.registerApi(request, closeAccount, invitation, signal);
        return sent;
      });
      // Given up, and broken off (F-T-048-477): a 201 that comes all the same is not taken, and its sign-in is ended.
      // The next try replaces that unused account by itself (F-T-048-448).
      if (answer === TIMEOUT) {
        if (sent !== undefined) this.endUnwanted(sent);
        throw new ApiError("network", 0);
      }
      const { accountId, handle, sessionToken, expiresAt } = answer;
      const session = { accountId, handle, sessionToken, expiresAt };
      // Signed in at once (the scope first, so the first signed-in render has it). Saving is queued behind any
      // cleanup of an earlier session, so it must not hold the UI; the user is told it is pending, and if it fails.
      this.hooks.opened(session);
      const generation = (this.saveGeneration += 1);
      this.resetRenewal();
      this.signOutUnconfirmed = false;
      // The save is queued BEFORE anybody is told (483): a sign-out from inside that notification erases behind it.
      this.track(
        this.store.save(session).then(
          () => this.saveSettled(generation, sessionToken, "saved"),
          () => this.saveSettled(generation, sessionToken, "failed"),
        ),
      );
      this.update({ state: { kind: "signedIn", session }, invited: false, notice: STORAGE_SAVING_TEXT, saveStatus: "pending" });
    } catch (failure) {
      if (failure instanceof ExistingAccountError) return failure.existingAccount;
      if (wordOf(failure) === "invitation_required") {
        // Without a code: the first time the field appears; after that the empty field is the reason (F-T-051-101).
        const without = this.view.invited ? CODE_MISSING_TEXT : null;
        this.update({ invited: true, error: invitation === undefined ? without : CODE_REFUSED_TEXT });
        return null;
      }
      const word = wordOf(failure);
      const general = failure instanceof ApiError ? new ApiError(word, failure.status) : failure;
      this.update({ error: failure instanceof InstallIdUnavailableError ? INSTALL_ID_TEXT : (registerErrorText(word) ?? messageFor(general)) });
    } finally {
      this.update({ busy: false });
    }
    return null;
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
    const { kind } = this.view.state;
    if (kind === "signedOut" || kind === "signingOut") return;
    if (this.view.deletion === "sending") return; // the deletion's answer decides what becomes of this sign-in
    this.cancelCheck();
    this.endDoubt();
    this.sessionEpoch += 1;
    this.ending = this.currentSession();
    await this.eraseStoredSession(this.ending);
  }

  /**
   * Deletes the account (T-052). The phone keeps everything until the server's 200; then it clears as at a sign-out, but
   * sends nothing: the sign-in is gone already. Our 401 to this request ends the sign-in without claiming a deletion. After
   * anything else the sign-in stays and the person is told that nobody knows. Asks also for a suspended account.
   */
  async deleteAccount(): Promise<void> {
    const session = this.currentSession();
    if (session === null || this.view.deletion === "sending") return;
    await this.askDeletion(session, true);
  }

  /** One request. Without an answer that says anything the sign-in stays, and nobody knows. */
  private async askDeletion(session: StoredSession, mayAskAgain: boolean): Promise<void> {
    const remove = this.sessionApi?.deleteAccount?.bind(this.sessionApi);
    if (remove === undefined) return;
    const { sessionToken } = session;
    this.rejectionHeld = false;
    this.deletionEra += 1;
    this.update({ deletion: "sending" });
    let answer: AccountDeleted | typeof TIMEOUT;
    try {
      answer = await withDeadline(this.schedule, DELETE_ACCOUNT_TIMEOUT_MS, (signal) => remove(sessionToken, signal));
    } catch (failure) {
      if (isServerUnauthorized(failure)) {
        this.update({ deletion: null });
        return await this.sessionRejected(sessionToken);
      }
      answer = TIMEOUT; // no answer, whatever the reason
    }
    if (answer === TIMEOUT) {
      // A 401 that came meanwhile may be the request's own effect: one more question, with the same key (F-T-052-111),
      // and nothing says in between that nobody knows (F-T-052-142).
      if (mayAskAgain && this.rejectionHeld) return await this.askDeletion(session, false);
      this.givenUpAt = this.monotonicNow();
      this.deletionEra += 1;
      return this.update({ deletion: "unknown" });
    }
    this.cancelCheck();
    this.endDoubt();
    this.sessionEpoch += 1;
    this.farewell = answer.eraseBy;
    this.ending = session;
    void this.hooks.ending(session, "rejected").catch(() => undefined); // closes the scope at once: nothing is sent
    await this.eraseStoredSession(null);
  }

  /** Read at the asking: which doubt a sign of life may end; none, this soon after a request was given up. */
  private eraOfLife(): number | null {
    return this.view.deletion === "unknown" && this.monotonicNow() - this.givenUpAt >= DELETION_DOUBT_MS ? this.deletionEra : null;
  }

  /** The server has spoken of a living account since the deletion went unanswered (F-T-052-133). */
  private accountAlive(era: number | null): void {
    if (era !== this.deletionEra || this.view.deletion !== "unknown") return;
    this.refused = null;
    this.update({ deletion: null });
  }

  /** "Keep my account" after no answer: the sentence that nobody knows is done with. */
  forgetDeletion(): void {
    if (this.view.deletion !== "unknown") return;
    this.forgettings += 1;
    this.update({ deletion: null });
    // Our 401 was heard: the key is dead, and no app is shown with it (F-T-052-144).
    if (this.refused !== null) void this.sessionRejected(this.refused);
  }

  /**
   * "Sign in again", only where the saved sign-in cannot be read. It does nothing while a read is under way (501): that
   * read may give the sign-in back, and a sign-in given up is an account lost for good (D-341).
   */
  async startOver(): Promise<void> {
    if (this.view.state.kind === "storageError") await this.signOut();
  }

  /** Re-runs only the erase: the drain already ran once. */
  async retrySignOut(): Promise<void> {
    const { state } = this.view;
    if (state.kind === "signingOut" && state.failed) await this.eraseStoredSession(null);
  }

  /** `draining`: the session whose scope drains now (null: none, or already drained). Not ordered against the erase. */
  private async eraseStoredSession(draining: StoredSession | null): Promise<void> {
    this.update({ state: { kind: "signingOut", failed: false }, barred: null, error: null, notice: null, saveStatus: "none", deletion: null });
    this.refused = null; // nothing of the ending sign-in stays (F-T-052-281)
    const serverSignOut = draining === null ? Promise.resolve(false) : this.drainAndDeleteOnServer(draining);
    const { farewell } = this;
    const stopWaiting = farewell === null ? undefined : this.schedule(() => this.update({ error: deletedText(farewell), goodNews: true }), ERASE_WAIT_MS);
    const [erased, unconfirmed] = await Promise.allSettled([this.track(this.store.clear(this.ending)), serverSignOut]);
    stopWaiting?.();
    if (draining !== null && unconfirmed.status === "fulfilled" && unconfirmed.value) {
      this.signOutUnconfirmed = true;
    }
    if (erased.status === "fulfilled") {
      this.ending = null; // nothing left to retry
      const showUnconfirmed = this.signOutUnconfirmed;
      this.signOutUnconfirmed = false;
      const goodNews = this.farewell !== null;
      // The sentence is made only now, with the phone clear (F-T-052-113).
      const said = this.farewell === null ? (showUnconfirmed ? SIGN_OUT_UNCONFIRMED_TEXT : null) : deletedText(this.farewell);
      this.farewell = null;
      this.update({ state: { kind: "signedOut" }, goodNews, ...(said === null ? {} : { error: said }) });
    } else {
      this.update({ state: { kind: "signingOut", failed: true }, goodNews: false, error: this.farewell === null ? STORAGE_CLEAR_TEXT : DELETED_UNERASED_TEXT });
    }
  }

  /**
   * Drains the scope first (so any call hang-up settles before the token is revoked), then sends
   * `DELETE /v1/session` with a 5-second timeout. Returns true for every outcome except 204 or our server's 401
   * (and false when no session API is configured).
   */
  private async drainAndDeleteOnServer(session: StoredSession): Promise<boolean> {
    await this.hooks.ending(session, "signOut").catch(() => undefined);
    if (this.sessionApi === undefined) return false;
    try {
      const result = await withDeadline(this.schedule, SIGN_OUT_DELETE_TIMEOUT_MS, (signal) =>
        this.sessionApi!.deleteSession(session.sessionToken, signal),
      );
      return result === TIMEOUT;
    } catch (failure) {
      if (isServerUnauthorized(failure)) return false;
      return true;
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
   * after the session already ended, is a no-op and never clears a newer session. While a deletion is out it is held:
   * the deletion itself ends every sign-in, and its 200 can arrive after such a 401.
   */
  async sessionRejected(rejectedToken: string): Promise<void> {
    if (this.view.state.kind !== "signedIn" || this.view.state.session.sessionToken !== rejectedToken) return;
    if (this.keyDead()) return; // already heard: a late 401 sends nothing again
    this.endDoubt();
    if (this.view.deletion !== null) this.refused = rejectedToken;
    // Close the live part of the session synchronously on the FIRST 401, whoever heard it (F-T-052-591, 606).
    const ending = this.view.state.session;
    void this.hooks.ending(ending, "rejected").catch(() => undefined);
    if (this.view.deletion === "sending") {
      this.rejectionHeld = true;
      this.update({}); // its scope is closed by now: the app is drawn without it at once (F-T-048-487)
      return;
    }
    // Only while the person has a wish to delete that had no answer: the deletion is asked before the key is given up.
    if (this.view.deletion === "unknown") return this.deleteAccount();
    this.cancelCheck();
    this.endDoubt();
    this.sessionEpoch += 1;
    this.refused = null;
    this.update({ state: { kind: "signedOut" }, barred: null, error: SESSION_ENDED_TEXT, notice: null, saveStatus: "none", deletion: null });
    try {
      await this.track(this.store.clear(ending));
    } catch {
      this.update({ error: `${SESSION_ENDED_TEXT} ${STORAGE_CLEAR_TEXT}` });
    }
  }
}
