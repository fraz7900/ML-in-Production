import { projectConsentState } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { lockNoticeKey, one, type Db } from "../db.js";
import { change, EVENT_PROTOCOL_V2, friendshipPushEligible, keyedAuthorize, type AuthorizeDelivery } from "../delivery.js";
import type { FriendRow } from "../friends.js";
import type { Services } from "../services.js";
import { offerFor, queueConsent } from "./routes.js";

/**
 * The pair notice job (T-029 S2b; docs/lock-coupling-design.md section 3 "Mutual rise: the notice job"). It is the only producer
 * of rises of v3 writes: a request never decides or announces one. The "generation pair" is the STAMP pair (the two owners'
 * `write_stamp`), which moves only on a real toggle, so OFF then ON by one friend is a new pair even before any job runs.
 *
 *  - Rise: the pair is mutual, both accounts are active, not blocked, not removed, and the stamp pair differs from
 *    `pair_notice.announced`. The job sets `announced`, then (after COMMIT, in order) sends the friend hint and the
 *    consent.mutual push to each side whose `reply_seen` (its own owner row) differs from the stamp pair.
 *  - Fall: a pair that is not mutual changes nothing and emits nothing. Revoking is silent.
 *  - Locks: R(x, y) exclusive, then the pair_notice row FOR NO KEY UPDATE, then ONE plain read of everything else. No A, P or C
 *    key and no writer row. The notice row is locked BEFORE the read, so a legacy ON's newer `announced` is never overwritten.
 *  - Dispatch: events are queued after COMMIT and reauthorized then: still friends, both ON, the same stamp pair.
 *  - Queue: one pending flag per pair, at most two jobs at once, a pair enqueued while it runs re-runs once afterwards. A crash
 *    between COMMIT and dispatch drops the hint (M1 delivery model); the 60 s sweep re-finds a pair whose announced is unchanged.
 */
export const NOTICE_JOBS_AT_ONCE = 2;
export const NOTICE_SWEEP_INTERVAL_MS = 60_000;
export const NOTICE_SWEEP_BATCH = 200;
// The in-memory pending set is bounded (F-T-029-1543): a pair that does not fit is dropped and left to the 60 s sweep, which
// finds every pair whose stamp pair differs from announced. A pair that is running still coalesces (a dirty flag, at most the
// jobs in flight).
export const NOTICE_PENDING_CAP = 1_000;

export interface NoticeState { pending: number; running: number; dirty: number }
export interface NoticeHandlers {
  run(friendshipId: string): Promise<void>;
  /** One page of the sweep: the ids after `after` (exclusive), at most NOTICE_SWEEP_BATCH, in id order. */
  find(after: string): Promise<string[]>;
  onError(): void;
  /** A pair was dropped at the pending cap (it is left to the sweep). Called once per drop; the caller rate limits its log. */
  onDropped?(): void;
}
export interface NoticeCounters { runs: number; failures: number; dropped: number }

export class NoticeQueue {
  private readonly pending = new Set<string>();
  private readonly running = new Set<string>();
  private readonly dirty = new Set<string>();
  private readonly flights = new Set<Promise<void>>();
  private paused = false;
  private closed = false;
  private cursor = "";
  private runs = 0;
  private failures = 0;
  private dropped = 0;
  private waiters: Array<() => void> = [];

  constructor(private readonly handlers: NoticeHandlers) {}

  /** Returns false when the pair was dropped because the pending set is full (the sweep will find it). */
  enqueue(friendshipId: string): boolean {
    if (this.closed) return true;
    if (this.running.has(friendshipId)) this.dirty.add(friendshipId);
    else if (!this.pending.has(friendshipId)) {
      if (this.pending.size >= NOTICE_PENDING_CAP) {
        this.dropped += 1;
        this.handlers.onDropped?.();
        return false;
      }
      this.pending.add(friendshipId);
    }
    this.pump();
    return true;
  }

  /**
   * The 60 s backstop: one page of the pairs whose stamp pair differs from announced is enqueued, then the cursor moves past it,
   * so pairs whose jobs keep failing cannot starve the ones behind them (F-T-029-1563). A short page wraps to the start, unless the
   * full pending set refused part of it: the cursor then stops before the first refused pair, so it is looked at again before any wrap. Returns the ids it found.
   */
  async sweep(): Promise<string[]> {
    const found = await this.handlers.find(this.cursor);
    let accepted = 0;
    for (const id of found) {
      if (!this.enqueue(id)) break;
      accepted += 1;
    }
    if (accepted < found.length) {
      // The cap refused a tail (F-T-029-1581): stay just before the first refused pair, whatever the page length, so it is retried
      // before the cursor can wrap. With nothing accepted the cursor does not move.
      if (accepted > 0) this.cursor = found[accepted - 1]!;
    } else this.cursor = found.length < NOTICE_SWEEP_BATCH ? "" : found[found.length - 1]!;
    return found;
  }

  pause(): void { this.paused = true; }
  resume(): void { this.paused = false; this.pump(); }
  state(): NoticeState { return { pending: this.pending.size, running: this.running.size, dirty: this.dirty.size }; }
  /** Jobs run and failed, and pairs dropped at the cap, since start. Tests read these; operators see the fixed-code warnings
   *  `notice_dropped` and `notice_job_failed` (logging.ts), which are rate limited and carry no identifiers (F-T-029-1591). */
  counters(): NoticeCounters { return { runs: this.runs, failures: this.failures, dropped: this.dropped }; }

  /** Resolves when nothing is pending or running (a paused queue with pending work never drains). */
  drain(): Promise<void> {
    if (this.idle()) return Promise.resolve();
    return new Promise((resolve) => { this.waiters.push(resolve); });
  }

  /** Stops accepting work and waits for the jobs in flight (app shutdown). */
  async close(): Promise<void> {
    this.closed = true;
    this.pending.clear();
    this.dirty.clear();
    await Promise.allSettled([...this.flights]);
  }

  private idle(): boolean { return this.pending.size === 0 && this.running.size === 0; }

  private pump(): void {
    while (!this.paused && this.running.size < NOTICE_JOBS_AT_ONCE) {
      const next = this.pending.values().next();
      if (next.done) break;
      const id = next.value;
      this.pending.delete(id);
      this.running.add(id);
      this.runs += 1;
      const flight: Promise<void> = this.handlers.run(id).catch(() => { this.failures += 1; this.handlers.onError(); }).finally(() => {
        this.running.delete(id);
        this.flights.delete(flight);
        if (this.dirty.delete(id) && !this.closed) this.pending.add(id);
        this.pump();
        if (this.idle()) for (const resolve of this.waiters.splice(0)) resolve();
      });
      this.flights.add(flight);
    }
  }
}

declare module "fastify" {
  interface FastifyInstance { notice: NoticeQueue }
}

interface NoticeRow extends FriendRow {
  status_a: string; status_b: string; is_blocked: boolean; on_a: boolean; on_b: boolean;
  stamp_a: string; stamp_b: string; announced_a: string; announced_b: string;
  seen_aa: string | null; seen_ab: string | null; seen_ba: string | null; seen_bb: string | null;
}

// One statement, one snapshot: the friendship, both statuses, the block, both toggles, both stamps, announced and each side's
// reply_seen. Plain reads only.
async function readNotice(db: Db, friendshipId: string): Promise<NoticeRow | undefined> {
  return one<NoticeRow>(db, `
    SELECT f.*, a.status AS status_a, b.status AS status_b,
      EXISTS (SELECT 1 FROM blocks WHERE (blocker = f.account_a AND target = f.account_b)
        OR (blocker = f.account_b AND target = f.account_a)) AS is_blocked,
      EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = f.account_a) AS on_a,
      EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = f.account_b) AS on_b,
      oa.write_stamp::text AS stamp_a, ob.write_stamp::text AS stamp_b, n.announced_a::text, n.announced_b::text,
      oa.reply_seen_a::text AS seen_aa, oa.reply_seen_b::text AS seen_ab, ob.reply_seen_a::text AS seen_ba, ob.reply_seen_b::text AS seen_bb
    FROM friendships f
    JOIN accounts a ON a.id = f.account_a JOIN accounts b ON b.id = f.account_b
    JOIN consent_owners oa ON oa.friendship_id = f.id AND oa.account_id = f.account_a
    JOIN consent_owners ob ON ob.friendship_id = f.id AND ob.account_id = f.account_b
    JOIN pair_notice n ON n.friendship_id = f.id
    WHERE f.id = $1
  `, [friendshipId]);
}

// The rise needs the SAVED warm edge (F-T-029-1541, D-210): `warmUp` saves it, queues the warm event and then this job, so the rise
// always follows the warm event, and `announced` never moves for a pair whose edge is not saved (the stamp pair stays the to-do).
const mutualAndLive = (row: NoticeRow) => row.removed_at === null && row.warmed_up_at !== null && row.status_a === "active" &&
  row.status_b === "active" && !row.is_blocked && row.on_a && row.on_b;
const sameStamps = (row: NoticeRow, stamps: { a: string; b: string }) => row.stamp_a === stamps.a && row.stamp_b === stamps.b;

// What the legacy rise and the notice job authorize at dispatch, by the stamp pair instead of the friendship's write stamp:
// still friends, both ON, the pair announced. A v2 socket gets a mint on the generation read now (D-116); a v3 socket is minted at dispatch.
export function noticeAuthorize(row: Pick<FriendRow, "id" | "account_a" | "account_b">, side: "a" | "b",
  stamps: { a: string; b: string }): AuthorizeDelivery {
  const recipient = side === "a" ? row.account_a : row.account_b;
  return keyedAuthorize([row.account_a, row.account_b], async (fresh: PoolClient, protocol) => {
    const current = await readNotice(fresh, row.id);
    if (!current || !mutualAndLive(current) || !sameStamps(current, stamps)) return false;
    if (protocol !== EVENT_PROTOCOL_V2) return true;
    return { offer: offerFor(current, recipient, projectConsentState(row.id, true, true, true)) };
  });
}

export async function runNoticeJob(services: Services, friendshipId: string): Promise<void> {
  const { pool, delivery, config } = services;
  await change(pool, async (db, deliver) => {
    const pair = await one<{ account_a: string; account_b: string }>(db, "SELECT account_a, account_b FROM friendships WHERE id = $1", [friendshipId]);
    if (!pair) return;
    await lockNoticeKey(db, [pair.account_a, pair.account_b]);
    await db.query("SELECT 1 FROM pair_notice WHERE friendship_id = $1 FOR NO KEY UPDATE", [friendshipId]);
    const row = await readNotice(db, friendshipId);
    if (!row || !mutualAndLive(row) || (row.stamp_a === row.announced_a && row.stamp_b === row.announced_b)) return;
    const stamps = { a: row.stamp_a, b: row.stamp_b };
    await db.query("UPDATE pair_notice SET announced_a = $2, announced_b = $3 WHERE friendship_id = $1", [friendshipId, stamps.a, stamps.b]);
    const seen = { a: [row.seen_aa, row.seen_ab], b: [row.seen_ba, row.seen_bb] } as const;
    for (const side of ["a", "b"] as const) {
      if (seen[side][0] === stamps.a && seen[side][1] === stamps.b) continue; // this side's own write already showed it mutual
      const [recipient, sender] = side === "a" ? [row.account_a, row.account_b] : [row.account_b, row.account_a];
      queueConsent(deliver, delivery, row, recipient, projectConsentState(friendshipId, true, true, true), noticeAuthorize(row, side, stamps));
      // ONE statement checks the exact stamp pair with everything else (F-T-029-1542): no OFF then ON can slip between two reads.
      deliver([recipient], (account) => delivery.standard(account, { kind: "consent.mutual", friendshipId },
        () => friendshipPushEligible(pool, friendshipId, sender, account, true, config.warmup, stamps)));
    }
  });
}

// The sweep's second disjunct: mutual, both accounts active, not blocked, not removed, the warm edge saved, and the stamp pair
// differs from announced. A suspended or blocked pair is excluded, or it would be re-found every sweep for ever. The design's first
// disjunct (computed-warm with the edge not saved) is served by `warmEligibleFriendships` (the 1 s loop), which saves the edge and,
// through `warmUp`, queues this job; an unsaved pair is not returned here, or it would take a pending and a page slot every sweep.
export async function findNoticePairs(db: Db, after = ""): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(`
    SELECT f.id FROM friendships f
    JOIN accounts a ON a.id = f.account_a AND a.status = 'active' JOIN accounts b ON b.id = f.account_b AND b.status = 'active'
    JOIN consent_owners oa ON oa.friendship_id = f.id AND oa.account_id = f.account_a
    JOIN consent_owners ob ON ob.friendship_id = f.id AND ob.account_id = f.account_b
    JOIN pair_notice n ON n.friendship_id = f.id
    WHERE f.id > $1 AND f.removed_at IS NULL AND f.warmed_up_at IS NOT NULL
      AND EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = f.account_a)
      AND EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = f.account_b)
      AND NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker = f.account_a AND target = f.account_b) OR (blocker = f.account_b AND target = f.account_a))
      AND (oa.write_stamp, ob.write_stamp) IS DISTINCT FROM (n.announced_a, n.announced_b)
    ORDER BY f.id LIMIT ${NOTICE_SWEEP_BATCH}
  `, [after]);
  return rows.map((row) => row.id);
}
