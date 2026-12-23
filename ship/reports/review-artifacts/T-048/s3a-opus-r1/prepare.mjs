// Makes copies of the backend under ./copies/<name>, each with one deliberate breakage of auth/replace.ts ("base" has none).
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "../../projects/yaarian");
const backend = join(project, "services/backend");

const mutants = {
  base: [],
  m1_status_not_repeated: [["WHERE id = $1 AND status = 'active' AND profile_set = $2", "WHERE id = $1 AND profile_set = $2"]],
  m2_no_account_key: [["  await lockAccountForStatus(db, found.id);\n", ""]],
  m3_any_value: [["&& timingSafeEqual(Buffer.from(input.closeAccount), Buffer.from(value))", ""]],
  m4_profile_not_repeated: [["AND status = 'active' AND profile_set = $2 RETURNING", "AND status = 'active' AND $2::boolean IS NOT NULL RETURNING"]],
  m5_sessions_kept: [["  await db.query(\"DELETE FROM sessions WHERE account_id = $1\", [old.id]);\n", ""]],
  m6_no_second_read: [["    found = await findByPhone(db, input.installHash);\n    if (!found)", "    if (!found)"]],
  m7_report_not_use: [["\n      OR EXISTS (SELECT 1 FROM reports WHERE reporter = $1) AS used", " AS used"]],
  m8_budget_per_attempt: [["transactWithin(pool, deadline - Date.now(),", "transactWithin(pool, deadline > 0 ? budgetMs : 0,"]],
  m9_handle_case: [["lower(handle) = lower($2)", "handle = $2"]],
  m10_no_replacement_key: [["  await db.query(\"SELECT pg_advisory_xact_lock(0, 0)\");\n", ""]],
};

for (const [name, edits] of Object.entries(mutants)) {
  const root = join(here, "copies", name);
  const target = join(root, "services/backend");
  if (existsSync(root)) { console.log(`${name}: exists, left alone`); continue; }
  mkdirSync(target, { recursive: true });
  for (const part of ["src", "migrations", "docs", "test-fixtures", "package.json", "tsconfig.json"]) {
    cpSync(join(backend, part), join(target, part), { recursive: true });
  }
  symlinkSync(join(project, "node_modules"), join(root, "node_modules"));
  const file = join(target, "src/auth/replace.ts");
  let source = readFileSync(file, "utf8");
  for (const [from, to] of edits) {
    if (source.split(from).length !== 2) throw new Error(`${name}: text not found exactly once`);
    source = source.replace(from, () => to);
  }
  writeFileSync(file, source);
  console.log(`${name}: ready`);
}
