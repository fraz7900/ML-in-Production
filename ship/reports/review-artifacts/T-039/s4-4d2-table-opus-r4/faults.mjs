// Deliberate faults in the copy under m/scripts, one at a time. GREEN: no test notices. "candidate" is no fault but the
// rule that I propose for 1901, 1902 and 1903. Run from anywhere: node faults.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "m");
const SHOW = "phone-show.ts";
const VERDICT = "phone-verdict.ts";
const faults = [
  ["none", VERDICT, "", ""],
  ["before the first call: up to \"connected\" instead of the first line", VERDICT, "to: phases[0]?.at.from ?? -Infinity", 'to: phases.find(({ line }) => line.k === "phase" && line.p === "connected")?.at.from ?? -Infinity'],
  ["before the first call: not looked at", VERDICT, "{ from: moment(-Infinity), to: phases[0]?.at.from ?? -Infinity },", ""],
  ["between the calls: not looked at", VERDICT, "to: second ? nextCall(phone, phone.calls.main) : -Infinity", "to: -Infinity"],
  ["between the calls: up to \"connected\"", VERDICT, "to: second ? nextCall(phone, phone.calls.main) : -Infinity", "to: second ? second.at.from : -Infinity"],
  ["after Block: not looked at", VERDICT, "{ from: released(phone.calls.block), to: nextCall(phone, phone.calls.block) },", ""],
  ["perhaps on is no question", VERDICT, "return perhaps ? [unknown(", "return false ? [unknown("],
  ["a second call that never connected is judged too", VERDICT, "second ? nextCall(phone, phone.calls.main) : -Infinity", "nextCall(phone, phone.calls.main)"],
  ["the same call within 300 s", SHOW, "const SAME_CALL_MS = 30_000", "const SAME_CALL_MS = 300_000"],
  ["the same call within 1.5 s", SHOW, "const SAME_CALL_MS = 30_000", "const SAME_CALL_MS = 1_500"],
  ["the furthest call within 30 s", SHOW, "toSorted((a, b) => apart(a) - apart(b))[0]", "toSorted((a, b) => apart(b) - apart(a))[0]"],
];
for (const [name, file, from, to] of faults) {
  const path = join(root, "scripts", file);
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(path, text.replace(from, () => to));
  const run = spawnSync("node", ["--import", "tsx", "--test", "scripts/phone-show.test.ts", "scripts/phone-rows.test.ts"], { cwd: root, encoding: "utf8", timeout: 60_000 });
  writeFileSync(path, text);
  const failed = /^(?:#|ℹ) fail (\d+)/m.exec(run.stdout)?.[1];
  console.log(`${run.status === 0 ? "GREEN" : "red  "}  fail ${failed}  ${name}`);
}
