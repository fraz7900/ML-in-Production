// What the probes share: a real server (routes only), people who register, a pool as "the command", and a stand-in terminal
// whose answers may first do something else (another reader, the person). The database is YAARIAN_TEST_DATABASE.
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse, newOpaqueId } from "@yaarian/shared";
import { vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Decisions } from "@src/staff/decisions.js";
import { runMenu } from "@src/staff/menu.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";
import type { Pool } from "pg";

// Not there yet at the head of K3b1.
const DECISIONS = new URL("../../../../../projects/yaarian/services/backend/src/staff/decisions.ts", import.meta.url).pathname;
export const { decisionsOn } = (existsSync(DECISIONS) ? await import(/* @vite-ignore */ DECISIONS)
  : { decisionsOn: () => ({}) }) as { decisionsOn: (pool: Pool, staff: string) => Decisions };
export const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const say = (name: string, value: unknown) =>
  process.stderr.write(`${name} ${typeof value === "string" ? value : JSON.stringify(value)}\n`);
export const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
export const RULES = { reason: "rules", until: "until_lifted" } as const;
export type Typed = string | (() => Promise<string>);

export async function kit() {
  if (process.env.YAARIAN_TEST_DATABASE !== "yaarian_k3mo_test") throw new Error("not the reviewer's database");
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const suite = await isolatedDatabase();
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  await app.ready();
  const people = callPeople(app, suite.pool);
  const command = createAppPool(suite.config.DATABASE_URL, 2);
  const services = { pool: suite.pool, delivery: new Delivery(undefined) };

  async function reinstall(who: Person, handle: string): Promise<Person> {
    const installId = randomUUID();
    await sql("UPDATE accounts SET install_hash = $2 WHERE id = $1",
      [who.accountId, createHash("sha256").update(installId).digest("hex")]);
    const payload = { installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true };
    const first = await app.inject({ method: "POST", url: "/v1/accounts", payload });
    const value = first.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()];
    const reply = value === undefined ? first : await app.inject({ method: "POST", url: "/v1/accounts", payload,
      headers: { [CLOSE_ACCOUNT_HEADER]: String(value) } });
    if (reply.statusCode >= 300) throw new Error(`reinstall ${reply.statusCode} ${reply.body}`);
    return RegisterResponse.parse(reply.json());
  }
  async function report(by: Person, about: Person, body: object = {}): Promise<string> {
    const before = (await sql("SELECT id FROM reports")).map((row) => row.id as string);
    const reply = await people.send("POST", "/v1/reports", by,
      { targetAccountId: about.accountId, context: "profile", category: "other", ...body });
    if (reply.statusCode !== 204) throw new Error(`report ${reply.statusCode} ${reply.body}`);
    return (await sql("SELECT id FROM reports WHERE id <> ALL($1)", [before]))[0].id as string;
  }
  async function rawReport(by: string, about: string, fields: Record<string, unknown> = {}): Promise<string> {
    const row = { id: newOpaqueId("rpt"), reporter: by, target: about, context: "profile", category: "other", created_at: ago(1),
      retain_until: ago(-700), ...fields };
    const keys = Object.keys(row);
    await sql(`INSERT INTO reports (${keys.join()}) VALUES (${keys.map((_, i) => `$${i + 1}`).join()})`, Object.values(row));
    return row.id;
  }
  async function friends(a: Person, b: Person): Promise<string> {
    const request = await people.askFriend(a, b);
    await people.send("POST", `/v1/friend-requests/${request.id}/actions`, b, { requestId: request.id, action: "accept" });
    return (await sql("SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2 AND removed_at IS NULL",
      [a.accountId, b.accountId].sort()))[0].id as string;
  }
  const remove = async (who: Person) => {
    const reply = await people.send("DELETE", "/v1/account", who);
    if (reply.statusCode !== 200) throw new Error(`delete ${reply.statusCode} ${reply.body}`);
  };
  const lines = () => sql("SELECT staff, action, report_id, account_id, reason FROM staff_log ORDER BY n");
  const decided = async () => (await lines()).filter((line) => !["list", "open_report"].includes(line.action))
    .map((line) => `${line.staff} ${line.action}${line.reason ? ` ${line.reason}` : ""}`);
  const row = async (id: string) =>
    (await sql("SELECT status, status_reason AS reason, suspended_until AS until FROM accounts WHERE id = $1", [id]))[0];
  // Empties what a list shows, so that each probe has its own first page.
  const empty = async () => {
    await sql("DELETE FROM reports WHERE NOT preserved");
    await sql("UPDATE accounts SET status = 'active', status_reason = NULL, suspended_until = NULL WHERE status IN ('suspended', 'banned')");
  };

  interface Options { account?: string; adultsOnly?: boolean; act?: Partial<Decisions>; pool?: Pool; width?: number }
  async function stand(answers: Typed[], { account, adultsOnly = false, act, pool = command, width = 80 }: Options = {}) {
    const printed: string[] = [];
    await runMenu({ pool, reader: { staff: "s1", ...account && { account } }, retentionDays: 30, adultsOnly,
      act: { ...decisionsOn(pool, "s1"), ...act }, terminal: {
        width: () => width, print: (out) => { printed.push(...out); }, clear: () => { printed.push("<clear>"); },
        ask: async (prompt) => {
          const next = answers.shift();
          if (next === undefined) throw new Error(`asked once more than expected: ${prompt}\n${printed.join("\n")}`);
          const answer = typeof next === "string" ? next : await next();
          printed.push(`${prompt}[${answer}]`);
          return answer;
        },
      } });
    if (answers.length) throw new Error(`answers left ${answers.length}\n${printed.join("\n")}`);
    return printed;
  }
  const close = async () => {
    await app.close();
    await command.end();
    if (!suite.pool.ended) await suite.close();
    vi.restoreAllMocks();
  };
  return { suite, sql, app, people, command, services, reinstall, report, rawReport, friends, remove, lines, decided, row, empty,
    stand, close };
}
export type Kit = Awaited<ReturnType<typeof kit>>;
