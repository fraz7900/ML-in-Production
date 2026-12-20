/**
 * One server-owned object kept in step with the server (design: docs/client-sync.md sections 2 and 4).
 *
 * - One mutation is in flight at a time. Intents are kept PER FIELD, each with a generation; a settle retires only
 *   the entries it sent, and a newer entry (even with the same value) is sent next.
 * - Every read and write takes a sequence number when it is SENT. A reply is applied only if it is newer than the
 *   last applied one, and a read never crosses a write.
 * - Live events are hints, never confirmations: they are held until a reply or an accepted read settles them.
 *   Several hints that disagree (or a hint the reply does not match) always end in a read of the server.
 * - After a lost or ambiguous write reply the state is `uncertain` until a read that started afterwards is accepted.
 * Detaching (a screen unmounting) only stops notifications: pending intents and reads still complete.
 */

export interface ResourceSpec<S, F extends object> {
  /** `verifying`: the read answers a doubt (`RevisionResource`); an explicit refresh passes false. */
  read(verifying?: boolean): Promise<S>;
  /**
   * Sends every pending field in one request; `confirmed` is what the client last knew. A revision-ordered resource
   * (`RevisionResource`) may answer `null`: the write succeeded and its confirmation arrives later through `offer`.
   */
  write(values: Partial<F>, confirmed: S | null): Promise<S | null>;
  /** How each field is read back out of a server state (compared with `===`). */
  fields: { [K in keyof F]-?: (state: S) => F[K] };
  same(a: S, b: S): boolean;
  /** True when the server may or may not have applied a failed write (network, 5xx, malformed reply). */
  isAmbiguous(failure: unknown): boolean;
  /** The user-facing text for a failure; null is silent (a conflict that one recovery read settles). */
  describe(failure: unknown): string | null;
  /** Runs `run` after `delayMs`; returns a canceller. Defaults to `setTimeout`. */
  schedule?(run: () => void, delayMs: number): () => void;
}

export interface ResourceSnapshot<S, F extends object> {
  /** The last value the server stated in a reply or an accepted read; null before the first read. */
  confirmed: S | null;
  /** Pending intents by field (a key that is present holds its value even when it is null). */
  desired: Readonly<Partial<F>>;
  /** The server state is unverified: a write reply was ambiguous or an event has not been checked by a read. */
  checking: boolean;
  notice: string | null;
  loadError: string | null;
}

interface Entry {
  value: unknown;
  gen: number;
}

interface Ticket {
  seq: number;
  epoch: number;
  /** A write was in flight when the read started. */
  busy: boolean;
}

const RETRY_FIRST_MS = 1_000;
const RETRY_MAX_MS = 30_000;
/** How long a pending write waits for a read the resource owes (as SIGN_OUT_DRAIN_MS); the API has no request timeout. */
export const VERIFY_WAIT_MS = 5_000;

export const defaultSchedule = (run: () => void, delayMs: number): (() => void) => {
  const timer = setTimeout(run, delayMs);
  (timer as { unref?: () => void }).unref?.();
  return () => clearTimeout(timer);
};

export class Resource<S, F extends object> {
  protected confirmed: S | null = null;
  protected desired = new Map<keyof F, Entry>();
  protected inFlight: ReadonlyMap<keyof F, number> | null = null; // field -> generation sent
  private gen = 0;
  protected epoch = 0;
  protected seq = 0;
  private appliedSeq = 0;
  private hints: readonly S[] = [];
  private hintCut = 0; // reads with a seq up to this one started before the newest hint
  private uncertain = false;
  private readOwed = false;
  protected reading = 0; // reads of any kind that have not answered
  private verifies = new Map<number, { epoch: number; cancel: () => void }>(); // owed reads that have not answered
  private releasedSeq = 0; // owed reads up to this seq no longer hold back writes (VERIFY_WAIT_MS passed)
  protected retryDelay = 0;
  protected cancelRetry: (() => void) | null = null;
  protected notice: string | null = null;
  protected loadError: string | null = null;
  protected detached = false;
  protected closed = false; // terminal (`close`): every later completion is ignored and starts nothing
  protected finishing: { sent: boolean; done: () => void; promise: Promise<void> } | null = null; // `finish`: the sign-out drain
  protected snapshot: ResourceSnapshot<S, F>;
  private readonly listeners = new Set<() => void>();

  constructor(protected readonly spec: ResourceSpec<S, F>) {
    this.snapshot = this.build();
  }

  getSnapshot = (): ResourceSnapshot<S, F> => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Republishes the current state (changes while detached were not announced) and resumes any waiting work. */
  attach(): void {
    if (this.closed) return;
    this.detached = false;
    this.emit();
    this.drain();
  }

  /**
   * Stops notifications (a screen unmounting). Pending entries, requests in flight, owed reads and the backoff go on;
   * with no pending entry and nothing in flight a detached resource starts no new request until it is attached again.
   */
  detach(): void {
    this.detached = true;
  }

  /** An explicit read (first load, refresh). Resolves when that read has answered. */
  refresh(): Promise<void> {
    return this.closed || this.finishing !== null ? Promise.resolve() : this.read(false);
  }

  /**
   * The scope is ending (sign-out drain): no reads, no hints, no intents. Waits for the write in flight without
   * resending it, sends every pending field once, and resolves whatever the outcome (or when the resource closes).
   */
  finish(): Promise<void> {
    if (this.finishing === null) {
      let done!: () => void;
      const promise = new Promise<void>((resolve) => (done = resolve));
      this.finishing = { sent: false, done, promise };
      this.stopTimers();
      this.drain();
    }
    return this.finishing.promise;
  }

  /** Terminal: cancels the timers and drops the pending intents; later completions are ignored and start nothing. */
  close(): void {
    this.closed = true;
    this.stopTimers();
    this.desired = new Map();
    this.finishing?.done();
  }

  protected stopTimers(): void {
    this.cancelRetry?.();
    this.cancelRetry = null;
    for (const verify of this.verifies.values()) verify.cancel();
    this.verifies.clear();
  }

  /** The user's newest intent for one field. Ignored until the first read has produced a state. */
  intend<K extends keyof F>(field: K, value: F[K]): void {
    if (this.detached || this.closed || this.finishing !== null || this.confirmed === null) return;
    this.gen += 1;
    this.desired = new Map(this.desired).set(field, { value, gen: this.gen });
    this.notice = null;
    this.emit();
    this.drain();
  }

  /** A live event: a hint, never written into `confirmed`. */
  receive(event: S): void {
    if (this.closed || this.finishing !== null) return;
    if (this.detached && this.inFlight === null) return; // a write in flight still needs every hint (F-T-018-303)
    const known = this.confirmed !== null && this.spec.same(event, this.confirmed);
    const idle = this.inFlight === null && this.reading === 0 && !this.uncertain && this.hints.length === 0;
    if (idle && known) return; // nothing is in flight that this event could contradict
    if (!this.hints.some((hint) => this.spec.same(hint, event))) this.hints = [...this.hints, event];
    this.hintCut = this.seq;
    this.emit();
    this.drain();
  }

  protected build(): ResourceSnapshot<S, F> {
    const desired = Object.fromEntries([...this.desired].map(([field, entry]) => [field, entry.value])) as Partial<F>;
    return {
      confirmed: this.confirmed,
      desired,
      checking: this.uncertain || this.hints.length > 0,
      notice: this.notice,
      loadError: this.loadError,
    };
  }

  protected emit(): void {
    this.snapshot = this.build();
    if (this.detached || this.finishing !== null) return; // nothing is published to views once the sign-out drain starts
    for (const listener of [...this.listeners]) listener();
  }

  private readIsOwed(): boolean {
    return this.readOwed || this.uncertain || this.hints.length > 0;
  }

  /** An owed read that started after the latest write: it is still the one in flight (at most one at a time). */
  private currentVerify(): boolean {
    return [...this.verifies].some(([seq, read]) => seq > this.appliedSeq && read.epoch === this.epoch);
  }

  /** An owed read still holds back writes until it answers, is superseded by a newer accepted read, or times out. */
  private holdsWrites(): boolean {
    return [...this.verifies.keys()].some((seq) => seq > this.appliedSeq && seq > this.releasedSeq);
  }

  /** Decides the next request. A read the resource owes goes before any write, for at most VERIFY_WAIT_MS. */
  protected drain(): void {
    if (this.closed) return;
    if (this.finishing !== null) {
      this.drainFinish(this.finishing);
      return;
    }
    if (this.inFlight !== null) return;
    if (this.detached && this.desired.size === 0) return;
    if (this.readIsOwed() && this.cancelRetry === null && !this.currentVerify()) {
      void this.read(true);
      return;
    }
    if (this.holdsWrites()) return;
    this.dispatchWrite();
  }

  /** The drain: wait for the write in flight, send what is pending once, then report done. */
  protected drainFinish(finishing: { sent: boolean; done: () => void }): void {
    if (this.inFlight !== null) return;
    if (!finishing.sent) {
      finishing.sent = true;
      this.dispatchWrite();
    }
    if (this.inFlight === null) finishing.done();
  }

  protected dispatchWrite(): void {
    if (this.inFlight !== null) return; // the guard comes before any comparison (F-T-018-306)
    const retired = this.retireSatisfied();
    if (this.desired.size === 0) {
      if (retired) this.emit();
      return;
    }
    const values: Partial<F> = {};
    const sent = new Map<keyof F, number>();
    for (const [field, entry] of this.desired) {
      values[field] = entry.value as F[keyof F];
      sent.set(field, entry.gen);
    }
    this.inFlight = sent;
    this.epoch += 1;
    this.seq += 1;
    this.emit();
    void this.write(values, sent, this.seq);
  }

  /** Rule 5: an entry equal to `confirmed` is dropped only here, with nothing in flight and no doubt about `confirmed`. */
  protected retireSatisfied(): boolean {
    if (this.uncertain || this.hints.length > 0 || this.confirmed === null) return false; // unverified: send the intent
    const confirmed = this.confirmed;
    const kept = [...this.desired].filter(([field, entry]) => entry.value !== this.spec.fields[field](confirmed));
    const changed = kept.length !== this.desired.size;
    if (changed) this.desired = new Map(kept);
    return changed;
  }

  protected retire(sent: ReadonlyMap<keyof F, number>): void {
    const kept = [...this.desired].filter(([field, entry]) => sent.get(field) !== entry.gen);
    this.desired = new Map(kept);
  }

  protected async write(values: Partial<F>, sent: ReadonlyMap<keyof F, number>, seq: number): Promise<void> {
    let reply: S | null = null;
    let failure: unknown = null;
    let failed = false;
    try {
      reply = await this.spec.write(values, this.confirmed);
    } catch (error) {
      failed = true;
      failure = error;
    }
    if (this.closed) return; // the scope ended while this was in flight (A6a)
    this.epoch += 1;
    this.inFlight = null;
    this.retire(sent);
    this.cancelRetry?.(); // a write just settled: verify now instead of waiting for the retry timer
    this.cancelRetry = null;
    if (!failed) this.applyReply(reply, seq);
    else this.settleFailure(failure);
    this.emit();
    this.drain();
  }

  protected applyReply(reply: S | null, seq: number): void {
    if (reply === null) return;
    if (seq > this.appliedSeq) {
      this.confirmed = reply;
      this.appliedSeq = seq;
    }
    if (this.hints.length === 0) return;
    // The reply stands in for the events only when every one of them agrees with it (F-T-018-303).
    if (this.hints.every((hint) => this.spec.same(hint, reply))) this.hints = [];
    else this.hintCut = this.seq;
  }

  protected settleFailure(failure: unknown): void {
    this.notice = this.spec.describe(failure);
    if (this.spec.isAmbiguous(failure)) this.uncertain = true; // only a read can say what the server holds
  }

  protected async read(verifying: boolean): Promise<void> {
    this.seq += 1;
    const ticket: Ticket = { seq: this.seq, epoch: this.epoch, busy: this.inFlight !== null };
    this.reading += 1;
    if (verifying) this.startVerify(ticket);
    let fresh: S | null = null;
    let failure: unknown = null;
    let failed = false;
    try {
      fresh = await this.spec.read();
    } catch (error) {
      failed = true;
      failure = error;
    }
    if (this.closed) return;
    this.reading -= 1;
    if (verifying) this.endVerify(ticket.seq);
    if (!failed) this.applyRead(ticket, fresh as S);
    else this.readFailed(failure, verifying);
    this.emit();
    this.drain();
  }

  private startVerify(ticket: Ticket): void {
    this.readOwed = false;
    const release = () => {
      this.releasedSeq = Math.max(this.releasedSeq, ticket.seq);
      this.drain();
    };
    this.verifies.set(ticket.seq, { epoch: ticket.epoch, cancel: this.later(release, VERIFY_WAIT_MS) });
  }

  private endVerify(seq: number): void {
    this.verifies.get(seq)?.cancel();
    this.verifies.delete(seq);
  }

  protected later(run: () => void, delayMs: number): () => void {
    return (this.spec.schedule ?? defaultSchedule)(run, delayMs);
  }

  private applyRead(ticket: Ticket, fresh: S): void {
    if (ticket.seq <= this.appliedSeq) return; // an older reply, whatever order the replies arrive in
    if (ticket.busy || ticket.epoch !== this.epoch) {
      this.readOwed = true; // it crossed a write: one fresh read after the write settles
      return;
    }
    const predatesHint = this.hints.length > 0 && ticket.seq <= this.hintCut;
    if (predatesHint && !this.hints.every((hint) => this.spec.same(hint, fresh))) return; // the owed read decides
    this.confirmed = fresh;
    this.appliedSeq = ticket.seq;
    this.hints = [];
    this.uncertain = false;
    this.readOwed = false;
    this.loadError = null;
    this.retryDelay = 0;
    this.cancelRetry?.(); // the doubt the timer was waiting out is gone
    this.cancelRetry = null;
  }

  protected readFailed(failure: unknown, verifying: boolean): void {
    if (this.confirmed === null) this.loadError = this.spec.describe(failure);
    else this.notice ??= this.spec.describe(failure);
    if (verifying) this.backOff();
  }

  /** A failed verification is retried after 1 s, doubling to 30 s; pending writes go on meanwhile. */
  protected backOff(): void {
    if (this.cancelRetry !== null) return;
    this.retryDelay = this.retryDelay === 0 ? RETRY_FIRST_MS : Math.min(this.retryDelay * 2, RETRY_MAX_MS);
    this.cancelRetry = this.later(() => {
      this.cancelRetry = null;
      this.drain();
    }, this.retryDelay);
  }
}
