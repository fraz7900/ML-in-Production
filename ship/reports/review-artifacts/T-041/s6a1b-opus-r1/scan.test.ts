// Reviewer's probe (Opus r1): the scan on the real sources, with one change each.
import { readdirSync, readFileSync } from "node:fs";
import { format } from "node:util";
import { join } from "node:path";

import { expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = new URL(".", import.meta.url).pathname;
const real = new Map<string, string>();
for (const entry of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
  if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
  real.set(entry, readFileSync(join(SRC, entry), "utf8"));
}
const R = "talk/routes.ts";
const scan = (file: string, from: string, to: string) => {
  const source = real.get(file)!;
  if (source.split(from).length !== 2) throw new Error("not applied");
  return s0Violations(new Map([...real, [file, source.replace(from, () => to)]])).map((found) => `${found.rule} | ${found.text}`);
};
const TALK = "  await lockTalkKeys(db, ask.me, ask.to);\n";
const PAIR = "  await lockPairKeys(db, [ask.me, ask.to], \"shared\");\n";
const FACTS = "  const facts = await readFacts(db, ask, config);\n  const decision = decide(facts, config);\n  if (decision.kind === \"refuse\") throw refused(decision);\n  if";
const HEAD = "// Steps 2 to 6 of section 8.";
const add = (extra: string) => FACTS.replace("  const facts", `${extra}  const facts`);

it("real code: nothing", () => { expect(s0Violations(real)).toEqual([]); });
it("prints", () => {
  const cases: Array<[string, string, string, string]> = [
    ["swap", R, PAIR + TALK, TALK + PAIR],
    ["other pair key behind", R, FACTS, add("  await lockPairKeys(db, [ask.me, other], \"shared\");\n")],
    ["behind through helper keyedActiveFriendship", R, FACTS, add("  await keyedActiveFriendship(db, ask.me, ask.to);\n")],
    ["behind lockCall", R, FACTS, add("  await lockCall(db, ask.me, ask.to);\n")],
    ["behind raw A shared", R, FACTS, add("  await db.query(\"SELECT pg_advisory_xact_lock_shared(0, $1)\", [1]);\n")],
    ["behind raw P shared", R, FACTS, add("  await db.query(\"SELECT pg_advisory_xact_lock_shared($1, $2)\", [1, 2]);\n")],
    ["behind raw P exclusive", R, FACTS, add("  await db.query(\"SELECT pg_advisory_xact_lock($1, $2)\", [1, 2]);\n")],
    ["behind raw (0,0)", R, FACTS, add("  await db.query(\"SELECT pg_advisory_xact_lock(0, 0)\");\n")],
    ["other people", R, TALK, "  await lockTalkKeys(db, ask.me, other);\n"],
    ["row before via const", R, TALK, "  await db.query(ROWS);\n" + TALK],
    ["CONTROL facts between (no fault)", R, TALK, "  await readFacts(db, ask, config);\n" + TALK],
    ["FALSE ALARM? right code, its own statement in a constant above it", R, HEAD, "const MARK = \"UPDATE talk_requests SET status = $1 WHERE id = $2\";\n" + HEAD],
    ["CONTROL trailing comma", R, TALK, "  await lockTalkKeys(db, ask.me, ask.to,);\n"],
    ["CONTROL own limit wrapper (S6a1c)", R, "?? await change(pool, (db, deliver) => askWithinKeys(db, deliver, ask, services));",
      "?? await creates.run(\"create\", requestSignal(), deadline, () => change(pool, (db, deliver) => askWithinKeys(db, deliver, ask, services), remainingMs(deadline)));"],
    ["CONTROL swapped names in pair keys", R, PAIR, "  await lockPairKeys(db, [ask.to, ask.me], \"shared\");\n"],
  ];
  for (const [name, file, from, to] of cases) {
    const input = name.includes("via const") ? [file, from, to] as const : [file, from, to] as const;
    if (name.includes("via const")) {
      const source = real.get(R)!.replace(HEAD, `const ROWS = "SELECT 1 FROM talk_requests FOR UPDATE";\n${HEAD}`).replace(TALK, to);
      process.stderr.write(format(name, "=>", s0Violations(new Map([...real, [R, source]])).map((v) => v.rule)) + "\n");
      const typed = source.replace("const ROWS =", "const ROWS: string =");
      process.stderr.write(format(name, "typed =>", s0Violations(new Map([...real, [R, typed]])).map((v) => v.rule)) + "\n");
    } else process.stderr.write(format(name, "=>", scan(...input)) + "\n");
  }
});
