// Shared parts of the probes (after the kit of the S6b2 review): real server code, the pool of production (12 s a statement).
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";

import { buildApp, createAppPool } from "@src/app.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import type { isolatedDatabase } from "@src/test-db.js";

export type { Person };
export type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function server(suite: Suite, name: string, log?: (line: string) => void) {
  const pool = createAppPool(suite.config.DATABASE_URL, 10, `probe_${name}`);
  const count = { deadlocks: 0, errors: [] as string[] };
  pool.on("connect", (client) => {
    (client as unknown as { connection: NodeJS.EventEmitter }).connection
      .on("errorMessage", (message: { code?: string; message?: string; detail?: string; where?: string }) => {
        count.errors.push([message.code, message.message, message.detail, message.where].join(" ~ "));
        if (message.code === "40P01") count.deadlocks++;
      });
  });
  const app = buildApp({ config: suite.config, pool, redisPrefix: `${suite.redisPrefix}${name}`, media: { ...idleMedia, open: async () => "RM_test" },
    push: { standard: async () => undefined, voip: async () => undefined }, ...(log && { log }) });
  return { name, pool, app, count, people: callPeople(app, suite.pool), close: async () => { await app.close(); await pool.end(); } };
}
export type Server = ReturnType<typeof server>;

export async function persons(suite: Suite, on: Server, count: number): Promise<Person[]> {
  const made = await Promise.all(Array.from({ length: count }, () => on.people.person()));
  await suite.pool.query(
    "UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
    [made.map((one) => one.accountId)]);
  return made;
}
export async function stored(suite: Suite, from: Person, to: Person,
  over: { held?: boolean; age?: string; kind?: string } = {}) {
  const { held = false, age = "1 second", kind = "practice" } = over;
  const id = newOpaqueId("treq");
  await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held,
    idempotency_key, created_at, expires_at) VALUES ($1, $7, $2, $3, 'en', 'practice_short', $4, $5,
    now() - $6::interval, now() - $6::interval + interval '1 minute')`,
  [id, from.accountId, to.accountId, held, randomUUID(), age, kind]);
  return id;
}
export const act = (on: Server, who: Person, id: string, action: string) =>
  on.people.send("POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action });
export const ask = (on: Server, from: Person, to: Person) => on.people.send("POST", "/v1/talk-requests", from,
  { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
export const statusOf = async (suite: Suite, id: string) =>
  (await suite.pool.query("SELECT status FROM talk_requests WHERE id = $1", [id])).rows[0]?.status as string;
export const callsOf = async (suite: Suite, id: string) =>
  (await suite.pool.query("SELECT id, state, end_kind FROM calls WHERE talk_request_id = $1", [id])).rows as
    Array<{ id: string; state: string; end_kind: string | null }>;

export async function transaction(pool: Pool, work: (db: PoolClient) => Promise<unknown>) {
  const client = await pool.connect();
  await client.query("BEGIN");
  await work(client);
  return async (end: "COMMIT" | "ROLLBACK") => { await client.query(end); client.release(); };
}
// Waits until `count` backends of the server wait for a lock.
export async function waits(suite: Suite, on: Server, count = 1): Promise<string[]> {
  for (let i = 0; i < 400; i++) {
    const { rows } = await suite.pool.query(`SELECT l.locktype FROM pg_locks l JOIN pg_stat_activity a USING (pid)
      WHERE NOT l.granted AND a.application_name = $1 ORDER BY 1`, [`probe_${on.name}`]);
    if (rows.length >= count) return rows.map((row) => row.locktype as string);
    await sleep(10);
  }
  throw new Error(`never ${count} waits of ${on.name}`);
}
export async function secondSession(suite: Suite, who: Person): Promise<Person> {
  const token = `yr1_${randomUUID().replaceAll("-", "")}${"a".repeat(11)}`;
  await suite.pool.query(`INSERT INTO sessions (token_hash, account_id, expires_at)
    VALUES (encode(sha256(convert_to($1, 'UTF8')), 'hex'), $2, now() + interval '1 hour')`, [token, who.accountId]);
  return { ...who, sessionToken: token };
}
export const timedStatus = async (work: () => PromiseLike<{ statusCode: number }>) => {
  const from = performance.now();
  const { statusCode } = await work();
  return { statusCode, ms: Math.round(performance.now() - from) };
};
