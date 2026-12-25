// Control for measure.mts, in the same kind of pane: ten of each sign, columns the terminal really gives.
// The four hand signs must measure 20, or measure.mts could not have found them.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { columnsOf } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const units = ["a", "\u2014", "\u203c", "\u203c\ufe0f", "\u00a9\ufe0f", "\u2190", "\u261d", "\u26f9", "\u270c", "\u270d", "\u2764\ufe0f", "\u4e00"];
let buffer = "";
process.stdin.setRawMode(true);
process.stdin.on("data", (d) => {
  buffer += d.toString("latin1");
  const replies = [...buffer.matchAll(/\[(\d+);(\d+)R/g)];
  if (replies.length < units.length) return;
  const rows = replies.map((m, k) => {
    const counted = [...units[k]!].reduce((sum, s) => sum + columnsOf(s), 0) * 10;
    return `${[...units[k]!].map((s) => s.codePointAt(0)!.toString(16)).join(" ")}: drawn ${Number(m[2]) - 1}, counted ${counted}`;
  });
  writeFileSync(fileURLToPath(new URL("./control.txt", import.meta.url)), rows.join("\n") + "\n");
  process.exit(0);
});
process.stdout.write(units.map((u) => "\u001b[2J\u001b[1;1H" + u.repeat(10) + "\u001b[6n").join(""));
