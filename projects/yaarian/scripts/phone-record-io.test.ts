/** The real process handling of the recording, with a program that stands in for adb. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { createDefaultDeps, defaultExecAdb } from "./phone-call-test-deps.js";
import { commitOf, followAdb, runDatabaseConfig } from "./phone-record-io.js";

describe("the processes of the recording", () => {
  const dir = mkdtempSync(join(tmpdir(), "phone-record-io-"));
  const adb = join(dir, "adb");
  // Writes its process number under its first argument's name; `follow` also writes two lines, one in two pieces.
  writeFileSync(adb, `#!/bin/sh\necho $$ > "${dir}/$1.pid"\nif [ "$1" = follow ]; then printf 'one\\ntw'; sleep 0.1; printf 'o\\r\\n'; fi\nif [ "$1" = stubborn ]; then trap '' TERM; echo up; fi\nexec sleep 30\n`);
  chmodSync(adb, 0o700);
  after(() => rmSync(dir, { recursive: true, force: true }));
  const alive = (name: string) => {
    try { process.kill(Number(readFileSync(join(dir, name), "utf8")), 0); return true; } catch { return false; }
  };

  it("hands over whole lines, and stop ends the program", async () => {
    const lines: string[] = [];
    const log = followAdb(adb, ["follow"], (line) => lines.push(line));
    while (lines.length < 2) await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(lines, ["one", "two"]);
    log.stop();
    await log.done;
    assert.equal(alive("follow.pid"), false);
  });

  it("ends a program that hangs at its limit, and it is gone when the call returns", async () => {
    const res = await defaultExecAdb(adb, ["dump"], 300);
    assert.equal(res.timedOut, true);
    assert.equal(alive("dump.pid"), false);
  });

  it("ends a program that does not mind being asked to end", { timeout: 9_000 }, async () => {
    const lines: string[] = [];
    const log = followAdb(adb, ["stubborn"], (line) => lines.push(line));
    while (lines.length < 1) await new Promise((done) => setTimeout(done, 20));
    log.stop();
    await log.done;
    assert.equal(alive("stubborn.pid"), false);
  });

  const defaults = () => createDefaultDeps({ notePath: join(dir, "note.json"), expectedApkSha256: "", adbCallTimeoutMs: 60_000, recordDir: join(dir, "runs") });

  it("gives every look of the recording five seconds, not a minute", { timeout: 9_000 }, async () => {
    const { execAdb } = defaults();
    const looks = [["shell", "dumpsys", "audio"], ["shell", "date", "+%s.%N"], ["get-state"], ["reverse", "--list"],
      ["shell", "pm", "list", "packages", "-U", "com.anonymous.yaarian"]];
    const answers = await Promise.all(looks.map((look) => execAdb(adb, ["-s", "x", ...look], 5_000)));
    assert.ok(answers.every((answer) => answer.timedOut));
  });

  it("records in step 7: the command's own measureStep writes a record", async () => {
    const stop = new AbortController();
    stop.abort();
    const no = async () => ({ ok: false, stdout: "", stderr: "", code: 1 });
    const result = await defaults().measureStep({
      proof: "b", adb, execAdb: no, phones: [{ index: 1, serial: "x", androidVersion: "14", apiLevel: "34", abi: "x" }],
      backendBase: new URL("http://127.0.0.1:4000"), database: undefined, launched: new Map(), signal: stop.signal, say: () => {},
    });
    const [file, ...more] = readdirSync(join(dir, "runs"));
    assert.deepEqual([result, more.length, JSON.parse(readFileSync(join(dir, "runs", file!), "utf8")).end], ["not_measured", 0, "ended by hand"]);
  });

  it("asks the database read only", () => {
    assert.match(runDatabaseConfig(`yaarian_e2e_${"a".repeat(24)}`).options, /default_transaction_read_only=on/);
  });

  it("says in the record that the files differ from the commit", () => {
    const repo = join(dir, "repo");
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@invalid", ...args], { cwd: repo, stdio: "pipe" });
    mkdirSync(repo);
    git("init", "-q");
    writeFileSync(join(repo, "a"), "1");
    git("add", "a");
    git("commit", "-q", "--no-verify", "-m", "a");
    assert.match(commitOf(repo), /^[0-9a-f]{4,}$/);
    writeFileSync(join(repo, "a"), "2");
    assert.match(commitOf(repo), /^[0-9a-f]{4,} with local changes$/);
  });
});
