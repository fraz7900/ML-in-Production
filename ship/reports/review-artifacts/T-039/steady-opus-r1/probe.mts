// Direct probes of execLiveKitScript with stand-in scripts. Every process here ends by itself within 16 s.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { readProcessStartTime } from "../../projects/yaarian/scripts/phone-test-cleanup.js";
import { execLiveKitScript } from "../../projects/yaarian/scripts/phone-test-servers.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "probe-files");
mkdirSync(dir, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function script(name: string, body: string): string {
  const path = join(dir, `${name}.sh`);
  writeFileSync(path, `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  return path;
}
const pidPath = (name: string) => join(dir, `${name}-${process.pid}.pid`);
async function pidOf(name: string): Promise<number> {
  const path = pidPath(name);
  const read = () => (existsSync(path) ? readFileSync(path, "utf8") : "");
  for (let i = 0; i < 200 && !read().endsWith("\n"); i++) await sleep(25);
  return Number.parseInt(read(), 10);
}
async function abortWhenReady(name: string, path: string) {
  const ac = new AbortController();
  const pending = execLiveKitScript("start", ac.signal, path, 60_000);
  const pid = await pidOf(name);
  const at = performance.now();
  ac.abort();
  const res = await pending;
  return { ms: Math.round(performance.now() - at), pid, res };
}
const show = (name: string, ms: number, res: { ok: boolean; code: number | null; stderr: string }, more = "") =>
  console.log(`${name}: ${ms} ms, ok=${res.ok}, code=${res.code}, stderr=${JSON.stringify(res.stderr)} ${more}`);

const quiet = (name: string, seconds: number) =>
  `bash -c 'trap "" INT TERM; echo $$ > "${pidPath(name)}"; exec sleep ${seconds}' >/dev/null 2>&1 &`;

// P1: a member that has ended and is never collected: its parent has left the group and does not wait for it.
const py = `import os,sys,time
pid=os.fork()
if pid==0:
    time.sleep(15); os._exit(0)
os.setpgid(0,0)
open(sys.argv[1],"w").write(str(pid)+chr(10))
time.sleep(15)`;
async function p1() {
  const pyFile = join(dir, "uncollected.py");
  writeFileSync(pyFile, py);
  const path = script("p1", `python3 -I "${pyFile}" "${pidPath("p1")}" >/dev/null 2>&1 &\ntrap 'exit 0' INT\nwait`);
  const { ms, pid, res } = await abortWhenReady("p1", path);
  show("P1 uncollected member, script exits 0", ms, res, `member in table=${readProcessStartTime(pid) !== null}`);
}
// P2: Ctrl-C and the script ends well at once.
async function p2() {
  const path = script("p2", `trap 'exit 0' INT\necho 1 > "${pidPath("p2")}"\nsleep 5 & wait`);
  const { ms, res } = await abortWhenReady("p2", path);
  show("P2 abort, script exits 0, child holds the pipe", ms, res);
}
// P3: the time limit (SIGTERM) with a quiet child that ignores it.
async function p3() {
  const path = script("p3", `${quiet("p3", 12)}\nwait`);
  const began = performance.now();
  const res = await execLiveKitScript("start", undefined, path, 1_500);
  show("P3 time limit 1500", Math.round(performance.now() - began), res, `child left=${readProcessStartTime(await pidOf("p3")) !== null}`);
}
// P4: a good run that leaves a background child: nobody signalled it.
async function p4() {
  const path = script("p4", `sleep 4 >/dev/null 2>&1 &\necho fine`);
  const began = performance.now();
  const res = await execLiveKitScript("start", new AbortController().signal, path, 30_000);
  show("P4 good run with a quiet child", Math.round(performance.now() - began), res);
}
// P5: a child outside the group that holds the pipe: the wait for the pipes has no limit of its own.
async function p5() {
  const path = script("p5", `echo 1 > "${pidPath("p5")}"\nsetsid sleep 13 &\nwait`);
  const { ms, res } = await abortWhenReady("p5", path);
  show("P5 child outside the group holds the pipe for 13 s", ms, res);
}
await Promise.all([p1(), p2(), p3(), p4(), p5()]);
