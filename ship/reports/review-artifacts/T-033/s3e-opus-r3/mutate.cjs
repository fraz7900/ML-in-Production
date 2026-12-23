/** Breaks one rule of the last pass at a time in the scratch copy app/, runs the author's S3e tests there, and puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const BOX = "src/viewmodel/safetyOutbox.ts";
const PANEL = "src/ui/ReportPanel.tsx";
const CLIENT = "src/api/client.ts";
const LAYER = "src/ui/CallLayer.tsx";
const all = [
  ["none (control)", BOX, "", ""],
  ["a screen that goes away hands nothing over", PANEL, "useEffect(() => () => outbox?.gone(screen), [outbox, screen]);", ""],
  ["Back on the chat reads nothing", "src/screens/ChatScreen.tsx", 'outbox?.read("chat");', ""],
  ["reading one screen reads all of them", BOX, "this.said = this.said.filter((item) => item.screen !== screen);", "this.said = [];"],
  ["trying again does not read the older failure", BOX, "item.gen !== undefined || keyOf(item.request) !== key);", "true);"],
  ["a late answer is not told", CLIENT, "if (givenUp) onLate();", ""],
  ["the box does not hear a late answer", BOX, "api.lateSuccess?.add(late);", ""],
  ["a late report is told as nothing", CLIENT, 'listener({ kind: "report", report })', "undefined"],
  ["the limit is 60 s", CLIENT, "SAFETY_ANSWER_LIMIT_MS = 30_000", "SAFETY_ANSWER_LIMIT_MS = 60_000"],
  ["block.applied first is ignored by the panel", PANEL, "outbox?.deliveredAfter(keyOf(request), since) === true", "false"],
  ["no own controls for another person's call", LAYER, "key={model.peerId}", ""],
  ["Close on the ended call reads nothing", LAYER, 'outbox?.read("call");', "undefined;"],
];

for (const [name, file, from, to] of all) {
  const target = path.join(__dirname, "app", file);
  const original = fs.readFileSync(target, "utf8");
  if (from !== "" && original.split(from).length !== 2) {
    console.log(`${name}: PATTERN NOT FOUND ONCE`);
    continue;
  }
  if (from !== "") fs.writeFileSync(target, original.replace(from, () => to));
  try {
    const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "-c", path.join(__dirname, "jest.cjs"), "app/__tests__/t033-s3e"], {
      cwd: path.join(__dirname, "../../projects/yaarian"),
      encoding: "utf8",
    });
    console.log(`${run.status === 0 ? "GREEN" : "red  "} ${name}: ${/^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 300)}`);
  } finally {
    fs.writeFileSync(target, original);
  }
}
