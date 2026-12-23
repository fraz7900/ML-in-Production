import type { Pool, PoolClient } from "pg";

import { one, transact } from "../db.js";
import { HttpError } from "../http.js";

/**
 * The restore barrier of design #106 section 11 W4 (T-030 slice 5b; D-180). The durable era authority is CONSENT_ERA in
 * deployment configuration, outside the database backup. The `consent_era` row holds the era the database last served.
 *
 * The stored era is read first WITHOUT a lock (F-T-030-1161):
 * - configured < stored: refuse to start (`EraBehind`): a stale configuration or a stale primary.
 * - configured = stored: serve at once. No row lock is taken, so a normal restart never waits behind a consent write.
 * - configured > stored: run the barrier, store the new era, then serve.
 *
 * Only the barrier takes locks. Lock order: the era row first. Every consent write (the v1/v2 PUT and confirm routes,
 * and ordered writes) takes it FOR SHARE as its first statement through `readServingEra` and holds it to COMMIT, so the
 * barrier waits for those and none starts after it. Then the consent tables EXCLUSIVE, friendships first, which is the
 * order a v1/v2 writer takes them in (its friendship row, then consents): a writer that is still running is waited for,
 * never deadlocked with (F-T-030-1123). All the waits together share ONE budget, `lockTimeoutMs`, counted from the start
 * of the call (F-T-030-1141): each lock statement gets what is left of it. A spent budget, a lock timeout or a deadlock
 * fails the startup with `EraBarrierBlocked` and changes nothing.
 *
 * The fence covers consent WRITES. A stale process keeps serving reads (GET, mint, ring, join) from whatever the
 * database holds until it is stopped: the runbook's first step is "stop every old process" (backend README,
 * "Restoring from a backup"). A same-era restore is undetectable: the operator must raise CONSENT_ERA above every era
 * ever used before starting the restored database.
 *
 * Both startup errors carry a fixed `startupCode`, which the executable prints instead of `startup_failed` (README).
 */
export class EraBehind extends Error {
  readonly startupCode = "consent_era_behind";
  constructor(readonly configured: number, readonly stored: number) { super("consent_era_behind"); }
}

/** Another process still held the era row or a consent table, or the locks deadlocked: stop it and start again. */
export class EraBarrierBlocked extends Error {
  readonly startupCode = "consent_era_blocked";
  constructor(cause: unknown) { super("consent_era_blocked", { cause }); }
}

const LOCK_NOT_AVAILABLE = "55P03";
const DEADLOCK_DETECTED = "40P01";
const QUERY_CANCELED = "57014";
const STATEMENT_TIMEOUT_MARGIN_MS = 250;

export interface EraBarrierResult { era: number; reset: boolean }
// Must stay well below Fastify's 10 s onReady hook timeout (which also covers the migrations): if the hook timed out
// first, the operator would see only startup_failed instead of consent_era_blocked.
export const ERA_BARRIER_LOCK_TIMEOUT_MS = 5_000;
const ERA_BARRIER_STATEMENT_TIMEOUT_MS = 60_000;

// Friendships first (F-T-030-1123): the order a v1/v2 writer locks in, then the ordered consent tables.
const LOCKED_TABLES = ["friendships", "pair_notice", "consent_owners", "consent_writers", "consent_ops", "consents"] as const;

// ONE lock budget for the whole barrier (F-T-030-1141): before each lock statement the timeout is what is left of it, so
// successive waits can never add up past the budget and past Fastify's startup deadline. A spent budget is the same
// fixed outcome as a lock timeout.
//
// lock_timeout alone is not enough (F-T-030-1141): Postgres re-arms it for every lock holder it waits on in turn (several
// writers sharing the era row, or a stream of them), so one statement can wait far past the budget. statement_timeout
// bounds the whole statement. It gets a margin above lock_timeout so a plain wait still ends with 55P03, and a
// statement_timeout cancel (57014) is the same fixed outcome. `resetConsent` puts the long timeout back afterwards.
async function lockWithin(db: PoolClient, deadline: number, sql: string) {
  const remaining = Math.ceil(deadline - Date.now());
  if (remaining < 1) throw new EraBarrierBlocked(new Error("consent_era_lock_budget_spent"));
  await db.query("SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)",
    process.env.FAULT === "zeroLock" ? ["0ms", `${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]
      : process.env.FAULT === "zeroBoth" ? ["0ms", "0ms"]
      : process.env.FAULT === "statementPlus" ? [`${remaining}ms`, `${remaining + 1_250}ms`]
      : [`${remaining}ms`, `${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]);
  return db.query<{ era: string }>(sql);
}

async function resetConsent(db: PoolClient, deadline: number): Promise<void> {
  for (const table of LOCKED_TABLES) await lockWithin(db, deadline, `LOCK TABLE ${table} IN EXCLUSIVE MODE`);
  // The reset statements are not lock waits: they get the barrier's own long timeout back, not what the budget left.
  await db.query("SELECT set_config('statement_timeout', $1, true)", [`${ERA_BARRIER_STATEMENT_TIMEOUT_MS}ms`]);
  await db.query("DELETE FROM consents");
  await db.query("DELETE FROM consent_ops");
  await db.query("DELETE FROM consent_writers");
  // Generations move forward on both tables, so every outstanding v1 and v2 receipt is refused.
  await db.query(`
    UPDATE consent_owners SET own_version = 0, write_stamp = 0, confirmed_revision = NULL, confirmed_value = NULL,
      generation = generation + 1, reply_seen_a = NULL, reply_seen_b = NULL
  `);
  // The stamp pairs restart at zero, so what was announced and seen must too (S2b): no new pair can equal an old one.
  await db.query("UPDATE pair_notice SET announced_a = 0, announced_b = 0");
  await db.query(`
    UPDATE friendships SET consent_confirmed_revision_a = NULL, consent_confirmed_value_a = NULL,
      consent_generation_a = consent_generation_a + 1, consent_confirmed_revision_b = NULL,
      consent_confirmed_value_b = NULL, consent_generation_b = consent_generation_b + 1
  `);
}

export async function enforceEraBarrier(pool: Pool, configured: number,
  { lockTimeoutMs = ERA_BARRIER_LOCK_TIMEOUT_MS }: { lockTimeoutMs?: number } = {}): Promise<EraBarrierResult> {
  const deadline = Date.now() + lockTimeoutMs + Number(process.env.EXTRA ?? 0);
  try {
    // A plain read first, taking no row lock (F-T-030-1161): a restart at the same era serves at once, and one below it
    // is refused, without ever waiting behind a consent write in flight. Only a higher era takes the locks. It still
    // needs ACCESS SHARE on the table, so it runs inside the same budget and error mapping (F-T-030-1401).
    const stored = await readStoredEra(pool, deadline + (process.env.FAULT === "plainPlus" ? 1_000 : 0));
    if (configured < stored) throw new EraBehind(configured, stored);
    if (configured === stored) return { era: stored, reset: false };
    return await runBarrier(pool, configured, deadline + (process.env.FAULT === "barrierPlus" ? 1_000 : 0));
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    const blocked = code === LOCK_NOT_AVAILABLE || code === DEADLOCK_DETECTED || code === QUERY_CANCELED;
    throw blocked ? new EraBarrierBlocked(error) : error;
  }
}

function readStoredEra(pool: Pool, deadline: number): Promise<number> {
  return transact(pool, async (db) => Number((await lockWithin(db, deadline, "SELECT era::text FROM consent_era")).rows[0]!.era));
}

function runBarrier(pool: Pool, configured: number, deadline: number): Promise<EraBarrierResult> {
  return transact(pool, async (db) => {
    // Read again under the lock: another process may have run the barrier since the plain read.
    const stored = Number((await lockWithin(db, deadline, "SELECT era::text FROM consent_era FOR UPDATE")).rows[0]!.era);
    if (configured < stored) throw new EraBehind(configured, stored);
    if (configured === stored) return { era: stored, reset: false };
    await resetConsent(db, deadline);
    await db.query("UPDATE consent_era SET era = $1, changed_at = now()", [configured]);
    return { era: configured, reset: true };
  }, { statementTimeoutMs: ERA_BARRIER_STATEMENT_TIMEOUT_MS });
}

/**
 * The era a consent write is decided under: the STORED era, read as the FIRST statement of the consent transaction (the
 * v1/v2 PUT and confirm routes today, ordered writes from slice 6) and held FOR SHARE to COMMIT, never a cached value.
 * A process whose configured era differs from it (a stale primary, or a database restored beneath a running process)
 * is fenced from writing consent with 503. Reads are not fenced: see the class comment above.
 */
export async function readServingEra(db: PoolClient, processEra: number): Promise<number> {
  const row = await one<{ era: string }>(db, "SELECT era::text FROM consent_era FOR SHARE");
  const stored = Number(row!.era);
  if (stored !== processEra) throw new HttpError(503, "internal");
  return stored;
}
