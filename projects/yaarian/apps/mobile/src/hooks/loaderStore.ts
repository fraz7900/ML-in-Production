import { ApiError, type ApiErrorCode } from "../api/errors";
import { errorText } from "../viewmodel/errorText";

export function messageFor(error: unknown): string {
  return error instanceof ApiError ? errorText(error.code) : errorText("internal");
}

export interface LoaderSnapshot<T> {
  data: T | null;
  error: string | null;
  /** The API error code behind `error` (e.g. `not_found`), or null. */
  errorCode: ApiErrorCode | null;
  loading: boolean;
}

export type Merge<T> = (loaded: T, current: T | null) => T;

/**
 * Framework-free loading state (the `useLoader` hook is a thin wrapper). Only the newest request counts (a
 * superseded response is ignored), a snapshot is merged with data a live event already put there, errors
 * become friendly text, and `set` (a live event or a saved edit) clears any earlier load error.
 */
export class LoaderStore<T> {
  private snapshot: LoaderSnapshot<T> = { data: null, error: null, errorCode: null, loading: true };
  private latest = 0;
  /** Number of the newest request that succeeded in the current epoch (F-T-052-455). */
  private answered = 0;
  private epoch = 0;
  private readonly inFlight = new Set<number>();
  private readonly listeners = new Set<() => void>();
  /** Non-silent failure while another read is still out: a later silent failure must not hide it (F-T-052-519). */
  private pendingError: { error: string; errorCode: ApiErrorCode } | null = null;

  /** The newest error that was shown was `client_too_old`. `set` takes the error from the screen but not this. */
  private refusedAsOld = false;

  constructor(
    private load: () => Promise<T>,
    private merge?: Merge<T>,
  ) {}

  /** The latest `load`/`merge` closures (a component passes new ones on every render). */
  configure(load: () => Promise<T>, merge?: Merge<T>): void {
    this.load = load;
    this.merge = merge;
  }

  getSnapshot = (): LoaderSnapshot<T> => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(patch: Partial<LoaderSnapshot<T>>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  /** Starts a request. A newer failing read never discards an older good answer (F-T-052-455). */
  reload = (options?: { silent?: boolean }): void => {
    const request = ++this.latest;
    const myEpoch = this.epoch;
    this.inFlight.add(request);
    this.update({ loading: true });
    this.load().then(
      (value) => {
        if (myEpoch !== this.epoch) return;
        this.inFlight.delete(request);
        if (request <= this.answered) {
          // Keep `loading` true iff a read is still out, even after an overtaken answer (F-T-052-498).
          const stillLoading = this.inFlight.size > 0;
          if (this.snapshot.loading !== stillLoading) this.update({ loading: stillLoading });
          return;
        }
        this.answered = request;
        this.pendingError = null;
        this.refusedAsOld = false;
        this.update({
          data: this.merge === undefined ? value : this.merge(value, this.snapshot.data),
          error: null,
          errorCode: null,
          loading: this.inFlight.size > 0,
        });
      },
      (failure: unknown) => {
        if (myEpoch !== this.epoch) return;
        this.inFlight.delete(request);
        const code: ApiErrorCode = failure instanceof ApiError ? failure.code : "internal";
        if (request > this.answered && options?.silent !== true) {
          this.pendingError = { error: messageFor(failure), errorCode: code };
        }
        if (request <= this.answered || this.inFlight.size > 0) {
          const stillLoading = this.inFlight.size > 0;
          if (this.snapshot.loading !== stillLoading) this.update({ loading: stillLoading });
          return;
        }
        if (options?.silent === true && this.snapshot.data !== null && this.pendingError === null) {
          // A gone chat must still learn `not_found` on a silent refresh (F-T-052-456).
          if (code === "not_found") {
            this.refusedAsOld = false;
            this.update({ errorCode: "not_found", loading: false });
          } else this.update({ loading: false });
          return;
        }
        const shown = code === "not_found" ? { error: messageFor(failure), errorCode: code } : (this.pendingError ?? { error: messageFor(failure), errorCode: code });
        this.pendingError = null;
        this.refusedAsOld = shown.errorCode === "client_too_old";
        this.update({ ...shown, loading: false });
      },
    );
  };

  /** Asks again for what the server refused because the app was too old (F-T-051-41). */
  reloadRefused = (): void => {
    if (this.refusedAsOld) this.reload();
  };

  set = (next: T | ((current: T | null) => T)): void => {
    const value = typeof next === "function" ? (next as (current: T | null) => T)(this.snapshot.data) : next;
    this.update({ data: value, error: null, errorCode: null });
  };

  /** Ignores anything still in flight (unmount). */
  dispose = (): void => {
    this.epoch += 1;
    this.latest += 1;
    this.inFlight.clear();
    this.pendingError = null;
    this.refusedAsOld = false;
  };
}
