// Probes of T-053 K1 (987ee4a7): the staff log and the report functions. Each test prints what the database answered.
import { transact } from "../../projects/yaarian/services/backend/src/db.js";
import { deleteExpiredReports, preserveReport } from "../../projects/yaarian/services/backend/src/safety/routes.js";
import { closeReport, openReport, reopenReport, writeStaffLog } from "../../projects/yaarian/services/backend/src/staff/store.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let made = 0;
const sql = async (text: string, args: unknown[] = []) => (await db.pool.query(text, args)).rows;
const run = <T>(f: (c: any) => Promise<T>) => transact(db.pool, f);
const tell = (name: string, value: unknown) => process.stdout.write(`PROBE ${name}: ${JSON.stringify(value)}\n`);
// What a statement does in a transaction that is always rolled back.
async function attempt(...statements: string[]): Promise<string> {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    let last: any;
    for (const statement of statements) last = await client.query(statement);
    return `ok ${last.command} ${last.rowCount} ${JSON.stringify(last.rows)}`;
  } catch (error: any) {
    return `${error.code} ${error.message}`;
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}
async function report(days = 30, reporter = "acct_a", target = "acct_b"): Promise<string> {
  const id = `rpt_p${++made}`;
  await sql(`INSERT INTO reports (id, reporter, target, context, category, text, created_at, retain_until)
    VALUES ($1, $3, $4, 'profile', 'other', 'what the reporter wrote', now(), now() + make_interval(days => $2))`, [id, days, reporter, target]);
  return id;
}

beforeAll(async () => {
  db = await isolatedDatabase();
  await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
    ('acct_a', 'p_a', '2026-12-16', true), ('acct_b', 'p_b', '2026-12-16', true)`);
});
afterAll(async () => { await db?.close(); });

it("changes of a line", async () => {
  await sql("INSERT INTO staff_log (staff, action) VALUES ('s1','list'),('s1','list')");
  const out: Record<string, string> = {};
  const tries: Record<string, string[]> = {
    update: ["UPDATE staff_log SET staff='s2'"],
    updateNoRow: ["UPDATE staff_log SET staff='s2' WHERE false"],
    updateOnly: ["UPDATE ONLY staff_log SET staff='s2'"],
    delete: ["DELETE FROM staff_log"],
    deleteUsing: ["DELETE FROM staff_log USING accounts"],
    cte: ["WITH d AS (DELETE FROM staff_log RETURNING *) SELECT count(*) FROM d"],
    truncate: ["TRUNCATE staff_log"],
    truncateCascade: ["TRUNCATE staff_log CASCADE"],
    truncateRestart: ["TRUNCATE reports, staff_log RESTART IDENTITY CASCADE"],
    truncateAccountsCascade: ["TRUNCATE accounts CASCADE", "SELECT count(*)::int FROM staff_log"],
    onConflict: ["INSERT INTO staff_log (n, staff, action) OVERRIDING SYSTEM VALUE VALUES (1,'s9','list') ON CONFLICT (n) DO UPDATE SET staff='s9'"],
    mergeUpdate: ["MERGE INTO staff_log l USING (SELECT 1 AS n) s ON l.n=s.n WHEN MATCHED THEN UPDATE SET staff='s9'"],
    mergeDelete: ["MERGE INTO staff_log l USING (SELECT 1 AS n) s ON l.n=s.n WHEN MATCHED THEN DELETE"],
    view: ["CREATE TEMP VIEW v AS SELECT * FROM staff_log", "DELETE FROM v"],
    replicaDelete: ["SET LOCAL session_replication_role = replica", "DELETE FROM staff_log"],
    selectForUpdate: ["SELECT count(*) FROM (SELECT 1 FROM staff_log FOR UPDATE) x"],
    lockTable: ["LOCK TABLE staff_log IN ACCESS EXCLUSIVE MODE"],
    // What only the owner of the table can do.
    disable: ["ALTER TABLE staff_log DISABLE TRIGGER staff_log_no_change", "DELETE FROM staff_log"],
    replaceFunction: ["CREATE OR REPLACE FUNCTION refuse_staff_log_change() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NULL; END'", "DELETE FROM staff_log"],
    rewriteColumn: ["ALTER TABLE staff_log ALTER COLUMN staff TYPE text USING 's9'", "SELECT DISTINCT staff FROM staff_log"],
    rule: ["CREATE RULE r AS ON INSERT TO staff_log DO INSTEAD NOTHING", "INSERT INTO staff_log (staff, action) VALUES ('s1','list')"],
    partOfChild: ["CREATE TABLE staff_log_child () INHERITS (staff_log)", "INSERT INTO staff_log_child (n, staff, action) VALUES (900,'s8','list')",
      "SELECT n::int, staff FROM staff_log WHERE staff='s8'"],
    childDeleted: ["CREATE TABLE staff_log_child () INHERITS (staff_log)", "INSERT INTO staff_log_child (n, staff, action) VALUES (900,'s8','list')",
      "DELETE FROM staff_log_child", "SELECT count(*)::int FROM staff_log WHERE staff='s8'"],
  };
  for (const [name, statements] of Object.entries(tries)) out[name] = await attempt(...statements);
  for (const [name, answer] of Object.entries(out)) tell(`log ${name}`, answer);
});

it("a false number or time", async () => {
  tell("n given", await attempt("INSERT INTO staff_log (n, staff, action) VALUES (77,'s1','list')"));
  tell("n overridden", await attempt("INSERT INTO staff_log (n, staff, action) OVERRIDING SYSTEM VALUE VALUES (-5,'s1','list') RETURNING n::text"));
  tell("time given", await attempt("INSERT INTO staff_log (at, staff, action) VALUES ('2020-02-02T00:00:00Z','s7','ban') RETURNING at", ));
  tell("time given on ban", await attempt("INSERT INTO staff_log (at, staff, action, account_id) VALUES ('2020-02-02T00:00:00Z','s7','ban','acct_b') RETURNING at, staff"));
  tell("time infinity", await attempt("INSERT INTO staff_log (at, staff, action) VALUES ('infinity','s7','list') RETURNING at::text"));
  // A number taken in advance stops the next real line, and with it the decision.
  const id = await report();
  const next = Number((await sql("SELECT max(n)::int + 1 AS n FROM staff_log"))[0].n);
  await sql("INSERT INTO staff_log (n, staff, action) OVERRIDING SYSTEM VALUE SELECT g, 's1', 'list' FROM generate_series($1::int, $1::int + 3) g", [next]);
  const answers = [];
  for (let i = 0; i < 6; i++) answers.push(await run((c) => openReport(c, "s1", id)).catch((e) => `${e.code} ${e.constraint}`));
  tell("open after taken numbers", answers);
});

it("free text in the ids, and a reason or a report where it does not belong", async () => {
  tell("phone in account id", await attempt("INSERT INTO staff_log (staff, action, account_id) VALUES ('s1','ban','acct_15551234567') RETURNING account_id"));
  tell("words in report id", await attempt("INSERT INTO staff_log (staff, action, report_id) VALUES ('s1','refused','rpt_Sam_Smith_lives_at_Elm_Street_5_and_is_a_creep') RETURNING report_id"));
  tell("newline at end", await attempt("INSERT INTO staff_log (staff, action, report_id) VALUES ('s1','refused',E'rpt_a\\n')"));
  tell("staff newline", await attempt("INSERT INTO staff_log (staff, action) VALUES (E's1\\n','list')"));
  for (const action of ["open_report", "close_report", "reopen_report", "preserve", "list", "invite", "refused", "lift", "close_account"]) {
    const about = ["lift", "close_account"].includes(action) ? "account_id" : "report_id";
    const id = ["list", "invite"].includes(action) ? "NULL" : about === "account_id" ? "'acct_b'" : "'rpt_b'";
    tell(`reason on ${action}`, await attempt(`INSERT INTO staff_log (staff, action, ${about}, reason) VALUES ('s1','${action}',${id},'harassment')`));
  }
});

it("D-498: after the report is gone, does the log still say who was reported", async () => {
  const id = await report(-1);
  await run((c) => openReport(c, "s1", id));
  await run((c) => closeReport(c, "s1", id, "breach_action"));
  await writeStaffLog(db.pool, { staff: "s1", action: "suspend", accountId: "acct_b", reportId: id, reason: "harassment", suspendedUntil: new Date("2027-01-01T00:00:00Z") });
  // A false report, acted on against the one who sent it.
  const bad = await report(-1, "acct_a", "acct_b");
  await run((c) => openReport(c, "s1", bad));
  await run((c) => closeReport(c, "s1", bad, "false_report"));
  await writeStaffLog(db.pool, { staff: "s1", action: "ban", accountId: "acct_a", reportId: bad });
  tell("deleted by retention", await deleteExpiredReports(db.pool));
  tell("reports left", await sql("SELECT id FROM reports WHERE id = ANY($1)", [[id, bad]]));
  tell("log says", await sql("SELECT action, account_id, report_id, reason FROM staff_log WHERE report_id = ANY($1) ORDER BY n", [[id, bad]]));
  const other = [];
  for (const { t, c } of await sql(`SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema = current_schema()
    AND data_type = 'text' AND table_name <> 'staff_log'`)) {
    if ((await sql(`SELECT 1 FROM ${t} WHERE ${c} = ANY($1)`, [[id, bad]])).length) other.push(`${t}.${c}`);
  }
  tell("report id elsewhere", other);
});

it("a decision and its line", async () => {
  // The clock of the database stands before the first opening (it was set back).
  const late = await report();
  await sql("UPDATE reports SET opened_at = clock_timestamp() + interval '2 seconds' WHERE id = $1", [late]);
  tell("close with the clock set back", await run((c) => closeReport(c, "s1", late, "no_breach")).catch((e) => ({ code: e.code, constraint: e.constraint, detail: e.detail })));

  // Outside a transaction: each statement by itself.
  const bare = await report();
  await run((c) => openReport(c, "s1", bare));
  await sql("ALTER TABLE staff_log ADD CONSTRAINT p_no_line CHECK (false) NOT VALID");
  const client = await db.pool.connect();
  const said = await closeReport(client, "s1", bare, "no_breach").catch((e) => e.constraint);
  client.release();
  await sql("ALTER TABLE staff_log DROP CONSTRAINT p_no_line");
  tell("no transaction, line refused", { said, row: (await sql("SELECT closed_by, outcome FROM reports WHERE id = $1", [bare]))[0],
    lines: (await sql("SELECT action FROM staff_log WHERE report_id = $1", [bare])).length });

  // Savepoint: the caller goes back, and commits.
  const saved = await report();
  await run(async (c) => { await c.query("SAVEPOINT s"); await openReport(c, "s1", saved); await c.query("ROLLBACK TO s"); });
  tell("savepoint", { row: (await sql("SELECT opened_at FROM reports WHERE id = $1", [saved]))[0], lines: await sql("SELECT 1 FROM staff_log WHERE report_id = $1", [saved]) });

  // Not an s name, a wrong outcome, a note too long: nothing kept.
  const wrong = await report();
  await run((c) => openReport(c, "s1", wrong));
  for (const [name, f] of Object.entries({
    staff: (c: any) => closeReport(c, "Sam", wrong, "no_breach"), outcome: (c: any) => closeReport(c, "s1", wrong, "fine" as any),
    long: (c: any) => closeReport(c, "s1", wrong, "no_breach", "x".repeat(501)), empty: (c: any) => closeReport(c, "s1", wrong, "no_breach", ""),
    emoji500: (c: any) => closeReport(c, "s1", wrong, "no_breach", "\u{1F600}".repeat(500)),
  })) tell(`close ${name}`, await run(f).catch((e) => ({ code: e.code, detail: e.detail })));
  tell("reopen, close again", [await run((c) => reopenReport(c, "s2", wrong)), await run((c) => closeReport(c, "s2", wrong, "passed_on")),
    await sql("SELECT closed_by, outcome, note FROM reports WHERE id = $1", [wrong]), await sql("SELECT staff, action FROM staff_log WHERE report_id = $1 ORDER BY n", [wrong])]);

  // Preserved and closed, preserved again, due.
  const kept = await report();
  await run((c) => openReport(c, "s1", kept));
  await run((c) => closeReport(c, "s1", kept, "passed_on", "to the police"));
  const before = (await sql("SELECT retain_until::text r FROM reports WHERE id=$1", [kept]))[0].r;
  tell("preserve a closed one", await preserveReport(db.pool, kept));
  tell("preserved", (await sql("SELECT preserved, outcome, note, retain_until - preserved_at AS held, $2::text AS was FROM reports WHERE id=$1", [kept, before]))[0]);
  tell("reopen preserved", await run((c) => reopenReport(c, "s1", kept)));
});

it("a report deleted in between, and a report opened while the job runs", async () => {
  const waiters = async () => (await sql(`SELECT count(*)::int n FROM pg_stat_activity WHERE application_name = current_setting('application_name') AND wait_event_type='Lock'`))[0].n;
  // The job holds the row first.
  const a = await report(-1);
  let opened: Promise<unknown>;
  await run(async (c) => {
    await c.query("DELETE FROM reports WHERE NOT preserved AND retain_until <= clock_timestamp()");
    opened = run((d) => openReport(d, "s1", a));
    await expect.poll(waiters).toBe(1);
  });
  tell("open while deleted", [await opened!, await sql("SELECT 1 FROM staff_log WHERE report_id=$1", [a])]);
  // The function holds it first.
  const b = await report(-1);
  let deleted: Promise<unknown>;
  tell("open first", await run(async (c) => {
    const answer = await openReport(c, "s1", b);
    deleted = deleteExpiredReports(db.pool);
    await expect.poll(waiters).toBe(1);
    return answer;
  }));
  tell("job after it", [await deleted!, await sql("SELECT 1 FROM reports WHERE id=$1", [b])]);
  // Preserved while the job waits.
  const d = await report(-1);
  let job: Promise<unknown>;
  await run(async (c) => {
    await c.query("UPDATE reports SET preserved=true, preserved_at=now(), retain_until=now()+interval '8760 hours' WHERE id=$1", [d]);
    job = deleteExpiredReports(db.pool);
    await expect.poll(waiters).toBe(1);
  });
  tell("preserved in between", [await job!, (await sql("SELECT preserved FROM reports WHERE id=$1", [d]))[0]]);
  // Close beside a new report of the same pair, a block's locks and a second report: nobody waits.
  const e = await report();
  await run((c) => openReport(c, "s1", e));
  await run(async (c) => {
    await closeReport(c, "s1", e, "breach_action");
    await run(async (o) => {
      await o.query("SET LOCAL lock_timeout = '300ms'");
      await o.query("SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts");
      await o.query("INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until) VALUES ('rpt_beside','acct_a','acct_b','profile','other',now(),now()+interval '30 days')");
      await o.query("INSERT INTO blocks VALUES ('acct_a','acct_b')");
      await o.query("SELECT 1 FROM accounts FOR UPDATE");
    });
  });
  tell("beside a new report and a block", "no wait");
});

it("eight at once", async () => {
  const id = await report();
  const answers = await Promise.all(Array.from({ length: 8 }, (_, i) => run((c) => openReport(c, `s${i}`, id))));
  const closes = await Promise.all(Array.from({ length: 8 }, (_, i) => run((c) => closeReport(c, `s${i}`, id, "no_breach"))));
  tell("opens", answers.sort());
  tell("closes", closes.sort());
  tell("lines", (await sql("SELECT action, count(*)::int FROM staff_log WHERE report_id=$1 GROUP BY 1 ORDER BY 1", [id])));
  tell("time follows number", await sql("SELECT count(*)::int AS backwards FROM (SELECT at < lag(at) OVER (ORDER BY n) AS b FROM staff_log WHERE report_id=$1) x WHERE b", [id]));
});
