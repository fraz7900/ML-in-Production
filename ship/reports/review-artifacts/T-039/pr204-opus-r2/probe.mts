// Round 2 probes for #204: the round-1 probes adapted, and new ones (N1 to N9). Doubles and own small processes only.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { createDefaultDeps, runPhoneCallTest, type PhoneCallTestDeps } from "../../projects/yaarian/scripts/phone-call-test.js";
import { readProcessStartTime, readRunNote, writeRunNote, type RunNote } from "../../projects/yaarian/scripts/phone-test-cleanup.js";
import { stopFromNote } from "../../projects/yaarian/scripts/phone-test-stop.js";
import type { ExecResult } from "../../projects/yaarian/scripts/phone-test-phones.js";

const here = import.meta.dirname;
const DB = "yaarian_e2e_0123456789abcdef01234567";
const ok = (stdout = ""): ExecResult => ({ ok: true, stdout, stderr: "", code: 0 });
const bad = (code = 1): ExecResult => ({ ok: false, stdout: "", stderr: "", code });
const children: ChildProcess[] = [];
interface World { out: string[]; deps: PhoneCallTestDeps; mapped: Map<string, string>; app: Set<string>; lkUp: boolean; lkCalls: string[] }

function world(name: string, tweak: (d: PhoneCallTestDeps, w: World) => void = () => {}): World {
  const dir = join(here, "work", `${name}-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const w: World = { out: [], mapped: new Map(), app: new Set(), lkUp: false, lkCalls: [] } as unknown as World;
  w.deps = {
    ...createDefaultDeps(),
    env: {},
    notePath: join(dir, "phone-call-test.json"),
    metroLogPath: join(dir, "metro.log"),
    print: (l) => { w.out.push(l); },
    resolveAdb: () => "/nonexistent/adb",
    execAdb: async (_x, a) => {
      const s = a.join(" ");
      if (s === "devices") return ok("List of devices attached\nAAA1SERIAL\tdevice\nBBB2SERIAL\tdevice\n");
      const serial = a[1]!;
      if (s.includes("date +%s")) return ok(`${Math.floor(Date.now() / 1000)}\n`);
      if (s.includes("--list")) return ok([...w.mapped].filter(([k]) => k.startsWith(serial)).map(([k, v]) => `UsbFfs ${k.split(" ")[1]} ${v}`).join("\n"));
      if (s.includes("--no-rebind")) { w.mapped.set(`${serial} ${a[4]}`, a[5]!); return ok(); }
      if (s.includes("--remove")) { w.mapped.delete(`${serial} ${a[4]}`); return ok(); }
      if (s.includes("pm path")) return ok("package:/x\n");
      if (s.includes("force-stop")) { w.app.delete(serial); return ok(); }
      if (s.includes("am start")) { w.app.add(serial); return ok(); }
      return ok("x\n");
    },
    execLiveKit: async (cmd) => {
      w.lkCalls.push(cmd);
      if (cmd === "start") { if (w.lkUp) return bad(3); w.lkUp = true; return ok(); }
      w.lkUp = false; return ok();
    },
    checkPort: async (p) => p === 5432 || p === 6379,
    runWithBackend: async (run, o) => { await o?.onDatabasePlanned?.(DB); await run(new URL("http://127.0.0.1:43210")); },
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
function noteOf(w: World): unknown { const r = readRunNote(w.deps.notePath); return r.status === "ok" ? r.note : r.status; }
/** The tool of this note is dead: as if its process number had been given to somebody else. */
function markRunnerDead(w: World): void {
  const n = noteOf(w) as RunNote;
  writeRunNote(w.deps.notePath, { ...n, runner: { pid: process.pid, startTime: "1", port: 0 } });
}
function show(title: string, w: World, extra: Record<string, unknown>): void {
  console.log([`\n### ${title}`, ...w.out.map((l) => `   | ${l}`), `   => ${JSON.stringify(extra)}`].join("\n"));
  w.out.length = 0;
}
async function sleeper(ignoreTerm: boolean): Promise<ChildProcess> {
  const code = `${ignoreTerm ? "process.on('SIGTERM',()=>{});" : ""}setInterval(()=>{},1000);process.stdout.write('up')`;
  const c = spawn(process.execPath, ["-e", code], { stdio: ["ignore", "pipe", "ignore"] });
  children.push(c);
  await new Promise((r) => c.stdout!.once("data", r));
  return c;
}
const rec = (c: ChildProcess, port: number) => ({ pid: c.pid!, startTime: readProcessStartTime(c.pid!)!, port });

const probes: Array<() => Promise<void>> = [
  async () => { // P1 / P1b, real waiting times
    const m = await sleeper(true);
    const w = world("p1");
    writeRunNote(w.deps.notePath, { version: 1, startedAt: "x", metro: rec(m, 8081) });
    const code = await stopFromNote(w.deps);
    show("P1 --stop, Metro ignores SIGTERM", w, { code, stillAlive: alive(m), note: noteOf(w) });
  },
  async () => {
    const b = await sleeper(true);
    const w = world("p1b", (d) => { d.killProcess = () => false; });
    writeRunNote(w.deps.notePath, { version: 1, startedAt: "x", database: DB, backend: rec(b, 0) });
    const code = await stopFromNote(w.deps);
    show("P1b --stop, backend cannot be ended at all", w, { code, stillAlive: alive(b) });
  },
  async () => { // reused numbers and a live run
    const c = await sleeper(false);
    const w = world("reuse");
    writeRunNote(w.deps.notePath, { version: 1, startedAt: "x", runner: { ...rec(c, 0), startTime: "1" }, metro: { ...rec(c, 8081), startTime: "1" }, backend: { ...rec(c, 0), startTime: "2" } });
    const code = await stopFromNote(w.deps);
    show("REUSE all recorded numbers belong to a foreign process", w, { code, foreignAlive: alive(c) });
    writeRunNote(w.deps.notePath, { version: 1, startedAt: "x", runner: rec(c, 0), livekitStarted: true, metro: rec(c, 8081) });
    const live = await stopFromNote(w.deps);
    const again = await runPhoneCallTest(run, w.deps);
    show("P891 the run of the note is alive", w, { live, again, untouched: alive(c), lkCalls: w.lkCalls });
  },
  async () => { // P2a
    const w = world("p2a", (d, me) => {
      const base = d.execLiveKit; let first = true;
      d.execLiveKit = async (cmd) => { if (cmd === "start" && first) { first = false; me.lkUp = true; return never; } return base(cmd); };
    });
    void runPhoneCallTest(run, w.deps); await delay(100);
    markRunnerDead(w);
    const stop = await stopFromNote(w.deps);
    show("P2a crash in the LiveKit start, then --stop", w, { stop, lkUp: w.lkUp });
    const again = await runPhoneCallTest(run, w.deps);
    show("P2a then a new run", w, { again });
  },
  async () => { // P4, 888, 889
    const w = world("p4", (d) => {
      const base = d.execAdb; let measured = false;
      d.measureStep = async () => { measured = true; return "pass"; };
      d.execAdb = async (x, a) => (measured && (a.includes("--remove") || a.includes("force-stop")) ? bad() : base(x, a));
    });
    const code = await runPhoneCallTest(run, w.deps);
    show("P4 phone clean-up fails, PASS measured", w, { code, runnerInNote: (noteOf(w) as RunNote).runner });
  },
  async () => { // P5
    for (const [label, message] of [["never ready", "backend not available: /health never became ready"], ["database", "backend not available: could not create isolated test database"]] as const) {
      const w = world(`p5-${label.replace(" ", "")}`, (d) => { d.runWithBackend = async (_r, o) => { await o?.onDatabasePlanned?.(DB); throw new Error(message); }; });
      show(`P5 backend: ${label}`, w, { code: await runPhoneCallTest(run, w.deps) });
    }
    const m = world("p5-metro", (d) => { d.startMetro = async () => { throw new Error("Metro did not become ready on 127.0.0.1:8081."); }; });
    show("P5 Metro does not become ready", m, { code: await runPhoneCallTest(run, m.deps) });
    const p = world("p5-port", (d) => { d.checkPort = async () => true; });
    show("P5 port 8081 in use", p, { code: await runPhoneCallTest(run, p.deps) });
    const pg = world("p5-pg", (d) => { d.checkPort = async () => false; });
    show("P5 Postgres not listening", pg, { code: await runPhoneCallTest(run, pg.deps) });
  },
  async () => { // N1: the backend is not ready AND the clean-up fails
    const w = world("n1", (d) => { d.runWithBackend = async (_r, o) => { await o?.onDatabasePlanned?.(DB); throw new AggregateError([], `backend not available: /health never became ready; cleanup failed: could not drop run-owned test database ${DB}`); }; });
    show("N1 backend never ready and the drop fails", w, { code: await runPhoneCallTest(run, w.deps) });
  },
  async () => { // P6a
    const w = world("p6a", (d, me) => {
      const base = d.execAdb;
      d.execAdb = async (x, a) => { if (a.includes("--no-rebind") && a[4] === "tcp:8081") { me.mapped.set(`${a[1]} ${a[4]}`, a[5]!); return bad(); } return base(x, a); };
    });
    show("P6a adb ended after the phone took the mapping", w, { code: await runPhoneCallTest(run, w.deps), left: [...w.mapped], note: noteOf(w) });
  },
  async () => { // P8, P10
    const w = world("p8", (d) => { d.execLiveKit = async () => bad(); });
    await runPhoneCallTest(run, w.deps); await runPhoneCallTest(run, w.deps);
    show("P8 Docker is off, twice", w, {});
    let fire: () => void = () => {};
    const c = world("p10", (d) => {
      d.onSigint = (h) => { fire = h; return () => {}; };
      const base = d.execLiveKit;
      d.execLiveKit = async (cmd) => { if (cmd === "start") { fire(); return bad(130); } return base(cmd); };
    });
    show("P10 Ctrl-C in the LiveKit start", c, { code: await runPhoneCallTest(run, c.deps) });
  },
  async () => { // P12
    const w = world("p12", (d) => { d.measureStep = async () => { chmodSync(join(d.notePath, ".."), 0o500); return "not_measured"; }; });
    const code = await runPhoneCallTest(run, w.deps).catch((e: unknown) => `REJECTED ${String(e).slice(0, 60)}`);
    chmodSync(join(w.deps.notePath, ".."), 0o700);
    show("P12 note cannot be written in the last step", w, { code });
  },
  async () => { // N2: a foreign LiveKit (started by hand) is up; the note cannot be written in step 2
    const w = world("n2", (d, me) => { me.lkUp = true; chmodSync(join(d.notePath, ".."), 0o500); });
    const code = await runPhoneCallTest(run, w.deps);
    chmodSync(join(w.deps.notePath, ".."), 0o700);
    show("N2 foreign LiveKit up, note not writable in step 2", w, { code, lkCalls: w.lkCalls, foreignLiveKitUp: w.lkUp });
  },
  async () => { // N3: the same, tool dies after the note and before exit code 3 was handled
    const w = world("n3", (d, me) => {
      me.lkUp = true;
      const base = d.execLiveKit; let first = true;
      d.execLiveKit = async (cmd) => { if (cmd === "start" && first) { first = false; return never; } return base(cmd); };
    });
    void runPhoneCallTest(run, w.deps); await delay(100);
    markRunnerDead(w);
    const stop = await stopFromNote(w.deps);
    show("N3 foreign LiveKit up, tool dies between the note and exit code 3, then --stop", w, { stop, foreignLiveKitUp: w.lkUp });
  },
  async () => { // N4: two runs that both read 'no note' before one of them wrote it
    const w = world("n4");
    let release: () => void = () => {}; const gate = new Promise<void>((r) => { release = r; });
    let winnerInStart: () => void = () => {}; const inStart = new Promise<void>((r) => { winnerInStart = r; });
    const shared = w.deps.notePath;
    const a = { ...w.deps, print: (l: string) => { w.out.push(`A: ${l}`); }, execLiveKit: async (cmd: "start" | "stop") => { if (cmd === "start") { w.lkUp = true; winnerInStart(); await gate; } else w.lkUp = false; return ok(); } };
    const baseAdb = w.deps.execAdb;
    const b = { ...w.deps, print: (l: string) => { w.out.push(`B: ${l}`); }, execAdb: async (x: string, args: string[]) => { if (args[0] === "devices") await inStart; return baseAdb(x, args); } };
    const pa = runPhoneCallTest(run, a);
    const pb = runPhoneCallTest(run, b);
    const codeB = await pb;
    show("N4 two runs at the same moment: B is refused while A starts LiveKit", w, { codeB, noteWhileARuns: noteOf(w), lkUp: w.lkUp });
    const stop = await stopFromNote(w.deps);
    show("N4 --stop now (A would count as crashed here)", w, { stop, lkUp: w.lkUp });
    release(); await pa;
    console.log(`   note at the end: ${readFileSync(shared, "utf8").replace(/\s+/g, " ")}`);
  },
  async () => { // N5: a throw in step 6
    const w = world("n5", (d) => { d.readFileSha256 = async () => { throw new Error("EISDIR: illegal operation on a directory, read"); }; });
    show("N5 --apk names a folder (step 6 throws)", w, { code: await runPhoneCallTest(run, w.deps), logExists: existsSync(w.deps.metroLogPath!) });
  },
  async () => { // N6: the note fails once, everything is cleaned up afterwards
    const w = world("n6", (d) => {
      const base = d.startMetro;
      d.startMetro = async (o) => { const dir = join(d.notePath, ".."); chmodSync(dir, 0o500); o?.onProcessStarted?.(999_999_1); chmodSync(dir, 0o700); return base(o); };
    });
    const code = await runPhoneCallTest(run, w.deps);
    show("N6 one failed note write in step 4, then a clean end", w, { code, stopped: (noteOf(w) as RunNote).stopped === true });
    show("N6 next run", w, { again: await runPhoneCallTest(run, w.deps) });
    w.out.length = 0;
  },
];
try {
  await Promise.all(probes.map((p) => p().catch((e: unknown) => { console.log(`PROBE FAILED ${String(e)}`); })));
} finally {
  for (const c of children) c.kill("SIGKILL");
}
process.exit(0);
