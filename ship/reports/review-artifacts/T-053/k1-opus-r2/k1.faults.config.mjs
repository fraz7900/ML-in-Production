// Round 2 of T-053 K1 at 3fecd309: each fault is its own project, planted while a module (or the migration) loads.
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const READ = 'await db.query(await readFile(new URL(file, directory), "utf8"));';
const STORE = ["src/staff/store.test.ts"];
const SCAN = ["src/lock-sites.staff.test.ts"];
const sql = (from, to) => ({ tests: STORE, sql: true, from, to });
const ts = (from, to) => ({ tests: STORE, file: "staff/store.ts", from, to });
const scan = (from, to) => ({ tests: SCAN, file: "lock-sites.ts", from, to });

const FAULTS = {
  "number-kept-if-given": sql("NEW.n := nextval(format('%I.staff_log_n', TG_TABLE_SCHEMA)::regclass);",
    "NEW.n := COALESCE(NEW.n, nextval(format('%I.staff_log_n', TG_TABLE_SCHEMA)::regclass));"),
  "number-kept-if-above-zero": sql("NEW.n := nextval(format('%I.staff_log_n', TG_TABLE_SCHEMA)::regclass);",
    "IF NEW.n IS NULL OR NEW.n < 1 THEN NEW.n := nextval(format('%I.staff_log_n', TG_TABLE_SCHEMA)::regclass); END IF;"),
  "time-kept-if-given": sql("NEW.at := clock_timestamp();", "NEW.at := COALESCE(NEW.at, clock_timestamp());"),
  "time-of-the-transaction": sql("NEW.at := clock_timestamp();", "NEW.at := now();"),
  "stamp-not-in-replica": sql("ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_stamp;", ""),
  "refused-takes-both": sql("WHEN action = 'refused' THEN account_id IS NULL OR report_id IS NULL", "WHEN action = 'refused' THEN true"),
  "close-account-takes-both": sql("WHEN action IN ('suspend', 'ban', 'lift', 'close_account') THEN account_id IS NOT NULL AND report_id IS NULL",
    "WHEN action IN ('suspend', 'ban', 'lift') THEN account_id IS NOT NULL AND report_id IS NULL WHEN action = 'close_account' THEN account_id IS NOT NULL"),
  "preserve-takes-an-account": sql("WHEN action IN ('open_report', 'close_report', 'reopen_report', 'preserve') THEN account_id IS NULL AND report_id IS NOT NULL",
    "WHEN action IN ('open_report', 'close_report', 'reopen_report') THEN account_id IS NULL AND report_id IS NOT NULL WHEN action = 'preserve' THEN report_id IS NOT NULL"),
  "reason-on-refused": sql("(action IN ('suspend', 'ban')\n    AND reason", "(action IN ('suspend', 'ban', 'refused')\n    AND reason"),
  "account-id-longer": sql("'^acct_[A-Za-z0-9_-]{24}$'", "'^acct_[A-Za-z0-9_-]{24,64}$'"),
  "report-id-longer": sql("'^rpt_[A-Za-z0-9_-]{24}$'", "'^rpt_[A-Za-z0-9_-]{24,64}$'"),
  "no-truncate-guard": sql("BEFORE UPDATE OR DELETE OR TRUNCATE", "BEFORE UPDATE OR DELETE"),
  "no-savepoint": { tests: STORE, file: "staff/store.ts", edits: [['    await db.query("SAVEPOINT staff_store");\n', ""], ['    await db.query("RELEASE SAVEPOINT staff_store");\n', ""]] },
  "no-release": ts('    await db.query("RELEASE SAVEPOINT staff_store");\n', ""),
  "error-has-the-cause": ts('throw new StaffStoreError(outside ? "staff_store_needs_transaction" : "staff_store_failed");',
    'throw Object.assign(new StaffStoreError(outside ? "staff_store_needs_transaction" : "staff_store_failed"), { cause: error });'),
  "error-has-the-detail-hidden": ts('throw new StaffStoreError(outside ? "staff_store_needs_transaction" : "staff_store_failed");',
    'throw Object.defineProperty(new StaffStoreError(outside ? "staff_store_needs_transaction" : "staff_store_failed"), "detail", { value: (error as { detail?: string }).detail, enumerable: false });'),
  "log-line-not-wrapped": ts("return inCaller(db, () => addLine(db, entry));", "return addLine(db, entry);"),
  "clock-not-minded": ts("GREATEST(clock_timestamp(), opened_at)", "clock_timestamp()"),
  "scan-first-table-only": scan("(?:[\\w.]+\\s*\\*?\\s*,\\s*(?:ONLY\\s+)?)*", ""),
  "scan-end-open": scan("\\([$\\d, ]+\\))$/i;", "\\([$\\d, ]+\\))/i;"),
  "scan-preserve-not-seen": scan("/\\bpreserveReport\\b|", "/"),
  "scan-update-any-where": scan("(?:(?!\\bSELECT\\b).)* WHERE id = \\$1|", ".*|"),
};

const plant = (name) => ({
  name: `k1-r2-${name}`, enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    const fault = FAULTS[name];
    if (file !== (fault.sql ? "db.ts" : fault.file)) return undefined;
    const edits = fault.sql ? [[READ, `{ let text = await readFile(new URL(file, directory), "utf8");
      if (file.startsWith("037")) { if (text.split(${JSON.stringify(fault.from)}).length !== 2) throw new Error("FAULT NOT APPLIED");
        text = text.replace(${JSON.stringify(fault.from)}, () => ${JSON.stringify(fault.to)}); process.stderr.write("APPLIED ${name} 037\\n"); }
      await db.query(text); }`]] : fault.edits ?? [[fault.from, fault.to]];
    let changed = code;
    for (const [from, to] of edits) {
      if (changed.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    process.stderr.write(`APPLIED ${name} ${file}\n`);
    return { code: changed, map: null };
  },
});

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache/faults`,
  test: {
    projects: Object.entries(FAULTS).map(([name, { tests }]) => ({
      root: BACKEND, plugins: [plant(name)],
      test: { name: `fault-${name}`, include: tests, testTimeout: 15_000, hookTimeout: 40_000, fsModuleCache: false },
    })),
  },
};
