/**
 * Confirms offers one at a time (T-028, D-106; design: docs/client-sync.md section 8). An offer is only RECEIVED until
 * its own POST succeeds; each job is paired with its own offer, so a confirmation can never be applied to another value.
 * - Serialized: one POST in flight, the next offer waits for its own turn (it keeps its place, it is not merged).
 * - Deduplicated by receipt, including a PUT reply and its identical echo, in either order. A receipt is held only in
 *   memory and only as long as it can be replayed (a bounded window of the latest ones).
 * - A POST that does not answer in `CONFIRM_TIMEOUT_MS` is given up on (it can still commit): its late callback is
 *   ignored and the failure is reported like any other.
 */

export const CONFIRM_TIMEOUT_MS = 10_000;
const SEEN_LIMIT = 64;
/** The cause of a queued read that a newer recovery read replaced (it ends quietly, with no backoff). */
export const DISCARDED = "discarded";
/** The cause of a queued offer given up because the view detached: it becomes an owed read, never a detached POST. */
export const DETACHED = "detached";

/** A confirmation that did not produce a revision: the offer is still unconfirmed. `cause` is the transport error. */
export class ConfirmFailure extends Error {
  constructor(readonly cause: unknown) {
    super("confirm_failed");
    this.name = "ConfirmFailure";
  }
}

interface Job<O> {
  offer: O;
  receipt: string;
  /** What the offer came from: a read waits for its own confirmation, a PUT reply is mine, an event is from elsewhere. */
  kind: OfferKind;
  done(revision: number): void;
  failed(failure: ConfirmFailure): void;
}

export type OfferKind = "read" | "reply" | "event";

/** Offers awaiting confirmation, as the view sees them: all of them (`total`) and those not from my own PUT (`foreign`). */
export interface Unresolved {
  total: number;
  foreign: number;
}

export interface ConfirmQueueDeps<O> {
  receiptOf(offer: O): string;
  confirm(offer: O): Promise<number>;
  later(run: () => void, delayMs: number): () => void;
  /** Called after every change to the offers awaiting confirmation. */
  onUnresolved(unresolved: Unresolved): void;
}

export class ConfirmQueue<O> {
  private queued: Job<O>[] = [];
  private active: Job<O> | null = null;
  private seen: string[] = [];
  private stopped = false;

  constructor(private readonly deps: ConfirmQueueDeps<O>) {}

  /** Queues an offer. False when its receipt was already seen (the PUT echo, a replayed event): nothing is queued. */
  enqueue(offer: O, kind: OfferKind, handlers: Pick<Job<O>, "done" | "failed">): boolean {
    const receipt = this.deps.receiptOf(offer);
    if (this.stopped || this.seen.includes(receipt)) return false;
    this.seen = [...this.seen, receipt].slice(-SEEN_LIMIT);
    this.queued = [...this.queued, { offer, receipt, kind, ...handlers }];
    this.publish();
    this.pump();
    return true;
  }

  /** Drops every offer that has not started its POST: a recovery read started now covers them. */
  discardQueued(): void {
    if (this.queued.length === 0) return;
    const reads = this.queued.filter((job) => job.kind === "read");
    this.queued = [];
    this.publish();
    for (const job of reads) job.failed(new ConfirmFailure(DISCARDED)); // the newer read covers it: it must not hang
  }

  /**
   * The view detached: every queued offer that is not my own PUT reply is taken out of the queue and failed with `cause`,
   * so its owner owes one fresh read instead of starting a POST with nobody looking (D-053). My own replies stay queued.
   */
  releaseQueued(cause: string): void {
    const released = this.queued.filter((job) => job.kind !== "reply");
    if (released.length === 0) return;
    this.queued = this.queued.filter((job) => job.kind === "reply");
    this.publish();
    for (const job of released) job.failed(new ConfirmFailure(cause));
  }

  /** No POST starts and no result is delivered from now on (the scope is finishing or closed, or the resource retired). */
  stop(): void {
    const reads = [...this.queued, ...(this.active === null ? [] : [this.active])].filter((job) => job.kind === "read");
    this.stopped = true;
    this.queued = [];
    this.active = null;
    this.seen = [];
    this.publish();
    for (const job of reads) job.failed(new ConfirmFailure("stopped")); // a read that waits must not hang
  }

  private publish(): void {
    const jobs = [...this.queued, ...(this.active === null ? [] : [this.active])].filter((job) => job.kind !== "read");
    this.deps.onUnresolved({ total: jobs.length, foreign: jobs.filter((job) => job.kind === "event").length });
  }

  private pump(): void {
    if (this.stopped || this.active !== null) return;
    const job = this.queued[0];
    if (job === undefined) return;
    this.queued = this.queued.slice(1);
    this.active = job;
    const cancel = this.deps.later(() => this.settle(job, new ConfirmFailure("timeout")), CONFIRM_TIMEOUT_MS);
    this.deps.confirm(job.offer).then(
      (revision) => (cancel(), this.settle(job, revision)),
      (cause: unknown) => (cancel(), this.settle(job, new ConfirmFailure(cause))),
    );
  }

  /** The first outcome of the active job wins; a late callback (after a timeout, or after `stop`) is ignored. */
  private settle(job: Job<O>, outcome: number | ConfirmFailure): void {
    if (this.active !== job) return;
    this.active = null;
    if (typeof outcome === "number") job.done(outcome);
    else job.failed(outcome);
    this.publish();
    this.pump();
  }
}
