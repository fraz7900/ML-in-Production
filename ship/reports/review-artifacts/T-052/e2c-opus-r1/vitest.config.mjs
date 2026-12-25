// Fresh Opus, round 1 of T-052 E2c at e79eaed1. "wire-old" loads three files of 7c7fb6df in place of the new ones; every
// fault is its own project, planted while a module loads. No tracked file changes.
import { readFileSync } from "node:fs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const ALONE = ["src/auth/close-account.test.ts"];
const one = (file, from, to, tests = ALONE) => ({ tests, edits: [[file, from, to]] });

const KEY_CHECK = `  if (!keyHolds(key, db)) throw new Error("an account key closes only in the transaction that took it");\n`;
const WAIT_CHECK = `  if (heldCall === "wait" && hasLockBudget(db)) throw new Error("a closing that waits for a call runs without a lock budget");\n`;
const SIGN_INS = `  await db.query("DELETE FROM sessions WHERE account_id = $1", [accountId]);\n`;

const FAULTS = {
  "end-not-noted": one("db.ts", "    Reflect.set(client, RUNNING, false);\n", ""),
  "end-noted-only-on-success": one("db.ts", "  try {\n    return await operation(client);\n  } finally {\n    Reflect.set(client, RUNNING, false);\n  }", "  const done = await operation(client);\n  Reflect.set(client, RUNNING, false);\n  return done;"),
  "mark-on-the-raw-client": one("db.ts", "  Reflect.set(client, RUNNING, true);", "  Reflect.set(Object.getPrototypeOf(client), RUNNING, true);"),
  "marking-does-not-wait": one("db.ts", "    return await operation(client);\n  } finally", "    return operation(client);\n  } finally"),
  "within-not-marked": one("budget.ts", "await whileRunning(budgetedClient(client, deadline, destroy, caps), operation)", "await operation(budgetedClient(client, deadline, destroy, caps))"),
  "transact-not-marked": one("db.ts", "result = await whileRunning(db, operation);", "result = await operation(db);", ["src/auth/close-account.test.ts", "src/auth/replace.test.ts"]),
  "made-not-asked": one("db.ts", "AccountKey.made(key) && key.db === db", "key.db === db"),
  "client-not-compared": one("db.ts", "AccountKey.made(key) && key.db === db &&", "AccountKey.made(key) &&"),
  "running-not-asked": one("db.ts", " && Reflect.get(db, RUNNING) === true", ""),
  "budget-own-property-only": one("budget.ts", "Reflect.get(client, BUDGETED) === true", "Object.hasOwn(client, BUDGETED)"),
  "budget-asked-after-the-row": { tests: ALONE, edits: [["auth/close-account.ts", WAIT_CHECK, ""], ["auth/close-account.ts", "  if (!closed) return undefined;\n", `  if (!closed) return undefined;\n${WAIT_CHECK}`]] },
  "key-asked-after-the-sign-ins": { tests: ALONE, edits: [["auth/close-account.ts", KEY_CHECK, ""], ["auth/close-account.ts", SIGN_INS, `${SIGN_INS}${KEY_CHECK}`]] },
};

const plant = (name) => ({
  name: `planted-fault-e2c-${name}`, enforce: "pre",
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
const OLD = { "auth/close-account.ts": "close-account.old.ts", "db.ts": "db.old.ts", "budget.ts": "budget.old.ts" };
const oldFiles = {
  name: "e2c-the-old-files", enforce: "pre",
  transform(_code, id) {
    const old = id.startsWith(`${BACKEND}/src/`) && OLD[id.slice(`${BACKEND}/src/`.length).split("?")[0]];
    if (!old) return undefined;
    process.stderr.write(`APPLIED old ${old}\n`);
    return { code: readFileSync(`${HERE}copies/${old}`, "utf8"), map: null };
  },
};
const ownDatabase = (name) => ({
  name: `e2c-own-database-${name}`, enforce: "pre",
  transform(code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/test-db.ts`) return undefined;
    const from = `TEST_DATABASE = "yaarian_t009_test"`;
    if (code.split(from).length !== 2) throw new Error("own database does not fit");
    process.stderr.write("APPLIED own database\n");
    return { code: code.replace(from, `TEST_DATABASE = "e2copus_r1_${name}_test"`), map: null };
  },
});
const packages = (name) => ({
  name: `e2c-packages-${name}`, enforce: "pre",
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
      { root: BACKEND, test: { ...limits, name: "checks", testTimeout: 15_000, hookTimeout: 30_000, include: ["src/auth/*.test.ts", "src/staff/*.test.ts",
        "src/lock-sites*.test.ts", "src/*lock*.test.ts", "src/*deliver*.test.ts", "src/budget.test.ts", "src/lost-connection.test.ts", "src/join-db-expiry.test.ts", "src/test-db.test.ts"] } },
      // The failing test-db.test.ts with the three files of the base, and with the new ones.
      { root: BACKEND, plugins: [oldFiles], test: { ...limits, name: "testdb-old", testTimeout: 40_000, hookTimeout: 30_000, include: ["src/test-db.test.ts"] } },
      { root: BACKEND, test: { ...limits, name: "testdb-new", testTimeout: 40_000, hookTimeout: 30_000, include: ["src/test-db.test.ts"] } },
      probe("proof","proof.probe.test.ts"),
      probe("ends", "ends.probe.test.ts"),
      probe("scan", "scan.probe.test.ts"),
      ...Object.entries(FAULTS).map(([name, { tests }]) =>
        ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name: `fault-${name}`, include: tests, testTimeout: 30_000 } })),
    ],
  },
};
