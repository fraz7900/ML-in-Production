import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { runPhoneCallTest, type PhoneCallTestDeps } from "./phone-call-test.js";
import { writeRunNote } from "./phone-test-cleanup.js";
import { acquireRunGuard } from "./phone-test-guard.js";
import { execLiveKitScript } from "./phone-test-servers.js";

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
  copyFileSync(fileURLToPath(new URL("./phone-test-livekit.sh", import.meta.url)), script);
  writeFileSync(join(dir, "docker"), DOCKER, { mode: 0o755 });
  writeFileSync(join(dir, "trace"), "");
  Object.assign(process.env, { PATH: `${dir}:${process.env.PATH}`, FAKE_DIR: dir, PHONE_TEST_LOCK_FILE: join(dir, "lock") });
});

afterEach(() => {
  process.env = { ...savedEnv };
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
    await orphanedStart(3);
    process.env.PHONE_TEST_LOCK_WAIT_SECONDS = "1";
    assert.equal((await stop(OWNER)).ok, false);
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
