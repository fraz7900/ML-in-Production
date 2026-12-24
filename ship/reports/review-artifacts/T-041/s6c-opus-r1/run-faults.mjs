// node run-faults.mjs FILE [name...]: each fault in its own vitest process, four at a time; lane "closing" one at a time.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const HERE = new URL(".", import.meta.url).pathname;
const YAARIAN = `${HERE}../../projects/yaarian`;
const file = process.argv[2].startsWith("/") ? process.argv[2] : `${HERE}${process.argv[2]}`;
const { FAULTS } = await import(file);
const wanted = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(FAULTS);

const one = (name) => new Promise((done) => {
  const run = spawn(`${YAARIAN}/node_modules/.bin/vitest`,
    ["run", "--config", `${HERE}vitest.config.mjs`, "--fsModuleCache=false", "--maxWorkers=1", ...FAULTS[name].tests],
    { cwd: `${YAARIAN}/services/backend`, env: { ...process.env, FAULTS: file, FAULT: name } });
  let out = "";
  run.stdout.on("data", (part) => { out += part; });
  run.stderr.on("data", (part) => { out += part; });
  run.on("close", (code) => {
    writeFileSync(`${HERE}logs/fault-${name}.log`, out);
    const failed = [...out.matchAll(/^\s+× (.*?)(?: \d+ms)?$/gm)].map((found) => found[1]);
    console.log(name, "|", code === 0 ? "GREEN (not noticed)" : "red", out.includes(`APPLIED ${name}`) ? "" : "NOT APPLIED", failed.length,
      failed.slice(0, 2).join(" | ").slice(0, 170));
    done();
  });
});
const lane = async (names) => { for (let next = names.shift(); next; next = names.shift()) await one(next); };
const closing = wanted.filter((name) => FAULTS[name].lane === "closing");
const free = wanted.filter((name) => FAULTS[name].lane !== "closing");
await Promise.all([lane(closing), lane(free), lane(free), lane(free), lane(free)]);
