/** Usage: node mutate.cjs. Takes one rule out at a time, only in this folder's "head" copy, and runs the branch's own tests. */
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");

const dir = join(__dirname, "..", "head", "projects", "yaarian", "apps", "mobile");
if (!dir.includes("/data/t033-s3b-opus-r3/")) throw new Error("only the scratch copy may be changed");
const C = "src/session/authController.ts";
const APP = "App.tsx";
const IN = "src/SignedInApp.tsx";

const MUTANTS = [
  ["01 stop: stopped not set", C, "    this.stopped = true;\n", ""],
  ["02 stop: stops not counted", C, "    this.stops += 1;\n", ""],
  ["03 stop: restore not superseded", C, "    this.sessionEpoch += 1; // a restore under way is superseded\n", ""],
  ["04 stop: loading kept", C, "    this.loading = null; // so the next `load()` starts a new read\n", ""],
  ["05 stop: check kept", C, "    this.resetRenewal();\n  }\n\n  load()", "  }\n\n  load()"],
  ["06 load does not reopen", C, "    this.stopped = false;\n", ""],
  ["07 late renewal answer after the stop counts", C, "if (this.stops !== stops || result === TIMEOUT) return;", "if (result === TIMEOUT) return;"],
  ["08 late 401 after the stop counts", C, "    } catch (failure) {\n      if (this.stops !== stops) return;\n      // Only", "    } catch (failure) {\n      // Only"],
  ["09 registration sent after the stop", C, "if (request === null || this.stops !== stops) return;", "if (request === null) return;"],
  ["10 registration saved after the stop", C, "      if (this.stops !== stops) return; // a copy of the app that is gone saves nothing\n", ""],
  ["11 rejected after the stop", C, "if (this.stopped || this.view.state.kind !== \"signedIn\" || this.view.state.session.sessionToken !== rejectedToken)", "if (this.view.state.kind !== \"signedIn\" || this.view.state.session.sessionToken !== rejectedToken)"],
  ["12 app: no stop", APP, "      auth.stop();\n", ""],
  ["13 app: scope not closed", APP, "      if (signedIn) scopes.current()?.close();\n", ""],
  ["14 app: scope closed during a sign-out too", APP, "if (signedIn) scopes", "scopes"],
  ["15 app: one store per mount", APP, "store={deviceSessionStore}", "store={useMemo(() => new SessionStore(), [])}"],
  ["16 any 401 ends", C, "failure.status === 401 && failure.code === \"unauthorized\"", "failure.status === 401"],
  ["17 our code with any status ends", C, "failure.status === 401 && failure.code === \"unauthorized\"", "failure.code === \"unauthorized\""],
  ["18 28 days", C, "29 * DAY_MS", "28 * DAY_MS"],
  ["19 retry 30 s", C, "RENEW_RETRY_MS = 15 * 1000", "RENEW_RETRY_MS = 30 * 1000"],
  ["20 retry 10 s", C, "RENEW_RETRY_MS = 15 * 1000", "RENEW_RETRY_MS = 10 * 1000"],
  ["21 success does not hold", C, "      this.holdForTheHour(attempt);\n", ""],
  ["22 no own check", C, "        this.checkAgainLater();\n", ""],
  ["23 socket opening is no trigger", IN, "          if (status === \"open\") onOnlineRef.current?.();\n", ""],
  ["24 remembered return not used", C, "        if (this.returnedDuringAttempt) void this.maybeRenew(false);\n", ""],
  ["25 the failed load is not caught", APP, "void auth.load().catch(() => undefined)", "void auth.load()"],
];

for (const [name, file, from, to] of MUTANTS) {
  const path = join(dir, file);
  const original = readFileSync(path, "utf8");
  if (original.split(from).length !== 2) {
    console.log(`${name}: NOT APPLIED (${original.split(from).length - 1} places)`);
    continue;
  }
  writeFileSync(path, original.replace(from, () => to));
  try {
    const run = spawnSync("npx", ["--no-install", "jest", "--maxWorkers=2", "--json", "--testPathIgnorePatterns", "__tests__/t033-s3b-opus-r3", "--testPathPatterns", "__tests__/(session|pr200|t033|auth|App|app)"], {
      cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, timeout: 120_000,
    });
    const start = run.stdout.indexOf('{"num');
    if (start < 0) { console.log(`${name}: no result ${run.stderr.slice(0, 200)}`); continue; }
    const result = JSON.parse(run.stdout.slice(start));
    const failed = result.testResults.flatMap((f) => f.assertionResults.filter((t) => t.status === "failed").map((t) => t.fullName));
    console.log(`${name}: ${failed.length + result.numRuntimeErrorTestSuites === 0 ? "SURVIVES" : `${failed.length} fail, e.g. ${(failed[0] ?? "suite").slice(0, 90)}`} (${result.numTotalTests} run)`);
  } finally {
    writeFileSync(path, original);
  }
}
