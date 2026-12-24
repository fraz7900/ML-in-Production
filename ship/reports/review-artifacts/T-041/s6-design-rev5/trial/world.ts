// The trial's own schema on the project's local Postgres (database yaarian_t009_test, dropped by its full name), the real
// server of the scratch copy on it, and people put in by SQL. At most 10 connections: 7 for the server and the
// prototype, 1 for looking, 1 or 2 of isolatedDatabase.
import { createHash, randomBytes, randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";

import { buildApp, createAppPool } from "../server-copy/services/backend/src/app.js";
import { Delivery } from "../server-copy/services/backend/src/delivery.js";
import { RateLimiter } from "../server-copy/services/backend/src/limits.js";
import type { Media } from "../server-copy/services/backend/src/rooms/media.js";
import type { Services } from "../server-copy/services/backend/src/services.js";
import { callPeople, type Person } from "../server-copy/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../server-copy/services/backend/src/test-db.js";
import type { Who } from "./requests.js";

const SERVER_CONNECTIONS = 7;
export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export interface Someone extends Who { person: Person }

// LiveKit that answers after a moment, so that a clean-up holds its call row for a while.
const slowly = async <T>(value: T): Promise<T> => { await wait(5); return value; };
const media: Media = {
  probe: () => slowly(null), open: () => slowly(`RM_${randomBytes(8).toString("hex")}`), occupied: () => slowly(false),
  close: () => slowly(undefined), rooms: () => slowly([]), participants: () => slowly([]), remove: () => slowly(undefined),
};

export async function openWorld() {
  RateLimiter.prototype.check = async () => undefined; // hundreds of acts in a minute
  const suite = await isolatedDatabase();
  console.log("schema", suite.redisPrefix, "(dropped by this name at the end; also by hand after a killed run)");
  const pool: Pool = createAppPool(suite.config.DATABASE_URL, SERVER_CONNECTIONS);
  // Before the first query, or the first connection is not in the list (F-T-041-1790).
  const connections = new Set<number>();
  pool.on("connect", (client: PoolClient) => { connections.add((client as unknown as { processID: number }).processID); });
  // Every refusal of PostgreSQL itself, whoever ran the statement.
  const codes = new Map<string, number>();
  pool.on("connect", (client: PoolClient) => {
    (client as unknown as { connection: NodeJS.EventEmitter }).connection.on("errorMessage", ({ code = "?" }: { code?: string }) => {
      codes.set(code, (codes.get(code) ?? 0) + 1);
    });
  });
  const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
  const app = buildApp({ config, pool, redisPrefix: suite.redisPrefix, media });
  const services = { pool, config, delivery: new Delivery(undefined), media, warnRoomCleanup: () => undefined } as unknown as Services;
  await pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");

  const people = async (count: number): Promise<Someone[]> => {
    const all = Array.from({ length: count }, () => {
      const [id, sessionToken] = [newOpaqueId("acct"), `yr1_${randomBytes(32).toString("base64url")}`];
      return { id, tokenHash: digest(sessionToken), person: { accountId: id, sessionToken } as Person };
    });
    const [ids, tokens] = [all.map(({ id }) => id), all.map(({ tokenHash }) => tokenHash)];
    await pool.query(`INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult, profile_set, email_confirmed_at)
      SELECT id, encode(sha256(id::bytea), 'hex'), 'h' || left(encode(sha256(id::bytea), 'hex'), 20), '1.0.0', '2026-12-16', true, true, now()
      FROM unnest($1::text[]) AS id`, [ids]);
    await pool.query("INSERT INTO sessions SELECT token, id, now() + interval '1 day' FROM unnest($1::text[], $2::text[]) AS x (token, id)", [tokens, ids]);
    return all;
  };
  // A request whose time is over and whose end nobody has stored. `ageS`: how long ago it was made.
  const seed = async (from: Who, to: Who, status = "pending", { ageS = 120, held = false, id = newOpaqueId("treq") } = {}) => {
    await pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at, closed_at, status, held)
      SELECT $1, 'practice', $2, $3, 'en', 'practice_short', $4, at, at + interval '60 seconds',
        CASE WHEN $6 = 'pending' THEN NULL ELSE at + interval '10 seconds' END, $6, $7
      FROM (SELECT clock_timestamp() - $5 * interval '1 second' AS at) x`, [id, from.id, to.id, randomUUID(), ageS, status, held]);
    return id;
  };
  // Until somebody of this schema waits for a lock: the trial must know that the wait it speaks of happened.
  const untilSomebodyWaits = async (kind: "row" | "key"): Promise<boolean> => {
    for (let tries = 0; tries < 200; tries++) {
      const { rows } = await suite.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity s USING (pid)
        WHERE NOT l.granted AND s.pid = ANY($1) AND (l.locktype = 'advisory') = $2`, [await pids(), kind === "key"]);
      if (rows[0]!.n > 0) return true;
      await wait(5);
    }
    return false;
  };
  const pids = async () => [...connections];
  await Promise.all(Array.from({ length: SERVER_CONNECTIONS }, () => pool.query("SELECT pg_sleep(0.05)")));
  if (connections.size !== pool.totalCount) throw new Error(`${connections.size} connections noted, ${pool.totalCount} in the pool`);
  const calls = callPeople(app, pool);
  return { suite, pool, look: suite.pool, app, services, codes, people, seed, untilSomebodyWaits, calls,
    async close() { await app.close(); await pool.end(); await suite.close(); } };
}
export type World = Awaited<ReturnType<typeof openWorld>>;

// A gate: `wait` resolves once `open` is called.
export function gate() {
  let open = () => undefined as void;
  const waiting = new Promise<void>((resolve) => { open = resolve; });
  return { open: () => open(), wait: () => waiting };
}
let failures = 0;
export function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) failures++;
  console.log(ok ? "ok  " : "FAIL", name, detail);
}
export const failed = () => failures;
