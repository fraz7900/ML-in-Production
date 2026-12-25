// Probes of T-053 K1 at 3fecd309, round 2. Each test prints what the database answered; the asserted ones hold a promise.
import { inspect } from "node:util";

import { transact } from "../../projects/yaarian/services/backend/src/db.js";
import { deleteExpiredReports } from "../../projects/yaarian/services/backend/src/safety/routes.js";
import { closeReport, openReport, reopenReport, writeStaffLog } from "../../projects/yaarian/services/backend/src/staff/store.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let made = 0;
const A = `acct_${"a".repeat(24)}`;
const B = `acct_${"b".repeat(24)}`;
const sql = async (text: string, args: unknown[] = []) => (await db.pool.query(text, args)).rows;
const run = <T>(f: (c: any) => Promise<T>) => transact(db.pool, f);
const tell = (name: string, value: unknown) => process.stdout.write(`PROBE ${name}: ${JSON.stringify(value)}\n`);
const said = (e: any) => `${e.name} ${e.message} ${e.code ?? "-"}`;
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
async function report(days = 30): Promise<string> {
  const id = `rpt_${String(++made).padStart(24, "p")}`;
  await sql(`INSERT INTO reports (id, reporter, target, context, category, text, created_at, retain_until)
    VALUES ($1, $3, $4, 'profile', 'other', 'SECRET what the reporter wrote', now(), now() + make_interval(days => $2))`, [id, days, A, B]);
  return id;
}
const row = async (id: string) => (await sql("SELECT opened_at, closed_at, closed_by, outcome, note FROM reports WHERE id = $1", [id]))[0];
const lines = async (id: string) => (await sql("SELECT action FROM staff_log WHERE report_id = $1 ORDER BY n", [id])).map((r) => r.action);

// COPY FROM STDIN with the driver's own wire messages.
function copy(client: any, text: string, data: string): Promise<string> {
  return new Promise((resolve) => {
    let failed: any;
    client.query({
      submit(connection: any) { connection.query(text); },
      handleCopyInResponse(connection: any) { connection.sendCopyFromChunk(Buffer.from(data)); connection.endCopyFrom(); },
      handleCommandComplete() {},
      handleError(error: any) { failed = error; resolve(`${error.code} ${error.message}`); },
      handleReadyForQuery() { if (!failed) resolve("ok"); },
      handleRowDescription() {}, handleDataRow() {}, handleEmptyQuery() {}, handlePortalSuspended() {},
    });
  });
}

beforeAll(async () => {
  db = await isolatedDatabase();
  await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, 'q_a', '2026-12-16', true), ($2, 'q_b', '2026-12-16', true)`, [A, B]);
});
afterAll(async () => { await db?.close(); });

it("COPY, many rows, replica mode: number and time come from the database", async () => {
  await sql("INSERT INTO staff_log (staff, action) VALUES ('s1','list')");
  const before = Number((await sql("SELECT max(n) AS n FROM staff_log"))[0].n);
  for (const mode of ["origin", "replica"]) {
    const client: any = await db.pool.connect();
    try {
      await client.query(`SET session_replication_role = ${mode}`);
      tell(`copy ${mode} given n and at`, await copy(client, "COPY staff_log (n, at, staff, action) FROM STDIN",
        "-7\t2020-02-02 00:00:00Z\ts7\tlist\n1\t2020-02-02 00:00:00Z\ts7\tlist\n"));
      tell(`copy ${mode} without`, await copy(client, "COPY staff_log (staff, action) FROM STDIN", "s7\tlist\ns7\tinvite\n"));
      tell(`copy ${mode} both ids`, await copy(client, "COPY staff_log (staff, action, account_id, report_id) FROM STDIN",
        `s7\tban\t${B}\trpt_${"b".repeat(24)}\n`));
      await client.query("RESET session_replication_role");
    } finally { client.release(); }
  }
  await sql("INSERT INTO staff_log (n, at, staff, action) SELECT 1, 'infinity', 's7', 'list' FROM generate_series(1, 5)");
  await sql("INSERT INTO staff_log (n, at, staff, action) VALUES (1, '-infinity', 's7', 'list') ON CONFLICT DO NOTHING");
  await sql(`MERGE INTO staff_log l USING (SELECT 1) x ON false WHEN NOT MATCHED THEN INSERT (n, at, staff, action) VALUES (1, '2020-01-01Z', 's7', 'list')`);
  const [seen] = await sql(`SELECT count(*)::int AS lines, count(DISTINCT n)::int AS numbers, min(n) > $1 AS above,
    bool_and(at > now() - interval '1 minute' AND at < now() + interval '1 minute') AS timed FROM staff_log WHERE staff = 's7'`, [before]);
  tell("all", seen);
  expect(seen).toEqual({ lines: 15, numbers: 15, above: true, timed: true });
  expect(await sql("SELECT 1 FROM (SELECT at < lag(at) OVER (ORDER BY n) AS back FROM staff_log) x WHERE back")).toEqual([]);
});

it("change of a line, once more", async () => {
  for (const [name, statements] of Object.entries({
    onConflict: ["INSERT INTO staff_log (n, staff, action) VALUES (1,'s9','list') ON CONFLICT (n) DO UPDATE SET staff='s9'"],
    mergeUpdate: ["MERGE INTO staff_log l USING (SELECT 1 AS n) s ON l.n=s.n WHEN MATCHED THEN UPDATE SET staff='s9'"],
    mergeDelete: ["MERGE INTO staff_log l USING (SELECT 1 AS n) s ON l.n=s.n WHEN MATCHED THEN DELETE"],
    truncateRestart: ["TRUNCATE staff_log RESTART IDENTITY CASCADE"],
    accountsCascade: ["TRUNCATE accounts CASCADE", "SELECT count(*) > 0 AS kept FROM staff_log"],
    dropSequence: ["DROP SEQUENCE staff_log_n"],
    newlineId: [`INSERT INTO staff_log (staff, action, report_id) VALUES ('s1','refused', 'rpt_${"b".repeat(24)}' || chr(10))`],
    unicodeId: [`INSERT INTO staff_log (staff, action, report_id) VALUES ('s1','refused', 'rpt_${"é".repeat(24)}')`],
  })) tell(`log ${name}`, await attempt(...statements));
});

it("a sequence used up or set back stops the decision with its line", async () => {
  const id = await report();
  const last = (await sql("SELECT last_value FROM staff_log_n"))[0].last_value;
  await sql("SELECT setval('staff_log_n', 9223372036854775807)");
  tell("open, used up", await run((c) => openReport(c, "s1", id)).catch(said));
  expect([(await row(id)).opened_at, await lines(id)]).toEqual([null, []]);
  await sql("SELECT setval('staff_log_n', 1)");
  tell("open, set back", await run((c) => openReport(c, "s1", id)).catch(said));
  expect([(await row(id)).opened_at, await lines(id)]).toEqual([null, []]);
  await sql("SELECT setval('staff_log_n', $1)", [last]);
  expect(await run((c) => openReport(c, "s1", id))).toBe("opened");
});

it("savepoints: the caller's own, an earlier error, a failure that is swallowed", async () => {
  const [a, b, c1, d] = [await report(), await report(), await report(), await report()];
  // The caller's savepoint of the same name, around and undone.
  await run(async (c) => {
    await c.query("SAVEPOINT staff_store");
    await openReport(c, "s1", a);
    await c.query("ROLLBACK TO SAVEPOINT staff_store");
    await openReport(c, "s1", b);
    await c.query("RELEASE SAVEPOINT staff_store");
  });
  expect([(await row(a)).opened_at, await lines(a)]).toEqual([null, []]);
  expect([(await row(b)).opened_at === null, await lines(b)]).toEqual([false, ["open_report"]]);

  // After an earlier error in the same transaction.
  tell("after an earlier error", await run(async (c) => {
    await c.query("SELECT 1/0").catch(() => undefined);
    return openReport(c, "s1", a);
  }).catch(said));

  // Swallowed, then the caller goes on and commits.
  tell("swallowed, goes on", await run(async (c) => {
    await openReport(c, "s1", c1);
    const first = await closeReport(c, "s1", c1, "no_breach", "x".repeat(501)).catch(said);
    const next = await openReport(c, "s1", d).catch(said);
    return [first, next];
  }).catch(said));
  tell("...what was committed", [await row(c1), await lines(c1), await row(d)]);
  expect([(await row(c1)).opened_at, await lines(c1)]).toEqual([null, []]);

  // Swallowed, and the caller goes back to the store's savepoint, or to its own.
  for (const name of ["staff_store", "mine"]) {
    const id = await report();
    tell(`back to ${name}`, await run(async (c) => {
      await c.query("SAVEPOINT mine");
      const first = await openReport(c, "s1", id);
      await c.query("SAVEPOINT mine");
      const failed = await closeReport(c, "Sam", id, "no_breach").catch(said);
      await c.query(`ROLLBACK TO SAVEPOINT ${name}`);
      return [first, failed, await closeReport(c, "s1", id, "no_breach")];
    }).catch(said));
    expect([(await row(id)).outcome, await lines(id)]).toEqual(["no_breach", ["open_report", "close_report"]]);
  }

  // Two calls at once on one client.
  const [e, f] = [await report(), await report()];
  tell("two at once on one client", await run((c) => Promise.all([openReport(c, "s1", e), openReport(c, "s2", f)])).catch(said));
  tell("...left", [await lines(e), await lines(f)]);
  // One of the two fails.
  const [g, h] = [await report(), await report()];
  tell("two at once, one fails", await run((c) => Promise.allSettled([openReport(c, "s1", g), openReport(c, "Sam", h)])).catch(said));
  tell("...left", [await row(g), await lines(g), await row(h), await lines(h)]);
  expect((await row(g)).opened_at === null).toBe((await lines(g)).length === 0);
  expect((await row(h)).opened_at === null).toBe((await lines(h)).length === 0);
});

it("a client error between the change and its line", async () => {
  // The line's INSERT is lost on the client's side (a time-out of the driver), and the caller swallows it and commits.
  const id = await report();
  await run((c) => openReport(c, "s1", id));
  const client: any = await db.pool.connect();
  const lossy = Object.assign(Object.create(client), {
    query: (text: string, args: unknown[]) => text.startsWith("INSERT INTO staff_log") ? Promise.reject(new Error("Query read timeout")) : client.query(text, args),
  });
  await client.query("BEGIN");
  const failed = await closeReport(lossy, "s1", id, "no_breach").catch(said);
  await client.query("COMMIT");
  client.release();
  tell("bare client, line lost, swallowed, committed", { failed, outcome: (await row(id)).outcome, lines: await lines(id) });
  // The same through transact, where the driver's time-out ends the transaction.
  const id2 = await report();
  await run((c) => openReport(c, "s1", id2));
  tell("transact, slow line", await transact(db.pool, async (c) => {
    await c.query("SELECT 1");
    const real = c.query.bind(c);
    (c as any).query = (text: any, args: any) => typeof text === "string" && text.startsWith("INSERT INTO staff_log")
      ? real("SELECT pg_sleep(3)") : real(text, args);
    return closeReport(c, "s1", id2, "no_breach").catch(said);
  }, { statementTimeoutMs: 1000 }).catch(said));
  tell("...left", [(await row(id2)).outcome, await lines(id2)]);
});

it("the fixed error holds nothing of the row", async () => {
  const id = await report();
  await run((c) => openReport(c, "s1", id));
  const failures: Record<string, (c: any) => Promise<unknown>> = {
    long: (c) => closeReport(c, "s1", id, "no_breach", "SECRET".repeat(100)),
    empty: (c) => closeReport(c, "s1", id, "no_breach", ""),
    nul: (c) => closeReport(c, "s1", id, "no_breach", "SECRET\0"),
    staff: (c) => closeReport(c, "SECRET", id, "no_breach"),
    outcome: (c) => closeReport(c, "s1", id, "SECRET" as any),
    line: (c) => writeStaffLog(c, { staff: "s1", action: "ban", accountId: "acct_SECRET" }),
    badDate: (c) => writeStaffLog(c, { staff: "s1", action: "suspend", accountId: B, suspendedUntil: new Date(NaN) }),
    nothing: (c) => writeStaffLog(c, null as any),
    idObject: (c) => openReport(c, "s1", { toPostgres() { throw new Error("SECRET"); } } as any),
  };
  const printed: string[] = [];
  for (const [name, f] of Object.entries(failures)) {
    const error: any = await run(f).catch((e) => e);
    const all = [inspect(error, { showHidden: true, depth: 20 }), String(error), JSON.stringify(error), error.stack, String(error.cause),
      ...Reflect.ownKeys(error).map((key) => `${String(key)}=${inspect(error[key as string])}`)].join("\n");
    printed.push(all);
    tell(`error ${name}`, { said: said(error), keys: Reflect.ownKeys(error), leak: /SECRET|rpt_|acct_|Failing row/.test(all) });
    expect(all).not.toMatch(/SECRET|rpt_|acct_|Failing row/);
  }
  expect((await row(id)).outcome).toBe(null);
});

it("after retention: what is left of a report", async () => {
  const id = await report(-1);
  await run(async (c) => {
    await openReport(c, "s1", id);
    await closeReport(c, "s1", id, "breach_action", "SECRET note");
    await writeStaffLog(c, { staff: "s1", action: "ban", accountId: B, reason: "harassment" });
  });
  await deleteExpiredReports(db.pool);
  const left: string[] = [];
  for (const { t, c } of await sql(`SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema = current_schema()
    AND data_type IN ('text', 'jsonb', 'ARRAY')`)) {
    if ((await sql(`SELECT 1 FROM "${t}" WHERE "${c}"::text LIKE '%' || $1 || '%' OR "${c}"::text LIKE '%SECRET note%'`, [id])).length) left.push(`${t}.${c}`);
  }
  tell("report id or note left in", left);
  expect(left).toEqual(["staff_log.report_id"]);
  tell("lines of one transaction share xmin", await sql(`SELECT l.action, l.account_id IS NOT NULL AS account, l.report_id IS NOT NULL AS report,
    dense_rank() OVER (ORDER BY l.xmin::text) AS tx FROM staff_log l WHERE l.xmin = (SELECT xmin FROM staff_log WHERE action = 'close_report' AND report_id = $1)`, [id]));
});

it("the clock set back, and reopened", async () => {
  const id = await report();
  await sql("UPDATE reports SET opened_at = clock_timestamp() + interval '1 hour' WHERE id = $1", [id]);
  expect(await run((c) => closeReport(c, "s1", id, "no_breach"))).toBe("closed");
  expect(await run((c) => reopenReport(c, "s1", id))).toBe("reopened");
  expect(await run((c) => openReport(c, "s1", id))).toBe("already_opened");
  expect(await run((c) => closeReport(c, "s1", id, "no_breach"))).toBe("closed");
  tell("closed at the opening", (await sql("SELECT closed_at = opened_at AS same FROM reports WHERE id = $1", [id]))[0]);
});

it("eight at once", async () => {
  const id = await report();
  const opens = await Promise.all(Array.from({ length: 8 }, (_, i) => run((c) => openReport(c, `s${i}`, id))));
  const closes = await Promise.all(Array.from({ length: 8 }, (_, i) => run((c) => closeReport(c, `s${i}`, id, "no_breach"))));
  expect(opens.filter((x) => x === "opened")).toHaveLength(1);
  expect(closes.filter((x) => x === "closed")).toHaveLength(1);
  expect(await lines(id)).toHaveLength(9);
});
