/** Changes one rule at a time in the scratch copy (mut/), runs the committed tests there, and puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const COPY = path.join(__dirname, "mut");
const NM = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian";
const CLIENT = "src/api/client.ts";
const OWNER = "src/session/appOwner.ts";
const AUTH = "src/session/authController.ts";
const SCOPE = "src/sync/sessionScope.ts";
const all = [
  ["none (control)", AUTH, "", ""],
  ["any 401 ends the sign-in", CLIENT, 'if (code !== "unauthorized") {', "if (false) {"],
  ["foreign 401 keeps status 401/internal", CLIENT, '    handlers.onForeignUnauthorized?.(token);\n    throw new ApiError("network", 0);', "    handlers.onForeignUnauthorized?.(token);\n    throw new ApiError(code, 401);"],
  ["foreign 401 asks nothing (client)", CLIENT, "    handlers.onForeignUnauthorized?.(token);\n", ""],
  ["no limit on the body", CLIENT, "const timer = setTimeout(() => resolve(undefined), limitMs);", "const timer = setTimeout(() => undefined, limitMs);"],
  ["limit 30 s", CLIENT, "UNAUTHORIZED_BODY_LIMIT_MS = 10_000", "UNAUTHORIZED_BODY_LIMIT_MS = 30_000"],
  ["limit 5 s", CLIENT, "UNAUTHORIZED_BODY_LIMIT_MS = 10_000", "UNAUTHORIZED_BODY_LIMIT_MS = 5_000"],
  ["body timer never cleared", CLIENT, "      clearTimeout(timer);\n", ""],
  ["owner hears it after the caller", CLIENT, "  handlers.onUnauthorized?.(token);\n  throw", "  setTimeout(() => handlers.onUnauthorized?.(token), 0);\n  throw"],
  ["checkSignIn: any token", AUTH, "if (this.token() === token) void this.maybeRenew(true);", "void this.maybeRenew(true);"],
  ["checkSignIn: only when due", AUTH, "if (this.token() === token) void this.maybeRenew(true);", "if (this.token() === token) void this.maybeRenew(false);"],
  ["running app: foreign 401 not wired", OWNER, "    onForeignUnauthorized: (token) => controller?.checkSignIn(token),\n", ""],
  ["running app: own calls ask again", OWNER, "const ownCalls = { onUnauthorized: () => undefined, onForeignUnauthorized: () => undefined };", "const ownCalls = { onUnauthorized: () => undefined };"],
  ["scope not closed by the scope's client", SCOPE, "      scope?.close();\n      options.onRejected(token);", "      options.onRejected(token);"],
  ["501: startOver also while reading", AUTH, 'if (this.view.state.kind === "storageError") await this.signOut();', 'if (this.view.state.kind !== "signedIn") await this.signOut();'],
  ["502: no read at a return", AUTH, '    if (this.view.state.kind === "storageError") return void this.load().catch(() => undefined);\n', ""],
  ["503: sign-out keeps the check", AUTH, '    if (kind === "signedOut" || kind === "signingOut") return;\n    this.cancelCheck();', '    if (kind === "signedOut" || kind === "signingOut") return;'],
  ["503: rejection keeps the check", AUTH, "rejectedToken) return;\n    this.cancelCheck();", "rejectedToken) return;"],
  ["register reachable during a read", AUTH, 'if (this.view.state.kind !== "signedOut" || this.view.busy) return;', 'if ((this.view.state.kind !== "signedOut" && this.view.state.kind !== "loading") || this.view.busy) return;'],
  ["limits: no 15 s wait", AUTH, "RENEW_RETRY_MS = 15 * 1000", "RENEW_RETRY_MS = 0"],
  ["sign-out DELETE without its deadline", AUTH, "SIGN_OUT_DELETE_TIMEOUT_MS = 5_000", "SIGN_OUT_DELETE_TIMEOUT_MS = 50_000"],
];

const needs = /authController|appOwner|ApiClient|[.][.]\/App"|test-support\/(pr200|scopeHarness)|sessionStore|sessionScope/;
const skip = /s3d-opus-r1|consentContract|twoPhoneRun|releaseBundle|pr194|pr200-r5-signout-call|fetchGuard|liveKit|sdkMediaRoom|astraCoverage|astraOwnership|generatedConfig/;
const FILES = fs.readdirSync(path.join(COPY, "__tests__")).filter((f) => !skip.test(f) && needs.test(fs.readFileSync(path.join(COPY, "__tests__", f), "utf8"))).map((f) => path.join(COPY, "__tests__", f));
console.log(`${FILES.length} test files`);
const only = process.argv.slice(2).map(Number);
for (const [index, [name, file, from, to]] of all.entries()) {
  if (only.length > 0 && !only.includes(index)) continue;
  const target = path.join(COPY, file);
  const original = fs.readFileSync(target, "utf8");
  if (from !== "" && original.split(from).length !== 2) {
    console.log(`${index} ${name}: PATTERN NOT FOUND ONCE`);
    continue;
  }
  fs.writeFileSync(target, original.replace(from, () => to));
  const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "-c", path.join(__dirname, "jest.config.cjs"), "--runTestsByPath", ...FILES], { cwd: NM, encoding: "utf8", maxBuffer: 1 << 28 });
  fs.writeFileSync(target, original);
  const failed = [...new Set([...run.stderr.matchAll(/^ {2}● (.*)$/gm)].map((m) => m[1]))].filter((t) => t !== "Console");
  const tests = /^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 600);
  console.log(`${index} ${name}: ${failed.length === 0 ? "NOT NOTICED" : "noticed"} | ${tests}`);
  for (const title of failed.slice(0, 5)) console.log(`     - ${title.slice(0, 170)}`);
}
