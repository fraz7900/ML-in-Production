// Copies of the backend under ./copies/<name>, each with one deliberate breakage. "base" has none and holds the probes.
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "../../projects/yaarian");
const backend = join(project, "services/backend");
const earlier = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-048/s3a-opus-r1/probe-races.test.ts";
const Z = 'pg_(?:try_)?advisory_xact_lock_shared';

const mutants = {
  base: [],
  // own reads (F-T-048-142)
  r1_profile_any_status: ["src/profiles.ts", `WHERE id = $1 AND status = 'active'\`, [id]);\n    if (!row) throw new HttpError(401`, `WHERE id = $1\`, [id]);\n    if (!row) throw new HttpError(401`],
  r2_profile_unset_shown: ["src/profiles.ts", `    if (!profileSet) throw new HttpError(404, "not_found");\n`, ""],
  r3_settings_no_check: ["src/consent/routes.ts", `    if (!row) throw new HttpError(401, "unauthorized");\n    return CallSettingsState.parse(row);`, `    return CallSettingsState.parse(row);`],
  // the scan (F-T-048-141)
  s1_shared_rule: ["src/lock-sites.ts", "(taken.includes(\"0\") || SHARED_REPLACEMENT.test(stripComments(source)))", "taken.includes(\"0\")"],
  s2_cast_spaces: ["src/lock-sites.ts", "0(?:\\s*::\\s*\\w+)?", "0(?:::\\w+)?"],
  s3_two_ints_case: ["src/lock-sites.ts", "|\\([^()]*\\))*\\))*,`, \"gi\")", "|\\([^()]*\\))*\\))*,`, \"g\")"],
  s4_shared_case: ["src/lock-sites.ts", `xact_lock_shared\\s*\\(\${ZERO},\${ZERO}\\)\`, "i")`, `xact_lock_shared\\s*\\(\${ZERO},\${ZERO}\\)\`)`],
  s5_status_helper_listed: ["src/lock-sites.ts", `const keyHelpers = ["lockPairKeys", CALL_KEY, NOTICE_KEY];`, `const keyHelpers = ["lockPairKeys", CALL_KEY, NOTICE_KEY, "lockAccountForStatus"];`],
  s6_session_case: ["src/lock-sites.ts", "(?:_all|_shared)?\\s*\\(/i],", "(?:_all|_shared)?\\s*\\(/],"],
  // the replacement itself
  t1_no_account_key: ["src/auth/replace.ts", "  await lockAccountForStatus(db, found.id);\n", ""],
  t2_any_value: ["src/auth/replace.ts", " && timingSafeEqual(Buffer.from(input.closeAccount), Buffer.from(value))", ""],
  t3_profile_not_repeated: ["src/auth/replace.ts", "AND status = 'active' AND profile_set = $2 RETURNING", "AND status = 'active' AND $2::boolean IS NOT NULL RETURNING"],
};
void Z;

for (const [name, edit] of Object.entries(mutants)) {
  const root = join(here, "copies", name);
  const target = join(root, "services/backend");
  if (existsSync(root)) { console.log(`${name}: exists, left alone`); continue; }
  mkdirSync(target, { recursive: true });
  for (const part of ["src", "migrations", "docs", "test-fixtures", "package.json", "tsconfig.json"]) {
    cpSync(join(backend, part), join(target, part), { recursive: true });
  }
  symlinkSync(join(project, "node_modules"), join(root, "node_modules"));
  writeFileSync(join(target, "vitest.config.mjs"), "export default { test: { fsModuleCache: false } };\n");
  if (edit.length > 0) {
    const [file, from, to] = edit;
    const path = join(target, file);
    const source = readFileSync(path, "utf8");
    if (source.split(from).length !== 2) throw new Error(`${name}: text not found exactly once`);
    writeFileSync(path, source.replace(from, () => to));
  } else {
    cpSync(earlier, join(target, "src/auth/probe-races.test.ts"));
    cpSync(join(here, "probe-r2.test.ts"), join(target, "src/auth/probe-r2.test.ts"));
  }
  console.log(`${name}: ready`);
}
