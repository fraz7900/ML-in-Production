import type { Pool, PoolClient } from "pg";

import { one, transact } from "../db.js";
import { HttpError } from "../http.js";

/**
 * The restore barrier of design #106 section 11 W4 (T-030 slice 5b; D-180). The durable era authority is CONSENT_ERA in
 * deployment configuration, outside the database backup. The `consent_era` row holds the era the database last served.
 *
 * - configured < stored: refuse to start (`EraBehind`): a stale configuration or a stale primary.
 * - configured = stored: serve.
 * - configured > stored: run the barrier, store the new era, then serve.
 *
 * Lock order: the era row first (every ordered write holds it FOR SHARE from `readServingEra` to COMMIT, so the barrier
 * waits for them and none starts after it), then the consent tables EXCLUSIVE so a v1 or v2 write cannot slip between
 * the reset and the commit. Both waits are bounded by `lockTimeoutMs`; a timeout fails the startup and nothing changes.
 *
 * A same-era restore is undetectable: the operator must raise CONSENT_ERA above every era ever used before starting
 * the restored database (backend README, "Restoring from a backup").
 */
export class EraBehind extends Error {
  constructor(readonly configured: number, readonly stored: number) { super("consent_era_behind"); }
}

export interface EraBarrierResult { era: number; reset: boolean }
export const ERA_BARRIER_LOCK_TIMEOUT_MS = 10_000;
const ERA_BARRIER_STATEMENT_TIMEOUT_MS = 60_000;

async function resetConsent(db: PoolClient): Promise<void> {
  await db.query("LOCK TABLE consents, consent_owners, consent_writers, consent_ops, friendships IN EXCLUSIVE MODE");
  await db.query("DELETE FROM consents");
  await db.query("DELETE FROM consent_ops");
  await db.query("DELETE FROM consent_writers");
  // Generations move forward on both tables, so every outstanding v1 and v2 receipt is refused.
  await db.query(`
    UPDATE consent_owners SET own_version = 0, write_stamp = 0, confirmed_revision = NULL, confirmed_value = NULL,
      generation = generation + 1
  `);
  await db.query(`
    UPDATE friendships SET consent_confirmed_revision_a = NULL, consent_confirmed_value_a = NULL,
      consent_generation_a = consent_generation_a + 1, consent_confirmed_revision_b = NULL,
      consent_confirmed_value_b = NULL, consent_generation_b = consent_generation_b + 1
  `);
}

export async function enforceEraBarrier(pool: Pool, configured: number,
  { lockTimeoutMs = ERA_BARRIER_LOCK_TIMEOUT_MS }: { lockTimeoutMs?: number } = {}): Promise<EraBarrierResult> {
  return transact(pool, async (db) => {
    await db.query("SELECT set_config('lock_timeout', $1, true)", [`${lockTimeoutMs}ms`]);
    const row = await one<{ era: string }>(db, "SELECT era::text FROM consent_era FOR UPDATE");
    const stored = Number(row!.era);
    if (configured < stored) throw new EraBehind(configured, stored);
    if (configured === stored) return { era: stored, reset: false };
    await resetConsent(db);
    await db.query("UPDATE consent_era SET era = $1, changed_at = now()", [configured]);
    return { era: configured, reset: true };
  }, { statementTimeoutMs: ERA_BARRIER_STATEMENT_TIMEOUT_MS });
}

/**
 * The era an ordered write is decided under: the STORED era, read inside the consent transaction and held FOR SHARE to
 * COMMIT, never a cached value. A process whose configured era differs from it (a stale primary, or a database restored
 * beneath a running process) is fenced with 503 and serves nothing.
 */
export async function readServingEra(db: PoolClient, processEra: number): Promise<number> {
  const row = await one<{ era: string }>(db, "SELECT era::text FROM consent_era FOR SHARE");
  const stored = Number(row!.era);
  if (stored !== processEra) throw new HttpError(503, "internal");
  return stored;
}
