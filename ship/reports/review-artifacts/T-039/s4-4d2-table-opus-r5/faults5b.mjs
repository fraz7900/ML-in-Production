// Deliberate faults in the copy new/scripts, one at a time. GREEN: no test notices. node faults5.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "new");
const [SHOW, VERDICT] = ["phone-show.ts", "phone-verdict.ts"];
const faults = [
  ["the same call within 300 s", SHOW, "const SAME_CALL_MS = 30_000", "const SAME_CALL_MS = 300_000"],
  ["the same call within 1.5 s", SHOW, "const SAME_CALL_MS = 30_000", "const SAME_CALL_MS = 1_500"],
  ["the window begins with connected", VERDICT, `line.p === "connecting" || line.p === "connected");`, `line.p === "connected");`],
];
for (const [name, file, from, to] of faults) {
  const path = join(root, "scripts", file);
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(path, text.replace(from, () => to));
  const run = spawnSync("node", ["--import", "tsx", "--test", "--test-reporter=spec", "scripts/phone-show.test.ts", "scripts/phone-rows.test.ts"], { cwd: root, encoding: "utf8", timeout: 30_000 });
  writeFileSync(path, text);
  console.log(`${run.status === 0 ? "GREEN" : "red  "}  fail ${/^(?:#|ℹ) fail (\d+)/m.exec(run.stdout)?.[1]}  ${name}`);
}
