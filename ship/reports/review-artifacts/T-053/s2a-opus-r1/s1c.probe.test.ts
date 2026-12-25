// Probes of T-053 S1c on the unchanged server.
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PairLockScenario, type Role, type User } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

describe("S1c", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let api: Role;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    s = new PairLockScenario(suite);
    api = s.role("api");
  });
  afterAll(async () => { await s.finish(); await suite.close(); });
  const person = async () => (await s.users(1))[0]!;
  const read = async (who: User) => {
    const reply = await s.send(api, "GET", "/v1/account/status", who);
    return [reply.statusCode, reply.json()];
  };
  const SUSPEND = "UPDATE accounts SET status = 'suspended', suspended_until = now() + interval '7 days', status_reason = 'rules' WHERE id = $1";
  const BAN = "UPDATE accounts SET status = 'banned', suspended_until = NULL WHERE id = $1";
  const LIFT = "UPDATE accounts SET status = 'active', suspended_until = NULL, status_reason = NULL WHERE id = $1";
  const run = (sql: string, who: User) => suite.pool.query(sql, [who.accountId]).then((done) => `${done.rowCount} row`, (error: { code: string }) => error.code);

  it("every stored end can be said: edges, microseconds, a connection in another time zone", async () => {
    const who = await person();
    const seen: unknown[] = [];
    for (const end of ["2020-01-01T00:00:00Z", "2020-01-01T00:00:00.0004Z", "9999-12-31T23:59:59.999999Z", "9999-12-31T23:59:59.9995Z", "2026-12-30T10:00:00.123456+05:30"]) {
      await suite.pool.query("UPDATE accounts SET status = 'suspended', suspended_until = $2 WHERE id = $1", [who.accountId, end]);
      seen.push([end, await read(who)]);
    }
    console.log("P1", JSON.stringify(seen));
    for (const [, answer] of seen as [string, [number]][]) expect(answer[0]).toBe(200);
    const url = new URL(suite.config.DATABASE_URL);
    url.searchParams.set("options", `${url.searchParams.get("options") ?? ""} -c timezone=Pacific/Auckland`);
    const away = new Pool({ connectionString: url.href });
    try {
      await suite.pool.query("UPDATE accounts SET suspended_until = '9999-12-31T23:59:59.999Z' WHERE id = $1", [who.accountId]);
      const { rows } = await away.query("SELECT suspended_until AS until, current_setting('timezone') AS zone FROM accounts WHERE id = $1", [who.accountId]);
      console.log("P1 zone", rows[0].zone, String(rows[0].until?.toISOString?.() ?? rows[0].until));
    } finally { await away.end(); }
  });

  it("the README's statements from every status, also a closed account", async () => {
    const seen: Record<string, unknown> = {};
    for (const [from, prepare] of [["active", []], ["suspended", [SUSPEND]], ["banned", [SUSPEND, BAN]]] as const) {
      for (const [name, sql] of [["suspend", SUSPEND], ["ban", BAN], ["lift", LIFT]] as const) {
        const who = await person();
        for (const step of prepare) await run(step, who);
        seen[`${from} -> ${name}`] = [await run(sql, who), await read(who)];
      }
    }
    for (const [name, sql] of [["suspend", SUSPEND], ["ban", BAN], ["lift", LIFT]] as const) {
      const who = await person();
      await suite.pool.query(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(),
        line_id = COALESCE(line_id, gen_random_uuid()), install_hash = NULL, install_id = NULL WHERE id = $1`, [who.accountId]);
      seen[`closed -> ${name}`] = [await run(sql, who), await read(who)];
    }
    console.log("P2", JSON.stringify(seen, null, 1));
  });
});
