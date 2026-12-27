import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const mobile = resolve("projects/yaarian/apps/mobile");
const profile = resolve(mobile, "src/screens/ProfileScreen.tsx");
const asked = resolve(mobile, "src/viewmodel/askedRequests.ts");
const clear = "currentNotice === FRIENDSHIP_NOTICE || currentNotice === SENT_REQUEST_TEXT";
const accept = "setNotice((currentNotice) => currentNotice === CONFLICT_NEUTRAL_TEXT ? currentNotice : FRIENDSHIP_NOTICE);";
const faults = [
  ["220-sticky-friendship", profile, clear, "currentNotice === SENT_REQUEST_TEXT", "220: ending a friendship"],
  ["221-sticky-failure", profile, accept,
    'setNotice((currentNotice) => currentNotice === null || currentNotice === SENT_REQUEST_TEXT || currentNotice === ASKED_YOU_TEXT || currentNotice === "Friend request sent." ? FRIENDSHIP_NOTICE : currentNotice);',
    "221: an accepted request"],
  ["200-no-pending-timestamp", asked, "noteConfirmation(doneAt, api, id, readSeq);",
    "void readSeq;", "200: an older empty read"],
  ["220-clear-refused-send", profile, clear,
    "currentNotice === CONFLICT_NEUTRAL_TEXT || " + clear, "220: a neutral reply"],
  ["200-stamp-pending-on-arrival", asked, "noteConfirmation(doneAt, api, id, readSeq);",
    "noteConfirmation(doneAt, api, id, bump(api));", "200: a newer empty read can undo a pending confirmation"],
  ["200-lower-timestamp", asked, "Math.max(readSeq, map.get(id) ?? 0)", "readSeq", "200: a late older confirmation"],
  ["200-stamp-friend-on-arrival", asked, "noteConfirmation(friendDoneAt, api, id, readSeq);",
    "noteConfirmation(friendDoneAt, api, id, bump(api));", "200: a newer empty read can undo a accepted confirmation"],
];

for (const [name, path, clean, faulty, testName] of faults) {
  const original = readFileSync(path, "utf8");
  if (original.split(clean).length !== 2) throw new Error("Expected one edit for " + name);
  const mark = "F9 fault loaded: " + name;
  const mutated = original.replace(clean, faulty) + "\nconsole.warn(" + JSON.stringify(mark) + ");\n";
  let result;
  try {
    writeFileSync(path, mutated);
    result = spawnSync(process.execPath, [
      "../../node_modules/jest/bin/jest.js", "--no-cache", "--runInBand", "--runTestsByPath",
      "__tests__/f9ProfileLines.test.ts", "--testNamePattern", testName,
    ], { cwd: mobile, encoding: "utf8" });
  } finally {
    writeFileSync(path, original);
  }
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  writeFileSync(resolve("data/f9", name + ".log"), output);
  if (result.status !== 1 || !output.includes(mark) || !output.includes("● " + testName) || !output.includes("expect(received)")) {
    throw new Error("Missing the expected assertion or load mark for " + name);
  }
  console.log(name + " — loaded and failed the expected assertion");
}
