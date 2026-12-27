// Review only (F8, O): every fault against every older suite that names the outbox, the panel or the report form. Four workers.
// A fault leaves the queue at its first red suite. `green` is the same run without a fault, so that a red one means something.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const faults = process.argv.slice(2);
const files = readdirSync(path.join(app, "__tests__")).filter((f) => f.endsWith(".test.ts") && f !== "f8ReportWords.test.ts" && /safetyOutbox|ReportPanel|SafetyPanel|Send report/.test(readFileSync(path.join(app, "__tests__", f), "utf8")));
const CHUNKS = 6;
const order = [...files].sort((a, b) => Number(/reportWords/.test(b)) - Number(/reportWords/.test(a)));
const chunks = Array.from({ length: CHUNKS }, (_, i) => order.filter((_f, n) => n % CHUNKS === i));
const queue = chunks.flatMap((chunk, i) => faults.map((fault) => ({ fault, chunk, i })));
const red = new Map();
const done = new Map();
const one = ({ fault, chunk, i }) => new Promise((resolve) => {
  const pattern = `__tests__/(${chunk.map((f) => f.replace(".test.ts", "")).join("|")})\\.test`;
  const child = spawn(path.resolve(app, "../../node_modules/.bin/jest"), ["--config", path.join(here, "jest.config.js"), "--runInBand", "--no-cache", "--forceExit", ...(fault === "none" ? [] : ["--bail"]), `--testPathPatterns=${pattern}`], { cwd: app, env: { ...process.env, APPSIDE: "1", FAULT: fault } });
  let all = "";
  child.stdout.on("data", (d) => { all += d; });
  child.stderr.on("data", (d) => { all += d; });
  child.on("close", () => {
    writeFileSync(path.join(here, `log-sweep-${fault}-${i}.txt`), all);
    const failed = [...new Set([...all.matchAll(/● (.+)/g)].map((m) => m[1]))];
    if (/^Tests:.*failed/m.test(all) || !/^Tests:/m.test(all)) red.set(fault, [...(red.get(fault) ?? []), `chunk ${i}: ${failed.slice(0, 3).join(" | ")}`]);
    done.set(fault, [...(done.get(fault) ?? []), all.match(/^Tests:.*/m)?.[0] ?? "no result"]);
    resolve();
  });
});
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length > 0) {
    const next = queue.shift();
    if (next.fault !== "none" && red.has(next.fault)) continue;
    await one(next);
  }
}));
console.log(`${files.length} suites in ${CHUNKS} chunks`);
for (const fault of faults) console.log(`${fault}: ${red.has(fault) ? `RED ${red.get(fault).join(" || ")}` : "all green"} (${(done.get(fault) ?? []).join("; ")})`);
