/**
 * A `Resource` whose server state carries a revision (T-028, D-106; design: docs/client-sync.md section 8). Order is
 * decided by the revision, not by request sequence or hints:
 * - R1 an offered state (`offer`, a read or a write reply) is applied only when its revision is higher than the confirmed
 *   one; an equal one can verify a read and a lower one never rolls anything back.
 * - R2 a write goes out as soon as nothing is in flight: it never waits for a read, a confirmation or a timer. Only a
 *   write `waitsForOffers` says so (an enable) holds back while an offer from elsewhere is being confirmed.
 * - R3 doubt (`doubt`): something happened that `confirmed` may not show (an ambiguous write, a lost or conflicting
 *   confirmation, an offer that arrived with no view). It is cleared only by a read that STARTED after it and answered at
 *   a revision >= the confirmed one; a failed read backs off 1 s doubling to 30 s; a read overtaken by another
 *   confirmation (`isSuperseded`) is repeated at once, a few times in a row at most.
 * - R4 detached: no request without a pending write; an explicit `refresh` while detached and idle is owed until attach.
 * - R5 coalescing (client-sync section 5): a refresh TRIGGER (`refreshCoalesced`: socket open, foreground) while a read is
 *   in flight queues ONE follow-up read that every further trigger joins (one active plus one queued). An explicit
 *   `refresh` (a load) always reads at once; `activeRead` lets a caller join the read in flight instead.
 */
import { Resource, type ResourceSnapshot, type ResourceSpec } from "./resource";

export interface RevisionSpec<S, F extends object> extends ResourceSpec<S, F> {
  revision(state: S): number;
  /** True for a write that must not go out while an offer from elsewhere is still being confirmed. Turn-offs never wait. */
  waitsForOffers?(field: keyof F, value: unknown): boolean;
  /** The failure is only that another confirmation overtook the read's receipt: read again at once. */
  isSuperseded?(failure: unknown): boolean;
}

const NO_DOUBT = -1;
const SUPERSEDED_LIMIT = 3;

export class RevisionResource<S, F extends object> extends Resource<S, F> {
  private doubtSeq = NO_DOUBT; // a read must have a seq above this to clear the doubt; NO_DOUBT: none
  private unresolved = 0; // offers whose confirmation is pending
  private foreign = 0; // ...of which are not the reply to my own write
  private stated: Partial<F> | null = null; // what my last write's reply said, while it is unconfirmed
  private statedBy: string | null = null; // the reply (its receipt) that `stated` belongs to; null when untracked
  private supersededRun = 0;
  private applyingUntil = NO_DOUBT; // a read up to this seq has a settled confirmation it has not applied yet (F-T-028-1822)
  private readonly flying = new Map<number, Promise<void>>(); // the reads that have not answered, by seq
  private queuedRefresh: { promise: Promise<void>; start: () => void } | null = null; // R5: the one follow-up

  constructor(private readonly revSpec: RevisionSpec<S, F>) {
    super(revSpec);
    this.snapshot = this.build();
  }

  /** The seq that a later `doubt(since)` refers to: reads started after this point cover it. */
  mark(): number {
    return this.seq;
  }

  /**
   * A confirmed state (an event's or a write reply's confirmation): applied only when its revision is higher.
   * `replyOf` names the reply whose confirmation this is: it clears what a NEWER reply stated only if it is that reply
   * (F-T-028-1821); an event's confirmation clears it as before.
   */
  offer(state: S, replyOf?: string): void {
    if (this.closed || this.finishing !== null) return;
    if (this.confirmed !== null && this.revSpec.revision(state) <= this.revSpec.revision(this.confirmed)) return;
    this.confirmed = state;
    if (replyOf === undefined || this.statedBy === null || this.statedBy === replyOf) this.forgetStated();
    this.emit();
    this.drain();
  }

  /**
   * My last write's reply, unconfirmed: the values an equal newer intent may be retired against. `by` is the reply's
   * receipt; a newer reply replaces an older one, and the older one's confirmation can no longer clear it.
   */
  noteReply(values: Partial<F> | null, by: string | null = null): void {
    this.stated = values;
    this.statedBy = values === null ? null : by;
  }

  /** The confirmation of reply `by` settled: forget what it stated, unless a newer reply has stated something since. */
  settleReply(by: string): void {
    if (this.statedBy === by) this.forgetStated();
  }

  private forgetStated(): void {
    this.stated = null;
    this.statedBy = null;
  }

  /** `confirmed` may not show everything that happened after `since` (default: now): one fresh read is owed. */
  doubt(since: number = this.seq): void {
    if (!this.markDoubt(since)) return;
    this.emit();
    this.drain();
  }

  /**
   * `doubt` without starting the read: for a read that is itself failing, whose own failure handling (a backoff, or an
   * immediate repeat when it was only overtaken) decides when the next one starts (F-T-028-1808).
   */
  markDoubt(since: number = this.seq): boolean {
    if (this.closed || this.finishing !== null) return false;
    this.doubtSeq = Math.max(this.doubtSeq, since);
    this.forgetStated();
    return true;
  }

  /** The newest read that has not answered, or null: a caller that only needs fresh state joins it (F-T-028-1807). */
  activeRead(): Promise<void> | null {
    const newest = Math.max(NO_DOUBT, ...this.flying.keys());
    return this.flying.get(newest) ?? null;
  }

  override close(): void {
    const queued = this.queuedRefresh;
    super.close();
    queued?.start(); // resolves its callers: a closed resource reads nothing
  }

  setUnresolved({ total, foreign, readSettled }: { total: number; foreign: number; readSettled?: true }): void {
    // A GET's confirmation just settled but its read has not applied the result yet: `confirmed` is still the old state,
    // so it must not look verified until that read has applied the result or recorded its doubt.
    if (readSettled === true && this.flying.size > 0) this.applyingUntil = Math.max(this.applyingUntil, ...this.flying.keys());
    if (total === this.unresolved && foreign === this.foreign) return;
    this.unresolved = total;
    this.foreign = foreign;
    this.emit();
    this.drain();
  }

  protected override build(): ResourceSnapshot<S, F> {
    return { ...super.build(), checking: this.doubtSeq >= 0 || this.unresolved > 0 || this.applyingUntil >= 0 };
  }

  override refresh(): Promise<void> {
    if (this.closed || this.finishing !== null) return Promise.resolve();
    if (this.detached && this.inFlight === null && this.desired.size === 0) {
      this.doubt(); // owed until a view is back (F-T-023-101)
      return Promise.resolve();
    }
    return this.read(false);
  }

  /** R5: a refresh trigger. Reads at once when nothing is in flight, else joins the single queued follow-up. */
  refreshCoalesced(): Promise<void> {
    if (this.closed || this.finishing !== null || this.flying.size === 0) return this.refresh();
    if (this.queuedRefresh !== null) return this.queuedRefresh.promise;
    let start!: () => void;
    const promise = new Promise<void>((resolve) => {
      start = () => {
        this.queuedRefresh = null;
        resolve(this.refresh());
      };
    });
    this.queuedRefresh = { promise, start };
    return promise;
  }

  private covered(): boolean {
    return [...this.flying.keys()].some((seq) => seq > this.doubtSeq);
  }

  private waitingForOffers(): boolean {
    if (this.foreign === 0) return false;
    return [...this.desired].some(([field, entry]) => this.revSpec.waitsForOffers?.(field, entry.value) === true);
  }

  protected override drain(): void {
    if (this.closed) return;
    if (this.finishing !== null) {
      this.drainFinish(this.finishing);
      return;
    }
    if (this.detached && this.desired.size === 0) return;
    const waitsForWrite = this.detached && this.inFlight !== null; // nobody looks: let the write settle, then see what is owed
    if (this.doubtSeq >= 0 && this.cancelRetry === null && !this.covered() && !waitsForWrite) void this.read(true);
    if (this.inFlight === null && !this.waitingForOffers()) this.dispatchWrite();
  }

  /** Rule 5: an equal entry is retired only at idle dispatch, with no doubt and no offer from elsewhere unconfirmed. */
  protected override retireSatisfied(): boolean {
    if (this.doubtSeq >= 0 || this.foreign > 0 || this.confirmed === null) return false;
    const confirmed = this.confirmed;
    const stated = this.stated;
    const known = (field: keyof F): unknown => (stated !== null && field in stated ? stated[field] : this.spec.fields[field](confirmed));
    const kept = [...this.desired].filter(([field, entry]) => entry.value !== known(field));
    if (kept.length === this.desired.size) return false;
    this.desired = new Map(kept);
    return true;
  }

  protected override applyReply(reply: S | null): void {
    if (reply !== null && (this.confirmed === null || this.revSpec.revision(reply) > this.revSpec.revision(this.confirmed))) {
      this.confirmed = reply;
      this.forgetStated();
    }
  }

  protected override settleFailure(failure: unknown): void {
    this.notice = this.spec.describe(failure);
    if (!this.spec.isAmbiguous(failure)) return;
    this.doubtSeq = Math.max(this.doubtSeq, this.seq); // reads that started before this failure cannot clear it
    this.forgetStated();
  }

  protected override read(verifying: boolean): Promise<void> {
    this.seq += 1;
    const seq = this.seq;
    let finished!: () => void;
    const promise = new Promise<void>((resolve) => (finished = resolve));
    this.flying.set(seq, promise);
    void this.complete(seq, verifying).finally(finished);
    return promise;
  }

  private async complete(seq: number, verifying: boolean): Promise<void> {
    let fresh: S | null = null;
    let failure: unknown = null;
    let failed = false;
    try {
      fresh = await this.spec.read(verifying);
    } catch (error) {
      failed = true;
      failure = error;
    }
    this.flying.delete(seq);
    if (this.closed) return;
    if (!failed) this.applyFresh(seq, fresh as S);
    else this.readFailed(failure, verifying);
    if (seq >= this.applyingUntil) this.applyingUntil = NO_DOUBT; // its result is applied (or its doubt recorded)
    this.emit();
    this.drain();
    if (this.flying.size === 0) this.queuedRefresh?.start();
  }

  private applyFresh(seq: number, fresh: S): void {
    const revision = this.revSpec.revision(fresh);
    if (this.confirmed === null || revision > this.revSpec.revision(this.confirmed)) {
      this.confirmed = fresh;
      this.forgetStated();
    }
    this.loadError = null;
    const verified = seq > this.doubtSeq; // it started after the doubt was raised
    if (verified && revision < this.revSpec.revision(this.confirmed)) {
      this.backOff(); // a lower revision cannot verify anything: try again later
      return;
    }
    if (!verified) return;
    this.doubtSeq = NO_DOUBT;
    this.supersededRun = 0;
    this.retryDelay = 0;
    this.cancelRetry?.(); // the doubt the timer was waiting out is gone
    this.cancelRetry = null;
  }

  protected override readFailed(failure: unknown, verifying: boolean): void {
    if (this.revSpec.isSuperseded?.(failure) === true && this.supersededRun < SUPERSEDED_LIMIT) {
      this.supersededRun += 1; // the doubt is already raised: the next read starts at once
      return;
    }
    super.readFailed(failure, verifying);
  }
}
