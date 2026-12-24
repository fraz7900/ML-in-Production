// node data/s4-4i-opus-r2/stall.mjs   Ctrl-C while the command stands still for a moment (a busy computer): what does the tsx launcher do?
// The stand-still is made with SIGSTOP and SIGCONT to the command process that this file started.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const here = fileURLToPath(new URL("./", import.meta.url)), root = fileURLToPath(new URL("../../", import.meta.url));
const tmp = "data/s4-4i-opus-r2/t";
mkdirSync(join(root, tmp), { recursive: true });
const sleep = (ms) => new Promise((d) => setTimeout(d, ms));
const text = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "");
await Promise.all([0, 20, 45, 100, 300].map(async (still) => {
  const state = mkdtempSync(join(here, "stall-"));
  const child = spawn(process.execPath, ["projects/yaarian/node_modules/tsx/dist/cli.mjs", "data/s4-4i-opus-r2/phone-call-test-child.ts", "run"], {
    cwd: root, detached: true, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: tmp, TSX_DISABLE_CACHE: "1", FAKE_LOCK: `opus-stall-${process.pid}-${still}`, FAKE_STATE: state, FAKE_ADB: join(here, "fake-adb.mjs"), FAKE_NOTE: join(state, "note.json") },
  });
  let out = "";
  child.stdout.on("data", (c) => (out += c)); child.stderr.on("data", (c) => (out += c));
  const ended = new Promise((d) => child.once("exit", (code, signal) => d({ code, signal })));
  for (let i = 0; i < 600 && !out.includes("Ready."); i++) await sleep(25);
  const pid = JSON.parse(text(join(state, "note.json"))).runner.pid;
  out = "";
  if (still) process.kill(pid, "SIGSTOP");
  process.kill(-child.pid, "SIGINT");
  await sleep(still);
  if (still) try { process.kill(pid, "SIGCONT"); } catch { /* gone */ }
  const end = await ended;
  console.log(JSON.stringify({ "stands still for ms": still, end, last: out.trim().split("\n").at(-1).slice(0, 120), "note closed": JSON.parse(text(join(state, "note.json"))).stopped === true, "ports left": text(join(state, "maps")).split("\n").filter(Boolean).length }));
}));
process.exit(0);
