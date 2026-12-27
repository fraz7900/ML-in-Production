// node data/dressfix5-o/run.mjs upgrade|beside [name pattern] : one log for each run in logs/. At most two workers.
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const UP = "src/upgrade.test.ts";
const BESIDE = "src/talk/accept-beside.test.ts";
const REUSE = ["-t", "answers an ordinary refused|opens a real WebSocket"];
const NEVER = ["-t", "where the answer never goes out"];
const THREE = ["-t", "keeps three closings behind a yes"];
const VERSIONS = ["faa", "b07", "fix4", "new"];
const each = (name, file, more, env) => VERSIONS.map((FILE) => ({ name: `${name}-${FILE}`, file, more, env: { ...env, FILE } }));

const QUEUES = {
  upgrade: [
    ...["clean150", "cut500", "cut1200", "idle200"].flatMap((FAULT) => each(FAULT, UP, REUSE, { FAULT })),
    ...each("reuse-stall600", UP, REUSE, { STALL: "600", AT: "reuse" }),
    ...["first", "0", "200", "450"].flatMap((AT) => each(`never-stall600-${AT}`, UP, NEVER, { STALL: "600", AT })),
    ...each("second180", UP, REUSE, { FAULT: "second180" }),
    ...each("never-stall600-accept", UP, NEVER, { STALL: "600", AT: "accept" }),
    ...each("early2200-stall600-accept", UP, NEVER, { FAULT: "early2200", STALL: "600", AT: "accept" }),
    ...["early2200", "early450"].flatMap((FAULT) => each(FAULT, UP, NEVER, { FAULT })),
    ...["first", "0", "450"].flatMap((AT) => each(`early2200-stall600-${AT}`, UP, NEVER, { FAULT: "early2200", STALL: "600", AT })),
  ],
  // One worker: the key (0, 0) is the whole database's.
  beside: [
    ...each("none", BESIDE, THREE, {}),
    ...each("short_yes", BESIDE, THREE, { FAULT: "short_yes" }),
    ...each("no_keys", BESIDE, THREE, { FAULT: "no_keys" }),
    ...["1500", "4500"].flatMap((HOLD) => each(`hold${HOLD}`, BESIDE, THREE, { HOLD })),
    ...each("stall600", BESIDE, THREE, { STALL: "600", AT: "0" }),
    ...each("stall1500", BESIDE, THREE, { STALL: "1500", AT: "20" }),
    { name: "short_yes-all-new", file: BESIDE, more: [], env: { FAULT: "short_yes", FILE: "new" } },
  ],
};

async function run({ name, file, more, env }) {
  const logfile = `${here}logs/${name}.log`;
  const log = openSync(logfile, "w");
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn(`${yaarian}node_modules/.bin/vitest`, ["run", "--root", `${yaarian}services/backend`, "--maxWorkers=1",
        "--no-fsModuleCache", "--reporter=verbose", "--config", `${here}o5.config.mjs`, file, ...more],
      { cwd: yaarian, stdio: ["ignore", log, log], env: { ...process.env, ...env, NO_COLOR: "1", DEPLOY_ENV: "test",
        YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_dressfix5o_test", TMPDIR: `${here}tmp` } });
      child.on("error", reject);
      child.on("exit", resolve);
    });
  } finally {
    closeSync(log);
  }
  const text = readFileSync(logfile, "utf8");
  const loaded = text.includes(`:${env.FILE}\n`) && (!env.FAULT || text.includes(`fault_loaded=${env.FAULT}\n`));
  const wanted = /^(measured|lived|stalled|tried_again|outside_)|^\s+Tests |^\s+[✓×✗→]|^(AssertionError|Error|ParkWaitError)/;
  const lines = text.split("\n").filter((line) => wanted.test(line)).map((line) => line.slice(0, 230));
  console.log(`== ${name}: exit ${code}, loaded ${loaded}, ran ${(text.match(/^fault_ran=/gm) ?? []).length}\n${lines.join("\n")}`);
}

const queue = QUEUES[process.argv[2]].filter(({ name }) => new RegExp(process.argv[3] ?? "").test(name));
const worker = async () => { for (let next = queue.shift(); next; next = queue.shift()) await run(next); };
// ONE=1: one worker, so that an upgrade lane can run beside the other file.
await Promise.all(process.argv[2] === "upgrade" && !process.env.ONE ? [worker(), worker()] : [worker()]);
