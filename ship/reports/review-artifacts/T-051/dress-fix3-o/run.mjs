// node data/dressfix3-o/run.mjs talk|stall|within : at most two workers; one log for each run in logs/.
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const TALK = ["accept-beside", "block-closing", "end", "routes"].map((name) => `src/talk/${name}.test.ts`);
const UPGRADE = ["src/upgrade.test.ts"];
const NEVER = ["-t", "where the answer never goes out"];
const SHORT = ["-t", "lets go of|goes on letting|answers an ordinary|opens a real WebSocket|gives a whole request|touch an answer|stops soon after|answers 417|forgets an answered|still gets every|stops when such"];

const HOLD = ["-t", "lets go of a|goes on letting|answers an ordinary|opens a real WebSocket|answers 417|forgets an answered|still gets every"];

// Also: round1 (its faults and late replies, old and new file) and random (the mixed rounds with a closing, 15 times).
const QUEUES = {
  round1: [
    ...["short_keepalive", "left_timer", "late"].flatMap((FAULT) => ["old", "new"].map((FILE) =>
      ({ name: `upgrade-${FAULT}-${FILE}`, config: "upgrade", files: UPGRADE, more: HOLD, env: { FAULT, FILE } }))),
    { name: "upgrade-late200-new", config: "upgrade", files: UPGRADE, more: HOLD, env: { FAULT: "late", LATE: "200" } },
  ],
  more: [
    ...["old", "new"].map((FILE) =>
      ({ name: `upgrade-late_all-${FILE}`, config: "upgrade", files: UPGRADE, more: HOLD, env: { FAULT: "late_all", FILE } })),
    ...["old", "new"].map((FILE) => ({ name: `talk-short_wait-${FILE}`, config: "talk", files: TALK, env: { FAULT: "short_wait", FILE } })),
  ],
  random: ["old", "new"].map((FILE) => ({ name: `random-${FILE}`, config: "talk", files: TALK.slice(0, 1),
    more: ["-t", "20 mixed rounds with a closing"], env: { FAULT: "ask_no_pair_key", FILE, REPEAT: "15" } })),
  talk: [
    { name: "talk-none-new", config: "talk", files: TALK, env: {} },
    ...["accept_no_keys", "ask_no_pair_key", "ask_no_talk_keys", "end_row_first"].flatMap((FAULT) => ["old", "new"].map((FILE) =>
      ({ name: `talk-${FAULT}-${FILE}`, config: "talk", files: TALK, env: { FAULT, FILE } }))),
  ],
  stall: ["0", "400", "600"].flatMap((STALL) => ["base", "old", "new"].map((FILE) =>
    ({ name: `stuck-${STALL}-${FILE}`, config: "stall", files: UPGRADE, more: NEVER, env: { MODE: "stuck", STALL, FILE } }))),
  within: ["0", "100", "250"].map((AT) =>
    ({ name: `within-400-at-${AT}`, config: "stall", files: UPGRADE, more: SHORT, env: { MODE: "all", STALL: "400", AT } })),
};

async function run({ name, config, files, more = [], env }) {
  const logfile = `${here}logs/${name}.log`;
  const log = openSync(logfile, "w");
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn(`${yaarian}node_modules/.bin/vitest`, ["run", "--root", `${yaarian}services/backend`, "--maxWorkers=1",
        "--no-fsModuleCache", "--reporter=verbose", "--config", `${here}${config}.config.mjs`, ...files, ...more],
      { cwd: yaarian, stdio: ["ignore", log, log], env: { ...process.env, ...env, NO_COLOR: "1", DEPLOY_ENV: "test",
        YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_dressfix3o_test", TMPDIR: `${here}tmp` } });
      child.on("error", reject);
      child.on("exit", resolve);
    });
  } finally {
    closeSync(log);
  }
  const text = readFileSync(logfile, "utf8");
  const ran = (text.match(/fault_ran=|stalled=/g) ?? []).length;
  const lines = [...new Set(text.split("\n").filter((line) => /fault_loaded=|file_loaded=|^after=|^\s+Tests |^\s+[×✗]/.test(line)))];
  console.log(`== ${name}: exit ${code}, ran ${ran}\n${lines.join("\n")}`);
}

const queue = [...QUEUES[process.argv[2]]];
const worker = async () => { for (let next = queue.shift(); next; next = queue.shift()) await run(next); };
await Promise.all([worker(), worker()]);
