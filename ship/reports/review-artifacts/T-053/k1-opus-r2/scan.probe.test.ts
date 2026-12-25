// What the lock scan's rule T-053 sees and does not see at 3fecd309, and whether it refuses something ordinary.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { s0Violations } from "../../projects/yaarian/services/backend/src/lock-sites.js";

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const rules = (file: string, body: string) => {
  const sources = production();
  return s0Violations(sources.set(file, `${sources.get(file)!}\nexport async function extra(db: PoolClient) { ${body} }`)).map(({ rule }) => rule.slice(0, 60));
};
const tell = (name: string, value: string[]) => process.stdout.write(`SCAN ${value.length ? "refused" : "PASSES "} ${name} ${JSON.stringify(value)}\n`);

it("in the store, should be refused", () => {
  for (const [name, body] of Object.entries({
    subqueryLock: 'await db.query("UPDATE reports SET note = (SELECT handle FROM accounts WHERE id = $1 FOR UPDATE) WHERE id = $2");',
    logSelectLock: 'await db.query("INSERT INTO staff_log (staff, action) SELECT $1, $2 FROM accounts FOR UPDATE");',
    second: 'await db.query("SELECT 1 FROM reports WHERE id = $1 FOR NO KEY UPDATE; UPDATE accounts SET status = status");',
    withFirst: 'await db.query("WITH x AS (UPDATE accounts SET status = status RETURNING 1) SELECT 1");',
    deleteReport: 'await db.query("DELETE FROM reports WHERE id = $1");',
    everyReport: 'await db.query("UPDATE reports SET preserved = false");',
    everyReportOr: 'await db.query("UPDATE reports SET note = NULL WHERE true OR id = $1");',
    everyReportOr2: 'await db.query("UPDATE reports SET note = NULL WHERE $1 = $1 OR NOT preserved AND WHERE id = $1");',
    updateFrom: 'await db.query("UPDATE reports SET note = a.handle FROM accounts a WHERE id = $1");',
    advisoryInSet: 'await db.query("UPDATE reports SET note = pg_advisory_xact_lock(1)::text WHERE id = $1");',
    advisoryPlain: 'await db.query("SELECT pg_advisory_xact_lock($1)", [1]);',
    unsetPreserved: 'await db.query("UPDATE reports SET preserved = false WHERE id = $1");',
    truncate: 'await db.query("TRUNCATE reports CASCADE");',
    alter: 'await db.query("ALTER TABLE staff_log DISABLE TRIGGER ALL");',
    lockShort: 'await db.query("LOCK accounts");',
    preserveCall: 'await preserveReport(db, "x");',
    template: 'await db.query(`SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE`, [1]);',
    comment: 'await db.query("/* x */ TRUNCATE reports");',
    paren: 'await db.query("(SELECT 1 FROM accounts FOR UPDATE)");',
    values: 'await db.query("VALUES (1)");',
    logBothById: 'await db.query("INSERT INTO staff_log (staff, action, account_id) VALUES ($1, $2, $3)");',
    setReplica: 'await db.query("SET session_replication_role = replica");',
    pieces: 'const t = "acc" + "ounts"; await db.query("LOCK " + t);',
  })) tell(`store ${name}`, rules("staff/store.ts", body));
});

it("in the store, ordinary", () => {
  for (const [name, body] of Object.entries({
    wordsDo: 'throw new Error("do not close twice");',
    wordsSet: 'const label = "set by staff"; return label;',
    wordsCall: 'const label = "call ended"; return label;',
    wordOutcome: 'const label = "with_reason"; return label;',
    readLine: 'return one(db, "SELECT n FROM staff_log WHERE report_id = $1", [1]);',
    readReport: 'return one(db, "SELECT opened_at FROM reports WHERE id = $1", [1]);',
    rollback: 'await db.query("ROLLBACK TO SAVEPOINT staff_store");',
    otherArgs: 'await db.query("UPDATE reports SET note = $1 WHERE id = $2", [1, 2]);',
    transactCall: 'await db.query("SAVEPOINT staff_store");',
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
    lockOnly: 'await db.query("LOCK TABLE ONLY reports IN SHARE MODE");',
    lockSecond: 'await db.query("LOCK TABLE calls, reports");',
    lockThird: 'await db.query("LOCK public.calls, ONLY accounts *, public.reports IN SHARE MODE");',
    lockSpaced: 'await db.query(`LOCK\n TABLE calls ,\n reports`);',
    lockFourAliased: 'await db.query("LOCK TABLE a, b, c, reports");',
    lockInDo: 'await db.query("DO $$ BEGIN LOCK TABLE calls, reports; END $$");',
    ordinaryLockOther: 'await db.query("LOCK TABLE calls, reports_archive");',
    ordinaryWords: 'throw new Error("cannot lock reports");',
    ordinaryRead: 'await db.query("SELECT 1 FROM reports WHERE id = $1", [1]);',
    ordinaryInsert: 'await db.query("INSERT INTO reports (id) VALUES ($1)", [1]);',
    closeByHand: 'await db.query("UPDATE reports SET closed_at = now(), closed_by = $1, outcome = $2 WHERE id = $3");',
    logByHand: 'await db.query("INSERT INTO staff_log (staff, action) VALUES ($1, $2)");',
  })) tell(`elsewhere ${name}`, rules("safety/routes.ts", body));
});
