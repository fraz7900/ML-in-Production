import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { likeAdb } from "./phone-adb-double.js";
import { runPhoneCallTest, type PhoneCallTestDeps } from "./phone-call-test.js";
import { defaultExecAdb } from "./phone-call-test-deps.js";
import { readRunNote, writeRunNote } from "./phone-test-cleanup.js";
import { phoneFingerprint } from "./phone-test-phones.js";
import { execLiveKitScript, startMetroProcess } from "./phone-test-servers.js";
import { stopFromNote } from "./phone-test-stop.js";

const OWNER = "a".repeat(32);
const ID = "b".repeat(64);
const SERIAL = "SERIALONE99887766";
const savedEnv = { ...process.env };
let dir: string;
let script: string;
let notePath: string;

// Stand-in docker: the container runs while the file `up` exists.
const DOCKER = `#!/usr/bin/env bash
echo "$1" >> "$FAKE_DIR/trace"
if [[ "$1" == ps && -f "$FAKE_DIR/up" ]]; then echo ${ID}; fi
case "$1 $3" in inspect*project*) echo '"yaarian-phone-test"' ;; inspect*service*) echo '"livekit"' ;; inspect*) echo '"2026-01-01T00:00:00Z"' ;; esac
if [[ "$1" == stop ]]; then sleep 1; rm "$FAKE_DIR/up"; fi
`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "phone-more-"));
  mkdirSync(join(dir, "scripts"));
  script = join(dir, "scripts", "phone-test-livekit.sh");
  notePath = join(dir, "phone-call-test.json");
  copyFileSync(fileURLToPath(new URL("./phone-test-livekit.sh", import.meta.url)), script);
  writeFileSync(join(dir, "docker"), DOCKER, { mode: 0o755 });
  writeFileSync(join(dir, "trace"), "");
  Object.assign(process.env, { PATH: `${dir}:${process.env.PATH}`, FAKE_DIR: dir, PHONE_TEST_LOCK_FILE: join(dir, "lock") });
});

afterEach(() => {
  process.env = { ...savedEnv };
  rmSync(dir, { recursive: true, force: true });
});

const result = (ok: boolean, stdout = "", stderr = "") => ({ ok, stdout, stderr, code: ok ? 0 : 1 });
const trace = () => readFileSync(join(dir, "trace"), "utf8").split("\n");
const running = (owner: string) => {
  writeFileSync(join(dir, "up"), "");
  writeFileSync(join(dir, "lock.owner"), `${owner} ${ID}\n`);
};
const stopScript = (signal?: AbortSignal) => execLiveKitScript("stop", signal, script, undefined, OWNER);
const note = () => {
  const read = readRunNote(notePath);
  assert.equal(read.status, "ok");
  return read.status === "ok" ? read.note : assert.fail();
};

/** A whole run with one phone against doubles. `adb` may answer one call itself; `seen` is every adb call. */
async function run(change: Partial<PhoneCallTestDeps> = {}, adb: (joined: string) => ReturnType<typeof result> | void = () => {}) {
  const output: string[] = [];
  const seen: string[] = [];
  const deps: PhoneCallTestDeps = {
    env: {}, nowMs: () => 1_000_000, notePath, expectedApkSha256: "x",
    print: (line) => output.push(line),
    resolveAdb: () => "adb",
    execAdb: likeAdb(async (_adb, args) => {
      const joined = args.join(" ");
      seen.push(joined);
      const own = adb(joined);
      if (own) return own;
      if (joined === "devices") return result(true, `${SERIAL}\tdevice\n`);
      if (joined.includes("date")) return result(true, "1000\n");
      return result(true, joined.includes("/health") ? "{\"ok\":true}" : joined.includes("pm list") ? "package:com.anonymous.yaarian" : "");
    }),
    execLiveKit: async () => result(true),
    checkPort: async (port) => port !== 8081,
    runWithBackend: async (body) => body(new URL("http://127.0.0.1:4000")),
    startMetro: async () => ({ pid: 1, port: 8081, stop: async () => {} }),
    readFileSha256: async () => "x",
    fileExists: () => true,
    readProcessStartTime: () => "1",
    processExists: () => false,
    killProcess: () => true,
    dropDatabase: async () => {},
    onSigint: () => () => {},
    measureStep: async () => "pass",
    ...change,
  };
  const code = await runPhoneCallTest({ mode: "run", proof: "a", apkPath: "x" }, deps);
  return { code, deps, seen, text: output.join("\n"), output };
}

/** --stop over a note with one phone that has a port and the open app, and a LiveKit of ours. */
async function stopOver(change: Partial<PhoneCallTestDeps>) {
  const salt = "0".repeat(32);
  const phones = [{ fingerprint: phoneFingerprint(salt, SERIAL), reversePorts: [{ phonePort: 3000, hostPort: 3000, state: "made" as const }], appOpened: true, appState: "made" as const }];
  const { deps, output } = await run();
  output.length = 0;
  writeRunNote(notePath, { version: 1, startedAt: "s", phoneSalt: salt, phones, livekitStarted: true, livekitOwner: OWNER });
  const code = await stopFromNote({ ...deps, ...change });
  return { code, text: output.join("\n") };
}

const phoneAdb = (fails: string): PhoneCallTestDeps["execAdb"] => async (_adb, args) => {
  const joined = args.join(" ");
  if (joined.includes(fails)) return result(false);
  return result(true, joined === "devices" ? `${SERIAL}\tdevice\n` : joined.includes("--list") ? "UsbFfs tcp:3000 tcp:3000\n" : "");
};

describe("nothing foreign is touched (F-T-039-1006, 894)", () => {
  it("leaves the container of another run, which has the same id", async () => {
    running("c".repeat(32));
    assert.match((await stopScript()).stdout, /^Nothing of this run/);
    assert.ok(!trace().includes("stop"));
  });

  it("a refused start keeps the note, so the run that began it can still stop it", async () => {
    running(OWNER);
    assert.equal((await execLiveKitScript("start", undefined, script, undefined, "f".repeat(32))).code, 3);
    await stopScript();
    assert.ok(!existsSync(join(dir, "up")));
  });

  it("does not remove a mapping that appeared after its own add was refused", async () => {
    let refused = false;
    const { seen } = await run({}, (joined) => {
      if (joined.includes("--no-rebind")) { refused = true; return result(false); }
      if (joined.includes("--list") && refused) return result(true, "UsbFfs tcp:3000 tcp:9999\n");
    });
    assert.ok(refused);
    assert.deepEqual(seen.filter((call) => call.includes("--remove")), []);
  });
});

describe("nothing is left behind silently (F-T-039-927, 1006)", () => {
  it("a failed LiveKit stop fails the run and keeps the note open", async () => {
    const { code } = await run({ execLiveKit: async (cmd) => result(cmd === "start") });
    assert.equal(code, 1);
    assert.notEqual(note().stopped, true);
  });

  it("--stop keeps the note open after a failed force-stop, list or removal", async () => {
    for (const fails of ["force-stop", "--list", "--remove"]) {
      assert.equal((await stopOver({ execAdb: phoneAdb(fails) })).code, 1, fails);
      assert.notEqual(note().stopped, true, fails);
      rmSync(notePath);
    }
  });

  it("notes each port and the app before it touches the phone", async () => {
    const early: string[] = [];
    await run({}, (joined) => {
      const phone = joined.includes("--no-rebind") || joined.includes("am start") ? note().phones?.[0] : undefined;
      if (joined.includes("--no-rebind") && !phone?.reversePorts.some((p) => joined.includes(`tcp:${p.phonePort}`))) early.push(joined);
      if (joined.includes("am start") && !phone?.appOpened) early.push(joined);
    });
    assert.deepEqual(early, []);
  });

  it("reports Metro's number before it is ready, and writes its log when it dies", async () => {
    const metro = join(dir, "metro");
    writeFileSync(metro, "#!/bin/sh\necho metro-said-this\n", { mode: 0o755 });
    const pids: number[] = [];
    const logPath = join(dir, "metro.log");
    await assert.rejects(startMetroProcess(1, { metroBin: metro, logPath, onProcessStarted: (pid) => pids.push(pid), readyTimeoutMs: 2_000 }));
    assert.equal(pids.length, 1);
    assert.match(readFileSync(logPath, "utf8"), /metro-said-this/);
  });

  it("Metro is told to serve the harness, in the development environment", async () => {
    const metro = join(dir, "metro");
    writeFileSync(metro, '#!/bin/sh\necho "harness=$EXPO_PUBLIC_CALL_HARNESS env=$EXPO_PUBLIC_APP_ENV api=$EXPO_PUBLIC_API_URL"\n', { mode: 0o755 });
    process.env.EXPO_PUBLIC_APP_ENV = "production"; // whatever the shell of the person says
    process.env.EXPO_PUBLIC_API_URL = "https://staging.example.org";
    const logPath = join(dir, "metro.log");
    await assert.rejects(startMetroProcess(1, { metroBin: metro, logPath, readyTimeoutMs: 2_000 }));
    assert.match(readFileSync(logPath, "utf8"), /harness=1 env=development api=http:\/\/127\.0\.0\.1:3000\n/);
  });

  it("the time limit of adb ends it and its children at once", async () => {
    const adb = join(dir, "adb");
    writeFileSync(adb, "#!/bin/sh\nsleep 4 &\nwait\n", { mode: 0o755 });
    const began = performance.now();
    assert.equal((await defaultExecAdb(adb, [], 200)).ok, false);
    assert.ok(performance.now() - began < 1_500);
  });

  it("Ctrl-C after the wait for a start does not break off the stop", async () => {
    running(OWNER);
    const holder = spawn("/bin/bash", ["-c", `exec 9>>"${dir}/lock"; flock 9; echo locked; sleep 1`], { stdio: ["ignore", "pipe", "ignore"] });
    await once(holder.stdout!, "data");
    const abort = new AbortController();
    const stopping = stopScript(abort.signal);
    while (!trace().includes("stop")) await delay(20);
    abort.abort();
    assert.ok((await stopping).ok);
  });
});

describe("nothing private is kept or shown (F-T-039-927, 1006)", () => {
  it("the note's mark of a phone differs from run to run and holds no serial", async () => {
    const marks: string[] = [];
    for (let i = 0; i < 2; i++) {
      let mark = "";
      await run({}, (joined) => { if (joined.includes("--no-rebind")) mark = note().phones![0]!.fingerprint; });
      marks.push(mark);
    }
    assert.notEqual(marks[0], marks[1]);
  });

  it("a serial is taken out of any line, also out of a path", async () => {
    const { text } = await run({
      metroLogPath: join(dir, SERIAL, "metro.log"),
      startMetro: async () => { throw new Error("Metro exited before listening"); },
    });
    assert.match(text, /exited before listening/);
    assert.ok(!text.includes(SERIAL));
  });

  it("the token warning of the script comes without its path", async () => {
    const warning = "WARNING: saved log contains 2 line(s) matching a token — do not share this file: /home/someone/x.log";
    const execLiveKit = async () => result(true, "", warning);
    for (const text of [(await run({ execLiveKit })).text, (await stopOver({ execLiveKit })).text]) {
      assert.match(text, /WARNING.*token/);
      assert.ok(!text.includes("someone"));
    }
  });
});

describe("the screen names the cause of a refused stop (F-T-039-1006)", () => {
  it("in the clean-up of a run and in --stop", async () => {
    const refusal = "ERROR: Could not save logs for container 0123456789ab before stopping; x";
    const execLiveKit = async (cmd: string) => result(cmd === "start", "", cmd === "stop" ? refusal : "");
    assert.match((await run({ execLiveKit })).text, /container 0123456789ab/);
    rmSync(notePath);
    assert.match((await stopOver({ execLiveKit })).text, /container 0123456789ab/);
  });
});
