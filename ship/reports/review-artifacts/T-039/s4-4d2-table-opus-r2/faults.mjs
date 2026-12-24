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
  ["age of the last reading always 0", SHOW, "`${sec(to - times.at(-2)!)} s before it`", "`0.0 s before it`"],
  ["age of the last dump always 0", SHOW, "`${sec(tap.to - inside.at(-1)!.to)} s before it`", "`0.0 s before it`"],
  ["no mark: no dump before the tap", SHOW, "!dumps.kept && ", "false && "],
  ["no mark: no reading before the tap", SHOW, "[!readings.kept && ", "[false && "],
  ["no mark: transport other than tcp 17881", SHOW, "others.length > 0 && ", "false && "],
  ["no mark: fewer than 48 known", SHOW, "known.length < 48 && ", "false && "],
  ["no mark: speaker on", SHOW, "speaker > 0 && ", "false && "],
  ["no mark: no recording during the call", SHOW, "off > 0 && `call ${c}: ${off} dumps", "false && `call ${c}: ${off} dumps"],
  ["no mark: other sound mode in the call", SHOW, "other > 0 && ", "false && "],
  ["no mark: dumps in the call not understood", SHOW, "unread > 0 && `call ${c}: ${unread} dumps were", "false && `call ${c}: ${unread} dumps were"],
  ["no mark: first off too late or never", SHOW, "!off ? `call ${c}: the microphone was not seen off", "!off ? false && `call ${c}: the microphone was not seen off"],
  ["no mark: nobody looked after the tap", SHOW, "!unseen.kept && ", "false && "],
  ["no mark: microphone not on before the tap", SHOW, 'before.at(-1)?.audio.recording !== "yes" && ', "false && "],
  ["no mark: no block stands", SHOW, "late && !last?.blockStands", "false"],
  ["no mark: a call still open at the server", SHOW, "(late ? open.map", "(false ? open.map"],
  ["no mark: neither local nor remote", SHOW, "...words,", ""],
  ["no mark: port mappings lost", SHOW, "[seen.portsLost.length > 0 && ", "[false && "],
  ["'lost' ordinary although the bytes stood", SHOW, ' && rose("bytesUp") && rose("bytesDown")', ""],
  ["'lost' ordinary at any time after the tap", SHOW, 'closedByTap(call, tap, b) === "PASS" && ', ""],
  ["complete after 5 s", LIVE, "AFTER_END_MS = 15_000", "AFTER_END_MS = 5_000"],
  ["complete with one ended call", LIVE, "numbers.size < 2", "numbers.size < 1"],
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
