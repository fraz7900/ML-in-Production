// Does the lock-site scan notice a row lock or a write put into the reads? (The scan reads the files from disk, so the fault
// is given to it as text.)
import { readdirSync, readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { s0Violations } from "@src/lock-sites.ts";

const SRC = new URL("../../projects/yaarian/services/backend/src/", import.meta.url);
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(new URL(entry, SRC), "utf8")] as const));

it.each([
  ["no fault", "talk/reads.ts", "", ""],
  ["request row FOR SHARE", "talk/reads.ts", "WHERE r.id = $2 AND ${MINE}`", "WHERE r.id = $2 AND ${MINE} FOR SHARE OF r`"],
  ["request row FOR UPDATE", "talk/reads.ts", "WHERE r.id = $2 AND ${MINE}`", "WHERE r.id = $2 AND ${MINE} FOR UPDATE OF r`"],
  ["account row FOR UPDATE", "talk/reads.ts", "const row = await one<{ kindEnabled",
    "await db.query(\"SELECT id FROM accounts WHERE id = $1 FOR UPDATE\", [me]);\n  const row = await one<{ kindEnabled"],
  ["a write", "talk/reads.ts", "const { rows } = await db.query<TalkRow>(",
    "await db.query(\"UPDATE talk_requests SET status = 'expired', closed_at = now() WHERE requester = $1 AND expires_at < now() AND status = 'pending'\", [me]);\n  const { rows } = await db.query<TalkRow>("],
])("scan: %s", (name, file, from, to) => {
  const sources = production();
  const text = sources.get(file)!;
  if (from) expect(text.split(from).length).toBe(2);
  const found = s0Violations(sources.set(file, from ? text.replace(from, () => to) : text));
  console.log(`SCAN ${name}: ${JSON.stringify(found).slice(0, 300)}`);
});
