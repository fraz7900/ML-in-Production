// Runs INSIDE a tmux pane of 80 columns: prints each framed line (width 40) and asks the terminal
// where the cursor stands. A line that takes more than 40 columns is a fault. Result: measured.json.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { framed } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const WIDTH = 40;
const cps = (s: string): string => [...s].map((c) => c.codePointAt(0)!.toString(16)).join(" ");
const units: string[] = [];
const bulk = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Tangut}\p{Co}\p{Cn}\p{Cs}\p{Cc}]/u;
for (let cp = 0xa0; cp <= 0x10ffff; cp += 1) {
  const sign = String.fromCodePoint(cp);
  if (cp > 0x3400 && bulk.test(sign) && cp % 97 !== 0) continue;
  units.push(sign);
  if (cp < 0x3400) units.push(sign + "\ufe0f", "a" + sign);
  if (/\p{Emoji}/u.test(sign))
    units.push(sign + "\ufe0f", sign + "\ufe0e", sign + "\ufe0f\u20e3", sign + "\u20e3", sign + "\u{1f3fd}",
      sign + "\ufe0f\u200d\u{1f525}", sign + "\u200d\u2642\ufe0f", sign + "\u{1f1f5}");
}
for (const d of "0123456789#*") units.push(d + "\ufe0f\u20e3", d + "\u20e3", d + "\ufe0f");
units.push("\u1100\u1161\u11a8", "\u1161\u200d", "\u2764\u200d\u2764", "\u200d\u{1f525}", "\ufe0f", "\u20e3");
for (const [name, sign] of [["r1 small", "\ufe50"], ["r1 hexagram", "\u4dc0"], ["r1 tangut", "\u{17000}"]])
  units.push(sign!.repeat(2) + name);

const faults: string[] = [];
let done = 0;
let widest = 0;
let buffer = "";
let wake = (): void => {};
process.stdin.setRawMode(true);
process.stdin.on("data", (d) => { buffer += d.toString("latin1"); wake(); });
const BATCH = 100;
const part = Number(process.argv[2]);
const mine = units.filter((_, at) => at % 6 === part);
for (let i = 0; i < mine.length; i += BATCH) {
  const batch = mine.slice(i, i + BATCH);
  const out = batch.map((u) => "\u001b[2J\u001b[1;1H" + framed(u.repeat(44), WIDTH)[0]! + "\u001b[6n").join("");
  process.stdout.write(out);
  let replies: RegExpMatchArray[] = [];
  while ((replies = [...buffer.matchAll(/\[(\d+);(\d+)R/g)]).length < batch.length)
    await new Promise<void>((r) => { wake = r; });
  buffer = "";
  replies.forEach((m, k) => {
    const used = (Number(m[1]) - 1) * 80 + Number(m[2]) - 1;
    widest = Math.max(widest, used);
    if (used > WIDTH) faults.push(`${cps(batch[k]!)}=${used}`);
    done += 1;
  });
}
writeFileSync(fileURLToPath(new URL(`./measured-${part}.json`, import.meta.url)),
  JSON.stringify({ units: mine.length, done, widest, faults: faults.length, first: faults.slice(0, 80) }));
process.exit(0);
