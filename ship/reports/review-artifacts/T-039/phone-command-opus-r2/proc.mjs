// Run from the worktree root: node data/phone-command-opus-r2/proc.mjs
// Signals go only to processes that this file started.
import { spawn } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const here = fileURLToPath(new URL("./", import.meta.url));
const adb = join(here, "fake-adb.mjs");
chmodSync(adb, 0o700);
const show = (name, value) => console.log(`\n## ${name}\n${JSON.stringify(value, null, 1)}`);
const text = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
function folder() {
  const state = mkdtempSync(join(here, "proc-"));
  return { state, env: { ...process.env, TSX_DISABLE_CACHE: "1", FAKE_STATE: state, FAKE_ADB: adb, FAKE_NOTE: join(state, "note.json") } };
}
function start(mode, env) {
  const child = spawn(process.execPath, [join(here, "proc-child.mjs"), mode], { env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  const ended = new Promise((d) => child.once("close", (code, signal) => d({ code, signal, out: out.trim().split("\n") })));
  return { child, ended, out: () => out };
}
async function until(test, ms = 20_000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error("waited too long");
    await new Promise((d) => setTimeout(d, 20));
  }
}
async function crash() {
  const { state, env } = folder();
  const run = start("run", env);
  await until(() => run.out().includes("Step 7"));
  const beside = await start("stop", env).ended;
  const second = await start("run", env).ended;
  run.child.kill("SIGKILL");
  await run.ended;
  appendFileSync(join(state, "maps"), "FAKE_ONE tcp:9000 tcp:9000\n");
  const mapsAfterCrash = text(join(state, "maps")).split("\n").length - 1;
  const [a, b] = [start("stop", env), start("stop", env)];
  const both = await Promise.all([a.ended, b.ended]);
  const last = await start("stop", env).ended;
  show("A: --stop and a run beside a run, SIGKILL, two --stop at once, one more", { beside, second, mapsAfterCrash, both, last, maps: text(join(state, "maps")), note: text(env.FAKE_NOTE) });
}
async function interrupt() {
  const { state, env } = folder();
  const run = start("run", env);
  await until(() => text(join(state, "log")).includes("install"));
  run.child.kill("SIGINT");
  run.child.kill("SIGINT");
  const ended = await run.ended;
  const log = text(join(state, "log")).split("\n");
  show("B: Ctrl-C twice during the first install", { ended, afterInstall: log.slice(log.findIndex((l) => l.includes("install"))), maps: text(join(state, "maps")), note: text(env.FAKE_NOTE) });
}
await Promise.all([crash(), interrupt()]);
