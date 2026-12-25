// Fresh Opus, round 1 of T-052 E2b at a405dccc. "wire-old" loads the four files of ee828a18 in place of the new ones; every
// fault is its own project, planted while a module loads, with its own plugin name. No tracked file changes.
import { readFileSync } from "node:fs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

const ALONE = ["src/auth/close-account.test.ts"];
const AUTH = ["src/auth/close-account.test.ts", "src/auth/replace.test.ts"];
const one = (file, from, to, tests = ALONE) => ({ tests, edits: [[file, from, to]] });
const closing = (from, to, tests) => one("auth/close-account.ts", from, to, tests);

const WAIT_CHECK = `  if (heldCall === "wait" && hasLockBudget(db)) throw new Error("a closing that waits for a call runs without a lock budget");\n`;
const SIGN_INS = `  await db.query("DELETE FROM sessions WHERE account_id = $1", [accountId]);\n`;
const KEY_CHECK = `  if (key.db !== db) throw new Error("an account key closes only in the transaction that took it");\n`;

const FAULTS = {
  // The five of F-T-052-65 again.
  "65-time-before-the-wait": closing("await dbNow(db), {", "(await one<{ now: Date }>(db, \"SELECT now() AS now\"))!.now, {"),
  "65-nothing-matched-goes-on": closing("  if (!closed) return undefined;\n", `  if (!closed) { await endCallOf(tx, accountId, heldCall); await endRequestsOf(db, deliver, delivery, accountId); return undefined; }\n`),
  "65-not-closed-leaves-banned": closing("THEN status <> 'closed'", "THEN status IN ('active', 'suspended')"),
  "65-every-error-is-a-503": closing("if (WAIT_OVER.has(String((error as { code?: unknown } | null)?.code))) throw", "throw"),
  "65-zero-means-shortest": closing("NULLIF((SELECT setting::int FROM pg_settings WHERE name = '${name}'), 0)", "(SELECT setting::int FROM pg_settings WHERE name = '${name}')"),
  // The key.
  "key-not-compared": closing(KEY_CHECK, ""),
  "key-compared-after-the-sign-ins": { tests: ALONE, edits: [["auth/close-account.ts", KEY_CHECK, ""], ["auth/close-account.ts", SIGN_INS, `${SIGN_INS}${KEY_CHECK}`]] },
  "key-without-the-lock": one("db.ts", `"SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [id]);\n  return`, `"SELECT lock_seq FROM accounts WHERE id = $1", [id]);\n  return`, AUTH),
  "key-shared": one("db.ts", `"SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts`, `"SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts`, AUTH),
  "key-for-nobody": one("db.ts", "return rows.length > 0 ? new AccountKey(id, db) : undefined;", "return new AccountKey(id, db);", AUTH),
  // The end of a suspension.
  "over-end-not-asked": closing("THEN status = 'suspended' AND suspended_until <= clock_timestamp()", "THEN status = 'suspended'"),
  "over-clock-of-the-transaction": closing("AND suspended_until <= clock_timestamp()", "AND suspended_until <= now()"),
  "over-clock-of-the-statement": closing("AND suspended_until <= clock_timestamp()", "AND suspended_until <= statement_timestamp()"),
  "over-endless-counts-as-over": closing("AND suspended_until <= clock_timestamp()", "AND COALESCE(suspended_until, '-infinity') <= clock_timestamp()"),
  "over-turned-round": closing("AND suspended_until <= clock_timestamp()", "AND suspended_until > clock_timestamp()"),
  // The three wishes.
  "missing-matches": closing("AND profile_set::text = $2 END", "AND (profile_set::text = $2 OR $2 = 'undefined') END"),
  "null-matches": closing("AND profile_set::text = $2 END", "AND (profile_set::text = $2 OR $2 = 'null') END"),
  "profile-not-compared": closing("AND profile_set::text = $2 END", "AND $2 IS NOT NULL END", AUTH),
  "replace-any-not-closed": one("auth/replace.ts", "onlyIf: { activeWithProfileSet: old.profile_set }", `onlyIf: "not-closed"`, AUTH),
  // The budget.
  "budget-not-asked": closing(WAIT_CHECK, ""),
  "budget-not-marked": one("budget.ts", "  budgeted.add(bounded);\n", ""),
  "budget-raw-marked-too": one("budget.ts", "  budgeted.add(bounded);\n", "  budgeted.add(bounded);\n  budgeted.add(client);\n"),
  "budget-asked-after-the-row": { tests: ALONE, edits: [["auth/close-account.ts", WAIT_CHECK, ""], ["auth/close-account.ts", "  if (!closed) return undefined;\n", `  if (!closed) return undefined;\n${WAIT_CHECK}`]] },
  "budget-refused-for-skip-too": closing(`if (heldCall === "wait" && hasLockBudget(db))`, "if (hasLockBudget(db))", AUTH),
  // The replacement.
  "replace-without-the-account-key": one("auth/replace.ts", "  if (!key || old?.id !== found.id) throw new Restart();", "  if (!key) throw new Restart();", AUTH),
};

const plant = (name) => ({
  name: `planted-fault-e2b-${name}`, enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    let changed = code;
    for (const [target, from, to] of FAULTS[name].edits) {
      if (target !== file) continue;
      if (changed.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    if (changed === code) return undefined;
    process.stderr.write(`APPLIED ${name} ${file}\n`);
    return { code: changed, map: null };
  },
});
const OLD = { "auth/replace.ts": "replace.old.ts", "auth/close-account.ts": "close-account.old.ts", "db.ts": "db.old.ts" };
const oldFiles = {
  name: "e2b-the-old-files", enforce: "pre",
  transform(_code, id) {
    const old = id.startsWith(`${BACKEND}/src/`) && OLD[id.slice(`${BACKEND}/src/`.length).split("?")[0]];
    if (!old) return undefined;
    process.stderr.write(`APPLIED old ${old}\n`);
    return { code: readFileSync(`${HERE}copies/${old}`, "utf8"), map: null };
  },
};
const ownDatabase = (name) => ({
  name: `e2b-own-database-${name}`, enforce: "pre",
  transform(code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/test-db.ts`) return undefined;
    const from = `TEST_DATABASE = "yaarian_t009_test"`;
    if (code.split(from).length !== 2) throw new Error("own database does not fit");
    process.stderr.write("APPLIED own database\n");
    return { code: code.replace(from, `TEST_DATABASE = "e2bopus_r1_${name}_test"`), map: null };
  },
});
const packages = (name) => ({
  name: `e2b-packages-${name}`, enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
});
const limits = { testTimeout: 90_000, hookTimeout: 60_000, fsModuleCache: false };
const probe = (name, file, plugins = [], provide = {}) => ({
  root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } }, plugins: [packages(name), ...plugins],
  test: { ...limits, name, dir: HERE, include: [`${HERE}${file}`], provide },
});

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache`,
  test: {
    maxWorkers: 3,
    projects: [
      probe("wire-old", "wire.probe.test.ts", [oldFiles, ownDatabase("wire_old")], { version: "old" }),
      probe("wire-new", "wire.probe.test.ts", [ownDatabase("wire_new")], { version: "new" }),
      { root: BACKEND, test: { ...limits, name: "checks", testTimeout: 15_000, hookTimeout: 30_000, include: ["src/auth/*.test.ts", "src/lock-sites*.test.ts", "src/*lock*.test.ts",
        "src/*clos*.test.ts", "src/talk/*clos*.test.ts", "src/*deliver*.test.ts", "src/*event*.test.ts", "src/budget.test.ts"] } },
      probe("proof", "proof.probe.test.ts"),
      probe("scan", "scan.probe.test.ts"),
      { root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [packages("neighbour"), ownDatabase("neighbour")],
        test: { ...limits, name: "neighbour", include: [`${HERE}neighbour.probe.test.ts`, `${BACKEND}/src/auth/close-account.test.ts`], dir: `${HERE}../..` } },
      ...Object.entries(FAULTS).map(([name, { tests }]) =>
        ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name: `fault-${name}`, include: tests, testTimeout: 30_000 } })),
    ],
  },
};
