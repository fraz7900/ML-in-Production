// Review probes for #204. No phone, adb, Docker, Metro or LiveKit: doubles and own small node processes only.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { createDefaultDeps, runPhoneCallTest, type PhoneCallTestDeps } from "../../projects/yaarian/scripts/phone-call-test.js";
import { readProcessStartTime, readRunNote, writeRunNote } from "../../projects/yaarian/scripts/phone-test-cleanup.js";
import { stopFromNote } from "../../projects/yaarian/scripts/phone-test-servers.js";
import type { ExecResult } from "../../projects/yaarian/scripts/phone-test-phones.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const DB = "yaarian_e2e_0123456789abcdef01234567";
const ok = (stdout = ""): ExecResult => ({ ok: true, stdout, stderr: "", code: 0 });
const bad = (code = 1): ExecResult => ({ ok: false, stdout: "", stderr: "", code });
const children: ChildProcess[] = [];

interface World {
  out: string[];
  deps: PhoneCallTestDeps;
  mapped: Set<string>;
  appRunning: Set<string>;
  livekitUp: boolean;
}

function world(name: string, tweak: (deps: PhoneCallTestDeps, w: World) => void = () => {}): World {
  const dir = join(here, "work", `${name}-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const apk = join(dir, "x.apk");
  writeFileSync(apk, "x");
  const out: string[] = [];
  const mapped = new Set<string>();
  const appRunning = new Set<string>();
  const w = { out, mapped, appRunning, livekitUp: false } as World;
  w.deps = {
    ...createDefaultDeps(),
    env: {},
    notePath: join(dir, "phone-call-test.json"),
    print: (line) => { out.push(line); },
    resolveAdb: () => "/nonexistent/adb",
    execAdb: async (_adb, a) => {
      const s = a.join(" ");
      if (s === "devices") return ok("List of devices attached\nAAA1\tdevice\nBBB2\tdevice\n");
      const [, serial] = a;
      if (s.includes("date +%s")) return ok(`${Math.floor(Date.now() / 1000)}\n`);
      if (s.includes("getprop")) return ok("x\n");
      if (s.includes("reverse --list")) return ok([...mapped].filter((m) => m.startsWith(serial!)).map((m) => `UsbFfs ${m.split(" ")[1]} tcp:1`).join("\n"));
      if (s.includes("--no-rebind")) { mapped.add(`${serial} ${a[4]}`); return ok(); }
      if (s.includes("--remove")) { mapped.delete(`${serial} ${a[4]}`); return ok(); }
      if (s.includes("pm path")) return ok("package:/x\n");
      if (s.includes("force-stop")) { appRunning.delete(serial!); return ok(); }
      if (s.includes("am start")) { appRunning.add(serial!); return ok(); }
      return ok();
    },
    execLiveKit: async (cmd) => {
      if (cmd === "start") { if (w.livekitUp) return bad(3); w.livekitUp = true; return ok(); }
      w.livekitUp = false; return ok();
    },
    checkPort: async (p) => p === 5432 || p === 6379,
    runWithBackend: async (run, opts) => { await opts?.onDatabasePlanned?.(DB); await run(new URL("http://127.0.0.1:43210")); },
    startMetro: async () => ({ pid: 999_999_1, port: 8081, stop: async () => {} }),
    readFileSha256: async () => createDefaultDeps().expectedApkSha256,
    fileExists: () => true,
    dropDatabase: async () => {},
    onSigint: () => () => {},
    measureStep: async () => "not_measured",
  };
  tweak(w.deps, w);
  return w;
}

const run = { mode: "run", proof: "b", apkPath: "/x.apk" } as const;
const never = new Promise<never>(() => {});
const alive = (c: ChildProcess) => c.exitCode === null && c.signalCode === null;
function show(title: string, w: World, extra: Record<string, unknown>): void {
  console.log(`\n### ${title}`);
  for (const line of w.out) console.log(`   | ${line}`);
  console.log(`   => ${JSON.stringify(extra)}`);
  w.out.length = 0;
}
async function sleeper(ignoreTerm: boolean): Promise<ChildProcess> {
  const code = `${ignoreTerm ? "process.on('SIGTERM',()=>{});" : ""}setInterval(()=>{},1000);process.stdout.write('up')`;
  const c = spawn(process.execPath, ["-e", code], { stdio: ["ignore", "pipe", "ignore"] });
  children.push(c);
  await new Promise((r) => c.stdout!.once("data", r));
  return c;
}

try {
  { // P1: --stop and a process that ignores the first signal
    const c = await sleeper(true);
    const w = world("p1");
    writeRunNote(w.deps.notePath, { version: 1, startedAt: "x", metro: { pid: c.pid!, startTime: readProcessStartTime(c.pid!)!, port: 8081 } });
    const code = await stopFromNote(w.deps);
    await delay(3_000);
    show("P1 --stop, Metro ignores SIGTERM", w, { code, stillAlive: alive(c), note: readRunNote(w.deps.notePath) });
  }
  { // P1b: the same for the backend; the drop then fails because the backend is still connected
    const c = await sleeper(true);
    const w = world("p1b", (d) => { d.dropDatabase = async () => { throw new Error("is being accessed by other users"); }; });
    writeRunNote(w.deps.notePath, { version: 1, startedAt: "x", database: DB, backend: { pid: c.pid!, startTime: readProcessStartTime(c.pid!)!, port: 0 } });
    const code = await stopFromNote(w.deps);
    show("P1b --stop, backend ignores SIGTERM", w, { code, stillAlive: alive(c) });
  }
  { // P2a: the tool dies while LiveKit is being started
    const w = world("p2a", (d, me) => {
      const base = d.execLiveKit;
      let first = true;
      d.execLiveKit = async (cmd) => { if (cmd === "start" && first) { first = false; me.livekitUp = true; return never; } return base(cmd); };
    });
    void runPhoneCallTest(run, w.deps);
    await delay(100);
    show("P2a crash inside LiveKit start", w, { note: readRunNote(w.deps.notePath), livekitUp: w.livekitUp });
    const stop = await stopFromNote(w.deps);
    show("P2a then --stop", w, { stop, livekitUp: w.livekitUp });
    const again = await runPhoneCallTest(run, w.deps);
    show("P2a then a new run", w, { again, livekitUp: w.livekitUp });
  }
  { // P2b: the tool dies while Metro is being started (up to 30 s)
    const c = await sleeper(false);
    const w = world("p2b", (d) => { d.startMetro = () => never; });
    void runPhoneCallTest(run, w.deps);
    await delay(100);
    w.out.length = 0;
    const stop = await stopFromNote(w.deps);
    show("P2b crash inside Metro start, then --stop", w, { stop, metroStandInAlive: alive(c), note: readRunNote(w.deps.notePath) });
    w.deps.checkPort = async () => true;
    const again = await runPhoneCallTest(run, w.deps);
    show("P2b then a new run", w, { again });
  }
  { // P3: crash at step 7, then --stop, then a new run
    const w = world("p3", (d) => { d.measureStep = () => never; });
    void runPhoneCallTest(run, w.deps);
    await delay(100);
    w.out.length = 0;
    const stop = await stopFromNote(w.deps);
    show("P3 crash in step 7, then --stop", w, { stop, stillMapped: [...w.mapped].length, appStillRunningOn: w.appRunning.size, note: readRunNote(w.deps.notePath) });
    const again = await runPhoneCallTest(run, w.deps);
    show("P3 then a new run", w, { again });
  }
  { // P4 + P7: phone clean-up fails with two phones; what is printed, how often, and the exit code of a PASS
    const w = world("p4", (d) => {
      const base = d.execAdb;
      let measured = false;
      d.measureStep = async () => { measured = true; return "pass"; };
      d.execAdb = async (x, a) => (measured && (a.includes("--remove") || a.includes("force-stop")) ? bad() : base(x, a));
    });
    const code = await runPhoneCallTest(run, w.deps);
    const commands = [...new Set(w.out.filter((l) => l.startsWith("Leftover")).map((l) => l.split("Run: ")[1]))];
    show("P4/P7 phone clean-up fails, two phones", w, { code, commands });
  }
  { // P5: step 3 and step 4 fail
    const w3 = world("p5-3", (d) => { d.runWithBackend = async (_r, o) => { await o?.onDatabasePlanned?.(DB); throw new Error("backend not available: /health never became ready"); }; });
    const c3 = await runPhoneCallTest(run, w3.deps);
    show("P5 backend does not become ready", w3, { c3 });
    const w4 = world("p5-4", (d) => { d.startMetro = async () => { throw new Error("Metro did not become ready on 127.0.0.1:8081."); }; });
    const c4 = await runPhoneCallTest(run, w4.deps);
    show("P5 Metro does not become ready", w4, { c4 });
  }
  { // P6a: adb hangs after the phone took the mapping: the 60 s limit ends the call, result not ok
    const w = world("p6a", (d, me) => {
      const base = d.execAdb;
      d.execAdb = async (x, a) => { if (a.includes("--no-rebind") && a[4] === "tcp:8081") { me.mapped.add(`${a[1]} ${a[4]}`); return bad(); } return base(x, a); };
    });
    const code = await runPhoneCallTest(run, w.deps);
    show("P6a hanging adb during mapping", w, { code, stillMapped: [...w.mapped], note: readRunNote(w.deps.notePath) });
  }
  { // P8: Docker is not running
    const w = world("p8", (d) => { d.execLiveKit = async () => bad(); });
    const code = await runPhoneCallTest(run, w.deps);
    show("P8 Docker is off", w, { code });
    const again = await runPhoneCallTest(run, w.deps);
    show("P8 again", w, { again });
  }
  { // P10: Ctrl-C during step 2
    let fire: () => void = () => {};
    const w = world("p10", (d) => {
      d.onSigint = (h) => { fire = h; return () => {}; };
      const base = d.execLiveKit;
      d.execLiveKit = async (cmd) => { if (cmd === "start") { fire(); return bad(130); } return base(cmd); };
    });
    const code = await runPhoneCallTest(run, w.deps);
    show("P10 Ctrl-C during LiveKit start", w, { code });
  }
  { // P12: the note cannot be written at the end
    const w = world("p12", (d) => { d.measureStep = async () => { chmodSync(join(d.notePath, ".."), 0o500); return "not_measured"; }; });
    const code = await runPhoneCallTest(run, w.deps).catch((e: unknown) => `REJECTED ${String(e).slice(0, 60)}`);
    chmodSync(join(w.deps.notePath, ".."), 0o700);
    show("P12 note cannot be written in the last step", w, { code });
  }
} finally {
  for (const c of children) c.kill("SIGKILL");
}
process.exit(0);
