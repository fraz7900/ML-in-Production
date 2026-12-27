// Wrong lock orders in real production files. `node plant-scan.mjs memory`: one process, old and new scan, right and wrong by turns.
// `node plant-scan.mjs disk`: written into the file, the unchanged test file run, the file put back and compared.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";

import * as before from "./old-lock-sites.ts";
import * as after from "../../projects/yaarian/services/backend/src/lock-sites.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const SRC = `${root}projects/yaarian/services/backend/src/`;
const keyLine = '  await lockPairKeys(db, [initial.caller, initial.callee], "shared");\n';
const readsLine = "  const accounts = await readAccounts(db, initial.caller, initial.callee);\n";
const talkLine = "  await lockTalkKeys(db, ask.me, ask.to);\n";
const factsLine = "  const facts = await readFacts(db, ask, config);\n";
const plants = {
  "lockCall takes the keys after the call row": ["calls/routes.ts", (text) => once(once(text, keyLine, ""), readsLine, keyLine + readsLine)],
  "the talk keys after the row lock": ["talk/routes.ts", (text) => once(once(text, talkLine, ""), factsLine, talkLine + factsLine)],
  "the terminal path locks an account": ["calls/terminal.ts", (text) => once(text, "  const call = await lockTerminalCall(db, id);\n",
    '  await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [me]);\n  const call = await lockTerminalCall(db, id);\n')],
  "the call key is no longer negated in one mode": ["db.ts", (text) => once(text, '"SELECT pg_advisory_xact_lock($1::int, -$2::int)", seqs',
    '"SELECT pg_advisory_xact_lock($1::int, $2::int)", seqs')],
};
function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`not exactly once: ${from}`);
  return text.replace(from, () => to);
}
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")]));
const rules = (found) => [...new Set(found.map(({ rule }) => rule.split(" ")[0]))].join(",") || "none";

if (process.argv[2] === "memory") {
  const right = production();
  for (const [name, [file, edit]] of Object.entries(plants)) {
    const wrong = new Map(right).set(file, edit(right.get(file)));
    const turns = [right, wrong, right, wrong, wrong, right].map((sources) => after.s0Violations(sources));
    const [old, oldRight] = [before.s0Violations(wrong), before.s0Violations(right)];
    const same = [0, 2, 5].every((i) => isDeepStrictEqual(turns[i], oldRight)) && [1, 3, 4].every((i) => isDeepStrictEqual(turns[i], old));
    console.log(`${name}: ${turns.map(rules).join(" | ")}; equal to the old scan: ${same}`);
  }
} else {
  const env = { ...process.env, YAARIAN_DB_TESTS: "0" };
  for (const [name, [file, edit]] of Object.entries(plants)) {
    const original = readFileSync(SRC + file, "utf8");
    let result;
    try {
      writeFileSync(SRC + file, edit(original));
      result = spawnSync(process.execPath, ["projects/yaarian/node_modules/vitest/vitest.mjs", "run", "--config", "data/srv5-o/vitest.config.mjs",
        "--no-fsModuleCache", "--reporter=verbose", "src/lock-sites.aliases.test.ts", "-t", "the real sources pass"],
      { cwd: root, env, encoding: "utf8", timeout: 100_000 });
    } finally {
      writeFileSync(SRC + file, original);
    }
    const out = (result.stdout + result.stderr).replace(/\x1b\[[0-9;]*m/g, "");
    const found = [...new Set([...out.matchAll(/"rule": "([^" ]+)/g)].map((m) => m[1]))].join(",");
    console.log(`${name}: exit=${result.status} rules in the output: ${found}; put back: ${readFileSync(SRC + file, "utf8") === original}`);
  }
}
