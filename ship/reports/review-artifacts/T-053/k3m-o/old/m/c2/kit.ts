// A server with the gate off (people are made through the routes), one with the gate on over the same database, a pool as
// "the command", a stand-in terminal whose answers may first do something else, and a proxy that fails at a chosen statement.
import { randomUUID } from "node:crypto";
import { connect, createServer, type AddressInfo } from "node:net";

import { INVITATION_HEADER, RegisterResponse } from "@yaarian/shared";
import type { Pool } from "pg";
import { vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { decisionsOn, type Decisions, type DecisionProgress } from "@src/staff/decisions.js";
import { runMenu } from "@src/staff/menu.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

export type { Person };
export const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const say = (name: string, value: unknown) =>
  process.stderr.write(`${name} ${typeof value === "string" ? value : JSON.stringify(value, null, 1)}\n`);
export type Typed = string | (() => Promise<string>);
export type Fault = "drop before" | "drop after" | "answer never";

export async function kit() {
  if (process.env.YAARIAN_TEST_DATABASE !== "yaarian_k3mo_test") throw new Error("not the reviewer's database");
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const suite = await isolatedDatabase();
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const logs: string[] = [];
  const open = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
    log: (line: string) => { logs.push(line); } });
  await open.ready();
  const gated = buildApp({ config: { ...suite.config, INVITATION_REQUIRED: true }, pool: suite.pool, redisPrefix: suite.redisPrefix,
    media: idleMedia, log: (line: string) => { logs.push(line); } });
  await gated.ready();
  const people = callPeople(open, suite.pool);
  const command = createAppPool(suite.config.DATABASE_URL, 2);

  let n = 0;
  const register = (header: string | undefined, handle = `anew_${"abcdefghij"[n % 10]}${++n % 1000}`) => gated.inject({ method: "POST", url: "/v1/accounts",
    payload: { installId: randomUUID(), handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true },
    ...(header === undefined ? {} : { headers: { [INVITATION_HEADER]: header } }) });
  const joined = async (header: string, handle?: string): Promise<Person> => {
    const reply = await register(header, handle);
    if (reply.statusCode !== 201) throw new Error(`register ${reply.statusCode} ${reply.body}`);
    return RegisterResponse.parse(reply.json());
  };
  const profile = (...who: Person[]) => sql(`UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now()
    WHERE id = ANY($1)`, [who.map((one) => one.accountId)]);
  const friends = async (a: Person, b: Person) => {
    const request = await people.askFriend(a, b);
    await people.send("POST", `/v1/friend-requests/${request.id}/actions`, b, { requestId: request.id, action: "accept" });
  };
  const status = async (id: string) => (await sql("SELECT status FROM accounts WHERE id = $1", [id]))[0]?.status as string;
  const lines = () => sql("SELECT staff, action, account_id, report_id FROM staff_log ORDER BY n");

  async function stand(answers: Typed[], { account, act, pool = command, width = 80, onDecision }: { account?: string;
    act?: Partial<Decisions>; pool?: Pool; width?: number; onDecision?: (state: DecisionProgress) => void } = {}) {
    const printed: string[] = [];
    await runMenu({ pool, reader: { staff: "s1", ...account && { account } }, retentionDays: 30, adultsOnly: false, onDecision,
      act: { ...decisionsOn(pool, "s1"), ...act }, terminal: {
        width: () => width, print: (out) => { printed.push(...out); }, clear: () => { printed.push("<clear>"); },
        ask: async (prompt) => {
          const next = answers.shift();
          if (next === undefined) return prompt === "> " ? "q" : "b";
          const answer = typeof next === "string" ? next : await next();
          printed.push(`${prompt}[${answer}]`);
          return answer;
        },
      } });
    return printed;
  }
  const codeOf = (printed: string[]) => {
    const at = printed.findIndex((line) => line.startsWith("Invitation code ("));
    return at === -1 ? undefined : printed[at + 1]!;
  };

  // A database that is lost at one statement of the command.
  async function through(fault: Fault, text: string) {
    const target = new URL(suite.config.DATABASE_URL);
    let [armed, hit] = [false, false];
    let skip = 0;
    const server = createServer((client) => {
      const upstream = connect(Number(target.port || 5432), target.hostname);
      let mute = false;
      client.on("error", () => undefined);
      upstream.on("error", () => undefined);
      client.on("data", (data) => {
        if (armed && !hit && data.includes(text) && skip-- <= 0) {
          hit = true;
          if (fault === "drop before") { client.destroy(); upstream.destroy(); return; }
          mute = true;
          upstream.write(data);
          if (fault === "drop after") setTimeout(() => { client.destroy(); upstream.destroy(); }, 200);
          return;
        }
        upstream.write(data);
      });
      upstream.on("data", (data) => { if (!mute) client.write(data); });
      client.on("close", () => upstream.destroy());
      upstream.on("close", () => client.destroy());
    });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    const url = new URL(target);
    url.hostname = "127.0.0.1";
    url.port = String((server.address() as AddressInfo).port);
    const pool = createAppPool(url.href, 2);
    return { pool, url: url.href, arm: (after = 0) => { armed = true; skip = after; }, hit: () => hit,
      end: async () => { await pool.end().catch(() => undefined); server.close(); } };
  }
  const close = async () => {
    await open.close();
    await gated.close();
    await command.end();
    if (!suite.pool.ended) await suite.close();
    vi.restoreAllMocks();
  };
  return { suite, sql, open, gated, people, command, logs, register, joined, profile, friends, status, lines, stand, codeOf, through, close };
}
export type Kit = Awaited<ReturnType<typeof kit>>;
