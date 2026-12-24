// Tries a repair of the scan in my own copy: the odd-number rule also for a line break written as \n or \r.
import { readFileSync, writeFileSync } from "node:fs";
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t041-s5c3f-opus-r1/";
const text = readFileSync(`${root}scan/head.ts`, "utf8");
const from = String.raw`.replace(/\\[nr]/g, "\n")`;
if (!text.includes(from)) throw new Error("not found");
const fixed = text.replace(from, () => String.raw`.replace(/(?<!\\)((?:\\\\)*)\\[nr]/g, "$1\n")`);
writeFileSync(`${root}scan/fixed.ts`, fixed);
writeFileSync(`${root}copy2/services/backend/src/lock-sites.ts`, fixed);
const { s0Violations: head } = await import("./scan/head.ts");
const { s0Violations: repaired } = await import("./scan/fixed.ts");
const samples = [
  ["calls/routes.ts", "UPDATE calls SET state = 'ended' WHERE id = $1 -- a \\\\n AND state = 'ringing'"],
  ["rooms/media.ts", "UPDATE calls SET room_ready_at = E'it\\\\'s)', state = 'ended' WHERE id = $1"],
];
for (const [file, sql] of samples) {
  const run = (scan) => scan(new Map([[file, `async function rogue(db) { await db.query(\`${sql}\`); }\n`]])).filter(({ rule }) => rule.startsWith("S0-12")).length;
  console.log(file, "head", run(head), "repaired", run(repaired), sql);
}
