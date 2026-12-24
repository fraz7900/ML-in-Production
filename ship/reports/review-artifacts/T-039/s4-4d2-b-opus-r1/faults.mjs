// Deliberate faults, one at a time, in the copy under m/scripts; the two test files of the change must go red.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "m");
const SHOW = "phone-show.ts";
const LIVE = "phone-record-live.ts";
const faults = [
  ["none", SHOW, "", ""],
  ["rule 4 looks from connected, not 3 s later", SHOW, "connected.at.to + 3_000", "connected.at.to"],
  ["rule 4 hole ignores the ends", SHOW, "[{ from, to: from }, ...dumps, { from: to, to }]", "[...dumps]"],
  ["'late' counts from 9 s, not 5 s", SHOW, "tap.to + 5_000", "tap.to + 9_000"],
  ["off needs only recording no", SHOW, 'd.audio.recording === "no" && d.audio.mode === "normal"', 'd.audio.recording === "no"'],
  ["'late' never counts", SHOW, "on 5 to 10 s after: ${late.length}", "on 5 to 10 s after: 0"],
  ["rule 7 window 5 to 15 s", SHOW, "ended.at.to + 10_000", "ended.at.to + 5_000"],
  ["rule 7 microphone never on", SHOW, '(d) => d.audio.recording === "yes")}, not understood ${count(late', '() => false)}, not understood ${count(late'],
  ["microphone 'off' always 0", SHOW, "off in ${count(all, (r) => r.mic === false)}", "off in 0"],
  ["unknown energies hidden", SHOW, "not known in ${all.length - energy.length} readings", "not known in 0 readings"],
  ["unknown bytes hidden", SHOW, "unknown ? ` (${unknown} unknown)` : \"\"", "\"\""],
  ["transport: null counted as known", SHOW, "${known.length} of ${all.length} known", "${all.length} of ${all.length} known"],
  ["server answers count when read before", SHOW, "lastRead.from * 1000 > time", "lastRead.from > 0"],
  ["two calls: block row shows main", SHOW, 'callOf(stream, calls.block), tapOf("block"', 'callOf(stream, calls.main), tapOf("block"'],
  ["app started anew not said", SHOW, "THE APP WAS STARTED ANEW", ""],
  ["lines out of order not said", SHOW, "LINES OUT OF ORDER", ""],
  ["not understood in rule 4 hidden", SHOW, "not understood: ${count(inside, (d) => notRead(d) || d.audio.speakerOff === \"unknown\")}", "not understood: 0"],
  ["complete after 5 s", LIVE, "AFTER_END_MS = 15_000", "AFTER_END_MS = 5_000"],
  ["complete when one phone has ended", LIVE, "return tracks.every((track) => {", "return tracks.some((track) => {"],
  ["complete without a block", LIVE, 'if (!tracks.some((track) => phase(track, "blocked"))) return false;', ""],
  ["cable after one failed dump", LIVE, "GONE = 3", "GONE = 1"],
];
for (const [name, file, from, to] of faults) {
  const path = join(root, "scripts", file);
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(path, text.replace(from, () => to));
  const run = spawnSync("node", ["--import", "tsx", "--test", "scripts/phone-show.test.ts", "scripts/phone-record-live.test.ts"], { cwd: root, encoding: "utf8", timeout: 60_000 });
  writeFileSync(path, text);
  const failed = /^(?:#|ℹ) fail (\d+)/m.exec(run.stdout)?.[1];
  console.log(`${run.status === 0 ? "GREEN" : "red  "}  fail ${failed}  ${name}`);
}
