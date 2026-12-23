/** Changes one rule at a time in the scratch copy (mut/), runs the committed tests there, and puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const COPY = path.join(__dirname, "mut");
const OWNER = "src/session/appOwner.ts";
const AUTH = "src/session/authController.ts";
const APP = "App.tsx";
const START_OVER = 'if (this.view.state.kind !== "signedIn") await this.signOut();';
const FOREGROUND = "  onForeground(): void {\n    void this.maybeRenew(false);";
const all = [
  ["none (control)", AUTH, "", ""],
  ["register: busy not checked", AUTH, '"signedOut" || this.view.busy) return;', '"signedOut") return;'],
  ["register: only the erase refuses", AUTH, 'if (this.view.state.kind !== "signedOut" || this.view.busy) return;', 'if (this.view.state.kind === "signingOut" || this.view.busy) return;'],
  ["retryLoad in every state", AUTH, 'return this.view.state.kind === "storageError" ? this.load() : Promise.resolve();', "return this.load();"],
  ["signOut also when signed out", AUTH, 'if (kind === "signedOut" || kind === "signingOut") return;', 'if (kind === "signingOut") return;'],
  ["startOver also when signed in", AUTH, START_OVER, "await this.signOut();"],
  ["483: told before the save is queued", AUTH, "    this.signOutUnconfirmed = false;\n      // The save is queued", '    this.signOutUnconfirmed = false;\n      this.update({ state: { kind: "signedIn", session }, notice: STORAGE_SAVING_TEXT, saveStatus: "pending" });\n      // The save is queued'],
  ["484: no copy of the origins", OWNER, "origins: { ...asked.origins }", "origins: asked.origins"],
  ["461: a later screen does not read", OWNER, "    retryLoad(); // each", "    // each"],
  ["register does not raise the epoch", AUTH, "      this.sessionEpoch += 1;\n      this.hooks.opened(session);", "      this.hooks.opened(session);"],
  ["a new session keeps the pending check", AUTH, "  private resetRenewal(): void {\n    this.cancelCheck();", "  private resetRenewal(): void {"],
  ["a new session keeps the last attempt", AUTH, "    this.renewAttempt = null;\n    this.lastRenewAttempt = null;", "    this.renewAttempt = null;"],
  ["retrySignOut while the erase runs", AUTH, 'if (state.kind === "signingOut" && state.failed)', 'if (state.kind === "signingOut")'],
  ["the button calls signOut", APP, "void auth.startOver()", "void auth.signOut()"],
  ["PROPOSED: startOver only in storageError", AUTH, START_OVER, 'if (this.view.state.kind === "storageError") await this.signOut();'],
  ["PROPOSED: a return to the app reads again", AUTH, FOREGROUND, '  onForeground(): void {\n    if (this.view.state.kind === "storageError") return void this.load().catch(() => undefined);\n    void this.maybeRenew(false);'],
];

const FILES = fs.readdirSync(path.join(COPY, "__tests__")).filter((f) => /authController|appOwner|[.][.]\/App"|test-support\/pr200|sessionStore/.test(fs.readFileSync(path.join(COPY, "__tests__", f), "utf8"))).map((f) => `/__tests__/${f}`);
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
  const run = spawnSync("node_modules/.bin/jest", [...FILES, "--maxWorkers=2", "--rootDir", COPY, "-c", path.join(__dirname, "mut.jest.cjs")], {
    cwd: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian",
    encoding: "utf8",
  });
  fs.writeFileSync(target, original);
  const failed = [...run.stderr.matchAll(/^ {2}● (.*)$/gm)].map((m) => m[1]);
  const tests = /^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 600);
  console.log(`${index} ${name}: ${failed.length === 0 ? "NOT NOTICED" : "noticed"} | ${tests}`);
  for (const title of [...new Set(failed)].slice(0, 12)) console.log(`     - ${title}`);
}
