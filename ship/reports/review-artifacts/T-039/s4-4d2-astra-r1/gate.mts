import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { likeAdb } from "../../projects/yaarian/scripts/phone-adb-double.js";
import {
  DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS,
  EXPECTED_APK_SHA256,
  defaultExecAdb,
  runPhoneCallTest,
  type PhoneCallTestDeps,
  type PhoneCallTestOptions,
} from "../../projects/yaarian/scripts/phone-call-test.js";
import { readProcessStartTime, readRunNote, writeRunNote, type RunNote } from "../../projects/yaarian/scripts/phone-test-cleanup.js";
import { APP_LAUNCH_URL, APP_PACKAGE, phoneFingerprint, resolveAdb, type ExecResult } from "../../projects/yaarian/scripts/phone-test-phones.js";
import { execLiveKitScript, startMetroProcess, stopFromNote, writeFilteredMetroLog } from "../../projects/yaarian/scripts/phone-test-servers.js";

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
const scratchRoot = fileURLToPath(new URL("./gate/", import.meta.url));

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

import {chmodSync} from 'node:fs'
import {dirname} from 'node:path'
const h=createHarness('write-'+process.pid)
const dir=dirname(h.notePath)
const print=h.deps.print
h.deps.print=(line)=>{
 print(line)
 if(line.startsWith('Step 7: record')) chmodSync(dir,0o500)
}
try{
 const code=await runPhoneCallTest(h.options,h.deps)
 console.log({code,measured:h.measured,output:h.output.filter(x=>/run note|Step 7|Refused/.test(x))})
 assert.ok(h.output.some(x=>x.includes("Could not write the phone-test run note")), "must reach note failure")
 assert.equal(h.measured.length,0,'step 7 must wait for recording note')
}finally{chmodSync(dir,0o700)}
