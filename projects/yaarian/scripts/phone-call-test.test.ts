import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { likeAdb } from "./phone-adb-double.js";
import {
  DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS,
  EXPECTED_APK_SHA256,
  defaultExecAdb,
  runPhoneCallTest,
  type PhoneCallTestDeps,
  type PhoneCallTestOptions,
} from "./phone-call-test.js";
import { readProcessStartTime, readRunNote, writeRunNote, type RunNote } from "./phone-test-cleanup.js";
import { APP_LAUNCH_URL, APP_PACKAGE, phoneFingerprint, resolveAdb, type ExecResult } from "./phone-test-phones.js";
import { execLiveKitScript, startMetroProcess, stopFromNote, writeFilteredMetroLog } from "./phone-test-servers.js";

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
const scratchRoot = join(yaarianDir, "data", "s4-3-test-scratch");

const SERIAL_1 = "SERIALONE99887766";
const SERIAL_2 = "SERIALTWO55443322";
const FAKE_TOKEN = "eyJhbGciOiJIUzI1NiJ9.supersecrettokenpayload.sig";
const DEV_KEY = "devkey";
const DEV_SECRET = "secret"; // pragma: allowlist secret
const FAKE_HANDLE = "@alice_practice_handle";
const BAD_IP = "192.168.1.42";
const GOOD_DB = "yaarian_e2e_0123456789abcdef01234567";

interface Harness {
  notePath: string;
  apkPath: string;
  output: string[];
  events: string[];
  adbCommands: string[][];
  dockerCommands: string[];
  /** What each step 7 was given: the database, whether every launch was noted, and the note's `recording`. */
  measured: unknown[][];
  deps: PhoneCallTestDeps;
  options: PhoneCallTestOptions;
}

function createHarness(
  name: string,
  overrides: Partial<{
    proof: "a" | "b";
    devicesOutput: string;
    appInstalled: boolean;
    apkSha: string;
    failAtStep: 1 | 2 | 3 | 4 | 5 | 6;
    livekitStartCode: number;
    ctrlCAtStep: 1 | 2 | 3 | 4 | 5 | 6;
    secondCtrlCDuringCleanup: boolean;
    leakyDoubles: boolean;
    noteContent: RunNote;
    procStartTimes: Record<number, string | null>;
    processExists: Record<number, boolean>;
    env: Record<string, string | undefined>;
  }> = {},
): Harness {
  const dir = join(scratchRoot, name);
  mkdirSync(dir, { recursive: true });
  const notePath = join(dir, "phone-call-test.json");
  const apkPath = join(dir, "yaarian-debug.apk");
  writeFileSync(apkPath, "fake-apk-bytes");
  if (overrides.noteContent) writeRunNote(notePath, overrides.noteContent);

  const output: string[] = [];
  const events: string[] = [];
  const adbCommands: string[][] = [];
  const dockerCommands: string[] = [];
  const measured: unknown[][] = [];
  let secondFired = false;
  const mapped = new Map<string, string>(); // "serial tcp:port" to the computer's side
  let ctrlCHandler: (() => void) | undefined;
  const leak = overrides.leakyDoubles ? ` ${SERIAL_1} ${SERIAL_2} ${FAKE_TOKEN} ${DEV_KEY}:${DEV_SECRET} ${FAKE_HANDLE} ${BAD_IP}` : "";
  const phones = overrides.devicesOutput ?? (
    (overrides.proof ?? "b") === "a"
      ? `List of devices attached\n${SERIAL_1}\tdevice\n`
      : `List of devices attached\n${SERIAL_1}\tdevice\n${SERIAL_2}\tdevice\n`
  );
  const nowSec = 1_700_000_000;
  const procStartTimes = overrides.procStartTimes ?? { 4001: "100", 4002: "200" };
  let livekitUp = false;
  let backendUp = false;
  let metroUp = false;

  const maybeCtrlC = (step: 1 | 2 | 3 | 4 | 5 | 6) => {
    if (overrides.ctrlCAtStep !== step) return;
    ctrlCHandler?.();
    if (overrides.secondCtrlCDuringCleanup && !secondFired) {
      secondFired = true;
      ctrlCHandler?.();
    }
  };

  const deps: PhoneCallTestDeps = {
    env: overrides.env ?? {},
    nowMs: () => nowSec * 1000,
    notePath,
    expectedApkSha256: EXPECTED_APK_SHA256,
    print: (line) => output.push(line),
    resolveAdb: () => "/usr/bin/adb",
    execAdb: likeAdb(async (_adb, args): Promise<ExecResult> => {
      adbCommands.push([...args]);
      const joined = args.join(" ");
      if (joined === "devices") {
        maybeCtrlC(1);
        return overrides.failAtStep === 1 ? { ok: false, stdout: "", stderr: `adb failed${leak}`, code: 1 } : { ok: true, stdout: phones, stderr: "", code: 0 };
      }
      if (joined.includes("ro.build.version.release")) return { ok: true, stdout: "14\n", stderr: "", code: 0 };
      if (joined.includes("ro.build.version.sdk")) return { ok: true, stdout: "34\n", stderr: "", code: 0 };
      if (joined.includes("ro.product.cpu.abi")) return { ok: true, stdout: "arm64-v8a\n", stderr: "", code: 0 };
      if (joined.includes("shell date +%s")) return { ok: true, stdout: `${nowSec}\n`, stderr: "", code: 0 };
      if (joined.includes("reverse --list")) {
        maybeCtrlC(5);
        return overrides.failAtStep === 5 ? { ok: false, stdout: "", stderr: `reverse failed${leak}`, code: 1 } : {
          ok: true, stderr: "", code: 0,
          stdout: [...mapped].filter(([key]) => key.startsWith(`${args[1]} `)).map(([key, host]) => `UsbFfs ${key.split(" ")[1]} ${host}\n`).join(""),
        };
      }
      if (joined.includes("reverse --no-rebind")) {
        events.push(`adb:reverse:add:${args[args.length - 2]}`);
        mapped.set(`${args[1]} ${args[args.length - 2]}`, args[args.length - 1]!);
        return { ok: true, stdout: "", stderr: "", code: 0 };
      }
      if (joined.includes("reverse --remove")) {
        events.push(`adb:reverse:remove:${args[args.length - 1]}`);
        mapped.delete(`${args[1]} ${args[args.length - 1]}`);
        if (overrides.secondCtrlCDuringCleanup && !secondFired) { secondFired = true; ctrlCHandler?.(); }
        return { ok: true, stdout: "", stderr: "", code: 0 };
      }
      if (joined.includes("shell pm list")) {
        maybeCtrlC(6);
        if (overrides.failAtStep === 6) return { ok: false, stdout: "", stderr: `pm failed${leak}`, code: 1 };
        const installed = overrides.appInstalled !== false;
        return { ok: true, stdout: installed ? `package:${APP_PACKAGE}\n` : "", stderr: "", code: 0 };
      }
      if (args.includes("install")) { events.push("adb:install"); return { ok: true, stdout: "Success\n", stderr: "", code: 0 }; }
      if (joined.includes(`shell am force-stop ${APP_PACKAGE}`)) { events.push("adb:force-stop"); return { ok: true, stdout: "", stderr: "", code: 0 }; }
      if (joined.includes("shell am start")) { events.push("adb:launch"); return { ok: true, stdout: "Starting\n", stderr: "", code: 0 }; }
      if (joined.includes("/health")) return { ok: true, stdout: '{"ok":true}', stderr: "", code: 0 };
      return { ok: false, stdout: "", stderr: `unexpected adb: ${joined}`, code: 99 };
    }),
    execLiveKit: async (cmd, signal) => {
      dockerCommands.push(`phone-test-livekit.sh ${cmd}`);
      if (cmd === "start") {
        events.push("livekit:start");
        maybeCtrlC(2);
        if (overrides.ctrlCAtStep === 2) {
          assert.equal(signal?.aborted, true, "start must receive abort signal on Ctrl-C");
          await Promise.resolve();
          events.push("livekit:start:exit");
          return { ok: false, stdout: "", stderr: "", code: 130 };
        }
        if (overrides.livekitStartCode !== undefined) {
          return { ok: false, stdout: "", stderr: "", code: overrides.livekitStartCode };
        }
        if (overrides.failAtStep === 2) return { ok: false, stdout: "", stderr: `livekit failed${leak}`, code: 1 };
        livekitUp = true;
        return { ok: true, stdout: `OK${leak}`, stderr: "", code: 0 };
      }
      events.push("livekit:stop");
      livekitUp = false;
      return { ok: true, stdout: `Stopped${leak}`, stderr: "", code: 0 };
    },
    checkPort: async () => true,
    runWithBackend: async (run, opts) => {
      assert.deepEqual({
        liveKitUrl: opts?.liveKitUrl,
        warmupMinMessagesEach: opts?.warmupMinMessagesEach,
        callRingTimeoutSeconds: opts?.callRingTimeoutSeconds,
        liveKitTokenTtlSeconds: opts?.liveKitTokenTtlSeconds,
      }, DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS);
      events.push("backend:start");
      await opts?.onDatabasePlanned?.(GOOD_DB);
      maybeCtrlC(3);
      if (overrides.failAtStep === 3) { events.push("backend:stop"); throw new Error(`backend failed${leak}`); }
      backendUp = true;
      await opts?.onProcessStarted?.(4001);
      try { await run(new URL("http://127.0.0.1:43210")); } finally { backendUp = false; events.push("backend:stop"); }
    },
    startMetro: async () => {
      events.push("metro:start");
      maybeCtrlC(4);
      if (overrides.failAtStep === 4) throw new Error(`metro failed${leak}`);
      metroUp = true;
      return { pid: 4002, port: 8081, stop: async () => { metroUp = false; events.push("metro:stop"); } };
    },
    readFileSha256: async () => overrides.apkSha ?? EXPECTED_APK_SHA256,
    fileExists: (path) => path === apkPath || (path === notePath && existsSync(notePath)),
    readProcessStartTime: (pid) => procStartTimes[pid] ?? null,
    processExists: (pid) => overrides.processExists?.[pid] ?? false,
    killProcess: (pid) => { events.push(`kill:${pid}`); procStartTimes[pid] = null; return true; },
    dropDatabase: async (dbName) => { events.push(`dropdb:${dbName}`); },
    onSigint: (handler) => { ctrlCHandler = handler; return () => { ctrlCHandler = undefined; }; },
    sleep: async () => {},
    measureStep: async (ctx) => {
      assert.equal(livekitUp && backendUp && metroUp, true);
      // What step 7 is given, and whether the note says by then that the run records.
      measured.push([ctx.database, ctx.launched.size === ctx.phones.length, JSON.parse(readFileSync(notePath, "utf8")).recording]);
      return "not_measured";
    },
  };

  // checkPort returns true if IN USE for 8081, true if reachable for 5432/6379.
  deps.checkPort = async (port) => port === 5432 || port === 6379;
  return { notePath, apkPath, output, events, adbCommands, dockerCommands, measured, deps, options: { mode: "run", proof: overrides.proof ?? "b", apkPath } };
}

beforeEach(() => mkdirSync(scratchRoot, { recursive: true }));
afterEach(() => rmSync(scratchRoot, { recursive: true, force: true }));

describe("phone-call-test (T-039 S4.3b)", () => {
  it("runs steps 1-6, stub step 7 (non-zero exit), and step 8 with exact adb/docker command lists", async () => {
    const h = createHarness("happy-path", { proof: "b", appInstalled: false });
    // The note as it is at the first command after step 7, before the clean-up replaces it.
    let afterStep7: string | undefined;
    const exec = h.deps.execAdb;
    h.deps.execAdb = async (adb, args, timeoutMs) => {
      if (h.measured.length > 0) afterStep7 ??= readFileSync(h.notePath, "utf8");
      return exec(adb, args, timeoutMs);
    };
    const code = await runPhoneCallTest(h.options, h.deps);
    assert.notEqual(code, 0);
    assert.ok(h.output.some((l) => /not measured/i.test(l)));
    assert.deepEqual(h.measured, [[GOOD_DB, true, true]]);
    assert.deepEqual(h.dockerCommands, ["phone-test-livekit.sh start", "phone-test-livekit.sh stop"]);

    const info = (s: string) => [
      ["-s", s, "shell", "getprop", "ro.build.version.release"],
      ["-s", s, "shell", "getprop", "ro.build.version.sdk"],
      ["-s", s, "shell", "getprop", "ro.product.cpu.abi"],
      ["-s", s, "shell", "date", "+%s"],
    ];
    const rev = (s: string) => [
      ["-s", s, "reverse", "--list"],
      ["-s", s, "reverse", "--no-rebind", "tcp:3000", "tcp:43210"],
      ["-s", s, "reverse", "--no-rebind", "tcp:8081", "tcp:8081"],
      ["-s", s, "reverse", "--no-rebind", "tcp:17880", "tcp:17880"],
      ["-s", s, "reverse", "--no-rebind", "tcp:17881", "tcp:17881"],
      ["-s", s, "shell", "curl", "-fsS", "http://127.0.0.1:3000/health"],
    ];
    const app = (s: string) => [
      ["-s", s, "shell", "pm", "list", "packages", "--user", "current", APP_PACKAGE],
      ["-s", s, "install", h.apkPath],
      ["-s", s, "shell", "am", "force-stop", APP_PACKAGE],
      ["-s", s, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", APP_LAUNCH_URL, APP_PACKAGE],
    ];
    const unrev = (s: string) => ["tcp:17881", "tcp:17880", "tcp:8081", "tcp:3000"].flatMap((p) => [["-s", s, "reverse", "--list"], ["-s", s, "reverse", "--remove", p]]);
    assert.deepEqual(h.adbCommands, [
      ["devices"], ...info(SERIAL_1), ...info(SERIAL_2), ...rev(SERIAL_1), ...rev(SERIAL_2), ...app(SERIAL_1), ...app(SERIAL_2),
      ["-s", SERIAL_2, "shell", "am", "force-stop", APP_PACKAGE], ["-s", SERIAL_1, "shell", "am", "force-stop", APP_PACKAGE],
      ...unrev(SERIAL_2), ...unrev(SERIAL_1),
    ]);
    const flat = h.adbCommands.map((c) => c.join(" ")).join("\n");
    for (const bad of ["uninstall", "pm clear", " rm ", "kill-server", "reverse --remove-all"]) {
      assert.ok(!flat.includes(bad), `forbidden verb: ${bad}`);
    }
    assert.equal(statSync(h.notePath).mode & 0o777, 0o600);
    // Step 7 came back, so the note no longer says that a recording may have left log readers.
    assert.match(afterStep7!, /"database"/);
    assert.doesNotMatch(afterStep7!, /"recording"/);
  });

  it("does not begin the recording when the note that it runs cannot be written (F-T-039-1608)", async () => {
    const h = createHarness("no-note", { proof: "b" });
    const dir = dirname(h.notePath);
    const print = h.deps.print;
    const notes: string[] = [];
    let refused = false;
    h.deps.print = (line) => {
      print(line);
      if (line.startsWith("Step 6:")) chmodSync(dir, 0o500);
      // The note can be written again: a later save must not say that log readers may be left (F-T-039-1844).
      if (line.startsWith("Step 7: not begun")) {
        chmodSync(dir, 0o700);
        refused = true;
      }
    };
    const exec = h.deps.execAdb;
    h.deps.execAdb = async (adb, args, timeoutMs) => {
      if (refused) notes.push(readFileSync(h.notePath, "utf8"));
      return exec(adb, args, timeoutMs);
    };
    try {
      assert.equal(await runPhoneCallTest(h.options, h.deps), 1);
    } finally {
      chmodSync(dir, 0o700);
    }
    assert.deepEqual(h.measured, []);
    assert.ok(h.output.some((line) => line.startsWith("Step 7: not begun")));
    assert.ok(!h.output.some((line) => line.startsWith("Ready.")));
    assert.ok(notes.length > 0);
    for (const note of notes) assert.doesNotMatch(note, /"recording"/);
  });

  it("refuses YAARIAN_E2E_BASE_URL, checks all phone states without leaving a note, and warns on APK SHA mismatch", async () => {
    const ext = createHarness("ext", { env: { YAARIAN_E2E_BASE_URL: "http://127.0.0.1:9999" } });
    assert.notEqual(await runPhoneCallTest(ext.options, ext.deps), 0);
    assert.deepEqual(ext.adbCommands, []);

    const states = [
      { label: "none", proof: "a" as const, out: "List of devices attached\n", re: /no phone/i },
      { label: "unauthorized", proof: "a" as const, out: `List of devices attached\n${SERIAL_1}\tunauthorized\n`, re: /unauthorized/i },
      { label: "no-perm", proof: "a" as const, out: `List of devices attached\n${SERIAL_1}\tno permissions\n`, re: /udev|permissions/i },
      { label: "offline", proof: "a" as const, out: `List of devices attached\n${SERIAL_1}\toffline\n`, re: /offline/i },
      { label: "too-few", proof: "b" as const, out: `List of devices attached\n${SERIAL_1}\tdevice\n`, re: /two/i },
      { label: "too-many", proof: "a" as const, out: `List of devices attached\n${SERIAL_1}\tdevice\n${SERIAL_2}\tdevice\n`, re: /one/i },
    ];
    for (const s of states) {
      const h = createHarness(`state-${s.label}`, { proof: s.proof, devicesOutput: s.out });
      assert.notEqual(await runPhoneCallTest(h.options, h.deps), 0, s.label);
      assert.ok(h.output.some((l) => s.re.test(l)), s.label);
      assert.equal(existsSync(h.notePath), false, `${s.label} must not write note`);
      assert.deepEqual(h.dockerCommands, [], s.label);
      assert.ok(!h.output.join("\n").includes(SERIAL_1), s.label);
    }

    const mismatch = createHarness("mismatch", { proof: "a", appInstalled: true, apkSha: "0".repeat(64) });
    assert.notEqual(await runPhoneCallTest(mismatch.options, mismatch.deps), 0);
    assert.ok(mismatch.output.some((l) => /sha-256|differs/i.test(l)));
    assert.ok(!mismatch.events.includes("adb:install"));
  });

  it("stops in reverse order once on failure and on double Ctrl-C at every step 1 to 6", async () => {
    for (const step of [1, 2, 3, 4, 5, 6] as const) {
      const hf = createHarness(`fail-${step}`, { proof: "a", failAtStep: step });
      assert.notEqual(await runPhoneCallTest(hf.options, hf.deps), 0, `fail step ${step}`);
      const stops = hf.events.filter((e) => e.includes(":stop") || e.includes(":remove"));
      assert.equal(stops.length, new Set(stops).size, `duplicate stop at step ${step}`);
      if (step === 1) { assert.deepEqual(hf.dockerCommands, []); assert.equal(existsSync(hf.notePath), false); }
      if (step >= 2) assert.equal(hf.dockerCommands.filter((c) => c.endsWith("stop")).length, 1);
      // The backend ends first, not after the phones (F-T-039-1463); then the phones, then Metro.
      if (step >= 5) assert.ok(stops.indexOf("backend:stop") < stops.indexOf("metro:stop"));
      // Failing at step 5 nothing was mapped yet.
      if (step === 6) assert.ok(stops.indexOf("backend:stop") < stops.indexOf("adb:reverse:remove:tcp:3000"));
      if (step >= 5) assert.ok(stops.indexOf("adb:reverse:remove:tcp:3000") < stops.indexOf("metro:stop"));

      const hc = createHarness(`ctrlc-${step}`, { proof: "a", ctrlCAtStep: step, secondCtrlCDuringCleanup: true });
      assert.notEqual(await runPhoneCallTest(hc.options, hc.deps), 0, `ctrlc step ${step}`);
      const cstops = hc.events.filter((e) => e.includes(":stop") || e.includes(":remove"));
      assert.equal(cstops.length, new Set(cstops).size, `duplicate ctrlc stop at step ${step}`);
    }
  });

  it("never prints or writes serials, tokens, dev keys, handles, or non-127.0.0.1 addresses", async () => {
    const h = createHarness("privacy", { proof: "b", leakyDoubles: true });
    await runPhoneCallTest(h.options, h.deps);
    const out = h.output.join("\n");
    const noteText = readFileSync(h.notePath, "utf8");
    for (const secret of [SERIAL_1, SERIAL_2, FAKE_TOKEN, DEV_KEY, DEV_SECRET, FAKE_HANDLE, BAD_IP]) {
      assert.ok(!out.includes(secret), `output leaked ${secret}`);
      assert.ok(!noteText.includes(secret), `note leaked ${secret}`);
    }
  });

  it("--stop handles no note, crash recovery with reused PID, and invalid database name", async () => {
    const missing = createHarness("stop-none");
    assert.equal(await stopFromNote(missing.deps), 0);

    const crashed = createHarness("stop-crash", {
      noteContent: {
        version: 1, startedAt: "2026-12-23T00:00:00.000Z", livekitStarted: true, livekitOwner: "a".repeat(32), database: GOOD_DB,
        backend: { pid: 4001, startTime: "100", port: 43210 }, metro: { pid: 4002, startTime: "200", port: 8081 },
      },
      procStartTimes: { 4001: "999", 4002: "200" },
    });
    assert.equal(await stopFromNote(crashed.deps), 0);
    assert.ok(crashed.events.includes("kill:4002") && !crashed.events.includes("kill:4001"));
    assert.ok(crashed.events.includes(`dropdb:${GOOD_DB}`) && crashed.events.includes("livekit:stop"));
    assert.equal(readRunNote(crashed.notePath).status, "ok");
    const crashedSaved = readRunNote(crashed.notePath);
    if (crashedSaved.status === "ok") assert.equal(crashedSaved.note.stopped, true);

    const badDb = createHarness("stop-baddb", {
      procStartTimes: { 4001: null },
    });
    writeFileSync(
      badDb.notePath,
      JSON.stringify({ version: 1, startedAt: "2026-12-23T00:00:00.000Z", database: "yaarian_prod", backend: { pid: 4001, startTime: "100", port: 43210 } }),
      { mode: 0o600 },
    );
    assert.notEqual(await stopFromNote(badDb.deps), 0);
    assert.ok(!badDb.events.some((e) => e.startsWith("dropdb:")));
  });

  it("treats LiveKit start exit 3 as another run active without calling stop, and waits for start exit before stop on Ctrl-C", async () => {
    const busy = createHarness("lk-busy", { proof: "a", livekitStartCode: 3 });
    assert.notEqual(await runPhoneCallTest(busy.options, busy.deps), 0);
    assert.ok(busy.output.some((l) => /another livekit run is active/i.test(l)), busy.output.join(" | "));
    assert.deepEqual(busy.dockerCommands, ["phone-test-livekit.sh start"]);
    const busyNote = readRunNote(busy.notePath);
    assert.equal(busyNote.status, "ok");
    if (busyNote.status === "ok") assert.equal(busyNote.note.stopped, true);

    const other = createHarness("lk-other-fail", { proof: "a", livekitStartCode: 1 });
    assert.notEqual(await runPhoneCallTest(other.options, other.deps), 0);
    assert.deepEqual(other.dockerCommands, ["phone-test-livekit.sh start", "phone-test-livekit.sh stop"]);

    const ctrlc = createHarness("lk-ctrlc-order", { proof: "a", ctrlCAtStep: 2 });
    assert.notEqual(await runPhoneCallTest(ctrlc.options, ctrlc.deps), 0);
    assert.ok(ctrlc.events.indexOf("livekit:start:exit") !== -1);
    assert.ok(ctrlc.events.indexOf("livekit:start:exit") < ctrlc.events.indexOf("livekit:stop"));
  });

  it("resolveAdb checks PATH, ANDROID_HOME, then ~/Android/Sdk/platform-tools/adb", () => {
    assert.equal(resolveAdb({}, () => false, () => "/usr/bin/adb"), "/usr/bin/adb");
    assert.equal(resolveAdb({ ANDROID_HOME: "/opt/sdk" }, (p) => p === "/opt/sdk/platform-tools/adb", () => null), "/opt/sdk/platform-tools/adb");
    assert.equal(resolveAdb({ HOME: "/home/u" }, (p) => p === "/home/u/Android/Sdk/platform-tools/adb", () => null), "/home/u/Android/Sdk/platform-tools/adb");
    assert.equal(resolveAdb({ HOME: "/home/u" }, () => false, () => null), null);
  });

  it("handles unreadable notes in --stop and new runs without overwriting or claiming nothing to stop", async () => {
    const h = createHarness("unreadable-note", { proof: "a" });
    const badText = `{broken ${SERIAL_1} ${FAKE_TOKEN} ${DEV_KEY} ${FAKE_HANDLE}`;
    writeFileSync(h.notePath, badText, { mode: 0o600 });

    const stopCode = await stopFromNote(h.deps);
    assert.notEqual(stopCode, 0);
    assert.ok(h.output.some((l) => /cannot read.*run note/i.test(l)));
    assert.ok(!h.output.some((l) => /no previous phone-test run/i.test(l)));
    assert.equal(readFileSync(h.notePath, "utf8"), badText);
    for (const secret of [SERIAL_1, FAKE_TOKEN, DEV_KEY, FAKE_HANDLE]) {
      assert.ok(!h.output.join("\n").includes(secret), `leaked ${secret}`);
    }

    h.output.length = 0;
    const runCode = await runPhoneCallTest(h.options, h.deps);
    assert.notEqual(runCode, 0);
    assert.ok(h.output.some((l) => /cannot read.*run note/i.test(l)));
    assert.equal(readFileSync(h.notePath, "utf8"), badText);
    assert.deepEqual(h.adbCommands, []);
    assert.deepEqual(h.dockerCommands, []);
  });

  it("refuses a new run when an active note exists, hints --stop, and allows a stopped note (F-T-039-728 part 2)", async () => {
    const activeNote: RunNote = {
      version: 1,
      startedAt: "2026-12-23T00:00:00.000Z",
      livekitStarted: true, livekitOwner: "a".repeat(32),
      database: GOOD_DB,
    };
    const active = createHarness("active-note", { proof: "a", noteContent: activeNote });
    const before = readFileSync(active.notePath, "utf8");
    const code = await runPhoneCallTest(active.options, active.deps);
    assert.notEqual(code, 0);
    assert.ok(active.output.some((l) => /--stop/.test(l)));
    assert.equal(readFileSync(active.notePath, "utf8"), before);
    assert.deepEqual(active.adbCommands, []);
    assert.deepEqual(active.dockerCommands, []);

    const stopped = createHarness("stopped-note", {
      proof: "a",
      noteContent: { version: 1, startedAt: "2026-12-23T00:00:00.000Z", stopped: true },
    });
    const stoppedCode = await runPhoneCallTest(stopped.options, stopped.deps);
    assert.notEqual(stoppedCode, 0);
    assert.ok(stopped.output.some((l) => /not measured/i.test(l)));
  });

  it("reports withBackend cleanup leftovers without raw error text and keeps them in the note (F-T-039-728 part 1)", async () => {
    const h = createHarness("backend-cleanup-fail", { proof: "a", leakyDoubles: true });
    h.deps.runWithBackend = async (_run, opts) => {
      await opts?.onDatabasePlanned?.(GOOD_DB);
      await opts?.onProcessStarted?.(4001);
      throw new AggregateError(
        [new Error(`raw ${SERIAL_1} ${FAKE_TOKEN} ${DEV_KEY} ${FAKE_HANDLE}`)],
        `raw ${SERIAL_1} ${FAKE_TOKEN}; cleanup failed: child process 4001 could not be stopped; could not drop run-owned test database ${GOOD_DB}`,
      );
    };
    const code = await runPhoneCallTest(h.options, h.deps);
    assert.notEqual(code, 0);
    const out = h.output.join("\n");
    assert.ok(out.includes(GOOD_DB), `missing database name in output: ${out}`);
    assert.ok(out.includes("4001"), `missing backend pid in output: ${out}`);
    assert.match(out, /Leftover:.*--stop/i);
    assert.match(out, /Leftover:.*kill 4001/i);
    for (const secret of [SERIAL_1, FAKE_TOKEN, DEV_KEY, FAKE_HANDLE]) {
      assert.ok(!out.includes(secret), `leaked ${secret}`);
    }
    const saved = readRunNote(h.notePath);
    assert.equal(saved.status, "ok");
    if (saved.status === "ok") {
      assert.notEqual(saved.note.stopped, true);
      assert.equal(saved.note.database, GOOD_DB);
      assert.equal(saved.note.backend?.pid, 4001);
    }
  });

  it("omits a process with unreadable startTime from the note, warns with its pid, and --stop handles gone vs live untracked pid", async () => {
    const h = createHarness("missing-start-time", {
      proof: "a",
      procStartTimes: { 4001: null, 4002: "200" },
    });
    const code = await runPhoneCallTest(h.options, h.deps);
    assert.notEqual(code, 0);
    const out = h.output.join("\n");
    assert.ok(out.includes("4001") && /start time/i.test(out) && /not in the run note/i.test(out), out);

    // Live untracked pid: named, never killed, plain guidance, note stays.
    const live = createHarness("stop-untracked-live", {
      noteContent: {
        version: 1,
        startedAt: "2026-12-23T00:00:00.000Z",
        database: GOOD_DB,
        metro: { pid: 4002, startTime: "200", port: 8081 },
        untracked: [{ label: "Backend", pid: 4001 }],
      },
      procStartTimes: { 4002: "200" },
      processExists: { 4001: true },
    });
    const liveCode = await stopFromNote(live.deps);
    assert.notEqual(liveCode, 0);
    assert.ok(!live.events.includes("kill:4001"), "must never kill an untracked pid");
    assert.ok(live.output.some((l) => l.includes("4001") && /data\/phone-call-test\.json/.test(l)));
    const liveAfter = readRunNote(live.notePath);
    assert.equal(liveAfter.status, "ok");
    if (liveAfter.status === "ok") assert.notEqual(liveAfter.note.stopped, true);

    // Gone untracked pid: no leftover, stopped: true written, and a new run can start.
    const gone = createHarness("stop-untracked-gone", {
      proof: "a",
      noteContent: {
        version: 1,
        startedAt: "2026-12-23T00:00:00.000Z",
        database: GOOD_DB,
        metro: { pid: 4002, startTime: "200", port: 8081 },
        untracked: [{ label: "Backend", pid: 4001 }],
      },
      procStartTimes: { 4001: null, 4002: "200" },
      processExists: { 4001: false },
    });
    const goneCode = await stopFromNote(gone.deps);
    assert.equal(goneCode, 0);
    assert.ok(!gone.events.includes("kill:4001"));
    const goneAfter = readRunNote(gone.notePath);
    assert.equal(goneAfter.status, "ok");
    if (goneAfter.status === "ok") assert.equal(goneAfter.note.stopped, true);

    gone.output.length = 0;
    const rerunCode = await runPhoneCallTest(gone.options, gone.deps);
    assert.notEqual(rerunCode, 0);
    assert.ok(gone.output.some((l) => /not measured/i.test(l)));

    // Wrong untracked entry makes the note unreadable.
    const badPath = join(scratchRoot, "bad-untracked.json");
    writeFileSync(
      badPath,
      JSON.stringify({ version: 1, startedAt: "2026-12-23T00:00:00.000Z", untracked: [{ label: "Other", pid: 4001 }] }),
      { mode: 0o600 },
    );
    assert.equal(readRunNote(badPath).status, "unreadable");
  });

  it("gives LiveKit and adb clean-up steps timeouts above the limits of what they call (F-T-039-804)", async () => {
    const h = createHarness("cleanup-timeouts", { proof: "a" });
    const origSetTimeout = globalThis.setTimeout;
    const seenDelays: number[] = [];
    globalThis.setTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
      if (typeof ms === "number") seenDelays.push(ms);
      return origSetTimeout(fn, ms, ...rest);
    }) as typeof setTimeout;
    try {
      await runPhoneCallTest(h.options, h.deps);
    } finally {
      globalThis.setTimeout = origSetTimeout;
    }
    assert.ok(seenDelays.some((ms) => ms > 90_000), `expected LiveKit cleanup timeout > 90000, got ${seenDelays}`);
    assert.ok(seenDelays.some((ms) => ms > 60_000 && ms <= 90_000), `expected adb cleanup timeout > 60000, got ${seenDelays}`);
  });

  it("stops a real process ignoring SIGTERM via SIGKILL and checks startTime before signaling (F-T-039-881)", async () => {
    const dir = join(scratchRoot, "sigterm-ignore");
    mkdirSync(dir, { recursive: true });
    const notePath = join(dir, "phone-call-test.json");
    const child = spawn(
      process.execPath,
      ["-e", "process.on('SIGTERM', () => {}); console.log('READY'); setInterval(() => {}, 1000);"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    await new Promise<void>((resolve, reject) => {
      child.stdout!.once("data", () => resolve());
      child.once("error", reject);
    });
    const pid = child.pid!;
    const startTime = readProcessStartTime(pid)!;
    writeRunNote(notePath, {
      version: 1,
      startedAt: "2026-12-23T00:00:00.000Z",
      metro: { pid, startTime, port: 8081 },
    });
    const h = createHarness("stop-sigterm-ignore");
    let fakeNow = 0;
    const code = await stopFromNote({
      notePath,
      print: h.deps.print,
      execLiveKit: h.deps.execLiveKit,
      readProcessStartTime,
      processExists: h.deps.processExists,
      killProcess: (p, sig = "SIGTERM") => { try { process.kill(p, sig); return true; } catch { return false; } },
      dropDatabase: h.deps.dropDatabase,
      sleep: async (ms) => { fakeNow += ms; await new Promise((r) => setTimeout(r, 5)); },
      nowMs: () => fakeNow,
    });
    assert.equal(code, 0);
    assert.equal(child.exitCode !== null || child.signalCode === "SIGKILL" || readProcessStartTime(pid) === null, true);
    const saved = readRunNote(notePath);
    assert.equal(saved.status, "ok");
    if (saved.status === "ok") assert.equal(saved.note.stopped, true);
  });

  it("records livekitStarted before start, Metro pid before port ready, and runner pid (F-T-039-882, 891)", async () => {
    const h = createHarness("note-before-start", { proof: "a" });
    let lkNoteSeen: boolean | undefined;
    let metroPidSeen: number | undefined;
    const origLk = h.deps.execLiveKit;
    h.deps.execLiveKit = async (cmd, signal) => {
      if (cmd === "start") {
        const snap = readRunNote(h.notePath);
        if (snap.status === "ok") lkNoteSeen = snap.note.livekitStarted;
      }
      return origLk(cmd, signal);
    };
    h.deps.startMetro = async (opts) => {
      opts?.onProcessStarted?.(4002);
      const snap = readRunNote(h.notePath);
      if (snap.status === "ok") metroPidSeen = snap.note.metro?.pid;
      return { pid: 4002, port: 8081, stop: async () => {} };
    };
    await runPhoneCallTest(h.options, h.deps);
    assert.equal(lkNoteSeen, true);
    assert.equal(metroPidSeen, 4002);

    const aliveRunner = createHarness("alive-runner", {
      proof: "a",
      noteContent: {
        version: 1,
        startedAt: "2026-12-23T00:00:00.000Z",
        runner: { pid: 4001, startTime: "100", port: 0 },
        livekitStarted: true, livekitOwner: "a".repeat(32),
      },
      procStartTimes: { 4001: "100" },
    });
    assert.notEqual(await stopFromNote(aliveRunner.deps), 0);
    assert.ok(aliveRunner.output.some((l) => /ctrl-c/i.test(l)));
    assert.deepEqual(aliveRunner.dockerCommands, []);
    assert.notEqual(await runPhoneCallTest(aliveRunner.options, aliveRunner.deps), 0);
    assert.ok(aliveRunner.output.filter((l) => /ctrl-c/i.test(l)).length >= 2);
  });

  it("cleans phones by fingerprint in --stop, handles disconnected phone, and avoids bare adb commands (F-T-039-883, 884)", async () => {
    const salt = "0123456789abcdef0123456789abcdef"; // pragma: allowlist secret
    const fp1 = phoneFingerprint(salt, SERIAL_1);
    const fp2 = phoneFingerprint(salt, SERIAL_2);
    const h = createHarness("stop-phones", {
      noteContent: {
        version: 1,
        startedAt: "2026-12-23T00:00:00.000Z",
        phoneSalt: salt,
        phones: [
          { fingerprint: fp1, reversePorts: [{ phonePort: 3000, hostPort: 43210, state: "made" }, { phonePort: 8081, hostPort: 8081, state: "made" }], appOpened: true, appState: "made" },
          { fingerprint: fp2, reversePorts: [{ phonePort: 3000, hostPort: 43210, state: "made" }], appOpened: true, appState: "made" },
        ],
      },
    });
    const origExecAdb = h.deps.execAdb;
    h.deps.execAdb = async (adb, args) => {
      if (args.join(" ") === "devices") {
        return { ok: true, stdout: `List of devices attached\n${SERIAL_1}\tdevice\n`, stderr: "", code: 0 };
      }
      if (args.includes("reverse") && args.includes("--list")) {
        return { ok: true, stdout: "UsbFfs tcp:3000 tcp:43210\nUsbFfs tcp:8081 tcp:9999\n", stderr: "", code: 0 };
      }
      return origExecAdb(adb, args);
    };
    assert.equal(await stopFromNote(h.deps), 0);
    assert.ok(h.adbCommands.some((c) => c.join(" ") === `-s ${SERIAL_1} shell am force-stop ${APP_PACKAGE}`));
    assert.ok(h.adbCommands.some((c) => c.join(" ") === `-s ${SERIAL_1} reverse --remove tcp:3000`));
    assert.ok(!h.adbCommands.some((c) => c.includes("tcp:8081")), "must not remove mapping to different host port");
    assert.ok(h.output.some((l) => /not connected/i.test(l)));
    assert.ok(!h.output.join("\n").includes(SERIAL_1));
    assert.ok(!h.output.join("\n").includes(fp1));
  });

  it("reports step failures plainly, handles uncertain reverse add, deduplicates leftovers, and forces exit 1 (F-T-039-885..893)", async () => {
    // 885: backend and Metro thrown failures show step + fixed cause sentence + log path.
    const logPath = join(scratchRoot, "metro.log");
    const bm = createHarness("backend-msg", { proof: "a" });
    bm.deps.runWithBackend = async () => { throw new Error("backend not available: /health never became ready"); };
    assert.notEqual(await runPhoneCallTest(bm.options, bm.deps), 0);
    assert.ok(bm.output.some((l) => /Step 3:.*did not become ready/i.test(l)));

    const mm = createHarness("metro-msg", { proof: "a" });
    mm.deps.metroLogPath = logPath;
    mm.deps.startMetro = async () => { throw new Error("Metro exited before listening on 127.0.0.1:8081."); };
    assert.notEqual(await runPhoneCallTest(mm.options, mm.deps), 0);
    assert.ok(mm.output.some((l) => /Step 4:.*exited before listening/i.test(l) && l.includes("data/metro.log") && !l.includes(logPath)));

    // 886: uncertain addReverseMapping re-reads --list and removes newly added port.
    const u = createHarness("uncertain-add", { proof: "a" });
    let listCalls = 0;
    const origU = u.deps.execAdb;
    u.deps.execAdb = async (adb, args) => {
      if (args.includes("reverse") && args.includes("--list")) {
        listCalls += 1;
        return { ok: true, stdout: listCalls === 1 ? "" : "UsbFfs tcp:3000 tcp:43210\n", stderr: "", code: 0 };
      }
      if (args.includes("reverse") && args.includes("--no-rebind")) {
        u.adbCommands.push([...args]);
        return { ok: false, stdout: "", stderr: "interrupted", code: 130 };
      }
      return origU(adb, args);
    };
    assert.notEqual(await runPhoneCallTest(u.options, u.deps), 0);
    assert.ok(u.adbCommands.some((c) => c.join(" ") === `-s ${SERIAL_1} reverse --remove tcp:3000`));

    // 888, 889, 890, 884: pass measurement with cleanup leftover exits 1, printed once, no bare adb cmd, Docker hint.
    const lo = createHarness("leftover-once-exit1", { proof: "a" });
    lo.deps.measureStep = async () => "pass";
    const origLo = lo.deps.execAdb;
    lo.deps.execAdb = async (adb, args) => {
      if (args.includes("reverse") && args.includes("--remove") && args.includes("tcp:3000")) {
        return { ok: false, stdout: "", stderr: "fail", code: 1 };
      }
      return origLo(adb, args);
    };
    lo.deps.execLiveKit = async (cmd) => cmd === "start" ? { ok: true, stdout: "", stderr: "", code: 0 } : { ok: false, stdout: "", stderr: "", code: 1 };
    assert.equal(await runPhoneCallTest(lo.options, lo.deps), 1);
    const revLines = lo.output.filter((l) => l.includes("Leftover: Remove port 3000"));
    assert.equal(revLines.length, 1);
    assert.ok(revLines[0]!.includes("--stop"));
    assert.ok(lo.output.some((l) => /Start Docker if it is stopped/i.test(l)));
    // Runner pid must be cleared once the run has exited with leftovers so the next run says --stop, not "still running".
    const loNote = readRunNote(lo.notePath);
    assert.equal(loNote.status, "ok");
    if (loNote.status === "ok") assert.equal(loNote.note.runner, undefined);

    // 892: Ctrl-C during step does not print "failed:".
    const cc = createHarness("ctrlc-no-failed", { proof: "a", ctrlCAtStep: 2 });
    assert.notEqual(await runPhoneCallTest(cc.options, cc.deps), 0);
    assert.ok(!cc.output.some((l) => /Step 2:.*failed:/i.test(l)));

    // 893: unwritable note path returns 1 with one plain sentence, no throw.
    const nw = createHarness("note-unwritable", { proof: "a" });
    nw.deps.notePath = join(scratchRoot, "note-as-dir");
    mkdirSync(nw.deps.notePath, { recursive: true });
    assert.equal(await runPhoneCallTest(nw.options, nw.deps), 1);
    assert.ok(nw.output.some((l) => /cannot read|could not write/i.test(l)));
  });

  it("kills child group of execLiveKitScript on abort and keeps adb in its own process group (F-T-039-886, 887)", async () => {
    const dir = join(scratchRoot, "lk-group");
    mkdirSync(dir, { recursive: true });
    const pidFile = join(dir, "child.pid");
    const script = join(dir, "fake-lk.sh");
    writeFileSync(script, `#!/bin/bash\nsleep 30 &\necho $! > "${pidFile}"\nwait\n`, { mode: 0o755 });
    const ac = new AbortController();
    const pending = execLiveKitScript("start", ac.signal, script, 10_000);
    const deadline = Date.now() + 5_000;
    while (!existsSync(pidFile) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const childPid = Number.parseInt(readFileSync(pidFile, "utf8").trim(), 10);
    assert.ok(Number.isSafeInteger(childPid) && childPid > 0);
    ac.abort();
    await pending;
    assert.equal(readProcessStartTime(childPid), null, "child spawned by LiveKit script must be gone");

    const adbRes = await defaultExecAdb(process.execPath, ["-e", "console.log('ok')"], 5_000);
    assert.equal(adbRes.ok, true);
    assert.equal(adbRes.stdout.trim(), "ok");
  });

  it("writes filtered Metro log with mode 0600 capped at 200 lines and replaced each run", () => {
    const logPath = join(scratchRoot, "metro-filtered.log");
    const raw = Array.from({ length: 250 }, (_, i) => `line ${i} ${SERIAL_1} ${FAKE_TOKEN}`).join("\n");
    writeFilteredMetroLog(raw, [SERIAL_1], logPath);
    assert.equal(statSync(logPath).mode & 0o777, 0o600);
    const content = readFileSync(logPath, "utf8");
    const lines = content.trimEnd().split("\n");
    assert.ok(lines.length === 201 && /Do not pass it on/.test(lines[0]!));
    assert.ok(!content.includes(SERIAL_1));
    assert.ok(!content.includes(FAKE_TOKEN));
    writeFilteredMetroLog("fresh line", [SERIAL_1], logPath);
    assert.match(readFileSync(logPath, "utf8"), /^Made for [^\n]+\nfresh line\n$/);
  });

  it("guards mutate.mjs checks: existing mapping, port 8081, clock drift, /health, and --stop DB skip", async () => {
    const busyPort = createHarness("mut-busy-port", { proof: "a" });
    busyPort.deps.checkPort = async (p) => p === 5432 || p === 6379 || p === 8081;
    assert.notEqual(await runPhoneCallTest(busyPort.options, busyPort.deps), 0);
    assert.ok(busyPort.output.some((l) => /8081.*already in use/i.test(l)));

    const badHealth = createHarness("mut-health", { proof: "a" });
    const origH = badHealth.deps.execAdb;
    badHealth.deps.execAdb = async (adb, args) => args.join(" ").includes("/health")
      ? { ok: false, stdout: "", stderr: "", code: 1 }
      : origH(adb, args);
    assert.notEqual(await runPhoneCallTest(badHealth.options, badHealth.deps), 0);
    assert.ok(badHealth.output.some((l) => /\/health/i.test(l)));

    const existingMap = createHarness("mut-existing-map", { proof: "a" });
    const origM = existingMap.deps.execAdb;
    existingMap.deps.execAdb = async (adb, args) => args.includes("reverse") && args.includes("--list")
      ? { ok: true, stdout: "UsbFfs tcp:3000 tcp:9999\n", stderr: "", code: 0 }
      : origM(adb, args);
    assert.notEqual(await runPhoneCallTest(existingMap.options, existingMap.deps), 0);
    assert.ok(existingMap.output.some((l) => /already mapped/i.test(l)));

    const badClock = createHarness("mut-clock", { proof: "a" });
    const origC = badClock.deps.execAdb;
    badClock.deps.execAdb = async (adb, args) => args.join(" ").includes("date +%s")
      ? { ok: true, stdout: "1700000500\n", stderr: "", code: 0 }
      : origC(adb, args);
    assert.notEqual(await runPhoneCallTest(badClock.options, badClock.deps), 0);
    assert.ok(badClock.output.some((l) => /10 seconds/i.test(l)));

    // --stop skips DB drop when backend refuses to die.
    const liveBe = createHarness("mut-stop-be-live", {
      noteContent: {
        version: 1,
        startedAt: "2026-12-23T00:00:00.000Z",
        database: GOOD_DB,
        backend: { pid: 4001, startTime: "100", port: 43210 },
        livekitStarted: true, livekitOwner: "a".repeat(32),
      },
      procStartTimes: { 4001: "100" },
    });
    let fakeClock = 0;
    liveBe.deps.killProcess = () => false;
    liveBe.deps.execLiveKit = async () => ({ ok: false, stdout: "", stderr: "", code: 1 });
    assert.notEqual(await stopFromNote({
      ...liveBe.deps,
      sleep: async (ms) => { fakeClock += ms; },
      nowMs: () => fakeClock,
    }), 0);
    assert.ok(!liveBe.events.some((e) => e.startsWith("dropdb:")));
    assert.ok(liveBe.output.some((l) => /LiveKit:.*docker/i.test(l)));

    // Failed force-stop in step 8 is reported as a leftover.
    const badForceStop = createHarness("mut-force-stop", { proof: "a" });
    let forceCalls = 0;
    const origFs = badForceStop.deps.execAdb;
    badForceStop.deps.execAdb = async (adb, args) => {
      if (args.join(" ").includes(`shell am force-stop ${APP_PACKAGE}`)) {
        forceCalls += 1;
        if (forceCalls >= 2) return { ok: false, stdout: "", stderr: "fail", code: 1 };
      }
      return origFs(adb, args);
    };
    assert.equal(await runPhoneCallTest(badForceStop.options, badForceStop.deps), 1);
    assert.ok(badForceStop.output.some((l) => /Leftover: Force-stop app/i.test(l)));

    // say() redacts token warnings returned by LiveKit stop.
    const warnLk = createHarness("mut-say-filter", { proof: "a" });
    warnLk.deps.execLiveKit = async (cmd) => cmd === "start"
      ? { ok: true, stdout: "", stderr: "", code: 0 }
      : { ok: true, stdout: `WARNING: leaked token ${FAKE_TOKEN} ${SERIAL_1}`, stderr: "", code: 0 };
    await runPhoneCallTest(warnLk.options, warnLk.deps);
    const warnOut = warnLk.output.join("\n");
    assert.ok(warnOut.includes("WARNING:"));
    assert.ok(!warnOut.includes(FAKE_TOKEN));
    assert.ok(!warnOut.includes(SERIAL_1));

    // startMetroProcess passes --localhost and EXPO_PUBLIC_CALL_HARNESS=1.
    const mDir = join(scratchRoot, "fake-metro");
    mkdirSync(mDir, { recursive: true });
    const dumpPath = join(mDir, "args.json");
    const fakeMetro = join(mDir, "metro.cjs");
    writeFileSync(
      fakeMetro,
      `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(dumpPath)}, JSON.stringify({ argv: process.argv.slice(2), harness: process.env.EXPO_PUBLIC_CALL_HARNESS }));\nprocess.exit(1);\n`,
      { mode: 0o755 },
    );
    await assert.rejects(() => startMetroProcess(18081, { metroBin: fakeMetro, logPath: join(mDir, "metro.log"), readyTimeoutMs: 2_000 }));
    const seenMetro = JSON.parse(readFileSync(dumpPath, "utf8")) as { argv: string[]; harness?: string };
    assert.ok(seenMetro.argv.includes("--localhost"));
    assert.equal(seenMetro.harness, "1");
  });

  it("recovers via --stop after a crash at each step 2..6 so a new run can start", async () => {
    for (const step of [2, 3, 4, 5, 6] as const) {
      const h = createHarness(`crash-table-${step}`, { proof: "a" });
      const note: RunNote = {
        version: 1,
        startedAt: "2026-12-23T00:00:00.000Z",
        ...(step >= 2 ? { livekitStarted: true } : {}),
        ...(step >= 3 ? { database: GOOD_DB, backend: { pid: 4001, startTime: "100", port: 43210 } } : {}),
        ...(step >= 4 ? { metro: { pid: 4002, startTime: "200", port: 8081 } } : {}),
        ...(step >= 5 ? { phoneSalt: "0123456789abcdef0123456789abcdef", phones: [{ fingerprint: phoneFingerprint("0123456789abcdef0123456789abcdef", SERIAL_1), reversePorts: [{ phonePort: 3000, hostPort: 43210, state: "made" }], appOpened: step >= 6, appState: "made" }] } : {}), // pragma: allowlist secret
      };
      writeRunNote(h.notePath, note);
      assert.equal(await stopFromNote(h.deps), 0, `stop after step ${step}`);
      const after = readRunNote(h.notePath);
      assert.equal(after.status, "ok");
      if (after.status === "ok") assert.equal(after.note.stopped, true);
      const rerun = await runPhoneCallTest(h.options, h.deps);
      assert.notEqual(rerun, 0);
      assert.ok(h.output.some((l) => /not measured/i.test(l)), `rerun after step ${step}`);
    }
  });
});
