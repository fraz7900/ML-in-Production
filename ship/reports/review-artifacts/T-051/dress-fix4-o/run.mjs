// node data/dressfix4-o/run.mjs upgrade|closing|short|locks : at most two workers, one log for each run in logs/.
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const UP = ["src/upgrade.test.ts"];
const BESIDE = ["src/talk/accept-beside.test.ts"];
// FILES=routes and so on: only these talk files, so that two lanes can run side by side. TAG keeps their logs apart.
const TALK = (process.env.FILES ?? "accept-beside,block-closing,routes").split(",").map((name) => `src/talk/${name}.test.ts`);
const TAG = process.env.FILES ? `-${process.env.FILES.replaceAll(",", "+")}` : "";
const REUSE = ["-t", "answers an ordinary refused|opens a real WebSocket"];
const NEVER = ["-t", "where the answer never goes out"];
const CLOSING = ["-t", "a yes beside a closing"];

const both = (name, files, more, env) => ["b07", "new"].map((FILE) => ({ name: `${name}-${FILE}`, files, more, env: { ...env, FILE } }));
const QUEUES = {
  upgrade: [
    ...["faa", "b07", "new"].flatMap((FILE) => [
      { name: `first500-${FILE}`, files: UP, more: REUSE, env: { FAULT: "first500", FILE } },
      ...["0", "200", "450"].map((AT) => ({ name: `stall600-at-${AT}-${FILE}`, files: UP, more: NEVER, env: { STALL: "600", AT, FILE } })),
      { name: `early2300-${FILE}`, files: UP, more: NEVER, env: { FAULT: "early2300", FILE } },
      { name: `early2300-stall-${FILE}`, files: UP, more: NEVER, env: { FAULT: "early2300", STALL: "600", AT: "200", FILE } },
      { name: `early450-${FILE}`, files: UP, more: NEVER, env: { FAULT: "early450", FILE } },
    ]),
  ],
  // One after the other would be calmer, but the two of a pair share the key (0, 0): so one worker (see below).
  closing: [
    ...["1500", "4500", "7000", "12000"].flatMap((HOLD) => both(`hold-${HOLD}`, BESIDE, CLOSING, { HOLD })),
    ...["1500", "4500"].flatMap((HOLD) => both(`hold-${HOLD}-no_keys`, BESIDE, CLOSING, { HOLD, FAULT: "accept_no_keys" })),
  ],
  short: [...both("short_clean", TALK, [], { FAULT: "short_clean" }), ...both("short_yes", BESIDE, [], { FAULT: "short_yes" })],
  locks: ["accept_no_keys", "ask_no_pair_key", "ask_no_talk_keys", "end_row_first"].flatMap((FAULT) => both(FAULT, TALK, [], { FAULT })),
};

async function run({ name, files, more, env }) {
  const logfile = `${here}logs/${name}.log`;
  const log = openSync(logfile, "w");
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn(`${yaarian}node_modules/.bin/vitest`, ["run", "--root", `${yaarian}services/backend`, "--maxWorkers=1",
        "--no-fsModuleCache", "--reporter=verbose", "--config", `${here}o4.config.mjs`, ...files, ...more],
      { cwd: yaarian, stdio: ["ignore", log, log], env: { ...process.env, ...env, NO_COLOR: "1", DEPLOY_ENV: "test",
        YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_dressfix4o_test", TMPDIR: `${here}tmp` } });
      child.on("error", reject);
      child.on("exit", resolve);
    });
  } finally {
    closeSync(log);
  }
  const text = readFileSync(logfile, "utf8");
  const wanted = /fault_loaded=|file_loaded=|^after=|^fault_ran=first|^tried_again|^\s+Tests |^\s+[×✗→]/;
  const lines = [...new Set(text.split("\n").filter((line) => wanted.test(line)))].map((line) => line.slice(0, 260));
  const ran = (text.match(/fault_ran=|stalled=|outside_holds/g) ?? []).length;
  console.log(`== ${name}: exit ${code}, ran ${ran}\n${lines.join("\n")}`);
}

// A second word picks runs by name.
const queue = QUEUES[process.argv[2]].filter(({ name }) => new RegExp(process.argv[3] ?? "").test(name))
  .map((job) => ({ ...job, name: `${job.name}${TAG}` }));
const worker = async () => { for (let next = queue.shift(); next; next = queue.shift()) await run(next); };
await Promise.all(process.argv[2] === "upgrade" ? [worker(), worker()] : [worker()]);
