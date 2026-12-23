import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, beforeEach, afterEach } from "node:test";
import { fileURLToPath } from "node:url";

import { withBackend } from "./e2e-backend.js";
import {
  DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS,
  EXPECTED_APK_SHA256,
  runPhoneCallTest,
  type PhoneCallTestDeps,
  type PhoneCallTestOptions,
} from "./phone-call-test.js";
import { CleanupStack, readRunNote, writeRunNote, type RunNote } from "./phone-test-cleanup.js";
import {
  APP_LAUNCH_URL,
  APP_PACKAGE,
  resolveAdb,
  type ExecResult,
} from "./phone-test-phones.js";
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

function makeTempDir(name: string): string {
  const dir = join(scratchRoot, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function makeFakeChild(pid: number, autoExit = false) {
  const emitter = new EventEmitter() as EventEmitter & {
    pid: number;
    exitCode: number | null;
    signalCode: NodeJS.Signals | null;
    kill: (sig?: NodeJS.Signals) => boolean;
    unref: () => void;
  };
  emitter.pid = pid;
  emitter.exitCode = autoExit ? 0 : null;
  emitter.signalCode = null;
  emitter.kill = (sig?: NodeJS.Signals) => {
    emitter.signalCode = sig ?? "SIGTERM";
    emitter.exitCode = 0;
    queueMicrotask(() => emitter.emit("exit", 0, emitter.signalCode));
    return true;
  };
  emitter.unref = () => {};
  return emitter;
}

interface Harness {
  dir: string;
  notePath: string;
  apkPath: string;
  output: string[];
  events: string[];
  adbCommands: string[][];
  dockerCommands: string[];
  deps: PhoneCallTestDeps;
  options: PhoneCallTestOptions;
  signal: () => void;
  triggerSecondCtrlC: () => void;
}

function createHarness(
  name: string,
  overrides: Partial<{
    proof: "a" | "b";
    devicesOutput: string;
    appInstalled: boolean;
    apkSha: string;
    reverseList: string;
    failAtStep: 1 | 2 | 3 | 4 | 5 | 6;
    ctrlCAtStep: 1 | 2 | 3 | 4 | 5 | 6;
    secondCtrlCDuringCleanup: boolean;
    leakyDoubles: boolean;
    clockDriftSeconds: number;
    sharedPgOk: boolean;
    sharedRedisOk: boolean;
    port8081Free: boolean;
    noteContent: RunNote;
    procStartTimes: Record<number, string | null>;
    env: Record<string, string | undefined>;
    measureStep: PhoneCallTestDeps["measureStep"];
  }> = {},
): Harness {
  const dir = makeTempDir(name);
  const notePath = join(dir, "phone-call-test.json");
  const apkPath = join(dir, "yaarian-debug.apk");
  writeFileSync(apkPath, "fake-apk-bytes");
  if (overrides.noteContent) {
    writeRunNote(notePath, overrides.noteContent);
  }

  const output: string[] = [];
  const events: string[] = [];
  const adbCommands: string[][] = [];
  const dockerCommands: string[] = [];
  const controller = new AbortController();
  let secondFired = false;
  let ctrlCHandler: (() => void) | undefined;

  const leak = overrides.leakyDoubles
    ? ` ${SERIAL_1} ${SERIAL_2} ${FAKE_TOKEN} ${DEV_KEY}:${DEV_SECRET} ${FAKE_HANDLE} ${BAD_IP}`
    : "";

  const phones = overrides.devicesOutput ?? (
    (overrides.proof ?? "b") === "a"
      ? `List of devices attached\n${SERIAL_1}\tdevice\n`
      : `List of devices attached\n${SERIAL_1}\tdevice\n${SERIAL_2}\tdevice\n`
  );

  const nowSec = 1_700_000_000;
  const phoneSec = nowSec + (overrides.clockDriftSeconds ?? 0);
  const procStartTimes: Record<number, string | null> = overrides.procStartTimes ?? {
    4001: "100",
    4002: "200",
  };
  let livekitUp = false;
  let backendUp = false;
  let metroUp = false;

  const maybeCtrlC = (step: 1 | 2 | 3 | 4 | 5 | 6) => {
    if (overrides.ctrlCAtStep === step) {
      ctrlCHandler?.();
      controller.abort();
      if (overrides.secondCtrlCDuringCleanup && !secondFired) {
        secondFired = true;
        ctrlCHandler?.();
      }
    }
  };

  const deps: PhoneCallTestDeps = {
    env: overrides.env ?? {},
    nowMs: () => nowSec * 1000,
    notePath,
    expectedApkSha256: EXPECTED_APK_SHA256,
    print: (line: string) => output.push(line),
    resolveAdb: () => "/usr/bin/adb",
    execAdb: async (_adb: string, args: string[]): Promise<ExecResult> => {
      adbCommands.push([...args]);
      const joined = args.join(" ");

      if (joined === "devices") {
        maybeCtrlC(1);
        if (overrides.failAtStep === 1) {
          return { ok: false, stdout: "", stderr: `adb failed${leak}`, code: 1 };
        }
        return { ok: true, stdout: phones, stderr: "", code: 0 };
      }
      if (joined.includes("shell getprop ro.build.version.release")) {
        return { ok: true, stdout: "14\n", stderr: "", code: 0 };
      }
      if (joined.includes("shell getprop ro.build.version.sdk")) {
        return { ok: true, stdout: "34\n", stderr: "", code: 0 };
      }
      if (joined.includes("shell getprop ro.product.cpu.abi")) {
        return { ok: true, stdout: "arm64-v8a\n", stderr: "", code: 0 };
      }
      if (joined.includes("shell date +%s")) {
        return { ok: true, stdout: `${phoneSec}\n`, stderr: "", code: 0 };
      }
      if (joined.includes("reverse --list")) {
        maybeCtrlC(5);
        if (overrides.failAtStep === 5) {
          return { ok: false, stdout: "", stderr: `reverse failed${leak}`, code: 1 };
        }
        return { ok: true, stdout: overrides.reverseList ?? "", stderr: "", code: 0 };
      }
      if (joined.includes("reverse --no-rebind")) {
        events.push(`adb:reverse:add:${args[args.length - 2]}`);
        return { ok: true, stdout: "", stderr: "", code: 0 };
      }
      if (joined.includes("reverse --remove")) {
        events.push(`adb:reverse:remove:${args[args.length - 1]}`);
        if (overrides.secondCtrlCDuringCleanup && !secondFired) {
          secondFired = true;
          ctrlCHandler?.();
        }
        return { ok: true, stdout: "", stderr: "", code: 0 };
      }
      if (joined.includes("shell pm path")) {
        maybeCtrlC(6);
        if (overrides.failAtStep === 6) {
          return { ok: false, stdout: "", stderr: `pm failed${leak}`, code: 1 };
        }
        return {
          ok: overrides.appInstalled !== false,
          stdout: overrides.appInstalled !== false ? `package:/data/app/${APP_PACKAGE}/base.apk\n` : "",
          stderr: "",
          code: overrides.appInstalled !== false ? 0 : 1,
        };
      }
      if (args.includes("install")) {
        events.push("adb:install");
        return { ok: true, stdout: "Success\n", stderr: "", code: 0 };
      }
      if (joined.includes(`shell am force-stop ${APP_PACKAGE}`)) {
        events.push("adb:force-stop");
        return { ok: true, stdout: "", stderr: "", code: 0 };
      }
      if (joined.includes(`shell am start -a android.intent.action.VIEW`)) {
        events.push("adb:launch");
        return { ok: true, stdout: `Starting: Intent { dat=${APP_LAUNCH_URL} }\n`, stderr: "", code: 0 };
      }
      if (joined.includes("/health")) {
        return { ok: true, stdout: '{"ok":true}', stderr: "", code: 0 };
      }
      return { ok: false, stdout: "", stderr: `unexpected adb: ${joined}`, code: 99 };
    },
    execLiveKit: async (cmd: "start" | "stop"): Promise<ExecResult> => {
      dockerCommands.push(`phone-test-livekit.sh ${cmd}`);
      if (cmd === "start") {
        events.push("livekit:start");
        maybeCtrlC(2);
        if (overrides.failAtStep === 2) {
          return { ok: false, stdout: "", stderr: `livekit failed${leak}`, code: 1 };
        }
        livekitUp = true;
        return { ok: true, stdout: `OK${leak}`, stderr: "", code: 0 };
      }
      events.push("livekit:stop");
      livekitUp = false;
      return { ok: true, stdout: `Stopped container${leak}`, stderr: "", code: 0 };
    },
    checkPort: async (port: number) => {
      if (port === 5432) return overrides.sharedPgOk !== false;
      if (port === 6379) return overrides.sharedRedisOk !== false;
      if (port === 8081) return overrides.port8081Free === false; // checkPort returns true if IN USE
      return false;
    },
    runWithBackend: async (run, opts) => {
      assert.deepEqual(
        {
          liveKitUrl: opts?.liveKitUrl,
          warmupMinMessagesEach: opts?.warmupMinMessagesEach,
          callRingTimeoutSeconds: opts?.callRingTimeoutSeconds,
          liveKitTokenTtlSeconds: opts?.liveKitTokenTtlSeconds,
        },
        DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS,
      );
      events.push("backend:start");
      await opts?.onDatabasePlanned?.(GOOD_DB);
      maybeCtrlC(3);
      if (overrides.failAtStep === 3) {
        events.push("backend:stop");
        throw new Error(`backend failed${leak}`);
      }
      backendUp = true;
      await opts?.onProcessStarted?.(4001);
      try {
        await run(new URL("http://127.0.0.1:43210"));
      } finally {
        backendUp = false;
        events.push("backend:stop");
      }
    },
    startMetro: async () => {
      events.push("metro:start");
      maybeCtrlC(4);
      if (overrides.failAtStep === 4) {
        throw new Error(`metro failed${leak}`);
      }
      metroUp = true;
      return {
        pid: 4002,
        port: 8081,
        stop: async () => {
          metroUp = false;
          events.push("metro:stop");
        },
      };
    },
    readFileSha256: async () => overrides.apkSha ?? EXPECTED_APK_SHA256,
    fileExists: (path: string) => path === apkPath || path === notePath && existsSync(notePath),
    readProcessStartTime: (pid: number) => procStartTimes[pid] ?? null,
    killProcess: (pid: number) => {
      events.push(`kill:${pid}`);
      return true;
    },
    dropDatabase: async (dbName: string) => {
      events.push(`dropdb:${dbName}`);
    },
    onSigint: (handler: () => void) => {
      ctrlCHandler = handler;
      return () => { ctrlCHandler = undefined; };
    },
    measureStep: overrides.measureStep ?? (async () => {
      assert.equal(livekitUp, true);
      assert.equal(backendUp, true);
      assert.equal(metroUp, true);
      return "not_measured";
    }),
  };

  return {
    dir,
    notePath,
    apkPath,
    output,
    events,
    adbCommands,
    dockerCommands,
    deps,
    options: { mode: "run", proof: overrides.proof ?? "b", apkPath },
    signal: () => {
      ctrlCHandler?.();
      controller.abort();
    },
    triggerSecondCtrlC: () => {
      ctrlCHandler?.();
    },
  };
}

beforeEach(() => {
  mkdirSync(scratchRoot, { recursive: true });
});

afterEach(() => {
  rmSync(scratchRoot, { recursive: true, force: true });
});

describe("phone-call-test (T-039 S4.3)", () => {
  it("runs steps 1-6, stub step 7 (non-zero exit), and step 8 with exact adb/docker command lists", async () => {
    const h = createHarness("happy-path", { proof: "b", appInstalled: false });
    const exitCode = await runPhoneCallTest(h.options, h.deps);

    assert.notEqual(exitCode, 0);
    assert.ok(h.output.some((line) => /not measured/i.test(line)));
    assert.deepEqual(h.dockerCommands, [
      "phone-test-livekit.sh start",
      "phone-test-livekit.sh stop",
    ]);

    const expectedPhoneCmds = (serial: string) => [
      ["-s", serial, "shell", "getprop", "ro.build.version.release"],
      ["-s", serial, "shell", "getprop", "ro.build.version.sdk"],
      ["-s", serial, "shell", "getprop", "ro.product.cpu.abi"],
      ["-s", serial, "shell", "date", "+%s"],
    ];
    const expectedReverseCmds = (serial: string) => [
      ["-s", serial, "reverse", "--list"],
      ["-s", serial, "reverse", "--no-rebind", "tcp:3000", "tcp:43210"],
      ["-s", serial, "reverse", "--no-rebind", "tcp:8081", "tcp:8081"],
      ["-s", serial, "reverse", "--no-rebind", "tcp:17880", "tcp:17880"],
      ["-s", serial, "reverse", "--no-rebind", "tcp:17881", "tcp:17881"],
      ["-s", serial, "shell", "curl", "-fsS", "http://127.0.0.1:3000/health"],
    ];
    const expectedAppCmds = (serial: string) => [
      ["-s", serial, "shell", "pm", "path", APP_PACKAGE],
      ["-s", serial, "install", h.apkPath],
      ["-s", serial, "shell", "am", "force-stop", APP_PACKAGE],
      ["-s", serial, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", APP_LAUNCH_URL, APP_PACKAGE],
    ];
    const expectedRemoveReverseCmds = (serial: string) => [
      ["-s", serial, "reverse", "--remove", "tcp:17881"],
      ["-s", serial, "reverse", "--remove", "tcp:17880"],
      ["-s", serial, "reverse", "--remove", "tcp:8081"],
      ["-s", serial, "reverse", "--remove", "tcp:3000"],
    ];

    assert.deepEqual(h.adbCommands, [
      ["devices"],
      ...expectedPhoneCmds(SERIAL_1),
      ...expectedPhoneCmds(SERIAL_2),
      ...expectedReverseCmds(SERIAL_1),
      ...expectedReverseCmds(SERIAL_2),
      ...expectedAppCmds(SERIAL_1),
      ...expectedAppCmds(SERIAL_2),
      ["-s", SERIAL_2, "shell", "am", "force-stop", APP_PACKAGE],
      ["-s", SERIAL_1, "shell", "am", "force-stop", APP_PACKAGE],
      ...expectedRemoveReverseCmds(SERIAL_2),
      ...expectedRemoveReverseCmds(SERIAL_1),
    ]);

    const flat = h.adbCommands.map((c) => c.join(" ")).join("\n");
    for (const forbidden of ["uninstall", "pm clear", " rm ", "kill-server", "reverse --remove-all"]) {
      assert.ok(!flat.includes(forbidden), `forbidden adb verb found: ${forbidden}`);
    }
    assert.equal(statSync(h.notePath).mode & 0o777, 0o600);
  });

  it("refuses to run when YAARIAN_E2E_BASE_URL is set", async () => {
    const h = createHarness("external-env", { env: { YAARIAN_E2E_BASE_URL: "http://127.0.0.1:9999" } });
    const exitCode = await runPhoneCallTest(h.options, h.deps);
    assert.notEqual(exitCode, 0);
    assert.deepEqual(h.adbCommands, []);
    assert.deepEqual(h.dockerCommands, []);
  });

  it("fails at step 1 for each invalid phone state or wrong count without starting anything", async () => {
    const cases = [
      { label: "none", proof: "a" as const, devicesOutput: "List of devices attached\n", match: /no phone/i },
      { label: "unauthorized", proof: "a" as const, devicesOutput: `List of devices attached\n${SERIAL_1}\tunauthorized\n`, match: /unauthorized/i },
      { label: "no permissions", proof: "a" as const, devicesOutput: `List of devices attached\n${SERIAL_1}\tno permissions\n`, match: /udev|permissions/i },
      { label: "offline", proof: "a" as const, devicesOutput: `List of devices attached\n${SERIAL_1}\toffline\n`, match: /offline/i },
      { label: "too few for b", proof: "b" as const, devicesOutput: `List of devices attached\n${SERIAL_1}\tdevice\n`, match: /two/i },
      { label: "too many for a", proof: "a" as const, devicesOutput: `List of devices attached\n${SERIAL_1}\tdevice\n${SERIAL_2}\tdevice\n`, match: /one/i },
    ];
    for (const c of cases) {
      const h = createHarness(`state-${c.label.replace(/\s+/g, "-")}`, {
        proof: c.proof,
        devicesOutput: c.devicesOutput,
      });
      const code = await runPhoneCallTest(h.options, h.deps);
      assert.notEqual(code, 0, c.label);
      assert.ok(h.output.some((l) => c.match.test(l)), `${c.label}: ${h.output.join(" | ")}`);
      assert.deepEqual(h.dockerCommands, [], c.label);
      assert.deepEqual(h.events, [], c.label);
      assert.ok(!h.output.join("\n").includes(SERIAL_1), c.label);
    }
  });

  it("warns on APK SHA-256 mismatch and skips install when app is already installed", async () => {
    const h = createHarness("apk-mismatch", { proof: "a", appInstalled: true, apkSha: "0".repeat(64) });
    const code = await runPhoneCallTest(h.options, h.deps);
    assert.notEqual(code, 0);
    assert.ok(h.output.some((l) => /sha-256|hash|differs/i.test(l)));
    assert.ok(!h.events.includes("adb:install"));
  });

  for (const step of [1, 2, 3, 4, 5, 6] as const) {
    it(`failure at step ${step} stops exactly what was started before, in reverse order, once`, async () => {
      const h = createHarness(`fail-step-${step}`, { proof: "a", failAtStep: step });
      const code = await runPhoneCallTest(h.options, h.deps);
      assert.notEqual(code, 0);
      const stops = h.events.filter((e) => e.includes(":stop") || e.includes(":remove"));
      const uniqueStops = new Set(stops);
      assert.equal(stops.length, uniqueStops.size, `duplicate stop: ${stops.join(", ")}`);
      if (step === 1) assert.deepEqual(h.dockerCommands, []);
      if (step >= 2) assert.equal(h.dockerCommands.filter((c) => c.endsWith("stop")).length, 1);
      if (step >= 4) assert.ok(stops.indexOf("metro:stop") < stops.indexOf("backend:stop"));
      if (step >= 5) assert.ok(stops.indexOf("adb:reverse:remove:tcp:3000") < stops.indexOf("metro:stop"));
    });

    it(`Ctrl-C during step ${step} and second Ctrl-C during clean-up runs each stop once`, async () => {
      const h = createHarness(`ctrlc-step-${step}`, {
        proof: "a",
        ctrlCAtStep: step,
        secondCtrlCDuringCleanup: true,
      });
      const code = await runPhoneCallTest(h.options, h.deps);
      assert.notEqual(code, 0);
      const stops = h.events.filter((e) => e.includes(":stop") || e.includes(":remove"));
      assert.equal(stops.length, new Set(stops).size, `duplicate stop: ${stops.join(", ")}`);
    });
  }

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

  it("CleanupStack runs backwards, each entry once, even if one fails", async () => {
    const stack = new CleanupStack();
    const order: string[] = [];
    stack.push("first", async () => { order.push("first"); }, "cmd1");
    stack.push("second", async () => { order.push("second"); throw new Error("boom"); }, "cmd2");
    stack.push("third", async () => { order.push("third"); }, "cmd3");
    const [leftovers] = await Promise.all([stack.runAll(), stack.runAll()]);
    assert.deepEqual(order, ["third", "second", "first"]);
    assert.equal(leftovers.length, 1);
    assert.equal(leftovers[0]?.label, "second");
  });

  it("--stop handles no note, crash recovery, reused PID, and invalid database name", async () => {
    const missing = createHarness("stop-none");
    const codeNone = await stopFromNote(missing.deps);
    assert.equal(codeNone, 0);
    assert.deepEqual(missing.events, []);

    const crashed = createHarness("stop-crash", {
      noteContent: {
        version: 1,
        startedAt: "2026-12-23T00:00:00.000Z",
        livekitStarted: true,
        database: GOOD_DB,
        backend: { pid: 4001, startTime: "100", port: 43210 },
        metro: { pid: 4002, startTime: "200", port: 8081 },
      },
      procStartTimes: { 4001: "999", 4002: "200" }, // 4001 reused, 4002 matches
    });
    const codeCrash = await stopFromNote(crashed.deps);
    assert.equal(codeCrash, 0);
    assert.ok(crashed.events.includes("kill:4002"));
    assert.ok(!crashed.events.includes("kill:4001"), "must not kill reused PID");
    assert.ok(crashed.events.includes(`dropdb:${GOOD_DB}`));
    assert.ok(crashed.events.includes("livekit:stop"));
    const saved = readRunNote(crashed.notePath);
    assert.equal(saved?.stopped, true);

    const badDb = createHarness("stop-baddb", {
      noteContent: {
        version: 1,
        startedAt: "2026-12-23T00:00:00.000Z",
        database: "yaarian_prod",
        backend: { pid: 4001, startTime: "100", port: 43210 },
      },
      procStartTimes: { 4001: null },
    });
    const codeBad = await stopFromNote(badDb.deps);
    assert.notEqual(codeBad, 0);
    assert.ok(!badDb.events.some((e) => e.startsWith("dropdb:")));
  });

  it("resolveAdb checks PATH, ANDROID_HOME, then ~/Android/Sdk/platform-tools/adb", () => {
    assert.equal(resolveAdb({}, () => false, () => "/usr/bin/adb"), "/usr/bin/adb");
    assert.equal(
      resolveAdb({ ANDROID_HOME: "/opt/sdk" }, (p) => p === "/opt/sdk/platform-tools/adb", () => null),
      "/opt/sdk/platform-tools/adb",
    );
    assert.equal(
      resolveAdb({ HOME: "/home/u" }, (p) => p === "/home/u/Android/Sdk/platform-tools/adb", () => null),
      "/home/u/Android/Sdk/platform-tools/adb",
    );
    assert.equal(resolveAdb({ HOME: "/home/u" }, () => false, () => null), null);
  });

  it("withBackend preserves exact default environment values and supports injected spawner/client", async () => {
    const capturedEnv: Record<string, string | undefined>[] = [];
    const queries: string[] = [];
    const fakeSpawn = ((_cmd: string, _args: string[], opts: { env: Record<string, string | undefined> }) => {
      capturedEnv.push({ ...opts.env });
      return makeFakeChild(5123);
    }) as unknown as typeof import("node:child_process").spawn;
    const fakeAdmin = () => ({
      connect: async () => {},
      query: async (sql: string) => { queries.push(sql); },
      end: async () => {},
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;
    try {
      await withBackend(async () => {}, { spawnImpl: fakeSpawn, createAdminClient: fakeAdmin });
    } finally {
      globalThis.fetch = origFetch;
    }

    assert.equal(capturedEnv.length, 1);
    const env = capturedEnv[0]!;
    assert.equal(env.NODE_ENV, "test");
    assert.equal(env.DEPLOY_ENV, "test");
    assert.equal(env.LIVEKIT_URL, "ws://localhost:7880");
    assert.equal(env.WARMUP_MIN_MESSAGES_EACH, "2");
    assert.equal(env.WARMUP_MIN_AGE_HOURS, "24");
    assert.equal(env.CALL_RING_TIMEOUT_SECONDS, "2");
    assert.equal("LIVEKIT_TOKEN_TTL_SECONDS" in env, false);
    assert.equal(queries.length, 2);
    assert.match(queries[0]!, /^CREATE DATABASE "yaarian_e2e_[0-9a-f]{24}"$/);
    assert.match(queries[1]!, /^DROP DATABASE "yaarian_e2e_[0-9a-f]{24}"$/);
  });
});
