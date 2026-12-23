/** Breaks one rule at a time in the scratch copy mutant/, runs the author's S3e tests there, and puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const BOX = "src/viewmodel/safetyOutbox.ts";
const PANEL = "src/ui/ReportPanel.tsx";
const APP = "src/SignedInApp.tsx";
const all = [
  ["none (control)", BOX, "", ""],
  ["641 Back on the chat reads", "src/screens/ChatScreen.tsx", "onBack={onBack}", 'onBack={() => { outbox?.read("chat"); onBack(); }}'],
  ["641 Back on a profile reads", "src/screens/ProfileScreen.tsx", "onBack={onBack}", 'onBack={() => { outbox?.read("profile"); onBack(); }}'],
  ["641 another tab reads", APP, "onPress={() => setTab(item.key)}", 'onPress={() => { outbox?.read("profile"); setTab(item.key); }}'],
  ["641 a screen that goes away hands nothing over", PANEL, "useEffect(() => () => outbox?.gone(screen), [outbox, screen]);", ""],
  ["642 nothing is replaced", BOX, "!replaces(item));", "keyOf(item.request) !== key);"],
  ["642 another screen's report too", BOX, " && item.screen === request.report.context);", ");"],
  ["642 another person's report too", BOX, " && personOf(item.request) === personOf(request)", ""],
  ["642 a Block there too", BOX, '(request.kind === "report" && item.request.kind === "report" &&', '(request.kind === "report" &&'],
  ["642 a call's own message too", BOX, "item.gen !== undefined || !replaces(item));", "!replaces(item));"],
  ["643 a late success is not unseen", BOX, "this.sent(request, true); // no screen", "this.sent(request); // no screen"],
  ["643 any chat is left", PANEL, 'request.kind === "block" && shownFor(request.accountId)) onBlockedRef', 'request.kind === "block") onBlockedRef'],
  ["643 the friends are not read again", APP, 'unseen && request.kind === "block" ? reloadFriends() : undefined', "undefined"],
  ["644 closing a call reads every screen", BOX, "this.said = this.said.filter((item) => item.screen !== screen);", "this.said = [];"],
  ["645 the box's old words", BOX, "`We don't know if ${name ?? \"this person\"} is blocked. Try again.`", "`${name ?? \"This person\"} may not be blocked. Try again.`"],
  ["645 the screen's old words", "src/viewmodel/block.ts", "We don't know if this person is blocked. Please try again.", "This person may not be blocked. Please try again."],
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
    const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "-c", path.join(__dirname, "jest.cjs"), "mutant/__tests__/t033-s3e"], {
      cwd: path.join(__dirname, "../../projects/yaarian"),
      encoding: "utf8",
      env: { ...process.env, COPY: "mutant" },
    });
    const reds = [...run.stderr.matchAll(/^\s+● (.*)$/gm)].map((hit) => hit[1]);
    console.log(`${run.status === 0 ? "GREEN" : "red  "} ${name}: ${/^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 300)}${reds.length ? `\n        ${[...new Set(reds)].slice(0, 3).join("\n        ")}` : ""}`);
  } finally {
    fs.writeFileSync(target, original);
  }
}
