/** Every known record, shown by both heads: which "!!" lines and verdicts differ. From projects/yaarian. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { showRecord as oldShow } from "./old/scripts/phone-show.js";
import { phoneVerdict as oldVerdict } from "./old/scripts/phone-verdict.js";
import { CASES as oldCases } from "./old/scripts/set-phone-show.js";
import { ROWS as oldRows } from "./old/scripts/set-phone-rows.js";
import { evidence as oldEvidence, good as oldGood } from "./old/scripts/phone-world.js";
import { showRecord as newShow } from "./new/scripts/phone-show.js";
import { phoneVerdict as newVerdict } from "./new/scripts/phone-verdict.js";
import { CASES as newCases } from "./new/scripts/set-phone-show.js";
import { ROWS as newRows } from "./new/scripts/set-phone-rows.js";
import { evidence as newEvidence, good as newGood } from "./new/scripts/phone-world.js";

const marks = (show: typeof newShow, text: string) => {
  try {
    const lines = show(text);
    const cut = lines.indexOf("");
    return lines.slice(0, cut < 0 ? undefined : cut).filter((l) => l.trim().startsWith("!!")).map((l) => l.trim());
  } catch (error) { return [`THROWS ${String(error).slice(0, 80)}`]; }
};
let seen = 0;
const compare = (name: string, text: string) => {
  seen += 1;
  const [a, b] = [marks(oldShow, text), marks(newShow, text)];
  const [gone, came] = [a.filter((l) => !b.includes(l)), b.filter((l) => !a.includes(l))];
  if (gone.length || came.length) console.log(`## ${name}\n${gone.map((l) => `   - ${l}`).join("\n")}${gone.length ? "\n" : ""}${came.map((l) => `   + ${l}`).join("\n")}`);
};
for (const [from, cases] of [["old set", oldCases], ["new set", newCases]] as const) for (const [name, make] of cases as Array<[string, () => string]>) compare(`${from}: ${name}`, make());
const at = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039";
for (const dir of ["s4-4d2-b-opus-r1", "s4-4d2-b-opus-r1/out", "s4-4d2-table-opus-r2/out", "s4-4d2-table-opus-r3", "s4-4d2-table-opus-r4/out"]) {
  if (!existsSync(join(at, dir))) { console.log("no", dir); continue; }
  for (const file of readdirSync(join(at, dir)).filter((f) => f.endsWith(".json")).sort()) compare(`${dir}/${file}`, readFileSync(join(at, dir, file), "utf8"));
}
console.log(`${seen} records shown`);

let rows = 0;
for (const [from, set, good, evidence] of [["old rows", oldRows, oldGood, oldEvidence], ["new rows", newRows, newGood, newEvidence]] as const) {
  for (const { what, change } of set as any[]) for (const seed of [undefined, 1, 2, 3]) {
    rows += 1;
    const world = good(seed) as any;
    change?.(world, world.phones[0], world.phones[1]);
    const made = evidence(world) as never;
    const [a, b] = [oldVerdict(made), newVerdict(made)];
    a.rules.forEach((rule, i) => {
      const now = b.rules[i]!;
      if (rule.verdict !== now.verdict) console.log(`${from}, seed ${seed}: ${what}: rule ${i} ${rule.verdict} -> ${now.verdict}: ${now.open.join(" | ").slice(0, 160)}`);
    });
  }
}
console.log(`${rows} rows judged`);
