// X1 second Ctrl-C while adb removes a mapping; X2 Ctrl-C before the script could say 'already running' (foreign LiveKit);
// X3 a child of Metro keeps Metro's output open. Usage: extra.mts x1|x2|x3
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const here = import.meta.dirname;
const which = process.argv[2]!;
const s = join(here, "work", `extra-${which}-${process.pid}`);
for (const p of ["AAA1SERIAL", "BBB2SERIAL"]) mkdirSync(join(s, p), { recursive: true });
writeFileSync(join(s, "devices"), "AAA1SERIAL\tdevice\nBBB2SERIAL\tdevice\n");
if (which === "x2") writeFileSync(join(s, "lk-up"), "started by hand, not by this run\n");
const env: Record<string, string> = which === "x1" ? { FAKE_PAUSE: "remove", FAKE_PAUSE_SECONDS: "1" }
  : which === "x2" ? { FAKE_DOCKER_PS_DELAY: "1" } : { FAKE_METRO: "grandchild" };
const loader = join(here, "../../projects/yaarian/node_modules/tsx/dist/loader.mjs");
const child = spawn(process.execPath, ["--import", loader, join(here, "driver.mts"), s, "run"], {
  detached: true, stdio: ["ignore", "pipe", "pipe"], cwd: here,
  env: { ...process.env, ...env, PATH: `${join(here, "bin")}:${process.env.PATH}`, FAKE_STATE: s, PHONE_TEST_LOCK_FILE: join(s, "lock") },
});
let text = "";
child.stdout.on("data", (c: Buffer) => { text += c.toString(); });
child.stderr.on("data", (c: Buffer) => { text += c.toString(); });
let ended = false;
child.once("exit", () => { ended = true; });
async function until(check: () => boolean, ms: number): Promise<boolean> {
  for (let t = 0; t < ms; t += 25) { if (check()) return true; await delay(25); }
  return false;
}
const ctrlC = () => { process.kill(-child.pid!, "SIGINT"); };
if (which === "x2") { await until(() => existsSync(join(s, "at-docker-ps")), 10_000); ctrlC(); }
else {
  await until(() => text.includes("Step 7"), 15_000); ctrlC();
  if (which === "x1") { await until(() => existsSync(join(s, "at-remove")), 10_000); await delay(100); ctrlC(); }
}
await until(() => text.includes("exit code"), 15_000);
const inTime = await until(() => ended, 6_000);
console.log(`### ${which}\n${text}   tool process ended within 6 s of its last line: ${inTime}`);
console.log(`   mappings left: ${JSON.stringify(readdirSync(join(s, "AAA1SERIAL")).concat(readdirSync(join(s, "BBB2SERIAL"))))}; LiveKit up: ${existsSync(join(s, "lk-up"))}`);
if (existsSync(join(s, "metro.log"))) console.log(`   metro.log ${(statSync(join(s, "metro.log")).mode & 0o777).toString(8)}: ${readFileSync(join(s, "metro.log"), "utf8")}`);
if (existsSync(join(s, "grandchild.pid"))) { try { process.kill(Number(readFileSync(join(s, "grandchild.pid"), "utf8")), "SIGKILL"); } catch { /* gone */ } }
if (!ended) process.kill(child.pid!, "SIGKILL");
