// Review scratch, round 3: breaks one line of the last pass at a time in a COPY and says whether the slices' own tests notice.
// Usage: node mutate.cjs <0|1>  (two halves side by side, copy0 and copy1, one jest worker each)
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const half = Number(process.argv[2]);
const copy = path.join(__dirname, `copy${half}`);
const jest = path.resolve(__dirname, "../../projects/yaarian/node_modules/.bin/jest");
const CP = "dev/callPanel.ts", HC = "dev/HarnessCall.tsx", CH = "dev/CallHarness.tsx", PA = "dev/pairing.ts", HR = "dev/harnessReport.ts", HS = "dev/harnessStats.ts";
const all = [
  ["1141 Call offered while a block is on its way", CP, "free && blocking === 0 && ", "free && "],
  ["1141 a block that worked does not say refused", CP, '        if (result === "ok") refused = true;\n', ""],
  ["1141 older answers count again", CP, "    if (mine <= known) return;\n", ""],
  ["1141 the count of blocks never falls", CP, "        blocking -= 1;\n", ""],
  ["1141 a failed block does not ask anew", CP, '        if (result === "ok") refused = true;\n        void refresh(true);\n', '        if (result === "ok") refused = true;\n'],
  ["1144 the read is never cancelled", CP, "setTimeout(() => cancel.abort(), READ_LIMIT_MS)", "setTimeout(() => undefined, READ_LIMIT_MS)"],
  ["1144 two reads at once", CP, "    if (reading) {\n      again ||= newer;\n      return;\n    }\n", ""],
  ["1144 no new read after an old one", CP, "      again ||= newer;\n", ""],
  ["the panel does not give blockPeer back", CP, "        if (controller.blockPeer === counted) controller.blockPeer = blockPeer;\n", ""],
  ["1266 the button never comes back", CP, "heardAt !== null && heardAt < ASK_AGAIN_SECONDS && seconds! >= ASK_AGAIN_SECONDS", "false"],
  ["1266 the question is not on the screen", HC, "{view.askAgain ? <Text>{HEAR_AGAIN_TEXT}</Text> : null}", "{null}"],
  ["1266 the button stays away though asked", HC, "view.heard && !view.askAgain", "view.heard"],
  ["1261 End on this phone is remote", HR, "      endedHere = true;\n      original.hangUp", "      original.hangUp"],
  ["1261 endedHere stays for the next call", HR, "        endedHere = false;\n", ""],
  ["1261 no last reading", HR, "        reading(call, connectedAt); // once at the end\n", ""],
  ["1262 a short drop writes connecting", HR, ' || (next === "connecting" && connectedAt !== null)', ""],
  ["1264 a failed reading leaves the report", HR, "        .catch(() => UNREAD)\n", ""],
  ["1264 an unreadable entry is skipped", HS, 'throw new Error("unreadable")', "return"],
  ["1265 the teardown writes a tap", HR, 'if (!closing) tap("end");', 'tap("end");'],
  ["1265 finish is not given back", HR, "      if (runtime !== undefined && finish !== undefined) runtime.finish = finish;\n", ""],
  ["the report does not give the actions back", HR, "      Object.assign(controller, original);\n", ""],
  ["1263 an error in between does not count anew", PA, "refusals = refusal === null ? 0 : refusals + 1;", "refusals = refusal === null ? refusals : refusals + 1;"],
  ["1263 an answer in between does not count anew", PA, "        refusals = 0;\n", ""],
  ["1267 the address is on the screen again", CH, "the test screen only works when the phone command on the computer starts it", "the test screen only talks to http://127.0.0.1:3000"],
  ["2b no line for the Block tap", HR, '      tap("block");\n', ""],
  ["2b no line for blocked", HR, '      if (result === "ok") phase("blocked");\n', ""],
  ["1246 the energy from a field that does not exist", HS, '"totalAudioEnergy"', '"audioEnergyTotal"'],
  ["1246 receiving read from the sending connection", HS, "subscriber === undefined ? sending : await entries(subscriber)", "sending"],
  ["1246 a wrong port", HS, "port: selected.remotePort", "port: 1"],
  ["1246 a failed Start writes no line", CH, "    if (error === null) return;\n", "    if (error !== undefined) return;\n"],
];

const run = () => spawnSync(jest, ["--config", `../copy${half}.jest.json`, "--forceExit", "-t", "^(?!.*a release holds nothing)", "t039-s4"], { cwd: copy, encoding: "utf8", timeout: 40_000 });
const control = run();
if (control.status !== 0) {
  console.log(`STOP: the unchanged copy is red\n${control.stdout}${control.stderr}`.slice(0, 3_000));
  process.exit(1);
}
console.log("control: green");
for (const [index, [name, file, from, to]] of all.entries()) {
  if (index % 2 !== half) continue;
  const target = path.join(copy, file);
  const original = readFileSync(target, "utf8");
  if (!original.includes(from)) {
    console.log(`NOT APPLIED  ${name}`);
    continue;
  }
  writeFileSync(target, original.replace(from, () => to));
  const result = run();
  writeFileSync(target, original);
  const failed = [...`${result.stdout}${result.stderr}`.matchAll(/^  ● (.+)$/gm)].map((match) => match[1]).filter((line) => line !== "Console");
  const said = result.status === null ? "NO RESULT (time limit)" : result.status === 0 ? "GREEN (not noticed)" : "red";
  console.log(`${said}  ${name}${failed.length ? `  <- ${[...new Set(failed)].slice(0, 2).join(" | ").slice(0, 150)}` : ""}`);
}
