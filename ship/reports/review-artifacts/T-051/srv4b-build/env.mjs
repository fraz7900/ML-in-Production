// F-T-051-640: the first case adds the variable "constructor", the second one looks for it. Restored in a finally.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const path = `${yaarian}scripts/phone-test-gaps.test.ts`;
const original = readFileSync(path, "utf8");
const edits = [
  ['it("waits for a start whose parent was killed, says so, and only then looks", async () => {\n',
    '    process.stdout.write("SRV4B-PLANT loaded\\n");\n    process.env.constructor = "planted";\n'],
  ['it("is never done while the start outlasts the wait, and Ctrl-C ends the wait", async () => {\n',
    '    assert.equal(Object.hasOwn(process.env, "constructor"), false, "planted variable still there");\n'],
];
try {
  let text = original;
  for (const [anchor, added] of edits) {
    if (text.split(anchor).length !== 2) throw new Error(`place not found once: ${anchor}`);
    text = text.replace(anchor, () => anchor + added);
  }
  writeFileSync(path, text);
  const run = spawnSync("node_modules/.bin/tsx", ["scripts/phone-test-gaps.test.ts"],
    { cwd: yaarian, encoding: "utf8", timeout: 100_000 });
  const out = run.stdout + run.stderr;
  console.log(`loaded=${out.includes("SRV4B-PLANT loaded")} exit=${run.status}`);
  console.log(out.split("\n").filter((line) => /✖|planted variable|ℹ (?:tests|pass|fail) /.test(line)).slice(0, 8).join("\n"));
} finally {
  writeFileSync(path, original);
}
