// Reviewer, T-048 S4 + S4b round 1. Copies of the backend under ./copies/<name>, each with one deliberate breakage.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "../../projects/yaarian");
const backend = join(project, "services/backend");
const D = "src/db.ts";
const F = "src/friends.ts";
const P = "src/profiles.ts";
const R = "src/auth/replace.ts";

const mutants = {
  base: [],
  a1_held_row_connects: [[D, "    AND NOT p.held\n", ""]],
  a2_expired_connects: [[D, " AND p.expires_at > statement_timestamp()", ""]],
  a3_no_rule_in_create: [[F, " ||\n    await lineBlocked(db, me, body.to)) {", ") {"]],
  a4_never_held: [[F, '${lineBlockedSql("$3", "$2")}', "false"]],
  a5_list_shows_held: [[F, "(recipient = $1 AND NOT held)", "recipient = $1"]],
  a6_first_check_out: [[F, "if (!initial || !sees(initial, me))", "if (!initial || (initial.sender !== me && initial.recipient !== me))"]],
  a7_updates_to_all: [[F, "account !== closed && sees(row, account)", "account !== closed"]],
  a8_push_to_held: [[F, "deliver(told, (account) => delivery.standard(account, { kind: \"friend.request.received\" }))",
    "deliver([body.to], (account) => delivery.standard(account, { kind: \"friend.request.received\" }))"]],
  a9_no_rule_in_reads: [[P, "\n  AND NOT ${lineBlockedSql(\"$1\", \"accounts.id\")}`", "`"]],
  a10_used_counts_held: [[R, "r.recipient = a.id AND NOT r.held", "r.recipient = a.id"]],
  a11_friends_any_state: [[D, "f.removed_at IS NULL\n    AND", "true\n    AND"]],
  b1_closed_told: [[F, "account !== closed && sees", "sees"]],
  b2_no_for_update: [[F, "ORDER BY id FOR UPDATE\n    ) UPDATE friend_requests r SET status = CASE", "ORDER BY id\n    ) UPDATE friend_requests r SET status = CASE"]],
  b3_slot_without_deadline: [[R, "signal, deadline);\n          else if", "signal, deadlineAfter(60_000));\n          else if"]],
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
    for (const probe of readdirSync(join(here, "probes"))) cpSync(join(here, "probes", probe), join(target, "src", probe));
  }
  console.log(`${name}: ready`);
}
