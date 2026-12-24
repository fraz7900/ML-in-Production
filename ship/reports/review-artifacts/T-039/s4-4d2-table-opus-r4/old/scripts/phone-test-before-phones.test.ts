import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { writeRunNote } from "./phone-test-cleanup.js";
import { filterLogLine, liveKitProblem } from "./phone-test-filter.js";
import { notOursLine } from "./phone-test-guard.js";
import { stopFromNote, type StopDeps } from "./phone-test-stop.js";

const failed = (stderr: string) => ({ ok: false, stdout: "", stderr, code: 1 });
const shown = (stderr: string) => Object.values(liveKitProblem(failed(stderr)) ?? {}).join(". ");

describe("a refused start names its cause and a way out (F-T-039-1001, 1004)", () => {
  it("names the command for an old or unhealthy container, and blames Docker for neither", () => {
    const id = "0123456789ab";
    for (const sentence of ["runs an unexpected image (x)", "has an old or unexpected LIVEKIT_CONFIG;", "published ports do not match", "is not running and healthy;", "did not become healthy."]) {
      const text = shown(`ERROR: Container ${id} ${sentence}\nERROR: docker compose up did not finish`);
      assert.match(text, /docker rm 0123456789ab/, sentence);
      assert.doesNotMatch(text, /Start Docker/);
    }
  });

  it("does not say that two run when one of them is stopped", () => {
    const text = shown(`ERROR: More than one yaarian-phone-test container exists: ${"a".repeat(64)} ${"b".repeat(64)}; nothing was started.`);
    assert.match(text, /exists \(aaaaaaaaaaaa, bbbbbbbbbbbb\).*docker ps -a/);
    assert.doesNotMatch(text, /runs/);
  });

  it("a broken-off wait is not Docker's fault", () => {
    assert.match(Object.values(liveKitProblem({ ...failed(""), interrupted: true })!).join(" "), /broken off.*in a minute/);
  });
});

describe("the Metro file (F-T-039-1002)", () => {
  it("leaves none of these values standing", () => {
    const esc = "\u001b[32m";
    const cases: Array<[string, string]> = [
      ["address not available 2001:db8:1:2:1c2d:3eff:fe4a:5b6c:8081", "5b6c"],
      ["remote:2a02:db8:1:2:1c2d:3eff:fe4a:5b6c", "2a02"],
      [`${esc}aa:bb:cc:dd:ee:ff`, "dd:ee"],
      [`${esc}@alice_user`, "alice_user"],
      [`access_token: ${esc}'abc123def'`, "abc123def"], // pragma: allowlist secret
      [`${esc}Galaxy S23`, "Galaxy"],
      ['{\\"access_token\\":\\"abc123def\\"}', "abc123def"], // pragma: allowlist secret
      ["sig qZ3x/Lm9Qa.8vTr2Kd/Wp5Ny7bHc", "Lm9Qa"],
      ["?p=%2Fhome%2Fsomeone%2Fx", "someone"],
      ["C:\\\\Users\\\\someone\\\\x", "someone"],
      ["\\\\wsl$\\Ubuntu\\home\\someone", "someone"],
      ["postgres://name:pa55word@localhost:5432/db", "pa55word"], // pragma: allowlist secret
      ["postgres://name:pa55word@db.example.com/db", "pa55word"], // pragma: allowlist secret
    ];
    for (const [line, value] of cases) assert.ok(!(filterLogLine(line, []) ?? "").includes(value), line);
    const path = "at node_modules/react-native/Libraries/Core/ExceptionsManager.js:12:3";
    assert.equal(filterLogLine(path, []), path);
  });
});

describe("--stop and whose LiveKit runs (F-T-039-1003, 1005)", () => {
  it("one line says that it was left alone and how to stop it", () => {
    const res = { ...failed(""), ok: true, stdout: "Nothing of this run is running; the LiveKit that runs now is not recognised as its own and was not changed.\n" };
    assert.match(notOursLine(res)!, /left alone.*phone-test-livekit\.sh stop/);
    assert.equal(notOursLine({ ...res, stdout: "Nothing runs.\n" }), null);
  });

  it("stops nothing for a note without an owner, names the way, and closes the note", async () => {
    const dir = mkdtempSync(join(tmpdir(), "phone-before-"));
    const notePath = join(dir, "phone-call-test.json");
    writeRunNote(notePath, { version: 1, startedAt: "s", livekitStarted: true });
    const output: string[] = [];
    const calls: string[] = [];
    const deps = {
      notePath, print: (line: string) => output.push(line),
      execLiveKit: async (cmd: string) => { calls.push(cmd); return failed(""); },
    } as unknown as StopDeps;
    assert.equal(await stopFromNote(deps), 0);
    assert.deepEqual(calls, []);
    assert.match(output.join("\n"), /cannot be known.*phone-test-livekit\.sh stop/);
    assert.match(readFileSync(notePath, "utf8"), /"stopped": true/);
    rmSync(dir, { recursive: true, force: true });
  });
});
