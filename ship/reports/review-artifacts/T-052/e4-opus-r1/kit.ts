// What the probes share: a running server with its maintenance, people, a second pool as "the command", sockets that keep
// every frame with its time, and pushes.
import { randomUUID } from "node:crypto";

import type { Pool } from "pg";
import { vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { DecisionServices } from "@src/staff/decide.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

export const RULES = { reason: "rules", until: "until_lifted" } as const;
export const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export interface Told { at: number; what: string }

export async function kit(options: { poolMax?: number; pools?: boolean } = {}) {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const suite = await isolatedDatabase();
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  const logs: string[] = [];
  const pushes: { at: number; to: string; what: string }[] = [];
  const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
  // The four pools of the real server, with its sizes, or the one of the tests.
  const mark = `k2o_${randomUUID().slice(0, 8)}`;
  const pools = options.pools ? { foreground: createAppPool(config.DATABASE_URL, 10, `${mark}_fg`),
    maintenance: createAppPool(config.DATABASE_URL, 3, `${mark}_mt`), delivery: createAppPool(config.DATABASE_URL, 6, `${mark}_dl`),
    preAuth: createAppPool(config.DATABASE_URL, 3, `${mark}_pa`) } : undefined;
  const app = buildApp({ config, ...(pools ? { pools } : { pool: suite.pool }), redisPrefix: suite.redisPrefix, media: idleMedia,
    maintenance: true, log: (line: string) => { logs.push(line); },
    push: { standard: async (to, payload) => { pushes.push({ at: Date.now(), to, what: JSON.stringify(payload) }); },
      voip: async (to, payload) => { pushes.push({ at: Date.now(), to, what: `voip ${JSON.stringify(payload)}` }); } } });
  await app.ready();
  const people = callPeople(app, suite.pool);
  const outside: Pool = createAppPool(suite.config.DATABASE_URL, options.poolMax ?? 4);
  const services: DecisionServices = { pool: outside, delivery: new Delivery(undefined) };

  async function two(): Promise<[Person, Person]> {
    const made: [Person, Person] = [await people.person(), await people.person()];
    await grown(made);
    return made;
  }
  const grown = (made: Person[]) => sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
    [made.map((one) => one.accountId)]);
  const askPractice = (from: Person, to: Person) => people.send("POST", "/v1/talk-requests", from,
    { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });

  // Without what differs from one pair to the next. Ids get their kind, times and the revision of a stamp their name.
  const bare = (text: string, viewer: Person, other: Person) => text.replaceAll(viewer.accountId, "VIEWER")
    .replaceAll(other.accountId, "OTHER").replace(/\bend_\d+\b/g, "handle")
    .replace(/\b(freq|treq|call|fshp|msg|evt|acct|room|rpt)_[\w-]{6,}/g, "$1").replace(/"eventId":"[^"]*"/g, `"eventId":"x"`)
    .replace(/yr\d_[\w-]+/g, "TOKEN").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "uuid")
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time");
  async function listen(viewer: Person, other: Person, protocol = "yaarian.v1") {
    const told: Told[] = [];
    const state = { closed: 0, closedAt: 0 };
    const socket = await app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `${protocol}, ${viewer.sessionToken}` } });
    socket.on("message", (data: Buffer) => { told.push({ at: Date.now(), what: bare(data.toString(), viewer, other) }); });
    socket.on("close", (code: number) => { state.closed = code; state.closedAt = Date.now(); });
    return { told, state, socket };
  }
  const pushedTo = (viewer: Person, other: Person, since: number): Told[] => pushes.filter((one) => one.to === viewer.accountId && one.at >= since)
    .map((one) => ({ at: one.at, what: `PUSH ${bare(one.what, viewer, other)}` }));
  const get = async (viewer: Person, other: Person, url: string) => {
    const reply = await people.send("GET", url, viewer);
    return `${reply.statusCode} ${bare(reply.body, viewer, other)}`;
  };
  const close = async () => {
    await app.close();
    for (const one of pools ? Object.values(pools) : []) if (!one.ended) await one.end();
    await outside.end();
    await suite.close();
    vi.restoreAllMocks();
  };
  return { suite, sql, app, pools, mark, people, outside, services, two, grown, askPractice, bare, listen, pushes, pushedTo, logs, get, close };
}
export type Kit = Awaited<ReturnType<typeof kit>>;
