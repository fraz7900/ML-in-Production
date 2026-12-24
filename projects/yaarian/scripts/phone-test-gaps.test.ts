import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { likeAdb } from "./phone-adb-double.js";
import { runPhoneCallTest, type PhoneCallTestDeps } from "./phone-call-test.js";
import { readRunNote, writeRunNote, writeStoppedNote } from "./phone-test-cleanup.js";
import { liveKitProblem } from "./phone-test-filter.js";
import { phoneFingerprint } from "./phone-test-phones.js";
import { UNREADABLE_NOTE_HINT, stopFromNote } from "./phone-test-stop.js";
import { acquireRunGuard, stopOwnLiveKit } from "./phone-test-guard.js";
import { execLiveKitScript, writeFilteredMetroLog } from "./phone-test-servers.js";

const OWNER = "a".repeat(32);
let dir: string;
let script: string;
const savedEnv = { ...process.env };

// Stand-in docker: records each call; `ps` shows a container while the file `up` exists.
const DOCKER = `#!/usr/bin/env bash
echo "$1" >> "$FAKE_DIR/trace"
if [[ "$1" == ps && ( -f "$FAKE_DIR/up" || "$*" == "ps -a"* ) ]]; then printf 'b%.0s' {1..64}; echo; fi
if [[ "$1" == compose && "$*" == *" up "* ]]; then sleep "\${UP_SECONDS:-0}"; exit 1; fi
if [[ "$1" == inspect ]]; then
  case "$3" in *project*) echo '"yaarian-phone-test"' ;; *service*) echo '"livekit"' ;; *) echo '"2026-01-01T00:00:00Z"' ;; esac
fi
if [[ "$1" == stop ]]; then echo began > "$FAKE_DIR/stopping"; sleep "\${STOP_SECONDS:-0}"; rm "$FAKE_DIR/up"; fi
`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "phone-gaps-"));
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "data"));
  script = join(dir, "scripts", "phone-test-livekit.sh");
  copyFileSync(fileURLToPath(new URL("./phone-test-livekit.sh", import.meta.url)), script);
  writeFileSync(join(dir, "docker"), DOCKER, { mode: 0o755 });
  const probe = `[[ "$1" == -e && "$2" == *createServer* ]] && exit 10\nexec "${process.execPath}" "$@"`;
  writeFileSync(join(dir, "node"), `#!/usr/bin/env bash\n${probe}\n`, { mode: 0o755 });
  writeFileSync(join(dir, "trace"), "");
  Object.assign(process.env, { PATH: `${dir}:${process.env.PATH}`, FAKE_DIR: dir, PHONE_TEST_LOCK_FILE: join(dir, "lock") });
});

afterEach(() => {
  process.env = { ...savedEnv };
  rmSync(dir, { recursive: true, force: true });
});

const ownerFile = () => join(dir, "lock.owner");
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
    writeFileSync(ownerFile(), `${OWNER} ${"b".repeat(64)}`);
    await orphanedStart(1);
    const notices: string[] = [];
    const began = performance.now();
    const res = await stop(OWNER, undefined, notices);
    assert.ok(res.ok && performance.now() - began > 500, res.stderr);
    assert.deepEqual(notices, ["LiveKit is still starting; waiting for it to finish ..."]);
    assert.match(res.stdout, /^Nothing runs\./m);
  });

  it("is never done while the start outlasts the wait, and Ctrl-C ends the wait", async () => {
    await orphanedStart(3);
    process.env.PHONE_TEST_LOCK_WAIT_SECONDS = "1";
    assert.equal((await stop(OWNER)).ok, false);
    delete process.env.PHONE_TEST_LOCK_WAIT_SECONDS;
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 200);
    assert.equal((await stop(OWNER, abort.signal)).interrupted, true);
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
    assert.deepEqual(trace(), ["ps"]);
  });

  it("notes the owner just before compose, and a start by hand clears it", async () => {
    await execLiveKitScript("start", undefined, script, undefined, OWNER);
    assert.equal(readFileSync(ownerFile(), "utf8"), `${OWNER} ${"b".repeat(64)}\n`);
    assert.equal(statSync(ownerFile()).mode & 0o777, 0o600);
    await execLiveKitScript("start", undefined, script);
    assert.throws(() => statSync(ownerFile()), /ENOENT/);
    // With an owner: create, then up. By hand: up alone, as before.
    assert.equal(trace().filter((verb) => verb === "compose").length, 3);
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
    assert.match(output.join("\n"), /another phone-test run.*pgrep -af 'require\.\*phone-call-test'/);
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
  const mapped = new Map<string, string>();
  const deps: PhoneCallTestDeps = {
    env: {}, nowMs: () => 1_000_000, notePath, expectedApkSha256: "x",
    print: (line) => output.push(line),
    resolveAdb: () => "adb",
    execAdb: likeAdb(async (_adb, args) => {
      const joined = args.join(" ");
      if (joined.includes(adbFails)) return { ...ok(), ok: false, code: 1 };
      if (joined === "devices") return ok("S1\tdevice\n");
      if (joined.includes("--no-rebind")) mapped.set(args.at(-2)!, args.at(-1)!);
      if (joined.includes("--list")) return ok([...mapped].map(([phone, host]) => `UsbFfs ${phone} ${host}`).join("\n"));
      if (joined.includes("date")) return ok("1000\n");
      return ok(joined.includes("/health") ? "{\"ok\":true}" : joined.includes("pm list") ? "package:com.anonymous.yaarian" : "");
    }),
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
    const phones = [{ fingerprint: phoneFingerprint(salt, "S1"), reversePorts: [], appOpened: true, appState: "made" as const }];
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
    const silent = { ...stopDeps, execAdb: async () => ({ ok: false, stdout: "", stderr: "", code: 1 }) };
    assert.equal(await stopFromNote(silent), 1);
    assert.match(output.join("\n"), /First make 'adb devices' answer/);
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
      startMetro: async () => ({ pid: 1, port: 8081, stop: async () => chmodSync(join(dir, "data"), 0o700) }),
      measureStep: async () => { chmodSync(join(dir, "data"), 0o500); return "pass"; },
    });
    const note = readRunNote(result.notePath);
    assert.equal(note.status === "ok" && note.note.stopped, true, result.text);
    let writes = 0;
    assert.equal(writeStoppedNote(result.notePath, "s", () => { if (++writes === 1) throw new Error("once"); }), true);
  });
});

const record = (id: string) => writeFileSync(ownerFile(), `${OWNER} ${id.repeat(64)}\n`);
const appears = async (check: () => boolean) => { while (!check()) await delay(20); };

describe("only this run's container is stopped, and a stop that began ends (F-T-039-961, 962)", () => {
  it("leaves another container alone and stops its own despite Ctrl-C", async () => {
    writeFileSync(join(dir, "up"), "");
    record("c");
    assert.match((await stop(OWNER)).stdout, /not recognised as its own/);
    assert.deepEqual(trace(), ["ps"]);
    record("b");
    process.env.STOP_SECONDS = "1";
    const abort = new AbortController();
    const stopping = stop(OWNER, abort.signal);
    await appears(() => trace().includes("stop"));
    abort.abort();
    assert.ok((await stopping).ok);
    assert.throws(() => statSync(join(dir, "up")), /ENOENT/);
  });
});

describe("the script itself keeps the guarantees (F-T-039-965)", () => {
  it("compose inherits the lock of a start that was killed", async () => {
    const start = spawn("/bin/bash", [script, "start", OWNER], { stdio: "ignore", env: { ...process.env, UP_SECONDS: "1" } });
    await appears(() => trace().filter((verb) => verb === "compose").length === 2);
    start.kill("SIGKILL");
    const notices: string[] = [];
    await stop(OWNER, undefined, notices);
    assert.equal(notices.length, 1);
  });

  it("a refused start claims nothing", async () => {
    writeFileSync(join(dir, "up"), "");
    assert.equal((await execLiveKitScript("start", undefined, script, undefined, OWNER)).code, 3);
    assert.throws(() => statSync(ownerFile()), /ENOENT/);
  });

  it("the guard holds against another process", async () => {
    const source = `import { acquireRunGuard } from ${JSON.stringify(new URL("./phone-test-guard.ts", import.meta.url).href)};
      void acquireRunGuard(${JSON.stringify(join(dir, "note"))}).then(() => { console.log("held"); setInterval(() => {}, 1000); });`;
    writeFileSync(join(dir, "hold.mts"), source);
    const tsx = fileURLToPath(new URL("../node_modules/.bin/tsx", import.meta.url));
    const other = spawn(tsx, [join(dir, "hold.mts")], { stdio: ["ignore", "pipe", "inherit"], detached: true });
    await once(other.stdout!, "data");
    const second = await acquireRunGuard(join(dir, "note"));
    process.kill(-other.pid!, "SIGKILL");
    assert.equal(second, null);
  });
});

describe("only known text reaches the screen or the file (F-T-039-726, 746, 963)", () => {
  const failed = (stderr: string) => ({ ok: false, stdout: "", stderr, code: 1 });

  it("shows the script's known refusals with their own way out", async () => {
    const cases: Array<[string, RegExp]> = [
      ["ERROR: Could not save logs for container 0123456789ab before stopping; x", /container 0123456789ab.*disk space/],
      ["ERROR: LiveKit was still starting after 100 s; nothing was changed.", /still starting.*in a minute/],
      ["ERROR: Could not list running containers for x; nothing was changed.", /Docker/],
    ];
    for (const [stderr, shown] of cases) assert.match(Object.values(liveKitProblem(failed(stderr))!).join(" "), shown);
    assert.equal(liveKitProblem(failed("ERROR: secret 10.0.0.1")), null);
    const step = await run({ execLiveKit: async () => failed("ERROR: Host port 127.0.0.1:17880 is already taken; /home/x") });
    assert.match(step.text, /start LiveKit \.\.\. failed: port 17880 is already taken/);
    assert.doesNotMatch(step.text, /\/home\/x/);
  });

  it("filters the Metro file and counts what it leaves out", () => {
    const hidden = [
      "fe80::1c2d:3eff:fe4a:5b6c", "2001:db8::42", "aa:bb:cc:dd:ee:ff", "10.1.2.3", "opaque-value", "tok-in-json",
      "enc-token", "s3cr3tvalue", "alice_user", "bob@example.com", "/home/someone", "serialAbc", "Pixel 7", "Sam's iPhone", "basicValue",
    ];
    const lines = [
      "at fe80::1c2d:3eff:fe4a:5b6c [2001:db8::42]:17881 aa:bb:cc:dd:ee:ff 10.1.2.3",
      'Authorization: Bearer opaque-value {"access_token":"tok-in-json"} access_token%3Denc-token authorization=Basic basicValue',
      "secret=s3cr3tvalue handle=alice_user bob@example.com /home/someone/x.js serialAbc",
      "on Pixel 7 and Sam's iPhone",
      "key Zq8fLm2Xv9Rt4Kp7Wd3N",
      "12:34:56 @livekit/react-native @expo/metro-config 127.0.0.1",
    ];
    const logPath = join(dir, "metro.log");
    writeFilteredMetroLog(lines.join("\n"), ["SERIALABC"], logPath);
    const out = readFileSync(logPath, "utf8");
    for (const value of hidden) assert.ok(!out.includes(value), `${value} in ${out}`);
    assert.match(out, /^12:34:56 @livekit\/react-native @expo\/metro-config 127\.0\.0\.1$/m);
    assert.match(out, /^1 line\(s\) left out$/m);
    assert.doesNotMatch(out, /Zq8f/);
  });
});

describe("what a start and a clean-up say (F-T-039-1001, 1003)", () => {
  const two = `printf "%064d\n" 1 2`;
  const start = async (ps: string) => {
    writeFileSync(join(dir, "docker"), `#!/usr/bin/env bash\ncase "$*" in "ps -a"*) ${ps} ;; ps*) [[ ! -f "$FAKE_DIR/began" ]] || printf "%064d\\n" 1 ;; *" up "*) touch "$FAKE_DIR/began"; exit 1 ;; esac\n`);
    return (await execLiveKitScript("start", undefined, script, undefined, OWNER)).stderr;
  };

  it("the script names two existing containers, and the one that did not become healthy", async () => {
    assert.match(await start(two), /More than one yaarian-phone-test container exists: 0+1 0+2;/);
    assert.match(await start(`printf "%064d\\n" 1`), /Container 000000000000 did not become healthy/);
  });

  it("the clean-up of a run says that a LiveKit was left alone", async () => {
    const stdout = "Nothing of this run is running; the LiveKit that runs now is not recognised as its own.\n";
    const result = await run({ execLiveKit: async () => ({ ok: true, stdout, stderr: "", code: 0 }) });
    assert.match(result.text, /left alone\. To stop it by hand/);
  });
});
