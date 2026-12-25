// What the probes share: a real server (routes only), people who register, and a pool as "the command".
// The database is the one of YAARIAN_TEST_DATABASE.
import { createHash, randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse, newOpaqueId } from "@yaarian/shared";
import { vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

export const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const say = (name: string, value: unknown) => process.stderr.write(`${name} ${JSON.stringify(value, null, 1)}\n`);
export const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);

export async function kit() {
  if (process.env.YAARIAN_TEST_DATABASE !== "yaarian_k3a_opus") throw new Error("not the reviewer's database");
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  const suite = await isolatedDatabase();
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  await app.ready();
  const people = callPeople(app, suite.pool);
  const command = createAppPool(suite.config.DATABASE_URL, 2);

  // The phone of `who` registers again under `handle`, as after a reinstallation.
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
  // Through the route; gives the id of the stored report.
  async function report(by: Person, about: Person, body: object = {}): Promise<string> {
    const before = (await sql("SELECT id FROM reports")).map((row) => row.id as string);
    const reply = await people.send("POST", "/v1/reports", by,
      { targetAccountId: about.accountId, context: "profile", category: "other", ...body });
    if (reply.statusCode !== 204) throw new Error(`report ${reply.statusCode} ${reply.body}`);
    return (await sql("SELECT id FROM reports WHERE id <> ALL($1)", [before]))[0].id as string;
  }
  // Without the route, for many or odd ones.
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
  const lines = () => sql("SELECT action, report_id, account_id FROM staff_log ORDER BY n");
  const close = async () => {
    await app.close();
    await command.end();
    if (!suite.pool.ended) await suite.close();
    vi.restoreAllMocks();
  };
  return { suite, sql, app, people, command, reinstall, report, rawReport, friends, lines, close };
}
export type Kit = Awaited<ReturnType<typeof kit>>;
