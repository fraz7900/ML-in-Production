// A real app with the gate off (people are made through the routes), and a registrar with the gate on beside it.
import { createHash, randomUUID } from "node:crypto";

import type { Pool } from "pg";

import { buildApp, createAppPool } from "@src/app.js";
import { registrar } from "@src/auth/replace.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Services } from "@src/services.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

export const sha = (value: string) => createHash("sha256").update(value).digest("hex");
export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export type World = Awaited<ReturnType<typeof world>>;

export async function world() {
  RateLimiter.prototype.check = async () => undefined;
  const suite = await isolatedDatabase();
  const pool = (max: number) => createAppPool(suite.config.DATABASE_URL, max);
  const pools: Record<"foreground" | "maintenance" | "delivery" | "preAuth", Pool> =
    { foreground: pool(10), maintenance: pool(3), delivery: pool(6), preAuth: pool(3) };
  const logs: string[] = [];
  const app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pools, redisPrefix: suite.redisPrefix,
    media: idleMedia, maintenance: true, log: (line: string) => { logs.push(line); } });
  await app.ready();
  const people = callPeople(app, suite.pool);
  const outside = pool(12);
  // What a command in a process of its own has: its own pool, and a delivery that nobody listens to.
  const services = { pool: outside, delivery: new Delivery(undefined), rooms: { deleteRoom: async () => undefined },
    config: { ...suite.config, INVITATION_REQUIRED: true, CALL_RING_TIMEOUT_SECONDS: 60 } } as unknown as Services;
  const register = registrar(services);
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  let n = 0;
  const join = async (code: string | undefined, { phone = randomUUID() as string, handle = `join_${++n}` } = {}): Promise<Person> => {
    const out = await register({ installHash: sha(phone), handle, clientVersion: "1.0.0", termsVersion: "2026-12-16",
      closeAccount: undefined, invitation: code }, new AbortController().signal);
    if (out.kind !== "created") throw new Error(out.kind);
    return out.response;
  };
  const profile = (...who: Person[]) => sql(`UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now()
    WHERE id = ANY($1)`, [who.map((one) => one.accountId)]);
  async function listen(viewer: Person) {
    const heard: { type: string; at: number; text: string }[] = [];
    const socket = await app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v1, ${viewer.sessionToken}` } });
    socket.on("message", (data: Buffer) => {
      heard.push({ type: (JSON.parse(data.toString()) as { type: string }).type, at: Date.now(), text: data.toString() });
    });
    return { heard, socket };
  }
  const close = async () => {
    await app.close();
    for (const one of [...Object.values(pools), outside]) if (!one.ended) await one.end();
    await suite.close();
  };
  return { suite, app, people, services, register, sql, join, profile, listen, logs, close };
}
