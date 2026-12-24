// Shared parts of the probes: people, stored requests, sockets that keep every frame.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";

import { buildApp, createAppPool } from "@src/app.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import type { isolatedDatabase } from "@src/test-db.js";

export type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

// A server with the pool of production (statement_timeout 12 s), not the harness's own pool without one.
export function server(suite: Suite, name: string) {
  const pool = createAppPool(suite.config.DATABASE_URL, 10, `probe_${name}`);
  const app = buildApp({ config: suite.config, pool, redisPrefix: `${suite.redisPrefix}${name}`, media: idleMedia,
    push: { standard: async () => undefined, voip: async () => undefined } });
  return { pool, app, people: callPeople(app, suite.pool), close: async () => { await app.close(); await pool.end(); } };
}
export type Server = ReturnType<typeof server>;

export async function persons(suite: Suite, on: Server, count: number): Promise<Person[]> {
  const made: Person[] = [];
  for (let i = 0; i < count; i++) made.push(await on.people.person());
  await ready(suite, ...made);
  return made;
}
export const ready = (suite: Suite, ...who: Person[]) => suite.pool.query(
  "UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
  [who.map((one) => one.accountId)]);

export async function stored(suite: Suite, from: Person, to: Person,
  over: { held?: boolean; age?: string; id?: string; kind?: string } = {}) {
  const { held = false, age = "1 second", id = newOpaqueId("treq"), kind = "practice" } = over;
  await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held,
    idempotency_key, created_at, expires_at) VALUES ($1, $7, $2, $3, 'en', 'practice_short', $4, $5,
    now() - $6::interval, now() - $6::interval + interval '1 minute')`,
  [id, from.accountId, to.accountId, held, randomUUID(), age, kind]);
  return id;
}
export const ask = (on: Server, from: Person, to: Person) => on.people.send("POST", "/v1/talk-requests", from,
  { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
export const act = (on: Server, who: Person, id: string, action: string) =>
  on.people.send("POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action });
export const statusOf = async (suite: Suite, id: string) =>
  (await suite.pool.query("SELECT status FROM talk_requests WHERE id = $1", [id])).rows[0]?.status as string;

export interface Frame { type: string; request?: { id: string; status: string; createdAt: string; expiresAt: string } }
export async function socket(port: number, who: Person) {
  const frames: Frame[] = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", who.sessionToken]);
  let closed = false;
  ws.onmessage = (message) => { frames.push(JSON.parse(String(message.data)) as Frame); };
  ws.onclose = () => { closed = true; };
  await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error("socket")); });
  return { frames, get closed() { return closed; }, close: () => ws.close() };
}
