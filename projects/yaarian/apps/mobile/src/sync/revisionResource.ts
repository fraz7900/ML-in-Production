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
  private supersededRun = 0;
  private applyingUntil = NO_DOUBT; // a read up to this seq has a settled confirmation it has not applied yet (F-T-028-1822)
  private readonly flying = new Set<number>(); // seq of the reads that have not answered

  constructor(private readonly revSpec: RevisionSpec<S, F>) {
    super(revSpec);
    this.snapshot = this.build();
  }

  /** The seq that a later `doubt(since)` refers to: reads started after this point cover it. */
  mark(): number {
    return this.seq;
  }

  /** A confirmed state (an event's or a write reply's confirmation): applied only when its revision is higher. */
  offer(state: S): void {
    if (this.closed || this.finishing !== null) return;
    if (this.confirmed !== null && this.revSpec.revision(state) <= this.revSpec.revision(this.confirmed)) return;
    this.confirmed = state;
    this.stated = null;
    this.emit();
    this.drain();
  }

  /** My last write's reply, unconfirmed: the values an equal newer intent may be retired against. */
  noteReply(values: Partial<F> | null): void {
    this.stated = values;
  }

  /** `confirmed` may not show everything that happened after `since` (default: now): one fresh read is owed. */
  doubt(since: number = this.seq): void {
    if (this.closed || this.finishing !== null) return;
    this.doubtSeq = Math.max(this.doubtSeq, since);
    this.stated = null;
    this.emit();
    this.drain();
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

  private covered(): boolean {
    return [...this.flying].some((seq) => seq > this.doubtSeq);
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
      this.stated = null;
    }
  }

  protected override settleFailure(failure: unknown): void {
    this.notice = this.spec.describe(failure);
    if (!this.spec.isAmbiguous(failure)) return;
    this.doubtSeq = Math.max(this.doubtSeq, this.seq); // reads that started before this failure cannot clear it
    this.stated = null;
  }

  protected override async read(verifying: boolean): Promise<void> {
    this.seq += 1;
    const seq = this.seq;
    this.flying.add(seq);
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
  }

  private applyFresh(seq: number, fresh: S): void {
    const revision = this.revSpec.revision(fresh);
    if (this.confirmed === null || revision > this.revSpec.revision(this.confirmed)) {
      this.confirmed = fresh;
      this.stated = null;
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
