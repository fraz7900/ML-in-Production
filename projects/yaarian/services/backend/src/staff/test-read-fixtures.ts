// T-053 K3a: invented people and reports for the tests of what staff see.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";

import { isolatedDatabase } from "../test-db.js";

export const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
export interface Account { id: string; handle: string }

// Call inside a describe: one database for it, emptied before each test.
export function readFixtures() {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let made = 0;
  let filed = 0;
  const sql = async (text: string, args: unknown[] = []) => (await db.pool.query(text, args)).rows;
  beforeAll(async () => { db = await isolatedDatabase(); }, 40_000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await sql(`ALTER TABLE staff_log DISABLE TRIGGER USER; TRUNCATE accounts, staff_log CASCADE;
      ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_stamp;
      ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_no_change`);
  });

  async function account(line: string | null = null, status = "active"): Promise<Account> {
    const id = newOpaqueId("acct");
    const handle = `h${++made}_${id.slice(-6).replace(/[^A-Za-z]/g, "x")}`; // DisplayHandle: no "-", few digits
    await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult, line_id, status, closed_at, interests)
      VALUES ($1, $2, '2026-12-16', true, $3, $4, $5, '{music}')`,
    [id, handle, line, status, status === "closed" ? new Date() : null]);
    return { id, handle };
  }
  async function report(by: Account, about: Account, fields: Record<string, unknown> = {}) {
    // Never the same default time twice: reports are listed by time, then by their random id.
    filed = Math.max(filed + 1, ago(1).getTime());
    const row = { id: newOpaqueId("rpt"), reporter: by.id, target: about.id, context: "profile", category: "other",
      created_at: new Date(filed), retain_until: ago(-700), ...fields };
    const keys = Object.keys(row);
    await sql(`INSERT INTO reports (${keys.join()}) VALUES (${keys.map((_, i) => `$${i + 1}`).join()})`, Object.values(row));
    return row.id;
  }
  async function friends(a: Account, b: Account, removed = false) {
    const id = newOpaqueId("fshp");
    const [first, second] = [a.id, b.id].sort();
    await sql("INSERT INTO friendships (id, account_a, account_b, since, removed_at) VALUES ($1, $2, $3, $4, $5)",
      [id, first, second, ago(48), removed ? ago(1) : null]);
    return id;
  }
  return {
    get pool() { return db.pool; },
    get url() { return db.config.DATABASE_URL; },
    sql, account, report, friends,
    lines: () => sql("SELECT action, report_id FROM staff_log ORDER BY n"),
    block: (a: Account, b: Account) => sql("INSERT INTO blocks VALUES ($1, $2)", [a.id, b.id]),
    // Every answer of `answers` fails while no log line can be committed.
    async withFailingCommit(check: () => Promise<void>) {
      await sql(`CREATE FUNCTION fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no'; END $$;
        CREATE CONSTRAINT TRIGGER fail_commit AFTER INSERT ON staff_log DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION fail_commit()`);
      try {
        await check();
      } finally {
        await sql("DROP TRIGGER fail_commit ON staff_log; DROP FUNCTION fail_commit()");
      }
    },
    async shown<T>(answer: Promise<{ answer: string; view?: T }>): Promise<T> {
      const result = await answer;
      expect(result.answer).toBe("shown");
      return result.view!;
    },
  };
}
