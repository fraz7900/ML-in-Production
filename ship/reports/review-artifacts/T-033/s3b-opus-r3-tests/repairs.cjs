/** Usage: node repairs.cjs. Tries small repairs in this folder's "head" copy only: my remount tests, then the branch's own. */
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");

const dir = join(__dirname, "..", "head", "projects", "yaarian", "apps", "mobile");
if (!dir.includes("/data/t033-s3b-opus-r3/")) throw new Error("only the scratch copy may be changed");
const C = "src/session/authController.ts";
const APP = "App.tsx";
const LATE = "      if (this.stops !== stops) return; // a copy of the app that is gone saves nothing\n      const session = { accountId, handle, sessionToken, expiresAt };\n";
const REPAIRS = [
  ["none", C, LATE, LATE],
  ["late registration is saved, nothing else", C, LATE,
    "      const session = { accountId, handle, sessionToken, expiresAt };\n      if (this.stops !== stops) {\n        await this.track(this.store.save(session)).catch(() => undefined);\n        return;\n      }\n"],
  ["the unmount drains the scope instead of closing it", APP, "if (signedIn) scopes.current()?.close();", "if (signedIn) void scopes.current()?.drain();"],
];
for (const [name, file, from, to] of REPAIRS) {
  const path = join(dir, file);
  const original = readFileSync(path, "utf8");
  if (original.split(from).length !== 2) { console.log(`${name}: NOT APPLIED`); continue; }
  writeFileSync(path, original.replace(from, () => to));
  try {
    const run = spawnSync("npx", ["--no-install", "jest", "--maxWorkers=2", "--json", "--testPathPatterns", "__tests__/(session|pr200|t033|auth|App|app)"], {
      cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, timeout: 120_000,
    });
    const result = JSON.parse(run.stdout.slice(run.stdout.indexOf('{"num')));
    console.log(`${name}: ${result.numPassedTests} of ${result.numTotalTests} pass`);
    for (const f of result.testResults) for (const t of f.assertionResults) if (t.status === "failed") console.log(`   FAIL ${t.fullName}`);
  } finally {
    writeFileSync(path, original);
  }
}
