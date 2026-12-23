import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS,
  EXPECTED_APK_SHA256,
  runPhoneCallTest,
  type PhoneCallTestDeps,
  type PhoneCallTestOptions,
} from "./phone-call-test.js";
import { readRunNote, writeRunNote, type RunNote } from "./phone-test-cleanup.js";
import { APP_LAUNCH_URL, APP_PACKAGE, resolveAdb, type ExecResult } from "./phone-test-phones.js";
import { stopFromNote } from "./phone-test-servers.js";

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
  let secondFired = false;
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
    execAdb: async (_adb, args): Promise<ExecResult> => {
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
        return overrides.failAtStep === 5 ? { ok: false, stdout: "", stderr: `reverse failed${leak}`, code: 1 } : { ok: true, stdout: "", stderr: "", code: 0 };
      }
      if (joined.includes("reverse --no-rebind")) {
        events.push(`adb:reverse:add:${args[args.length - 2]}`);
        return { ok: true, stdout: "", stderr: "", code: 0 };
      }
      if (joined.includes("reverse --remove")) {
        events.push(`adb:reverse:remove:${args[args.length - 1]}`);
        if (overrides.secondCtrlCDuringCleanup && !secondFired) { secondFired = true; ctrlCHandler?.(); }
        return { ok: true, stdout: "", stderr: "", code: 0 };
      }
      if (joined.includes("shell pm path")) {
        maybeCtrlC(6);
        if (overrides.failAtStep === 6) return { ok: false, stdout: "", stderr: `pm failed${leak}`, code: 1 };
        const installed = overrides.appInstalled !== false;
        return { ok: installed, stdout: installed ? `package:/data/app/${APP_PACKAGE}/base.apk\n` : "", stderr: "", code: installed ? 0 : 1 };
      }
      if (args.includes("install")) { events.push("adb:install"); return { ok: true, stdout: "Success\n", stderr: "", code: 0 }; }
      if (joined.includes(`shell am force-stop ${APP_PACKAGE}`)) { events.push("adb:force-stop"); return { ok: true, stdout: "", stderr: "", code: 0 }; }
      if (joined.includes("shell am start")) { events.push("adb:launch"); return { ok: true, stdout: "Starting\n", stderr: "", code: 0 }; }
      if (joined.includes("/health")) return { ok: true, stdout: '{"ok":true}', stderr: "", code: 0 };
      return { ok: false, stdout: "", stderr: `unexpected adb: ${joined}`, code: 99 };
    },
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
    killProcess: (pid) => { events.push(`kill:${pid}`); return true; },
    dropDatabase: async (dbName) => { events.push(`dropdb:${dbName}`); },
    onSigint: (handler) => { ctrlCHandler = handler; return () => { ctrlCHandler = undefined; }; },
    measureStep: async () => {
      assert.equal(livekitUp && backendUp && metroUp, true);
      return "not_measured";
    },
  };

  // checkPort returns true if IN USE for 8081, true if reachable for 5432/6379.
  deps.checkPort = async (port) => port === 5432 || port === 6379;
  return { notePath, apkPath, output, events, adbCommands, dockerCommands, deps, options: { mode: "run", proof: overrides.proof ?? "b", apkPath } };
}

beforeEach(() => mkdirSync(scratchRoot, { recursive: true }));
afterEach(() => rmSync(scratchRoot, { recursive: true, force: true }));

describe("phone-call-test (T-039 S4.3b)", () => {
  it("runs steps 1-6, stub step 7 (non-zero exit), and step 8 with exact adb/docker command lists", async () => {
    const h = createHarness("happy-path", { proof: "b", appInstalled: false });
    const code = await runPhoneCallTest(h.options, h.deps);
    assert.notEqual(code, 0);
    assert.ok(h.output.some((l) => /not measured/i.test(l)));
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
      ["-s", s, "shell", "pm", "path", APP_PACKAGE],
      ["-s", s, "install", h.apkPath],
      ["-s", s, "shell", "am", "force-stop", APP_PACKAGE],
      ["-s", s, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", APP_LAUNCH_URL, APP_PACKAGE],
    ];
    const unrev = (s: string) => ["tcp:17881", "tcp:17880", "tcp:8081", "tcp:3000"].map((p) => ["-s", s, "reverse", "--remove", p]);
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
      if (step >= 4) assert.ok(stops.indexOf("metro:stop") < stops.indexOf("backend:stop"));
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
        version: 1, startedAt: "2026-12-23T00:00:00.000Z", livekitStarted: true, database: GOOD_DB,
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
    assert.ok(busy.output.some((l) => /another run is active/i.test(l)), busy.output.join(" | "));
    assert.deepEqual(busy.dockerCommands, ["phone-test-livekit.sh start"]);
    assert.equal(existsSync(busy.notePath), false);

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
      livekitStarted: true,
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
});
