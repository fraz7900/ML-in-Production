// The three places of f96cd1d4 that S6 changes, applied to the scratch copy only: the talk key in db.ts, the closing, the
// block. Fails if a place is not found exactly once. Usage: node trial/patch-copy.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = new URL("../server-copy/services/backend/src/", import.meta.url);
const MARK = "// TRIAL ONLY (S6 rev 5)";
function patch(file, edits) {
  const url = new URL(file, source);
  let text = readFileSync(url, "utf8");
  if (text.includes(MARK)) return console.log("already patched", file);
  for (const [from, to] of edits) {
    if (text.split(from).length !== 2) throw new Error(`${file}: not exactly once: ${from.slice(0, 60)}`);
    text = text.replace(from, () => to);
  }
  writeFileSync(fileURLToPath(url), text);
  console.log("patched", file);
}

patch("db.ts", [["// The account key A(x), exclusive, for a change", `${MARK}: the talk key T(x) = (lock_seq, 0), exclusive, taken by a create alone.
// The second int is 0, so T never meets A = (0, seq), P = (lo, hi), C = (lo, -hi) or R = (-lo, hi).
export async function lockTalkKeys(db: PoolClient, ids: string[], ordered = true): Promise<void> {
  const seqs = (await db.query<{ id: string; lock_seq: number }>(
    "SELECT id, lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[...new Set(ids)]])).rows;
  // \`ordered\` false is the trial's mutant: the asker first.
  const order = ordered ? seqs : ids.map((id) => seqs.find((row) => row.id === id)!);
  for (const { lock_seq: seq } of order) await db.query("SELECT pg_advisory_xact_lock($1::int, 0)", [seq]);
}

// The account key A(x), exclusive, for a change`]]);
patch("auth/replace.ts", [
  ['import { HttpError } from "../http.js";', `import { HttpError } from "../http.js";\n${MARK}\nimport { endTalkRequestsOf } from "../talk/end.js";`],
  ["  await endRequestsOf(db, deliver, delivery, old.id);\n", "  await endRequestsOf(db, deliver, delivery, old.id);\n  await endTalkRequestsOf(db, old.id);\n"],
]);
patch("safety/routes.ts", [
  ['import { HttpError, parse } from "../http.js";', `import { HttpError, parse } from "../http.js";\n${MARK}\nimport { endTalkRequestsBetween } from "../talk/end.js";`],
  [`      await db.query(\`
        UPDATE talk_requests SET status = CASE WHEN expires_at <= clock_timestamp() THEN 'expired' ELSE 'withdrawn_block' END,
          closed_at = GREATEST(clock_timestamp(), created_at)
        WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))
      \`, [me, other]);
`, "      await endTalkRequestsBetween(db, me, other);\n"],
]);
