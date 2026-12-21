// PR #158 (T-029 S3a) Opus round-1 repro: which lockCall mutants does the lock-site scan (s0Violations, all rules) reject?
// Run from projects/yaarian/services/backend of a checkout at the PR head:
//   npx tsx <this file (.mts)> "$PWD/src"
// Expected for a scan that pins the call mutation class: every mutant reports at least one violation.
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const src = process.argv[2]!.replace(/\/?$/, "/");
const { s0Violations } = await import(pathToFileURL(`${src}lock-sites.ts`).href) as {
  s0Violations: (sources: ReadonlyMap<string, string>) => Array<{ rule: string }>;
};
const production = () => new Map(readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${src}${entry}`, "utf8")] as const));

const KEYS = 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");';
const ROW = 'const call = (await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1 FOR UPDATE", [id]))!;';
const mutants: Record<string, (text: string) => string> = {
  "control: head unchanged": (text) => text,
  "lockCall takes P exclusive": (text) => text.replace(KEYS, KEYS.replace('"shared"', '"exclusive"')),
  "lockCall locks the call row BEFORE the keys (order inversion)": (text) => text.replace(`${KEYS}\n  ${ROW}`, `${ROW}\n  ${KEYS}`),
};
for (const [name, apply] of Object.entries(mutants)) {
  const sources = production();
  const original = sources.get("calls/routes.ts")!;
  const changed = apply(original);
  if (!name.startsWith("control") && changed === original) throw new Error(`anchor not found: ${name}`);
  const rules = s0Violations(new Map(sources).set("calls/routes.ts", changed)).map((v) => v.rule);
  console.log(`${name}: ${rules.length === 0 ? "NOT DETECTED" : rules.join(" | ")}`);
}
