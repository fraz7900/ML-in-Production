/**
 * Confirms offers one at a time (T-028, D-106; design: docs/client-sync.md section 8). An offer is only RECEIVED until
 * its own POST succeeds; each job is paired with its own offer, so a confirmation can never be applied to another value.
 * - Serialized: one POST in flight, the next offer waits for its own turn (it keeps its place, it is not merged).
 * - Deduplicated by receipt, including a PUT reply and its identical echo, in either order. A receipt is held only in
 *   memory: from its enqueue until it settles (or is dropped), then for as long as the server could still accept it
 *   (`CONSENT_RECEIPT_TTL_SECONDS`). It is never evicted by the number of later offers (F-T-028-1802).
 * - A POST that does not answer in `CONFIRM_TIMEOUT_MS` is given up on (it can still commit): its late callback is
 *   ignored and the failure is reported like any other.
 */

import { CONSENT_RECEIPT_TTL_SECONDS } from "@yaarian/shared";

export const CONFIRM_TIMEOUT_MS = 10_000;
const MS_PER_SECOND = 1000;
/** How long a settled or dropped receipt is still recognised: past it the server refuses the receipt anyway. */
export const RECEIPT_MEMORY_MS = CONSENT_RECEIPT_TTL_SECONDS * MS_PER_SECOND;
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
  /** `kind` is the job's kind when it settles: an echo that became its writer's reply (`promote`) reports "reply". */
  done(revision: number, kind: OfferKind): void;
  failed(failure: ConfirmFailure): void;
}

export type OfferKind = "read" | "reply" | "event";

/**
 * Offers awaiting confirmation, as the view sees them: all of them (`total`, a GET's offer included: it is not applied
 * until its own POST succeeds) and those that came from another session (`foreign`).
 */
export interface Unresolved {
  total: number;
  foreign: number;
  /**
   * Present (true) only on the publish that follows a GET offer's confirmation settling, with success or failure: the
   * read that waits for it still has to apply the result or record its doubt, and until it has, the state it is about to
   * replace must not be shown as verified (F-T-028-1822).
   */
  readSettled?: true;
}

export interface ConfirmQueueDeps<O> {
  receiptOf(offer: O): string;
  confirm(offer: O): Promise<number>;
  later(run: () => void, delayMs: number): () => void;
  /** Called after every change to the offers awaiting confirmation. */
  onUnresolved(unresolved: Unresolved): void;
  /** Milliseconds clock for the receipt memory (defaults to `Date.now`). */
  now?(): number;
}

export class ConfirmQueue<O> {
  private queued: Job<O>[] = [];
  private active: Job<O> | null = null;
  /** Receipt -> null while its job is queued or active, else the time its memory ends. */
  private seen = new Map<string, number | null>();
  private stopped = false;

  constructor(private readonly deps: ConfirmQueueDeps<O>) {}

  /** Queues an offer. False when its receipt was already seen (the PUT echo, a replayed event): nothing is queued. */
  enqueue(offer: O, kind: OfferKind, handlers: Pick<Job<O>, "done" | "failed">): boolean {
    const receipt = this.deps.receiptOf(offer);
    this.forgetExpired();
    if (this.stopped || this.seen.has(receipt)) return false;
    this.seen.set(receipt, null);
    this.queued = [...this.queued, { offer, receipt, kind, ...handlers }];
    this.publish();
    this.pump();
    return true;
  }

  /**
   * My own PUT reply arrived for a receipt that is already pending as an event (the echo came first): the pending
   * offer becomes the writer's reply, so it is not "from elsewhere" and survives a detach (F-T-028-1806). False when no
   * pending event job holds the receipt.
   */
  promote(receipt: string): boolean {
    const job = [...this.queued, ...(this.active === null ? [] : [this.active])].find((item) => item.receipt === receipt);
    if (job === undefined || job.kind !== "event") return false;
    job.kind = "reply";
    this.publish();
    return true;
  }

  /** Drops every offer that has not started its POST: a recovery read started now covers them. */
  discardQueued(): void {
    if (this.queued.length === 0) return;
    const reads = this.queued.filter((job) => job.kind === "read");
    for (const job of this.queued) this.remember(job);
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
    for (const job of released) this.remember(job);
    this.publish();
    for (const job of released) job.failed(new ConfirmFailure(cause));
  }

  /** No POST starts and no result is delivered from now on (the scope is finishing or closed, or the resource retired). */
  stop(): void {
    const reads = [...this.queued, ...(this.active === null ? [] : [this.active])].filter((job) => job.kind === "read");
    this.stopped = true;
    this.queued = [];
    this.active = null;
    this.seen = new Map();
    this.publish();
    for (const job of reads) job.failed(new ConfirmFailure("stopped")); // a read that waits must not hang
  }

  /** The job has left the queue: its receipt is still recognised for the receipt's remaining life. */
  private remember(job: Job<O>): void {
    this.seen.set(job.receipt, (this.deps.now ?? Date.now)() + RECEIPT_MEMORY_MS);
  }

  private forgetExpired(): void {
    const now = (this.deps.now ?? Date.now)();
    for (const [receipt, until] of this.seen) if (until !== null && until <= now) this.seen.delete(receipt);
  }

  private publish(readSettled = false): void {
    const jobs = [...this.queued, ...(this.active === null ? [] : [this.active])];
    this.deps.onUnresolved({
      total: jobs.length,
      foreign: jobs.filter((job) => job.kind === "event").length,
      ...(readSettled ? { readSettled: true as const } : {}),
    });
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
    this.remember(job);
    if (typeof outcome === "number") job.done(outcome, job.kind);
    else job.failed(outcome);
    this.publish(job.kind === "read");
    this.pump();
  }
}
