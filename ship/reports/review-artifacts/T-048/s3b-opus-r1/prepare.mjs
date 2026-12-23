// Copies of the backend under ./copies/<name>, each with one deliberate breakage ("base" has none). Reviewer, T-048 S3b round 1.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "../../projects/yaarian");
const backend = join(project, "services/backend");
const R = "src/auth/replace.ts";
const F = "src/friends.ts";

const mutants = {
  base: [],
  m1_no_blocks_against_old: [[R, "SELECT blocker, $2::text FROM blocks WHERE target = $1\n    UNION SELECT $2::text, target", "SELECT $2::text, target"]],
  m2_no_for_update: [[F, "ORDER BY id FOR UPDATE\n    ) UPDATE friend_requests r SET status = CASE", "ORDER BY id\n    ) UPDATE friend_requests r SET status = CASE"]],
  m3_slot_not_given_back: [[R, "release?.();", ""]],
  m4_wait_without_deadline: [[R, "signal, deadline);\n          else if", "signal, deadlineAfter(60_000));\n          else if"]],
  m5_window_from_closing: [[R, "a.created_at > now()", "COALESCE(a.closed_at, now()) > now()"]],
  m6_restriction_only_running: [[R, "FROM call_kind_restrictions WHERE account_id = $1", "FROM call_kind_restrictions WHERE account_id = $1 AND restricted_until IS NOT NULL"]],
  m7_requests_ended_before_copy_no_events: [[R, "await endRequestsOf(db, deliver, delivery, old.id);", "await endRequestsOf(db, Object.assign(() => undefined, { required: () => undefined }), delivery, old.id);"]],
  m8_sender_recipient_swapped: [[F, "WHEN r.sender = $1 THEN 'cancelled' ELSE 'declined' END", "WHEN r.recipient = $1 THEN 'cancelled' ELSE 'declined' END"]],
  m9_scan_rule_out: [["src/lock-sites.ts", "EXCLUSIVE_VALUES.test(stripComments(s.text))", "s.name === \"\""]],
};

for (const [name, edits] of Object.entries(mutants)) {
  const root = join(here, "copies", name);
  const target = join(root, "services/backend");
  if (!existsSync(root)) {
    mkdirSync(target, { recursive: true });
    for (const part of ["src", "migrations", "docs", "test-fixtures", "package.json", "tsconfig.json"]) {
      if (existsSync(join(backend, part))) cpSync(join(backend, part), join(target, part), { recursive: true });
    }
    symlinkSync(join(project, "node_modules"), join(root, "node_modules"));
    for (const [path, from, to] of edits) {
      const file = join(target, path);
      const source = readFileSync(file, "utf8");
      if (source.split(from).length !== 2) throw new Error(`${name}: text not found exactly once`);
      writeFileSync(file, source.replace(from, () => to));
    }
  }
  if (name === "base") {
    for (const probe of readdirSync(join(here, "probes"))) {
      cpSync(join(here, "probes", probe), join(target, "src/auth", probe));
    }
  }
  console.log(`${name}: ready`);
}
