/** Breaks one rule at a time in the scratch copy (app/), runs the author's S3e test file there, and puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const COPY = path.join(__dirname, "app");
const BOX = "src/viewmodel/safetyOutbox.ts";
const PANEL = "src/ui/ReportPanel.tsx";
const LAYER = "src/ui/CallLayer.tsx";
const NOTICES = "src/ui/SafetyNotices.tsx";
const APP = "src/SignedInApp.tsx";
const all = [
  ["none (control)", BOX, "", ""],
  ["the box tells nobody that it changed", BOX, "    for (const listener of [...this.listeners]) listener();", ""],
  ["the box is not subscribed to", NOTICES, "useSyncExternalStore(outbox.subscribe,", "useSyncExternalStore(() => () => undefined,"],
  ["a second press sends again", BOX, "if (person === undefined || person.sending) return;", "if (person === undefined) return;"],
  ["Try again never becomes free", BOX, "    this.setSending(accountId, false);\n", ""],
  ["a closed box still keeps", BOX, "if (this.closed || this.delivered.has(key)) return;", "if (this.delivered.has(key)) return;"],
  ["a late failure after a success is kept", BOX, "if (this.closed || this.delivered.has(key)) return;", "if (this.closed) return;"],
  ["the id is shown without a name", BOX, 'name ?? "this person"', 'name ?? "acct_"'],
  ["a panel for somebody else counts as shown", PANEL, "mounted.current && shown.current === asked", "mounted.current"],
  ["call: kept also while shown", LAYER, 'result === "failed" && !stillShown', 'result === "failed"'],
  ["no call: the box is hidden", LAYER, "if (model === null) return notices;", "if (model === null) return null;"],
  ["no box on the waiting screen", APP, '<WaitScreen title="Yaarian" state={profile} onSignOut={onSignOut} />\n        {banner}\n        {notices}', '<WaitScreen title="Yaarian" state={profile} onSignOut={onSignOut} />\n        {banner}'],
  ["the box in the call loses the controller's Block", APP, "<SafetyNotices outbox={outbox} {...(blockPeer === undefined ? {} : { blockPeer })} />", "<SafetyNotices outbox={outbox} />"],
];

for (const [name, file, from, to] of all) {
  const target = path.join(COPY, file);
  const original = fs.readFileSync(target, "utf8");
  if (from !== "" && original.split(from).length !== 2) {
    console.log(`${name}: PATTERN NOT FOUND ONCE`);
    continue;
  }
  if (from !== "") fs.writeFileSync(target, original.replace(from, () => to));
  try {
    const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "-c", path.join(__dirname, "jest.cjs"), "__tests__/t033-s3e-safety-notice"], {
      cwd: path.join(__dirname, "../../projects/yaarian"),
      encoding: "utf8",
    });
    const tests = /^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 300);
    console.log(`${run.status === 0 ? "GREEN" : "red  "} ${name}: ${tests}`);
  } finally {
    fs.writeFileSync(target, original);
  }
}
