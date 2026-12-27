// How long framed() takes for one text, unchanged and with each square: 1,000 characters is the longest the staff command shows.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { loadavg } from "node:os";

import { faults } from "./faults.mjs";

const source = readFileSync(new URL("../../projects/yaarian/services/backend/src/staff/clean-text.ts", import.meta.url), "utf8");
const signs = { a: "a", newline: "\n", acute: "\u0301", zwj: "\u200d", rlo: "\u202e", half: "\ud800", hangul: "\u1100", flag: "\u{1f1f5}" };
const squares = [undefined, ...Object.keys(faults).filter((id) => id.startsWith("sq-"))];
console.log(`load ${loadavg()[0].toFixed(1)}; ms for 1,000 and for 4,000 UTF-16 units (second run of 1,000)`);
for (const id of squares) {
  let text = source;
  for (const [from, to] of id ? faults[id].edits["staff/clean-text.ts"] : []) {
    if (text.split(from).length !== 2) throw new Error(`not exactly once: ${from}`);
    text = text.replace(from, () => to);
  }
  const { framed } = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(text))}`);
  const time = (shown) => {
    const from = performance.now();
    framed(shown, 80);
    return performance.now() - from;
  };
  const row = Object.entries(signs).map(([name, sign]) => {
    const thousand = sign.repeat(1000 / sign.length);
    time(thousand);
    const small = time(thousand);
    // 4,000 more characters are enough to see how it grows, and a square ends in seconds.
    return `${name} ${small.toFixed(1)}/${time(sign.repeat(4000 / sign.length)).toFixed(1)}`;
  });
  console.log(`${id ?? "unchanged"}: ${row.join("  ")}`);
}
