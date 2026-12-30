// Runs the builder's table (table.test.ts, a copy that takes script and shard from outside) against planted faults and says which
// case saw each. Usage: node faults.mjs [all] [long] <first digits> ...
//   without `all` a run ends at its first red case. `long`: only the five rows that cut at every call, in four shards side by side;
//   without it only the other rows, two faults side by side.
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const args = process.argv.slice(2);
const all = args.includes("all");
const long = args.includes("long");
const digits = args.filter((one) => /^\d+$/.test(one));
const names = readdirSync(at("mutants/")).filter((name) => digits.some((one) => name.startsWith(`${one}-`))).sort();
const LONG = "cut off at every call";

const table = (name, flag, shard) => new Promise((resolve) => {
  const child = spawn(process.execPath, ["--import", "tsx", "--test-reporter=tap", flag, at("table.test.ts")], {
    cwd: at("../../projects/yaarian/"), detached: true, env: { ...process.env, SCRIPT: at(`mutants/${name}`), SHARD: shard } });
  let out = "";
  let stopped = false;
  const seen = () => [...new Set([...out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((hit) => hit[1]))].filter((one) => !one.startsWith("yaarian.sh"));
  const read = (chunk) => {
    out += chunk;
    if (all || stopped || !seen().length) return;
    stopped = true;
    process.kill(-child.pid, "SIGKILL");
  };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  child.on("close", () => resolve({ red: seen(), passed: Number(/^# pass (\d+)/m.exec(out)?.[1] ?? NaN) }));
});

const run = async (name) => {
  const from = Date.now();
  const parts = long ? await Promise.all(["0", "1", "2", "3"].map((shard) => table(name, `--test-name-pattern=${LONG}`, shard)))
    : [await table(name, `--test-skip-pattern=${LONG}`, "")];
  const red = [...new Set(parts.flatMap((part) => part.red))];
  const passed = parts.map((part) => part.passed).join("+");
  console.log(`${name}: ${red.length ? `RED, ${all ? red.length : "first"}: ${red.slice(0, 4).join(" | ")}` : `not seen by the ${long ? "long" : "short"} rows (passed ${passed})`}, ${((Date.now() - from) / 1000).toFixed(0)} s`);
};
const queue = [...names];
await Promise.all((long ? [1] : [1, 2]).map(async () => { while (queue.length) await run(queue.shift()); }));
