import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { runPhoneCallTest, type PhoneCallTestDeps } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/scripts/phone-call-test.js";
import { readRunNote, writeRunNote, writeStoppedNote } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/scripts/phone-test-cleanup.js";
import { phoneFingerprint } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/scripts/phone-test-phones.js";
import { UNREADABLE_NOTE_HINT, stopFromNote } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/scripts/phone-test-stop.js";
import { acquireRunGuard, stopOwnLiveKit } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/scripts/phone-test-guard.js";
import { execLiveKitScript } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/scripts/phone-test-servers.js";

const OWNER = "a".repeat(32);
let dir: string;
let script: string;
const savedEnv = { ...process.env };

// Stand-in docker: records each call; `ps` shows a container while the file `up` exists.
const DOCKER = `#!/usr/bin/env bash
echo "$1" >> "$FAKE_DIR/trace"
if [[ "$1" == ps && -f "$FAKE_DIR/up" ]]; then printf 'b%.0s' {1..64}; echo; fi
[[ "$1" != compose ]]
`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "phone-gaps-"));
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "data"));
  script = join(dir, "scripts", "phone-test-livekit.sh");
  copyFileSync(fileURLToPath(new URL("file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/scripts/phone-test-livekit.sh", import.meta.url)), script);
  writeFileSync(join(dir, "docker"), DOCKER, { mode: 0o755 });
  writeFileSync(join(dir, "trace"), "");
  Object.assign(process.env, { PATH: `${dir}:${process.env.PATH}`, FAKE_DIR: dir, PHONE_TEST_LOCK_FILE: join(dir, "lock") });
});

afterEach(() => {
  // In place: a child without `env` may get the real environment, which assigning `process.env` leaves behind.
  for (const key of Object.keys(process.env)) if (!Object.hasOwn(savedEnv, key)) delete process.env[key];
  Object.assign(process.env, savedEnv);
  rmSync(dir, { recursive: true, force: true });
});

const ownerFile = () => join(dir, "data", "phone-test-livekit.owner");
const trace = () => readFileSync(join(dir, "trace"), "utf8").split("\n").filter(Boolean);

/** A start whose parent was killed while its child still holds the lock. */
async function orphanedStart(seconds: number): Promise<void> {
  const parent = spawn("/bin/bash", ["-c", `exec 9>>"${dir}/lock"; flock 9; sleep ${seconds} & echo locked; wait`], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  await once(parent.stdout!, "data");
  parent.kill("SIGKILL");
  await once(parent, "exit");
}

const stop = (owner?: string, signal?: AbortSignal, notices: string[] = []) =>
  execLiveKitScript("stop", signal, script, undefined, owner, (line) => notices.push(line));

describe("LiveKit start and stop (F-T-039-921, 922)", () => {
  it("waits for a start whose parent was killed, says so, and only then looks", async () => {
    for (const n of [...Object.getOwnPropertyNames(Object.prototype), "SRV4C_PLAIN"]) Object.defineProperty(process.env, n, { value: "planted", writable: true, enumerable: true, configurable: true });
    process.stdout.write(`PLANTED ${Object.keys(process.env).filter((k) => process.env[k] === "planted").length}\n`);
    writeFileSync(ownerFile(), OWNER);
    await orphanedStart(1);
    const notices: string[] = [];
    const began = performance.now();
    const res = await stop(OWNER, undefined, notices);
    assert.ok(res.ok && performance.now() - began > 500, res.stderr);
    assert.deepEqual(notices, ["LiveKit is still starting; waiting for it to finish ..."]);
    assert.match(res.stdout, /^Nothing runs\./m);
  });

  it("is never done while the start outlasts the wait, and Ctrl-C ends the wait", async () => {
    process.stdout.write(`LEFT ${JSON.stringify(Object.keys(process.env).filter((k) => process.env[k] === "planted"))}\n`);
    await orphanedStart(3);
    process.env.PHONE_TEST_LOCK_WAIT_SECONDS = "1";
    const began = performance.now();
    assert.equal((await stop(OWNER)).ok, false);
    assert.ok(performance.now() - began > 900, "the first stop ended before the lock wait");
    delete process.env.PHONE_TEST_LOCK_WAIT_SECONDS;
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 200);
    assert.equal((await stop(OWNER, abort.signal)).ok, false);
    assert.deepEqual(trace(), []);
    // By hand nothing changed: no wait.
    assert.match((await stop()).stdout, /^Nothing runs\./m);
    await delay(2_000);
  });

  it("never stops a LiveKit that this run did not begin", async () => {
    writeFileSync(join(dir, "up"), "");
    const res = await stop(OWNER);
    assert.ok(res.ok);
    assert.match(res.stdout, /^Nothing of this run/m);
    assert.deepEqual(trace(), []);
  });

  it("notes the owner just before compose, and a start by hand clears it", async () => {
    await execLiveKitScript("start", undefined, script, undefined, OWNER);
    assert.equal(readFileSync(ownerFile(), "utf8"), OWNER);
    assert.equal(statSync(ownerFile()).mode & 0o777, 0o600);
    await execLiveKitScript("start", undefined, script);
    assert.throws(() => statSync(ownerFile()), /ENOENT/);
    assert.equal(trace().filter((verb) => verb === "compose").length, 2);
  });
});

describe("two runs at once (F-T-039-923)", () => {
  it("the refused run changes nothing", async () => {
    const notePath = join(dir, "phone-call-test.json");
    writeRunNote(notePath, { version: 1, startedAt: "2026-01-01T00:00:00Z", stopped: true });
    const before = statSync(notePath).mtimeMs;
    const release = await acquireRunGuard(notePath);
    assert.ok(release);
    const output: string[] = [];
    const deps = { env: {}, notePath, print: (line: string) => output.push(line), readProcessStartTime: () => null };
    const code = await runPhoneCallTest({ mode: "run", proof: "a", apkPath: "x" }, deps as unknown as PhoneCallTestDeps);
    await release();
    assert.equal(code, 1);
    assert.match(output.join("\n"), /another phone-test run/);
    assert.equal(statSync(notePath).mtimeMs, before);
    const again = await acquireRunGuard(notePath);
    assert.ok(again, "released guard can be taken again");
    await again();
  });
});

/** A whole run against doubles with one phone; `change` replaces single doubles. */
async function run(change: Partial<PhoneCallTestDeps> = {}, adbFails = "none") {
  const notePath = join(dir, "data", "phone-call-test.json");
  const output: string[] = [];
  const calls: string[] = [];
  const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
  const deps: PhoneCallTestDeps = {
    env: {}, nowMs: () => 1_000_000, notePath, expectedApkSha256: "x",
    print: (line) => output.push(line),
    resolveAdb: () => "adb",
    execAdb: async (_adb, args) => {
      const joined = args.join(" ");
      if (joined.includes(adbFails)) return { ...ok(), ok: false, code: 1 };
      if (joined === "devices") return ok("S1\tdevice\n");
      if (joined.includes("date")) return ok("1000\n");
      return ok(joined.includes("/health") ? "{\"ok\":true}" : joined.includes("pm path") ? "package:x" : "");
    },
    execLiveKit: async (cmd) => { calls.push(cmd); return ok(); },
    checkPort: async () => false,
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
  deps.checkPort = change.checkPort ?? (async (port) => port !== 8081);
  const code = await runPhoneCallTest({ mode: "run", proof: "a", apkPath: "x" }, deps);
  return { code, text: output.join("\n"), calls, deps, notePath };
}

describe("each failure names its step and the way out (F-T-039-924, 925)", () => {
  it("port 8081, Postgres and Redis each say what to do", async () => {
    assert.match((await run({ checkPort: async () => true })).text, /port 8081 is already in use.*ss -ltnp/);
    assert.match((await run({ checkPort: async (port) => port !== 5432 })).text, /Postgres.*up -d postgres/);
    assert.match((await run({ checkPort: async (port) => port !== 6379 })).text, /Redis.*up -d redis/);
  });

  it("blames step 3, the APK, or an unknown cause, never Metro", async () => {
    const dropFailed = await run({
      runWithBackend: async (_body, opts) => {
        const database = `yaarian_e2e_${"0".repeat(24)}`;
        await opts?.onDatabasePlanned?.(database);
        throw new Error(`could not drop run-owned test database ${database}`);
      },
    });
    assert.match(dropFailed.text, /Step 3: start backend \.\.\. failed[\s\S]*Leftover: Database/);
    rmSync(dropFailed.notePath);
    const folder = async (): Promise<string> => { throw Object.assign(new Error("read"), { code: "EISDIR" }); };
    assert.match((await run({ readFileSha256: folder })).text, /prepare app \.\.\. failed: could not read the APK file/);
    const unknown = (await run({ readFileSha256: async () => { throw new Error("?"); } })).text;
    assert.match(unknown, /prepare app \.\.\. failed: the cause was not recognised/);
    assert.doesNotMatch(unknown, /Metro failed/);
  });

  it("names unplugging, the kill for a lost window, and all places to check", async () => {
    assert.match((await run({}, "--remove")).text, /Leftover: Remove port 3000[^\n]*unplug/);
    rmSync(join(dir, "data", "phone-call-test.json"));
    writeRunNote(join(dir, "data", "phone-call-test.json"), { version: 1, startedAt: "s", runner: { pid: 77, startTime: "1", port: 0 } });
    assert.match((await run()).text, /kill -INT 77; kill -CONT 77/);
    assert.match(UNREADABLE_NOTE_HINT, /port 8081[\s\S]*yaarian_e2e_/);
  });

  it("--stop keeps a phone that is not ready open, and reports a cleaned one and an idle LiveKit", async () => {
    const notePath = join(dir, "data", "phone-call-test.json");
    const salt = "0".repeat(32);
    const phones = [{ fingerprint: phoneFingerprint(salt, "S1"), reversePorts: [], appOpened: true }];
    writeRunNote(notePath, { version: 1, startedAt: "s", phoneSalt: salt, phones, livekitStarted: true, livekitOwner: OWNER });
    const output: string[] = [];
    let state = "unauthorized";
    const { deps } = await run({ notePath: join(dir, "data", "other.json") });
    const stopDeps = {
      ...deps, notePath, print: (line: string) => output.push(line),
      execAdb: async () => ({ ok: true, stdout: `S1\t${state}\n`, stderr: "", code: 0 }),
      execLiveKit: async (_cmd: string, _signal?: AbortSignal, owner?: string) =>
        ({ ok: owner === OWNER, stdout: "Nothing runs.\n", stderr: "", code: 0 }),
    };
    assert.equal(await stopFromNote(stopDeps), 1);
    assert.match(output.join("\n"), /nothing of this run was running[\s\S]*Allow USB debugging/);
    state = "device";
    assert.equal(await stopFromNote(stopDeps), 0);
    assert.ok(output.includes("Clean up a phone ... done"));
  });
});

describe("the owner of this run reaches LiveKit (F-T-039-921, 922)", () => {
  it("is in the note before start, and the run stops with it", async () => {
    const seen: string[] = [];
    await run({
      execLiveKit: async (cmd, _signal, owner) => {
        const read = readRunNote(join(dir, "data", "phone-call-test.json"));
        seen.push(owner && read.status === "ok" && read.note.livekitOwner === owner ? cmd : "wrong");
        return { ok: true, stdout: "", stderr: "", code: 0 };
      },
    });
    assert.deepEqual(seen, ["start", "stop"]);
  });

  it("lets Ctrl-C end the stop", async () => {
    let press = () => {};
    const res = await stopOwnLiveKit({
      print: () => {},
      onSigint: (handler) => { press = handler; return () => {}; },
      execLiveKit: async (_cmd, signal) => { press(); return { ok: !signal?.aborted, stdout: "", stderr: "", code: 0 }; },
    });
    assert.equal(res.ok, false);
  });
});

describe("a failed write of the note (F-T-039-922, 926)", () => {
  it("neither starts nor stops LiveKit if the note cannot be written", async () => {
    chmodSync(join(dir, "data"), 0o500);
    const result = await run();
    chmodSync(join(dir, "data"), 0o700);
    assert.deepEqual(result.calls, []);
  });

  it("still closes the note after a clean end, and tries the last write twice", async () => {
    const result = await run({
      startMetro: async () => { chmodSync(join(dir, "data"), 0o500); return { pid: 1, port: 8081, stop: async () => {} }; },
      measureStep: async () => { chmodSync(join(dir, "data"), 0o700); return "pass"; },
    });
    const note = readRunNote(result.notePath);
    assert.equal(note.status === "ok" && note.note.stopped, true, result.text);
    let writes = 0;
    assert.equal(writeStoppedNote(result.notePath, "s", () => { if (++writes === 1) throw new Error("once"); }), true);
  });
});
