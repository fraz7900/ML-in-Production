/** The real process handling of the recording, with a program that stands in for adb. */
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { createDefaultDeps, defaultExecAdb } from "./phone-call-test-deps.js";
import { followAdb } from "./phone-record-io.js";

describe("the processes of the recording", () => {
  const dir = mkdtempSync(join(tmpdir(), "phone-record-io-"));
  const adb = join(dir, "adb");
  // Writes its process number under its first argument's name; `follow` also writes two lines, one in two pieces.
  writeFileSync(adb, `#!/bin/sh\necho $$ > "${dir}/$1.pid"\nif [ "$1" = follow ]; then printf 'one\\ntw'; sleep 0.1; printf 'o\\r\\n'; fi\nexec sleep 30\n`);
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

  it("gives a look at the sound state five seconds, not a minute", { timeout: 9_000 }, async () => {
    const deps = createDefaultDeps({ notePath: join(dir, "note.json"), expectedApkSha256: "", adbCallTimeoutMs: 60_000 });
    const res = await deps.execAdb(adb, ["-s", "x", "shell", "dumpsys", "audio"]);
    assert.equal(res.timedOut, true);
  });
});
