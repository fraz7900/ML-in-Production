// What the lock scan's new rule (T-053) sees and does not see.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { s0Violations } from "../../projects/yaarian/services/backend/src/lock-sites.js";

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const rules = (file: string, body: string) => {
  const sources = production();
  return s0Violations(sources.set(file, `${sources.get(file)!}\nexport async function extra(db: PoolClient) { ${body} }`)).map(({ rule }) => rule);
};
const tell = (name: string, value: unknown) => process.stdout.write(`PROBE ${name}: ${JSON.stringify(value)}\n`);

it("in the store", () => {
  for (const [name, body] of Object.entries({
    subqueryLock: 'await db.query("UPDATE reports SET note = (SELECT handle FROM accounts WHERE id = $1 FOR UPDATE) WHERE id = $2");',
    logSelectLock: 'await db.query("INSERT INTO staff_log (staff, action) SELECT $1, $2 FROM accounts FOR UPDATE");',
    allReports: 'await db.query("SELECT 1 FROM reports WHERE id = $1 FOR NO KEY UPDATE OF accounts");',
    second: 'await db.query("SELECT 1 FROM reports WHERE id = $1 FOR NO KEY UPDATE; UPDATE accounts SET status = status");',
    withFirst: 'await db.query("WITH x AS (UPDATE accounts SET status = status RETURNING 1) SELECT 1");',
    deleteReport: 'await db.query("DELETE FROM reports WHERE id = $1");',
    everyReport: 'await db.query("UPDATE reports SET preserved = false");',
    truncate: 'await db.query("TRUNCATE reports CASCADE");',
    alter: 'await db.query("ALTER TABLE staff_log DISABLE TRIGGER ALL");',
    lockShort: 'await db.query("LOCK accounts");',
    preserveCall: 'await preserveReport(db, "x");',
    change: 'await change(db, async () => {});',
    template: 'await db.query(`SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE`, [1]);',
  })) tell(`store ${name}`, rules("staff/store.ts", body));
});

it("elsewhere", () => {
  for (const [name, body] of Object.entries({
    forShare: 'await db.query("SELECT 1 FROM reports FOR SHARE");',
    quoted: "await db.query('SELECT 1 FROM \"reports\" FOR UPDATE');",
    schema: 'await db.query("SELECT 1 FROM public.reports FOR UPDATE");',
    lower: 'await db.query("select 1 from reports for update");',
    join: 'await db.query("SELECT 1 FROM accounts a, reports r WHERE a.id = r.target FOR UPDATE OF r");',
    subquery: 'await db.query("SELECT 1 FROM (SELECT id FROM reports FOR UPDATE) x");',
    lockMode: 'await db.query("LOCK TABLE ONLY reports IN SHARE MODE");',
    lockSecond: 'await db.query("LOCK TABLE calls, reports");',
    update: 'await db.query("UPDATE reports SET note = NULL");',
    closeByHand: 'await db.query("UPDATE reports SET closed_at = now(), closed_by = $1, outcome = $2 WHERE id = $3");',
    logByHand: 'await db.query("INSERT INTO staff_log (at, staff, action) VALUES ($1, $2, $3)");',
  })) tell(`elsewhere ${name}`, rules("safety/routes.ts", body));
});
