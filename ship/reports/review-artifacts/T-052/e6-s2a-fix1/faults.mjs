// In memory only. One fault per run, named by S2A_FAULT. Migration 043 is changed where db.ts reads it.
import { fileURLToPath } from "node:url";

const mode = process.env.S2A_FAULT;
const SCREEN = "/backend/src/staff/report.ts";
const ROUTE = "/backend/src/safety/routes.ts";
const BY = 'by.includes(found.callCaller) ? "reporter" : "reported"';

const code = {
  screen_copy_only: [SCREEN, ["ON c.id = r.call_id WHERE", "ON c.id = r.call_id AND false WHERE"]],
  screen_call_only: [SCREEN, ["THEN call_kind ", "THEN NULL::text "], ["THEN call_at ", "THEN NULL::timestamptz "],
    ["THEN call_answered ", "THEN NULL::boolean "], ["THEN call_caller ", "THEN NULL::text "]],
  answered_from_copy: [SCREEN, ['CASE WHEN c.id IS NULL THEN call_answered ELSE c.accepted_at IS NOT NULL END AS "callAnswered"',
    'COALESCE(call_answered, c.accepted_at IS NOT NULL) AS "callAnswered"']],
  screen_caller_swapped: [SCREEN, [BY, 'by.includes(found.callCaller) ? "reported" : "reporter"']],
  copy_caller_swapped: [ROUTE, ["call?.answered, call?.caller]", "call?.answered, call && target]"]],
  kind_fixed: [ROUTE, ["SELECT c.kind, COALESCE(", "SELECT 'friend' AS kind, COALESCE("]],
  no_copy_at_report: [ROUTE, ["call?.kind, call?.at, call?.answered, call?.caller]", "null, null, null, null]"]],
};
const sql = {
  no_trigger: ["CREATE TRIGGER calls_keep_reported_facts BEFORE DELETE ON calls\n"
    + "  FOR EACH ROW EXECUTE FUNCTION keep_reported_call_facts();\n", ""],
  trigger_without_accept: ["call_at = COALESCE(OLD.accepted_at, OLD.created_at)", "call_at = OLD.created_at"],
  check_friend_only: ["call_kind IN ('friend', 'practice', 'open')", "call_kind IN ('friend')"],
  guard_gone: [" AND OLD.caller IN (reporter, target);", ";"],
};
const READ = 'await db.query(await readFile(new URL(file, directory), "utf8"));';

function swap(source, before, after) {
  if (source.split(before).length !== 2) throw Error(`source drift for ${mode}: ${before}`);
  return source.replace(before, () => after);
}

const inMigration = `
function __s2a(file, text) {
  if (file !== "043_report_call_facts.sql") return text;
  const parts = text.split(${JSON.stringify(sql[mode]?.[0] ?? "")});
  if (parts.length !== 2) throw Error("source drift in the migration for ${mode}");
  process.stderr.write("APPLIED ${mode}\\n");
  return parts.join(${JSON.stringify(sql[mode]?.[1] ?? "")});
}
`;

if (mode && !code[mode] && !sql[mode]) throw Error(`no such fault: ${mode}`);

export default {
  root: fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url)),
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "s2a-faults",
    enforce: "pre",
    transform(source, id) {
      let mutated = source;
      if (sql[mode] && id.endsWith("/backend/src/db.ts")) {
        mutated = swap(source, READ, 'await db.query(__s2a(file, await readFile(new URL(file, directory), "utf8")));')
          + inMigration;
      }
      if (code[mode] && id.endsWith(code[mode][0])) {
        for (const [before, after] of code[mode].slice(1)) mutated = swap(mutated, before, after);
      }
      if (mutated !== source) {
        process.stderr.write(`LOADED ${mode}: ${id}\n`);
        return mutated;
      }
    },
  }],
};
