// Round 2, own faults for K3c1b. `from` stands exactly once in the file at 8fbfe94f.
const T = ["src/staff/k3c1b.test.ts", "src/staff/codes.test.ts"];
const R = "auth/replace.ts";
export const FAULTS = {
  "order-by-closing-id": { tests: T, edits: [[R, "ORDER BY lock_seq DESC LIMIT 1", "ORDER BY id DESC LIMIT 1"]] },
  "oldest-of-the-line": { tests: T, edits: [[R, "ORDER BY lock_seq DESC LIMIT 1", "ORDER BY lock_seq LIMIT 1"]] },
  "named-may-live": { tests: T, edits: [[R, "if (old?.status !== \"closed\") throw refused();", ""]] },
  "living-not-asked": { tests: T, edits: [[R, "if (!await nobodyLiving(db, lineId)) {", "if (false) {"]] },
  "no-look-at-the-phone": { tests: T, edits: [[R, "if (await findByPhone(db, input.installHash)) throw new Restart();\n    throw refused();", "throw refused();"]] },
  "no-second-look": { tests: T, edits: [[R, "if (await newest() !== seen) throw new Restart();", ""]] },
  "no-second-key": { tests: T, edits: [[R, "if (seen !== linkedTo && !await lockAccountForStatus(db, seen)) throw new Restart();", ""]] },
  "blocks-of-mine-lost": { tests: T, edits: [[R, "\n    UNION SELECT $2::text, target FROM blocks WHERE blocker = $1", ""]] },
  "close-waits-for-the-call": { tests: T, edits: [["staff/codes.ts", "heldCall: \"leave\"", "heldCall: \"wait\""]] },
  "decided-unsaid": { tests: T, edits: [["staff/tell.ts", "  await db.query(\"SELECT pg_notify($1, $2)\", [ENDED_CHANNEL, DECIDED]);\n", ""]] },
};
