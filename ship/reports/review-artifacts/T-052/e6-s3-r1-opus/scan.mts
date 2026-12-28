// Question 7: the lock scan over the real sources, with one changed statement in the step at a time (in memory only).
import { readdirSync, readFileSync } from "node:fs";
import { s0Violations } from "../../projects/yaarian/services/backend/src/lock-sites.ts";

const SRC = new URL("../../projects/yaarian/services/backend/src/", import.meta.url).pathname;
const sources = new Map<string, string>();
for (const entry of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
  if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
  sources.set(entry, readFileSync(`${SRC}${entry}`, "utf8"));
}
const FILE = "safety/erase/request-step.ts";
const text = sources.get(FILE)!;
const LOCK = 'SELECT id FROM accounts WHERE id = ANY($1) ORDER BY id FOR NO KEY UPDATE NOWAIT';
const swap = (from: string, to: string) => {
  if (!text.includes(from)) throw new Error(`not there: ${from}`);
  return new Map([...sources, [FILE, text.replace(from, () => to)]]);
};
const variants: Record<string, [Map<string, string>, boolean]> = {
  unchanged: [sources, false],
  "without NOWAIT": [swap(LOCK, LOCK.replace(" NOWAIT", "")), true],
  "without ORDER BY": [swap(LOCK, LOCK.replace(" ORDER BY id", "")), true],
  "FOR UPDATE": [swap(LOCK, LOCK.replace("FOR NO KEY UPDATE", "FOR UPDATE")), true],
  "SKIP LOCKED": [swap(LOCK, LOCK.replace("NOWAIT", "SKIP LOCKED")), true],
  "another WHERE": [swap(LOCK, LOCK.replace("id = ANY($1)", "status = 'active'")), true],
  "a second account lock beside it": [swap("const deleted =", 'await db.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [row.id]);\n      const deleted ='), true],
  "a second account lock without order": [swap("const deleted =", 'await db.query("SELECT id FROM accounts WHERE id = ANY($1) FOR NO KEY UPDATE", [ids]);\n      const deleted ='), true],
  "another function of the file": [swap("export async function eraseRequestStep", `async function other(db: PoolClient) { await db.query("${LOCK}", [[]]); }\nexport async function eraseRequestStep`), true],
  "another file": [new Map([...sources, ["safety/erase/other.ts", text]]), true],
};
for (const [name, [set, wanted]] of Object.entries(variants)) {
  const found = s0Violations(set);
  const flag = found.length > 0;
  console.log(flag === wanted ? "ok  " : "FAIL", name, "->", found.map((v) => `${v.rule.slice(0, 40)} @${v.file}`).join(" | ") || "clean");
}
