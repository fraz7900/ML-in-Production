// Fresh Opus, round 2. Run from the worktree root: node data/phone-command-opus-r2/probes.mjs
// Stand-ins only: no phone, adb, Docker, Metro or LiveKit. Prints what happens; judges nothing.
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const dir = mkdtempSync(fileURLToPath(new URL("./probe-", import.meta.url)));
process.env.TMPDIR = dir;
process.env.TSX_DISABLE_CACHE = "1";
process.env.PHONE_TEST_LOCK_FILE = join(dir, "lock");
process.env.PHONE_TEST_OWNER_FILE = join(dir, "owner");
const scripts = "../../projects/yaarian/scripts/";
const { register } = await import("../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs");
register();
const { runPhoneCallTest: run, defaultExecAdb } = await import(`${scripts}phone-call-test.ts`);
const { likeAdb } = await import(`${scripts}phone-adb-double.ts`);
const { readRunNote, writeRunNote, CleanupStack } = await import(`${scripts}phone-test-cleanup.ts`);
const { phoneFingerprint, prepareAppOnPhone } = await import(`${scripts}phone-test-phones.ts`);
const { phoneSteps } = await import(`${scripts}phone-test-steps.ts`);

const PKG = "com.anonymous.yaarian";
const DB = `yaarian_e2e_${"b".repeat(24)}`;
const SALT = "0".repeat(32);
const ok = (stdout = "", stderr = "") => ({ ok: true, stdout, stderr, code: 0 });
const bad = (stderr = "error: closed", code = 1) => ({ ok: false, stdout: "", stderr, code });
const show = (name, value) => console.log(`\n## ${name}\n${typeof value === "string" ? value : JSON.stringify(value, null, 1)}`);
const START = { mode: "run", proof: "b", apkPath: "fake.apk" };
const STOP = { mode: "stop" };

function rig(on = () => {}) {
  const path = join(mkdtempSync(join(dir, "run-")), "note.json");
  const lines = [], ops = [], ports = new Map(), hooks = new Set();
  const deps = {
    notePath: path, env: {}, print: (l) => lines.push(l), nowMs: () => 100_000,
    readProcessStartTime: () => "1", processExists: () => false,
    killProcess: () => (ops.push("signal"), true), sleep: async () => {},
    dropDatabase: async () => void ops.push("drop"), resolveAdb: () => "adb",
    execAdb: likeAdb(async (_a, args) => {
      const w = args.join(" ");
      ops.push(w);
      const first = await on(w);
      if (first) return first;
      if (w === "devices") return ok("List of devices attached\nFAKE_ONE\tdevice\nFAKE_TWO\tdevice\n\n");
      if (w.includes("date +%s")) return ok("100\n");
      if (w.includes("pm list")) return ok(`package:${PKG}\n`);
      if (w.includes("--list")) return ok([...ports].filter(([k]) => k.startsWith(args[1])).map(([k, h]) => `UsbFfs ${k.split(" ")[1]} ${h}`).join("\n"));
      if (w.includes("--no-rebind")) ports.set(`${args[1]} ${args.at(-2)}`, args.at(-1));
      if (w.includes("--remove")) ports.delete(`${args[1]} ${args.at(-1)}`);
      return ok("34\n");
    }),
    execLiveKit: async (c) => (ops.push(`livekit ${c}`), ok()),
    checkPort: async (p) => p !== 8081,
    runWithBackend: async (cb) => cb(new URL("http://127.0.0.1:41000")),
    startMetro: async () => (ops.push("metro start"), { pid: 5000, port: 8081, stop: async () => {} }),
    fileExists: () => true, readFileSha256: async () => "hash", expectedApkSha256: "hash",
    measureStep: async () => "not_measured",
    onSigint: (h) => (hooks.add(h), () => hooks.delete(h)),
  };
  return { deps, lines, ops, ports, path, interrupt: () => hooks.forEach((h) => h()) };
}

{ // AOSP ActivityManagerShellCommand.runStartActivity: START_INTENT_NOT_RESOLVED prints to stderr, then return 0.
  const r = rig((w) => (w.includes("am start") ? ok("Starting: Intent { act=android.intent.action.VIEW }\n", "Error: Activity not started, unable to resolve Intent { act=android.intent.action.VIEW }\n") : undefined));
  const code = await run(START, r.deps);
  show("P1 am start opens nothing (exit 0, Error on stderr)", { code, lines: r.lines });
}
{ // A slow install is ended by the limit for one adb call, and called a refusal.
  const fake = join(dir, "adb-slow");
  writeFileSync(fake, "#!/bin/sh\ncase \"$*\" in *install*) sleep 5;; esac\nexit 0\n");
  chmodSync(fake, 0o700);
  const err = await prepareAppOnPhone(fake, { serial: "FAKE_ONE", index: 1 }, "a.apk", (a, args) => defaultExecAdb(a, args, 700));
  show("P2 install slower than the limit (limit shortened to 0.7 s)", err);
}
{ // Note unwritable from before the backend is planned.
  const r = rig();
  r.deps.runWithBackend = async (cb, o) => {
    r.deps.notePath = join(r.path, "unwritable");
    await o.onDatabasePlanned(DB);
    r.ops.push(`create ${DB}`);
    await o.onProcessStarted(4242);
    r.ops.push("backend started");
    await cb(new URL("http://127.0.0.1:41000"));
  };
  const code = await run(START, r.deps);
  const kept = readRunNote(r.path);
  show("P3 note unwritable from step 3 on", { code, lines: r.lines, begun: r.ops.filter((o) => /create|started|metro|no-rebind/.test(o)), noteOnDisk: Object.keys(kept.note) });
}
{ // Ctrl-C while a port of the computer is looked at.
  for (const port of [5432, 8081]) {
    const r = rig();
    r.deps.checkPort = async (p) => { if (p === port) r.interrupt(); return p !== 8081; };
    r.deps.runWithBackend = async (cb) => { r.ops.push("backend started"); await cb(new URL("http://127.0.0.1:41000")); };
    await run(START, r.deps);
    show(`P4 Ctrl-C during the look at port ${port}`, r.ops.filter((o) => /started|metro/.test(o)));
  }
}
{ // The clean-up of one port is now two adb calls of up to 60 s each under one limit of 75 s; scaled 1:1000.
  const r = rig();
  const note = { version: 1, startedAt: "A" };
  const cleanup = new CleanupStack();
  const pause = (ms) => new Promise((d) => setTimeout(d, ms));
  const phone = { serial: "FAKE_ONE", index: 1 };
  let ending = false;
  const execAdb = async (a, args) => {
    if (ending && (args.includes("--list") || args.includes("--remove"))) await pause(50);
    return r.deps.execAdb(a, args);
  };
  const saveNote = () => { writeRunNote(r.path, note); return true; };
  const [step5] = phoneSteps({ adb: "adb", phones: [phone], phoneRecords: new Map(), note, saveNote, backendBase: new URL("http://127.0.0.1:41000"), options: START, deps: { ...r.deps, execAdb }, say: () => {}, innerCleanup: cleanup, cleanupTimeoutMs: 75, signal: new AbortController().signal });
  const stepError = await step5.run();
  ending = true;
  const left = await cleanup.runAll();
  writeRunNote(r.path, { version: 1, startedAt: "B", database: DB }); // a later run has begun
  await pause(200);
  show("P5 clean-up that outlives its limit writes over the note of a later run", { stepError, leftovers: left.length, noteNow: readRunNote(r.path).note });
}
{ // The phone is pulled out during the test; Ctrl-C; --stop; also --stop while it is plugged in again.
  for (const back of [false, true]) {
    let out = false;
    const r = rig((w) => { if (!out) return; if (w === "devices") return ok("FAKE_TWO\tdevice\n"); if (w.includes("FAKE_ONE")) return bad("error: device 'FAKE_ONE' not found"); });
    r.deps.measureStep = async () => { out = true; for (const k of [...r.ports.keys()]) if (k.startsWith("FAKE_ONE")) r.ports.delete(k); return "not_measured"; };
    const code = await run(START, r.deps);
    const afterRun = r.lines.splice(0);
    if (back) out = false;
    r.ops.length = 0;
    const stop = await run(STOP, { ...r.deps, readProcessStartTime: () => null });
    show(`P6 phone pulled out, ${back ? "plugged in again" : "still out"}`, { code, afterRun: afterRun.slice(6), stop, stopLines: r.lines, stopOps: r.ops, note: readRunNote(r.path).note });
  }
}
{ // --stop: a mapping that leads elsewhere, one that is ours, and a phone that is not ready.
  const r = rig();
  const ports = [3000, 8081].map((p) => ({ phonePort: p, hostPort: p === 3000 ? 41000 : p }));
  writeRunNote(r.path, { version: 1, startedAt: "x", phoneSalt: SALT, phones: ["FAKE_ONE", "FAKE_TWO"].map((s) => ({ fingerprint: phoneFingerprint(SALT, s), appOpened: true, reversePorts: ports })) });
  r.ports.set("FAKE_ONE tcp:3000", "tcp:9999").set("FAKE_ONE tcp:8081", "tcp:8081").set("FAKE_TWO tcp:3000", "tcp:41000").set("FAKE_TWO tcp:9000", "tcp:8081");
  const code = await run(STOP, r.deps);
  show("P7 --stop with a foreign target on 3000", { code, left: [...r.ports], lines: r.lines });
}
{ // Untracked backend, ended by hand, then --stop again.
  const r = rig();
  writeRunNote(r.path, { version: 1, startedAt: "x", untracked: [{ label: "Backend", pid: 3001 }], database: DB });
  const first = await run(STOP, { ...r.deps, processExists: () => true });
  const second = await run(STOP, r.deps);
  show("P8 untracked backend: twice", { first, second, lines: r.lines, ops: r.ops });
}
