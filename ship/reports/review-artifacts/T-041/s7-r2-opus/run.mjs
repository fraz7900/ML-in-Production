// node run.mjs test <pattern> [label]    one run without a fault
// node run.mjs faults <prefix> <pattern> one run for each fault whose name starts with <prefix>, each with its own cache
// Never more than two runs side by side: the computer is shared.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SIDE_BY_SIDE = 2;
const here = dirname(fileURLToPath(import.meta.url));
const faults = createRequire(import.meta.url)("./faults.cjs");
const app = join(here, "../../projects/yaarian/apps/mobile");
const jest = join(app, "../../node_modules/.bin/jest");
const [mode, first, second] = process.argv.slice(2);
mkdirSync(join(here, "logs"), { recursive: true });

const run = (fault, pattern) => new Promise((resolve) => {
  const child = spawn(jest, ["--config", join(here, "jest.config.cjs"), "--maxWorkers=2", pattern], { cwd: app, env: { ...process.env, FAULT: fault } });
  let out = "";
  child.stdout.on("data", (part) => (out += part));
  child.stderr.on("data", (part) => (out += part));
  child.on("close", (status) => resolve({ status, out }));
});
const total = (out) => /^Tests:.*$/m.exec(out)?.[0] ?? "no total";
const red = (out) => [...new Set([...out.matchAll(/^\s+● (.*)$/gm)].map((found) => found[1]))];

if (mode === "test") {
  const { status, out } = await run("", first);
  writeFileSync(join(here, "logs", `test-${second ?? "last"}.log`), out);
  console.log(out.split("\n").filter((line) => /^(PASS|FAIL|Tests:|Test Suites:|SIM)|^\s+●/.test(line)).join("\n"));
  process.exitCode = status;
} else {
  const names = Object.keys(faults).filter((item) => item.startsWith(first));
  const worker = async () => {
    for (let name = names.shift(); name !== undefined; name = names.shift()) {
      const { status, out } = await run(name, second);
      writeFileSync(join(here, "logs", `${name}.log`), out);
      const applied = out.includes(`FAULT APPLIED ${name}`) ? "" : "NOT APPLIED ";
      const found = red(out);
      const ran = total(out) === "no total" ? "NO TOTAL " : "";
      console.log(`${name}: ${applied}${ran}${status === 0 ? `ALL GREEN (${total(out)})` : `red ${found.length}: ${found[0]}`}`);
    }
  };
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, worker));
}
