// Deliberate faults, one at a time, in the copy under m/scripts. GREEN: no test notices. Argument: "show" or "rules".
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "m");
const SHOW = "phone-show.ts";
const VERDICT = "phone-verdict.ts";
const RULES = "phone-rules-call.ts";
const FACT = "phone-fact.ts";
const MARKS = "rules.flatMap(({ rule, open }) => open.map(";
const show = [
  ["none", SHOW, "", ""],
  ["rule marks: only the first of each rule", SHOW, MARKS, "rules.flatMap(({ rule, open }) => open.slice(0, 1).map("],
  ["rule marks: none about phone 2", SHOW, MARKS, 'rules.flatMap(({ rule, open }) => open.filter((o) => !o.startsWith("phone 2")).map('],
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => [`rule marks: none for rule ${n}`, SHOW, MARKS, `rules.filter((r) => r.rule !== ${n}).flatMap(({ rule, open }) => open.map(`]),
  ["no mark: lines of a call without a time", SHOW, "if (unplaced) return [`!! no rule is judged", "if (unplaced) return []; if (unplaced) return [`!! no rule is judged"],
  ["every line without a time counts", SHOW, "line.c !== null && !placed(at)", "!placed(at)"],
  ["no mark: no reading before the tap", SHOW, "[!readings.kept && ", "[false && "],
  ["no mark: no dump before the tap", SHOW, "!dumps.kept && ", "false && "],
  ["no mark: lines lost, long call", SHOW, "long > LIMIT.lost && ", "false && "],
  ["no mark: lines lost, call with Block", SHOW, "short > LIMIT.lost && ", "false && "],
  ["no mark: the log was not read", SHOW, "return part([`  reading    ${says}`], [says]);", "return part([`  reading    ${says}`]);"],
  ["no mark: lines placed only to more than 1.5 s", SHOW, "widestLine !== null && widestLine > 1.5 && ", "false && "],
  ["no mark: energy stands", SHOW, "!!since && since.most > LIMIT.stand && ", "false && "],
  ["no mark: a count fell in the call with Block", SHOW, "short.c !== long.c ? fallen", "false ? fallen"],
  ["no mark: lost and the bytes stood", SHOW, "[stood && ", "[false && "],
  ["no mark: nobody looked after the tap", SHOW, "!unseen.kept && ", "false && "],
  ["no mark: port mappings lost", SHOW, "[seen.portsLost.length > 0 && ", "[false && "],
  ["a stand measured from the reading that shows the rise", SHOW, "rise.b - rises[i]!.a", "rise.b - rises[i]!.b"],
  ["age of the last reading always 0", SHOW, "`${sec(to - times.at(-2)!)} s before it`", "`0.0 s before it`"],
  ["age of the last dump always 0", SHOW, "`${sec(tap.to - inside.at(-1)!.to)} s before it`", "`0.0 s before it`"],
  ["energy beside the hear tap left out", SHOW, "`+${sec(line.t - start)} s (${then})`", "`+${sec(line.t - start)} s`"],
];
const rules = [
  ["1824: ended before the tap is no fault", VERDICT, "took && took.to < 0 ? fail(", "false ? fail("],
  ["1824: an end across the tap is no question", VERDICT, "took && took.from < 0 ? unknown(", "false ? unknown("],
  ["1825: another sound mode after the tap", VERDICT, 'after.some((d) => d.audio.mode === "other") ? unknown(', "false ? unknown("],
  ["1823: lost with a reading 15 s old is ordinary", FACT, "age > SILENT_BEFORE_TAP_MS ?", "age > 15_000 ?"],
  ["1823: lost with a reading 8.5 s old is ordinary", FACT, "age > SILENT_BEFORE_TAP_MS ?", "age > 8_500 ?"],
  ["1829: a third connected call", RULES, "connected.size > 2", "false"],
  ["1829: a lost call between", RULES, "if (lostBetween) ", "if (false) "],
  ["1826e: stopped in a call", RULES, "if (stopped) ", "if (false) "],
  ["1826d: connected twice", RULES, "if (connected && connects.some(", "if (false && connects.some("],
  ["1826b: a call that the server does not know", VERDICT, "(said.missing?.includes(which)", "(false"],
  ["1826c: tapped on both phones", VERDICT, "tappers !== 1 || ", ""],
  ["next call within 10 s", VERDICT, "next < until ? unknown(", "false ? unknown("],
];
const chosen = process.argv[2] === "rules" ? rules : show;
for (const [name, file, from, to] of chosen) {
  const path = join(root, "scripts", file);
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(path, text.replace(from, () => to));
  const run = spawnSync("node", ["--import", "tsx", "--test", "scripts/phone-show.test.ts", "scripts/phone-rows.test.ts", "scripts/phone-record-live.test.ts"], { cwd: root, encoding: "utf8", timeout: 60_000 });
  writeFileSync(path, text);
  const failed = /^(?:#|ℹ) fail (\d+)/m.exec(run.stdout)?.[1];
  console.log(`${run.status === 0 ? "GREEN" : "red  "}  fail ${failed}  ${name}`);
}
