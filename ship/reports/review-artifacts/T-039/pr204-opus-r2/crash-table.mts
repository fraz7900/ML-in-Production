// Ends the real tool at each step (SIGKILL to it alone = crash; SIGHUP to its group = terminal closed;
// SIGINT to its group = Ctrl-C), then runs --stop and looks at what is left. Usage: crash-table.mts [filter]
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const here = import.meta.dirname;
const tsxLoader = join(here, "../../projects/yaarian/node_modules/tsx/dist/loader.mjs");
const filter = process.argv[2] ?? "";

type Kill = "SIGKILL" | "SIGHUP" | "SIGINT";
interface Case { name: string; kill: Kill; at: (s: string, out: () => string) => boolean; env?: Record<string, string>; stopDelayMs?: number; beforeStop?: (s: string) => void }

function gone(pidFile: string): string {
  if (!existsSync(pidFile)) return "never started";
  const pid = Number(readFileSync(pidFile, "utf8"));
  try { process.kill(pid, 0); return `ALIVE ${pid}`; } catch { return "gone"; }
}
function start(state: string, mode: string, env: Record<string, string>) {
  const child = spawn(process.execPath, ["--import", tsxLoader, join(here, "driver.mts"), state, mode], {
    detached: true, stdio: ["ignore", "pipe", "pipe"], cwd: here,
    env: { ...process.env, ...env, PATH: `${join(here, "bin")}:${process.env.PATH}`, FAKE_STATE: state, PHONE_TEST_LOCK_FILE: join(state, "lock") },
  });
  let text = "";
  child.stdout.on("data", (c: Buffer) => { text += c.toString(); });
  child.stderr.on("data", (c: Buffer) => { text += c.toString(); });
  const exited = new Promise<string>((r) => child.once("exit", (code, sig) => r(String(sig ?? code))));
  return { child, out: () => text, exited };
}
const lines = (t: string) => t.trim().split("\n").filter((l) => l !== "").map((l) => `     | ${l}`).join("\n");
function left(s: string): string {
  const maps = ["AAA1SERIAL", "BBB2SERIAL"].flatMap((p) => readdirSync(join(s, p)).map((f) => `${p[0]}:${f}`));
  const note = existsSync(join(s, "phone-call-test.json")) ? JSON.parse(readFileSync(join(s, "phone-call-test.json"), "utf8")) as { stopped?: boolean } : undefined;
  return `metro ${gone(join(s, "metro.pid"))}; backend ${gone(join(s, "backend.pid"))}; database ${existsSync(join(s, "database")) ? "LEFT" : "none"}; LiveKit ${existsSync(join(s, "lk-up")) ? "UP" : "down"}; phones [${maps.join(" ")}]; note ${note ? `stopped=${note.stopped === true}` : "none"}`;
}

const seen = (f: string) => (s: string) => existsSync(join(s, f));
const step7 = (_s: string, out: () => string) => out().includes("Step 7");
const cases: Case[] = [];
for (const kill of ["SIGKILL", "SIGHUP", "SIGINT"] as const) {
  cases.push(
    { name: `${kill} step1 adb devices`, kill, at: seen("at-devices"), env: { FAKE_PAUSE: "devices" } },
    { name: `${kill} step2 compose, container up after 4 s, --stop at once`, kill, at: seen("at-compose"), env: { FAKE_COMPOSE_DELAY: "4" } },
    { name: `${kill} step3 backend never ready`, kill, at: seen("backend.pid"), env: { FAKE_BACKEND: "never" } },
    { name: `${kill} step4 Metro never listens`, kill, at: seen("metro.pid"), env: { FAKE_METRO: "never" } },
    { name: `${kill} step4 Metro ignores SIGTERM`, kill, at: seen("metro.pid"), env: { FAKE_METRO: "stubborn" } },
    { name: `${kill} step5 while adding 8081`, kill, at: seen("at-add_8081"), env: { FAKE_PAUSE: "add_8081" } },
    { name: `${kill} step6 while opening the app`, kill, at: seen("at-open"), env: { FAKE_PAUSE: "open" } },
    { name: `${kill} step7`, kill, at: step7 },
  );
}
cases.push(
  { name: "PHONES one unplugged before --stop", kill: "SIGKILL", at: step7, beforeStop: (s) => writeFileSync(join(s, "devices"), "AAA1SERIAL\tdevice\n") },
  { name: "PHONES one unauthorized before --stop", kill: "SIGKILL", at: step7, beforeStop: (s) => writeFileSync(join(s, "devices"), "AAA1SERIAL\tdevice\nBBB2SERIAL\tunauthorized\n") },
  { name: "PHONES adb cannot be asked", kill: "SIGKILL", at: step7, beforeStop: (s) => writeFileSync(join(s, "adb-broken"), "x") },
  { name: "PHONES adb refuses to remove", kill: "SIGKILL", at: step7, beforeStop: (s) => writeFileSync(join(s, "adb-fail-remove"), "x") },
  { name: "PHONES adb refuses the list", kill: "SIGKILL", at: step7, beforeStop: (s) => writeFileSync(join(s, "adb-fail-list"), "x") },
  { name: "PHONES foreign mapping added after the crash", kill: "SIGKILL", at: step7, beforeStop: (s) => { writeFileSync(join(s, "AAA1SERIAL", "map_3000"), "tcp:3000 tcp:9999\n"); writeFileSync(join(s, "AAA1SERIAL", "map_5555"), "tcp:5555 tcp:5555\n"); } },
  { name: "DOCKER off at --stop", kill: "SIGKILL", at: step7, beforeStop: (s) => writeFileSync(join(s, "docker-off"), "x") },
);

for (const c of cases.filter((x) => x.name.includes(filter))) {
  const s = join(here, "work", `${c.name.replace(/[^A-Za-z0-9]+/g, "-")}-${process.pid}`);
  for (const p of ["AAA1SERIAL", "BBB2SERIAL"]) mkdirSync(join(s, p), { recursive: true });
  writeFileSync(join(s, "devices"), "AAA1SERIAL\tdevice\nBBB2SERIAL\tdevice\n");
  const run = start(s, "run", c.env ?? {});
  let reached = false;
  for (let i = 0; i < 400 && !reached; i++) { reached = c.at(s, run.out); if (!reached) await delay(50); }
  console.log(`\n### ${c.name}${reached ? "" : "  (NOT REACHED)"}`);
  await delay(100);
  if (c.kill === "SIGKILL") process.kill(run.child.pid!, "SIGKILL"); else process.kill(-run.child.pid!, c.kill);
  const how = await run.exited;
  console.log(`   run ended: ${how}\n${lines(run.out())}`);
  if (c.kill === "SIGINT") {
    await delay(300);
    console.log(`   after Ctrl-C: ${left(s)}`);
  }
  c.beforeStop?.(s);
  const stop = start(s, "stop", {});
  await stop.exited;
  console.log(`   --stop:\n${lines(stop.out())}`);
  console.log(`   right after --stop: ${left(s)}`);
  await delay(5_000);
  console.log(`   5 s later:          ${left(s)}`);
  if (existsSync(join(s, "unexpected"))) console.log(`   UNEXPECTED adb: ${readFileSync(join(s, "unexpected"), "utf8")}`);
  const noteText = existsSync(join(s, "phone-call-test.json")) ? readFileSync(join(s, "phone-call-test.json"), "utf8") : "";
  if (/SERIAL/.test(noteText + run.out() + stop.out())) console.log("   SERIAL LEAKED");
  for (const f of ["metro.pid", "backend.pid"]) {
    if (gone(join(s, f)).startsWith("ALIVE")) process.kill(Number(readFileSync(join(s, f), "utf8")), "SIGKILL");
  }
}
