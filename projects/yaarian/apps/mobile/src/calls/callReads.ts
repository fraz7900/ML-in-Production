import type { CallView } from "./callApi";

/** First poll after state entry, then after each settled read (including a failed one). */
export const POLL_INTERVAL_MS = 2_000;
/** A read that has not settled by now is aborted, its slot freed and its late answer dropped. */
export const READ_TIMEOUT_MS = 5_000;

type Schedule = (run: () => void, delayMs: number) => () => void;

/** `View` is the call's kind of view, known when the reads are made: `CallView` or `PracticeCallView`. */
export interface CallReadsDeps<View = CallView> {
  /** One GET for the bound call id; must carry the signal to `fetch`. */
  fetch: (signal: AbortSignal) => Promise<View>;
  /** Called only for a current, non-overtaken answer. May retire the slot (which closes these reads). */
  apply: (view: View) => void;
  setTimer: Schedule;
}

const noop = (): void => undefined;

interface InFlight {
  seq: number;
  abort: AbortController;
  cancelTimeout: () => void;
}

/**
 * The logical read of one call slot: at most one GET in flight, an evidence sequence that drops overtaken answers, a
 * bounded timeout that aborts and frees the slot even when the transport ignores the abort, an optional 2 s poll
 * cadence, and an "owed fresh read" that is dispatched exactly once after any older in-flight read settles.
 */
export class CallReads<View = CallView> {
  private seq = 0;
  private inFlight: InFlight | null = null;
  private owed = false;
  private polling = false;
  private cancelPoll: () => void = noop;
  private closed = false;

  constructor(private readonly deps: CallReadsDeps<View>) {}

  /** Socket-open, foreground and hint triggers: coalesced into the read already in flight. */
  trigger(): void {
    if (!this.closed && this.inFlight === null) this.launch();
  }

  /**
   * After an ambiguous accept failure: a read that started earlier can no longer settle the outcome, and exactly one
   * fresh read follows it (at once when none is in flight).
   */
  oweFresh(): void {
    if (this.closed) return;
    this.seq += 1;
    if (this.inFlight === null) this.launch();
    else this.owed = true;
  }

  startPolling(): void {
    if (this.closed || this.polling) return;
    this.polling = true;
    this.schedulePoll();
  }

  stopPolling(): void {
    this.polling = false;
    this.cancelPoll();
    this.cancelPoll = noop;
  }

  close(): void {
    this.closed = true;
    this.stopPolling();
    this.inFlight?.cancelTimeout();
    this.inFlight?.abort.abort();
    this.inFlight = null;
  }

  private launch(): void {
    const read: InFlight = { seq: this.seq, abort: new AbortController(), cancelTimeout: noop };
    this.inFlight = read;
    read.cancelTimeout = this.deps.setTimer(() => this.timeOut(read), READ_TIMEOUT_MS);
    this.deps.fetch(read.abort.signal).then(
      (view) => this.settle(read, view),
      () => this.settle(read, null),
    );
  }

  private timeOut(read: InFlight): void {
    if (this.inFlight !== read) return;
    read.abort.abort();
    this.inFlight = null; // frees the logical slot even if the transport ignores the abort; a late answer then fails the identity check
    this.afterSettle();
  }

  private settle(read: InFlight, view: View | null): void {
    if (this.inFlight !== read) return;
    read.cancelTimeout();
    this.inFlight = null;
    if (view !== null && read.seq === this.seq) this.deps.apply(view);
    this.afterSettle();
  }

  private afterSettle(): void {
    if (this.closed) return;
    if (this.owed) {
      this.owed = false;
      this.launch();
    } else if (this.polling) {
      this.schedulePoll();
    }
  }

  private schedulePoll(): void {
    this.cancelPoll();
    this.cancelPoll = this.deps.setTimer(() => {
      this.cancelPoll = noop;
      this.trigger();
    }, POLL_INTERVAL_MS);
  }
}
