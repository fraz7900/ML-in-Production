/** Breaks one rule at a time in the scratch copy mutant/, runs the author's S3e tests there, and puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const BOX = "src/viewmodel/safetyOutbox.ts";
const PANEL = "src/ui/ReportPanel.tsx";
const MSG = " && item.request.report.messageId === request.report.messageId";
const CALL = " && item.request.report.callId === request.report.callId";
const all = [
  ["none (control)", BOX, "", ""],
  ["661 the message is not compared", BOX, MSG, ""],
  ["661 the call is not compared", BOX, CALL, ""],
  ["661 neither (the code of 4ab81c1e)", BOX, MSG + CALL, ""],
  ["661 one of the two is enough", BOX, MSG + CALL, " && (item.request.report.messageId === request.report.messageId || item.request.report.callId === request.report.callId)"],
  ["661 a missing message equals any", BOX, MSG, " && (item.request.report.messageId === undefined || request.report.messageId === undefined || item.request.report.messageId === request.report.messageId)"],
  ["642 nothing but an equal request is replaced", BOX, "!replaces(item));", "keyOf(item.request) !== key);"],
  ["642 another screen's report too", BOX, " && item.screen === request.report.context", ""],
  ["642 another person's report too", BOX, " && personOf(item.request) === personOf(request)", ""],
  ["641 a screen that goes away hands nothing over", PANEL, "useEffect(() => () => outbox?.gone(screen), [outbox, screen]);", ""],
  ["the box keeps one report for a person", BOX, ".filter((item) => keyOf(item) !== key), request];", ".filter((item) => item.kind !== request.kind), request];"],
  ["Try again sends only the newest", BOX, "person.requests.map((request) =>", "person.requests.slice(-1).map((request) =>"],
  ["the panel leaves the message out", PANEL, "...(target.messageId === undefined ? {} : { messageId: target.messageId }),", ""],
  ["the panel leaves the call out", PANEL, "...(target.callId === undefined ? {} : { callId: target.callId }),", ""],
  ["643 a late success is not unseen", BOX, "this.sent(request, true); // no screen", "this.sent(request); // no screen"],
  ["644 closing a call reads every screen", BOX, "this.said = this.said.filter((item) => item.screen !== screen);", "this.said = [];"],
];

for (const [name, file, from, to] of all) {
  const target = path.join(__dirname, "mutant", file);
  const original = fs.readFileSync(target, "utf8");
  if (from !== "" && original.split(from).length !== 2) {
    console.log(`${name}: PATTERN NOT FOUND ONCE`);
    continue;
  }
  if (from !== "") fs.writeFileSync(target, original.replace(from, () => to));
  try {
    const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=1", "-c", path.join(__dirname, "jest.cjs"), "mutant/__tests__/t033-s3e"], {
      cwd: path.join(__dirname, "../../projects/yaarian"),
      encoding: "utf8",
      env: { ...process.env, COPY: "mutant" },
    });
    const reds = [...run.stderr.matchAll(/^\s+● (.*)$/gm)].map((hit) => hit[1]);
    console.log(`${run.status === 0 ? "GREEN" : "red  "} ${name}: ${/^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 300)}${reds.length ? `\n        ${[...new Set(reds)].slice(0, 4).join("\n        ")}` : ""}`);
  } finally {
    fs.writeFileSync(target, original);
  }
}
