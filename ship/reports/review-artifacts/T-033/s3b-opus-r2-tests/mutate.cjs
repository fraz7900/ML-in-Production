/** Usage: node mutate.cjs <mobile copy> <shard> <shards> <probes|suite> [only]. Changes only the given scratch copy. */
const { readFileSync, writeFileSync, readdirSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");

const [, , dirArg, shard, shards, mode, only] = process.argv;
const dir = resolve(dirArg);
if (!dir.includes("/data/t033-s3b-opus-r2-work/")) throw new Error("only a scratch copy may be changed");

const C = "src/session/authController.ts";
const APP = "App.tsx";
const IN = "src/SignedInApp.tsx";
const API = "src/api/client.ts";
const HOLD4 = "if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500) this.holdForTheHour(attempt);";
const BELOW = "const RENEW_BELOW_MS = 20 * DAY_MS;";
const RETRY = "const RENEW_RETRY_MS = 60 * 1000;";

const MUTANTS = [
  ["01 unanswered waits an hour", C, "dateMs: nowMs, waitMs: RENEW_RETRY_MS", "dateMs: nowMs, waitMs: RENEW_COOLDOWN_MS"],
  ["02 a 4xx does not hold", C, HOLD4, ""],
  ["03 a success does not hold", C, "if (result === TIMEOUT) return;\n      this.holdForTheHour(attempt);", "if (result === TIMEOUT) return;"],
  ["04 no reset of a date ahead", C, "last.dateMs - nowMs > DAY_MS ? nowMs : last.dateMs", "last.dateMs"],
  ["05 reset only after two days", C, "last.dateMs - nowMs > DAY_MS", "last.dateMs - nowMs > 2 * DAY_MS"],
  ["06 the date does not count", C, " && nowMs - dateMs < last.waitMs", ""],
  ["07 the elapsed clock does not count", C, "elapsedMs - last.elapsedMs < last.waitMs && ", ""],
  ["08 new session keeps the check", C, "private resetRenewal(): void {\n    this.cancelCheck();", "private resetRenewal(): void {"],
  ["09 new session keeps the wait", C, "this.renewAttempt = null;\n    this.lastRenewAttempt = null;", "this.renewAttempt = null;"],
  ["10 new session keeps the attempt", C, "this.renewAttempt = null;\n    this.lastRenewAttempt = null;", "this.lastRenewAttempt = null;"],
  ["11 no own check", C, "        this.checkAgainLater();\n", ""],
  ["12 own check without need", C, "if (!this.needsRenewal(this.view.state.session.expiresAt, this.now().getTime())) return;", ""],
  ["13 own check after any answer", C, "this.lastRenewAttempt?.waitMs !== RENEW_RETRY_MS || ", ""],
  ["14 an attempt leaves the old check", C, "    this.cancelCheck(); // this attempt takes the place of the pending check\n", ""],
  ["15 sign-out leaves the check", C, "    this.cancelCheck();\n    this.sessionEpoch += 1;\n    this.ending", "    this.sessionEpoch += 1;\n    this.ending"],
  ["16 rejection leaves the check", C, "    this.cancelCheck();\n    this.sessionEpoch += 1;\n    const ending", "    this.sessionEpoch += 1;\n    const ending"],
  ["17 a return during an attempt is forgotten", C, "this.returnedDuringAttempt = true;", ""],
  ["18 a return is remembered for ever", C, "    this.returnedDuringAttempt = false;\n    this.cancelCheck", "    this.cancelCheck"],
  ["19 the socket is no trigger", IN, 'if (status === "open") onOnlineRef.current?.();', ""],
  ["20 any socket status is a trigger", IN, 'if (status === "open") onOnlineRef.current?.();', "onOnlineRef.current?.();"],
  ["21 onOnline is not wired", APP, "      onOnline={() => auth.onForeground()}\n", ""],
  ["22 load() rejection is not caught", APP, "auth.load().catch(() => undefined)", "auth.load()"],
  ["23 no error screen when load() rejects", C, 'if (this.sessionEpoch === epoch) this.update({ state: { kind: "storageError" } });\n      throw', "throw"],
  ["24 a 401 waits for its body", API, "      unauthorizedFromStatus: true,\n", ""],
  ["25 an old answer holds the new session", C, "if (this.renewAttempt !== attempt || this.lastRenewAttempt === null) return;", "if (this.lastRenewAttempt === null) return;"],
  ["26 the check without its spare second", C, "RENEW_RETRY_MS + 1000", "RENEW_RETRY_MS - 1"],
  ["27 the foreground is not wired", APP, "watchForeground(AppState, () => auth.onForeground())", "watchForeground(AppState, () => undefined)"],
  ["28 two attempts at a time", C, "if (this.renewAttempt !== null) {", "if (false as boolean) {"],
  ["29 a 5xx holds for the hour", C, "failure.status < 500) this.hold", "failure.status < 600) this.hold"],
  ["30 an old attempt ends the new one", C, "if (this.renewAttempt === attempt) {", "if (attempt !== null) {"],
  ["31 the hour is ten minutes", C, "RENEW_COOLDOWN_MS = 60 * 60 * 1000", "RENEW_COOLDOWN_MS = 10 * 60 * 1000"],
  ["32 the start is not forced", C, "void this.maybeRenew(true);", "void this.maybeRenew(false);"],
];
const FIXES = [
  ["none", C, RETRY, RETRY],
  ["A only a success holds for the hour", C, HOLD4, ""],
  ["B renew below 29 days", C, BELOW, "const RENEW_BELOW_MS = 29 * DAY_MS;"],
  ["ABC together", C, [HOLD4, BELOW, RETRY], ["", "const RENEW_BELOW_MS = 29 * DAY_MS;", "const RENEW_RETRY_MS = 15 * 1000;"]],
  ["C unanswered waits 15 seconds", C, RETRY, "const RENEW_RETRY_MS = 15 * 1000;"],
];

const SUITE = readdirSync(join(dir, "__tests__"))
  .filter((name) => /^(authController|sessionRenew|pr200|t033-s3b-opus-r1|sessionBinding|sessionScope|signOutPersistence|clientSync|s2)/.test(name))
  .map((name) => `__tests__/${name}`);
const PROBES = ["__tests__/t033-s3b-opus-r2-loss.test.ts", "__tests__/t033-s3b-opus-r2-fuzz.test.ts", "__tests__/t033-s3b-opus-r2-guards.test.ts"];

function run(files) {
  const result = spawnSync("npx", ["--no-install", "jest", "-i", "--json", "--cacheDirectory", "../../../jest-cache", "--runTestsByPath", ...files], {
    cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, timeout: 170_000,
  });
  const start = result.stdout.indexOf('{"num');
  if (start < 0) return { error: (result.stderr || "no output").slice(0, 300) };
  const report = JSON.parse(result.stdout.slice(start));
  const failed = report.testResults.flatMap((file) => [
    ...(file.assertionResults.length === 0 ? [`${file.name.split("/").pop()}: did not run`] : []),
    ...file.assertionResults.filter((t) => t.status === "failed").map((t) => `${file.name.split("/").pop()}: ${t.fullName} -> ${(/Received: +(.*)/.exec(t.failureMessages.join("")) ?? [])[1]}`),
  ]);
  return { passed: report.numPassedTests, failed };
}

const list = (mode === "probes" ? FIXES : MUTANTS).filter((_item, index) => index % Number(shards) === Number(shard));
for (const [name, file, from, to] of list) {
  if (only !== undefined && !name.startsWith(only)) continue;
  const path = join(dir, file);
  const original = readFileSync(path, "utf8");
  const pairs = [from].flat().map((text, index) => [text, [to].flat()[index]]);
  if (pairs.some(([text]) => original.split(text).length !== 2)) {
    console.log(`${name}: NOT APPLIED`);
    continue;
  }
  writeFileSync(path, pairs.reduce((text, [a, b]) => text.replace(a, () => b), original));
  try {
    const { passed, failed, error } = run(mode === "suite" ? SUITE : mode === "probes" ? [...PROBES, "__tests__/pr200-r4-probe.test.ts"] : PROBES.slice(1));
    if (error !== undefined) console.log(`${name}: ERROR ${error}`);
    else console.log(`${name}: ${failed.length} failed, ${passed} passed${failed.map((t) => `\n    ${t.slice(0, 190)}`).join("")}`);
  } finally {
    writeFileSync(path, original);
  }
}
