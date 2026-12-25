// Fresh Opus, round 1 of T-052 E2 at fa3b50b8. "wire-old" loads the replace.ts of 4ff6e61c in place of the new one; every
// fault is its own project, planted while a module loads, with its own plugin name. No tracked file changes.
import { readFileSync } from "node:fs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

const ALONE = ["src/auth/close-account.test.ts"];
const AUTH = ["src/auth/close-account.test.ts", "src/auth/replace.test.ts"];
const CALLS = [...AUTH, "src/calls-closing.test.ts", "src/talk/block-closing.test.ts"];
const closing = (from, to, tests = AUTH) => ({ tests, edits: [["auth/close-account.ts", from, to]] });
const replace = (from, to, tests = AUTH) => ({ tests, edits: [["auth/replace.ts", from, to]] });

const FRIENDS = "  await endRequestsOf(db, deliver, delivery, accountId);\n";
const TALKS = "  await endTalkRequestsOf(db, deliver, delivery, accountId);\n";
const CALL = "  await endCallOf(tx, accountId, heldCall); // the last step that can wait (design of S6)\n";
const SIGN_INS = `  await db.query("DELETE FROM sessions WHERE account_id = $1", [accountId]);\n`;

const FAULTS = {
  "order-call-before-requests": closing(`${FRIENDS}${TALKS}${CALL}`, `${CALL}${FRIENDS}${TALKS}`, CALLS),
  "order-talk-before-friends": closing(`${FRIENDS}${TALKS}`, `${TALKS}${FRIENDS}`, CALLS),
  "order-sign-ins-after-the-row": { tests: AUTH, edits: [["auth/close-account.ts", SIGN_INS, ""],
    ["auth/close-account.ts", "  if (!closed) return undefined;\n", `  if (!closed) return undefined;\n${SIGN_INS}`]] },
  "room-closed-now": closing(`closeRoom: "later"`, `closeRoom: "now"`, CALLS),
  "call-ended-by-nobody": closing("by: accountId", "by: null", CALLS),
  "call-ended-by-staff": closing(`cause: "hangup"`, `cause: "staff"`, CALLS),
  "time-before-the-wait": closing("await dbNow(db), {", "(await one<{ now: Date }>(db, \"SELECT now() AS now\"))!.now, {", CALLS),
  "only-lock-timeout-is-a-503": closing(`new Set(["55P03", "57014"])`, `new Set(["55P03"])`, ALONE),
  "statement-limit-not-lowered": closing(`\${limit("lock_timeout")}, \${limit("statement_timeout")}`, `\${limit("lock_timeout")}, $1::int`, ALONE),
  "wait-lets-suspended-through-as-active": closing("ELSE status = 'active' AND profile_set = $2", "ELSE status <> 'closed' AND profile_set = $2"),
  "profile-not-compared": closing("AND profile_set = $2 END", "AND $2 IS NOT NULL END"),
  "phone-kept-open-in-between": closing("suspended_until = NULL, status_reason = NULL", "suspended_until = NULL, status_reason = NULL, declared_adult = false"),
  "new-line-each-time": closing("COALESCE(line_id, gen_random_uuid())", "gen_random_uuid()"),
  "closed-at-of-the-transaction": closing("closed_at = clock_timestamp()", "closed_at = now()"),
  "replace-any-not-closed": replace("onlyIf: { activeWithProfileSet: old.profile_set }", `onlyIf: "not-closed"`),
  "replace-waits-for-the-call": replace(`heldCall: "skip"`, `heldCall: "wait"`, CALLS),
  "replace-nothing-carried": replace("  await carryOver(db, oldId, response.accountId);\n", ""),
  "replace-taken-handle-goes-on": replace(`if (!response) throw new HttpError(409, "conflict");\n  await carryOver`, `if (!response) return undefined as never;\n  await carryOver`),
  "replace-no-restart": replace("if (!closed) throw new Restart();", `if (!closed) throw new HttpError(503, "internal");`),
  "replace-without-the-account-key": replace("  await lockAccountForStatus(db, found.id);\n", ""),
  // The second set (projects "fault-b-*"), after the first was read.
  "b-limits-not-put-back": closing(`  await db.query("SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)",\n    [before.lock, before.statement]);\n`, "", ALONE),
  "b-guard-removed": closing("  if (set!.ms > CALL_WAIT_MS) throw", "  if (false) throw", ALONE),
  "b-limits-raised-to-5s": closing("LEAST(NULLIF((SELECT setting::int FROM pg_settings WHERE name = '${name}'), 0), $1::int)", "$1::int", ALONE),
  "b-zero-means-shortest": closing("NULLIF((SELECT setting::int FROM pg_settings WHERE name = '${name}'), 0)", "(SELECT setting::int FROM pg_settings WHERE name = '${name}')", ALONE),
  "b-wait-ten-seconds": closing("CALL_WAIT_MS = 5_000", "CALL_WAIT_MS = 10_000", ALONE),
  "b-every-error-is-a-503": closing("if (WAIT_OVER.has(String((error as { code?: unknown } | null)?.code))) throw", "throw", ALONE),
  "b-between-before-the-row": { tests: AUTH, edits: [["auth/close-account.ts", `  if (between !== "nothing") await between(closed.line_id);\n`, ""],
    ["auth/close-account.ts", "  // A closed account has a line and no detail", `  if (between !== "nothing") await between("x");\n  // A closed account has a line and no detail`]] },
  "b-between-last": { tests: AUTH, edits: [["auth/close-account.ts", `  if (between !== "nothing") await between(closed.line_id);\n`, ""],
    ["auth/close-account.ts", CALL, `${CALL}  if (between !== "nothing") await between(closed.line_id);\n`]] },
  "b-phone-kept": closing("install_hash = NULL,", "install_hash = install_hash,"),
  "b-nothing-matched-goes-on": closing("  if (!closed) return undefined;\n", `  if (!closed) { await endCallOf(tx, accountId, heldCall); await endRequestsOf(db, deliver, delivery, accountId); return undefined; }\n`),
  "b-not-closed-means-active": closing("THEN status <> 'closed'", "THEN status = 'active'"),
  "b-not-closed-leaves-banned": closing("THEN status <> 'closed'", "THEN status IN ('active', 'suspended')"),
  "b-no-wait-in-wait": closing("await withinCallWait(db, () => one<CallRow>(db, select, [accountId]))", "await withinCallWait(db, () => one<CallRow>(db, `${select} SKIP LOCKED`, [accountId]))", ALONE),
  "replace-without-the-one-key":replace(`  await db.query("SELECT pg_advisory_xact_lock(0, 0)");\n`, ""),
};

const plant = (name) => ({
  name: `planted-fault-e2-${name}`, enforce: "pre",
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
const oldReplace = {
  name: "e2-the-old-replace", enforce: "pre",
  transform(_code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/auth/replace.ts`) return undefined;
    process.stderr.write("APPLIED old replace.ts\n");
    return { code: readFileSync(`${HERE}copies/replace.old.ts`, "utf8"), map: null };
  },
};
// A database of this review only, so that the neighbour's wait disturbs nobody's tests.
const ownDatabase = {
  name: "e2-own-database", enforce: "pre",
  transform(code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/test-db.ts`) return undefined;
    const from = `TEST_DATABASE = "yaarian_t009_test"`;
    if (code.split(from).length !== 2) throw new Error("own database does not fit");
    process.stderr.write("APPLIED own database\n");
    return { code: code.replace(from, `TEST_DATABASE = "e2opus_r1_neighbour_test"`), map: null };
  },
};
const packages = (name) => ({
  name: `e2-packages-${name}`, enforce: "pre",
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
    fileParallelism: false,
    projects: [
      probe("wire-old", "wire.probe.test.ts", [oldReplace], { version: "old" }),
      probe("wire-new", "wire.probe.test.ts", [], { version: "new" }),
      probe("callers", "callers.probe.test.ts"),
      probe("stress", "stress.probe.test.ts"),
      { root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [packages("neighbour"), ownDatabase],
        test: { ...limits, name: "neighbour", include: [`${HERE}neighbour.probe.test.ts`, `${BACKEND}/src/auth/close-account.test.ts`], dir: `${HERE}../..` } },
      ...Object.entries(FAULTS).map(([name, { tests }]) =>
        ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name: `fault-${name}`, include: tests, testTimeout: 30_000 } })),
    ],
  },
};
