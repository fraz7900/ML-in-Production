/** Breaks one rule of the fix pass at a time in the scratch copy app/, runs both S3e test files there, and puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const COPY = path.join(__dirname, "app");
const BOX = "src/viewmodel/safetyOutbox.ts";
const PANEL = "src/ui/ReportPanel.tsx";
const LAYER = "src/ui/CallLayer.tsx";
const all = [
  ["none (control)", BOX, "", ""],
  ["block.applied is ignored", BOX, 'if (event.type === "block.applied") this.sent(', 'if (event.type === "never") this.sent('],
  ["a success silences later attempts too", BOX, "(this.delivered.get(key) ?? 0) > since", "(this.delivered.get(key) ?? 0) > 0"],
  ["Close during Try again is final", BOX, "this.keep(request, name, since);\n  }\n\n  deliveredAfter", "undefined;\n  }\n\n  deliveredAfter"],
  ["another call replaces it: the box stays empty", BOX, "      this.forgetCall();\n      this.keep(request, name, since);", "      this.forgetCall();"],
  ["the call was left before the failure: nothing kept", BOX, "if (calls.snapshot().gen !== gen) return this.keep(request, name, since);", "if (calls.snapshot().gen !== gen) return;"],
  ["Close on the call does not count as read", LAYER, 'if (key === "dismiss") outbox?.readOnCall(snapshot.gen);', ""],
  ["a success leaves the old message on the panel", PANEL, "          setNotice(null); // it has worked since: the old failure is not true any more\n", ""],
  ["a late success closes any chat", PANEL, "    if (seen) after?.();", "    after?.();"],
  ["the drain does not empty the box", BOX, "  finish(): Promise<void> {\n    this.close();", "  finish(): Promise<void> {"],
];

for (const [name, file, from, to] of all) {
  const target = path.join(COPY, file);
  const original = fs.readFileSync(target, "utf8");
  const wanted = from.replace("  deliveredAfter", "  private deliveredAfter");
  if (from !== "" && original.split(wanted).length !== 2) {
    console.log(`${name}: PATTERN NOT FOUND ONCE`);
    continue;
  }
  if (from !== "") fs.writeFileSync(target, original.replace(wanted, () => to.replace("  deliveredAfter", "  private deliveredAfter")));
  try {
    const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "-c", path.join(__dirname, "jest.cjs"), "__tests__/t033-s3e-safety-notice", "__tests__/t033-s3e-opus-r1.test"], {
      cwd: path.join(__dirname, "../../projects/yaarian"),
      encoding: "utf8",
    });
    const tests = /^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 300);
    console.log(`${run.status === 0 ? "GREEN" : "red  "} ${name}: ${tests}`);
  } finally {
    fs.writeFileSync(target, original);
  }
}
