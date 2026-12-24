// Deliberate faults in the copy new/scripts, one at a time. GREEN: no test notices. node faults5.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "new");
const [SHOW, VERDICT] = ["phone-show.ts", "phone-verdict.ts"];
const faults = [
  ["none", VERDICT, "", ""],
  ["from the ring on instead of connecting", VERDICT, 'line.p === "connecting" || line.p === "connected");\n    if (!first)', 'line.p === "calling" || line.p === "ringing" || line.p === "connecting" || line.p === "connected");\n    if (!first)'],
  ["lines lost before connected are no question", VERDICT, 'const lost = first.line.p === "connected"', 'const lost = false && first.line.p === "connected"'],
  ["lost before the very first line is no question", VERDICT, "|| (first.place === 0 && first.line.n > 1));", ");"],
  ["a call without connecting and connected is a ring", VERDICT, "return holed ?", "return false ?"],
  ["every ring is a question", VERDICT, "return holed ?", "return true ?"],
  ["without ended: closed at once", VERDICT, "{ from: from.to, to: Infinity };\n    return [{ c, from, to }]", "from;\n    return [{ c, from, to }]"],
  ["without the call with Block: no question", VERDICT, "if (!long || open.some", "if (true || open.some"],
  ["perhaps on is no question", VERDICT, "return perhaps ? [unknown(", "return false ? [unknown("],
  ["bytes: lost at the tap with too few readings is not marked", SHOW, "(bothKnown ? !rose : lostAtTap)", "(bothKnown ? !rose : false)"],
  ["bytes: unknown is marked again", SHOW, "(bothKnown ? !rose : lostAtTap)", "!rose"],
];
for (const [name, file, from, to] of faults) {
  const path = join(root, "scripts", file);
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(path, text.replace(from, () => to));
  const run = spawnSync("node", ["--import", "tsx", "--test", "--test-reporter=spec", "scripts/phone-show.test.ts", "scripts/phone-rows.test.ts"], { cwd: root, encoding: "utf8", timeout: 30_000 });
  writeFileSync(path, text);
  console.log(`${run.status === 0 ? "GREEN" : "red  "}  fail ${/^(?:#|ℹ) fail (\d+)/m.exec(run.stdout)?.[1]}  ${name}`);
}
