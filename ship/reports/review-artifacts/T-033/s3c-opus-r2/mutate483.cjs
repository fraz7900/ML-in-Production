/** 483: the notification really moved in front of the queued save (mutate2 number 6 kept the later one as well). */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const target = path.join(__dirname, "mut/src/session/authController.ts");
const original = fs.readFileSync(target, "utf8");
const NOTICE = '      this.update({ state: { kind: "signedIn", session }, notice: STORAGE_SAVING_TEXT, saveStatus: "pending" });\n';
const SAVE = "      // The save is queued BEFORE anybody is told";
if (original.split(NOTICE).length !== 2 || original.split(SAVE).length !== 2) throw new Error("not found once");
fs.writeFileSync(target, original.replace(NOTICE, "").replace(SAVE, () => NOTICE + SAVE));
const run = spawnSync("node_modules/.bin/jest", ["t033-s3c-r1", "sessionActions", "authController", "sessionBinding", "--maxWorkers=2", "-c", path.join(__dirname, "mut.jest.cjs")], {
  cwd: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian",
  encoding: "utf8",
});
fs.writeFileSync(target, original);
console.log(/^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 600));
console.log([...new Set([...run.stderr.matchAll(/^ {2}● (.*)$/gm)].map((m) => m[1]))].join("\n"));
