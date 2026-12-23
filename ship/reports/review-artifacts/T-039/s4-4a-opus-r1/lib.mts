// Written again from memory, not run.
import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const here = import.meta.dirname;
export const yaarian = join(here, "../../projects/yaarian");
export const NEW = join(yaarian, "scripts");
export const OLD = join(here, "old/scripts");
const loader = join(yaarian, "node_modules/tsx/dist/loader.mjs");
export const sleep = (ms: number) => delay(ms);

/** One pretended computer: a shared docker and lock, and one or more project folders. */
export interface World { name: string; dir: string; docker: string; lock: string; env: Record<string, string> }
export function world(name: string): World {
  const dir = join(here, "work", `${name}-${process.pid}`);
  const docker = join(dir, "docker");
  mkdirSync(docker, { recursive: true });
  return { name, dir, docker, lock: join(dir, "lock"), env: {} };
}
export function folder(w: World, name = "A", scripts = NEW): string {
  const f = join(w.dir, name);
  for (const p of ["scripts", "infra", "data", "AAA1SERIAL", "BBB2SERIAL"]) mkdirSync(join(f, p), { recursive: true });
  copyFileSync(join(scripts, "phone-test-livekit.sh"), join(f, "scripts", "phone-test-livekit.sh"));
  copyFileSync(join(yaarian, "infra/docker-compose.phone-test.yml"), join(f, "infra/docker-compose.phone-test.yml"));
  writeFileSync(join(f, "devices"), "AAA1SERIAL\tdevice\nBBB2SERIAL\tdevice\n");
  return f;
}
export interface Proc { child: ChildProcess; out: () => string; exited: Promise<string>; ended: () => boolean }
function track(child: ChildProcess): Proc {
  let text = ""; let ended = false;
  child.stdout!.on("data", (c: Buffer) => { text += c.toString(); });
  child.stderr!.on("data", (c: Buffer) => { text += c.toString(); });
  const exited = new Promise<string>((r) => child.once("exit", (code, sig) => { ended = true; r(String(sig ?? code)); }));
  return { child, out: () => text, exited, ended: () => ended };
}
function envOf(w: World, f: string, extra: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, PATH: `${join(here, "bin")}:${process.env.PATH}`, FAKE_STATE: f, FAKE_DOCKER: w.docker, PHONE_TEST_LOCK_FILE: w.lock, ...w.env, ...extra };
}
export function tool(w: World, f: string, mode: "run" | "stop", extra: Record<string, string> = {}, scripts = NEW): Proc {
  return track(spawn(process.execPath, ["--import", loader, join(here, "driver.mts"), scripts, f, mode], {
    detached: true, stdio: ["ignore", "pipe", "pipe"], cwd: yaarian, env: envOf(w, f, extra),
  }));
}
/** A person calls the script by hand in a folder. */
export function byHand(w: World, f: string, args: string[], extra: Record<string, string> = {}): Proc {
  return track(spawn("/bin/bash", [join(f, "scripts", "phone-test-livekit.sh"), ...args], {
    detached: true, stdio: ["ignore", "pipe", "pipe"], cwd: f, env: envOf(w, f, extra),
  }));
}
export async function until(check: () => boolean, ms = 20_000): Promise<boolean> {
  for (let t = 0; t < ms; t += 25) { if (check()) return true; await delay(25); }
  return false;
}
/** Process number of the running LiveKit script of this folder (only ours: the path is inside our scratch). */
export function scriptPid(f: string): number | undefined {
  for (const p of readdirSync("/proc")) {
    if (!/^\d+$/.test(p)) continue;
    try {
      const args = readFileSync(`/proc/${p}/cmdline`, "utf8").split("\0");
      if (args[0] === "/bin/bash" && args[1] === join(f, "scripts", "phone-test-livekit.sh")) {
        const ppid = readFileSync(`/proc/${p}/stat`, "utf8").split(") ")[1]!.split(" ")[1]!;
        let parentIsScript = false;
        try { parentIsScript = readFileSync(`/proc/${ppid}/cmdline`, "utf8").includes(join(f, "scripts", "phone-test-livekit.sh")); } catch { /* gone */ }
        if (!parentIsScript) return Number(p);
      }
    } catch { /* gone */ }
  }
  return undefined;
}
export const lines = (t: string) => t.trim().split("\n").filter(Boolean).map((l) => `     | ${l}`).join("\n");
export const up = (w: World) => existsSync(join(w.docker, "up"));
export const upId = (w: World) => (up(w) ? readFileSync(join(w.docker, "up"), "utf8").slice(0, 8) : "none");
function gone(pidFile: string): string {
  if (!existsSync(pidFile)) return "never started";
  const pid = Number(readFileSync(pidFile, "utf8"));
  try { process.kill(pid, 0); return `ALIVE ${pid}`; } catch { return "gone"; }
}
export function left(w: World, f: string): string {
  const maps = ["AAA1SERIAL", "BBB2SERIAL"].flatMap((p) => readdirSync(join(f, p)).map((n) => `${p[0]}:${n}`));
  const np = join(f, "data", "phone-call-test.json");
  const note = existsSync(np) ? `stopped=${(JSON.parse(readFileSync(np, "utf8")) as { stopped?: boolean }).stopped === true}` : "none";
  return `metro ${gone(join(f, "metro.pid"))}; backend ${gone(join(f, "backend.pid"))}; database ${existsSync(join(f, "database")) ? "LEFT" : "none"}; LiveKit ${up(w) ? "UP" : "down"}; phones [${maps.join(" ")}]; note ${note}`;
}
export function reap(f: string): void {
  for (const n of ["metro.pid", "backend.pid"]) {
    if (gone(join(f, n)).startsWith("ALIVE")) process.kill(Number(readFileSync(join(f, n), "utf8")), "SIGKILL");
  }
}
export async function stopAndShow(w: World, f: string, extra: Record<string, string> = {}, scripts = NEW): Promise<string> {
  const began = performance.now();
  const s = tool(w, f, "stop", extra, scripts);
  await s.exited;
  console.log(`   --stop (${((performance.now() - began) / 1000).toFixed(1)} s):\n${lines(s.out())}`);
  return s.out();
}
export const has = (dir: string, n: string) => () => existsSync(join(dir, n));
