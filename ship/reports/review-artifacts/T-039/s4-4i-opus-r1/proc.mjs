// From the worktree root: node data/s4-4i-opus-r1/proc.mjs
// The real command process behind the real tsx launcher. Signals go only to process groups that this file started.
import { spawn, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const here = fileURLToPath(new URL("./", import.meta.url));
const root = fileURLToPath(new URL("../../", import.meta.url));
const adb = join(here, "fake-adb.mjs");
chmodSync(adb, 0o700);
// Relative, so that the socket of tsx is short enough.
const tmp = "data/s4-4i-opus-r1/t";
mkdirSync(join(root, tmp), { recursive: true });
const cli = "projects/yaarian/node_modules/tsx/dist/cli.mjs";
const show = (name, value) => console.log(`\n## ${name}\n${JSON.stringify(value, null, 1)}`);
const text = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
const sleep = (ms) => new Promise((d) => setTimeout(d, ms));
let n = 0;
function folder(lock = `opus-proc-${process.pid}-${n++}`) {
  const state = mkdtempSync(join(here, "proc-"));
  return { state, lock, env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: tmp, TSX_DISABLE_CACHE: "1", FAKE_LOCK: lock, FAKE_STATE: state, FAKE_ADB: adb, FAKE_NOTE: join(state, "note.json") } };
}
function start(mode, { env }) {
  const child = spawn(process.execPath, [cli, "data/s4-4i-opus-r1/phone-call-test-child.ts", mode], { cwd: root, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  const from = performance.now();
  const ended = new Promise((d) => child.once("exit", (code, signal) => d({ code, signal, ms: Math.round(performance.now() - from), out: out.trim().split("\n") })));
  return { child, ended, out: () => out, group: (sig) => process.kill(-child.pid, sig) };
}
async function until(test, ms = 15_000) {
  const end = Date.now() + ms;
  while (!test()) { if (Date.now() > end) throw new Error("waited too long"); await sleep(20); }
}
const ready = async (f) => { const r = start("run", f); await until(() => r.out().includes("Ready.")).catch((e) => { console.log(r.out()); throw e; }); return r; };
const inner = (f) => JSON.parse(text(join(f.state, "note.json"))).runner.pid;
const tail = (r, k = 3) => ({ code: r.code, signal: r.signal, last: r.out.slice(-k) });
const only = process.argv[2];

const cases = {
  async "beside a run: same folder, other folder"() {
    const a = folder(), b = folder(a.lock);
    const run = await ready(a);
    const log = text(join(a.state, "log"));
    const [s1, s2, r1, r2] = await Promise.all([start("stop", a).ended, start("stop", b).ended, start("run", a).ended, start("run", b).ended]);
    const quiet = log === text(join(a.state, "log")) && !existsSync(join(b.state, "log"));
    run.group("SIGINT");
    const end = await run.ended;
    return { "--stop same": tail(s1), "--stop other": tail(s2), "run same": tail(r1), "run other": tail(r2), "phones untouched": quiet, end: tail(end), maps: text(join(a.state, "maps")), "other folder afterwards": tail(await start("stop", b).ended, 1) };
  },
  async "Ctrl-C five times"() {
    const a = folder(); const run = await ready(a);
    for (let i = 0; i < 5; i++) { run.group("SIGINT"); await sleep(120); }
    const end = await run.ended;
    return { end: tail(end, 9), maps: text(join(a.state, "maps")), after: tail(await start("stop", a).ended, 1) };
  },
  async "kill -9 of the whole command, closed terminal, crash with a command out"() {
    const out = {};
    for (const sig of ["SIGKILL", "SIGHUP", "SIGTERM"]) {
      const a = folder(), b = folder(a.lock); const run = await ready(a);
      run.group(sig); await run.ended; await sleep(50);
      const other = await start("stop", b).ended;
      const again = await start("run", a).ended;
      const stop = await start("stop", a).ended;
      out[sig] = { "lock free for another folder": tail(other, 1), "run again": tail(again, 1), "--stop": tail(stop, 2), maps: text(join(a.state, "maps")) };
    }
    return out;
  },
  async "kill -9 of the launcher only: the command goes on without a window"() {
    const a = folder(), b = folder(a.lock); const run = await ready(a);
    const pid = inner(a);
    run.child.kill("SIGKILL"); await run.ended; await sleep(100);
    const same = await start("stop", a).ended, other = await start("stop", b).ended, begin = await start("run", b).ended;
    const found = execFileSync("pgrep", ["-af", "require.*phone-call-test-child"], { encoding: "utf8" }).split("\n").filter((l) => l.startsWith(`${pid} `)).length;
    process.kill(pid, "SIGINT"); await until(() => !existsSync(`/proc/${pid}`));
    return { "--stop same": tail(same, 1), "--stop other": tail(other, 1), "run other": tail(begin, 1), "found by the pgrep of the sentence": found, "after kill -INT": tail(await start("stop", a).ended, 1), maps: text(join(a.state, "maps")) };
  },
  async "eight runs and four --stop at the same moment"() {
    const lock = `opus-same-${process.pid}`;
    const all = Array.from({ length: 8 }, () => folder(lock)), running = all.map((f) => start("run", f));
    const stops = Array.from({ length: 4 }, () => start("stop", folder(lock)));
    await sleep(6_000);
    const inside = running.filter((r) => r.out().includes("Ready.")).length;
    const touched = all.filter((f) => existsSync(join(f.state, "log"))).length;
    for (const r of running) if (r.child.exitCode === null) r.group("SIGINT");
    const ends = await Promise.all(running.map((r) => r.ended));
    await Promise.all(stops.map((s) => s.ended));
    return { inside, touched, refused: ends.filter((e) => e.out[0].startsWith("Refused")).length };
  },
  async "an adb that never answers during the clean-up"() {
    const a = folder(), b = folder(a.lock); const run = await ready(a);
    writeFileSync(join(a.state, "hang"), "--remove tcp:17881");
    const from = performance.now();
    run.group("SIGINT");
    await until(() => existsSync(join(a.state, "hanging")));
    const other = await start("run", b).ended;
    const end = await run.ended, took = Math.round(performance.now() - from);
    writeFileSync(join(a.state, "hang"), "no such words");
    return { "another folder meanwhile": tail(other, 1), end: tail(end, 8), took, "--stop": tail(await start("stop", a).ended, 1), maps: text(join(a.state, "maps")) };
  },
  async "Ctrl-C during the phone part of --stop"() {
    const a = folder(); const run = await ready(a);
    run.group("SIGKILL"); await run.ended;
    writeFileSync(join(a.state, "hang"), "force-stop");
    const stop = start("stop", a);
    await until(() => existsSync(join(a.state, "hanging")));
    stop.group("SIGINT"); await sleep(100); stop.group("SIGINT");
    const end = await stop.ended;
    writeFileSync(join(a.state, "hang"), "no such words");
    return { end: tail(end, 7), again: tail(await start("stop", a).ended, 1), maps: text(join(a.state, "maps")) };
  },
};
for (const [name, body] of Object.entries(cases)) if (!only || name.includes(only)) show(name, await body().catch((e) => `NOT RUN: ${e.message}`));
process.exit(0);
