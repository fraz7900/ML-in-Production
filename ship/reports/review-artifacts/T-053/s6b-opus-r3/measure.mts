// Runs INSIDE a tmux pane of 80 columns. Prints the first framed line of each unit and asks where the
// cursor stands. A fault: the line takes more columns than columnsOf adds up to (not only more than the width).
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MARK, columnsOf, framed } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const WIDTH = 40;
const cps = (s: string): string => [...s].map((c) => c.codePointAt(0)!.toString(16)).join(" ");
const FIRE = "\u{1f525}";
const TAILS = ["", "\ufe0f", "\ufe0e", "\u20e3", "\ufe0f\u20e3", "\u200d", "\u200c", "\u0301", "\u0903",
  "\u{1f3fd}", "\u200d" + FIRE, "\ufe0f\u200d" + FIRE, "\u200d\u2642\ufe0f", "\u200d\ufe0f", "\ufe0f\ufe0f", "\u{1f1f5}"];
const units: string[] = [];
const bulk = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Tangut}\p{Co}\p{Cn}\p{Cs}\p{Cc}]/u;
for (let cp = 0x20; cp <= 0x10ffff; cp += 1) {
  const sign = String.fromCodePoint(cp);
  if (cp > 0x3400 && bulk.test(sign) && cp % 97 !== 0) continue;
  const all = cp < 0x3400 || (cp >= 0xfe00 && cp <= 0xffff) || /\p{Emoji}/u.test(sign);
  for (const tail of all ? TAILS : ["", "\ufe0f"]) units.push(sign + tail);
  if (all) units.push("a" + sign, FIRE + sign);
}
// Random mixtures of the signs that change the width of their neighbours.
const pool = [..."a1#\u00a9\u00ae\u203c\u2049\u2014\u20b9\u2764\u261d\u270c\u26f9\u200d\u200c\ufe0f\ufe0e\u20e3\u0301\u0903",
  ..."\u094d\u0915\u0937\u06cc\u0644\u0627\u1100\u1161\u11a8\uac00\u4e00\ufe20\u20d0\u0e33\u0eb3 ",
  "\u{1f1f5}", "\u{1f1f0}", "\u{1f3fd}", FIRE, "\u{1f468}"];
let seed = 7;
const next = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
for (let i = 0; i < 60_000; i += 1)
  units.push("x" + Array.from({ length: 2 + next(9) }, () => pool[next(pool.length)]!).join(""));

const faults: string[] = [];
let done = 0;
let buffer = "";
let wake = (): void => {};
process.stdin.setRawMode(true);
process.stdin.on("data", (d) => { buffer += d.toString("latin1"); wake(); });
const part = Number(process.argv[2]);
const mine = units.filter((_, at) => at % 6 === part);
for (let i = 0; i < mine.length; i += 100) {
  const lines = mine.slice(i, i + 100).map((u) => framed(u.repeat(20), WIDTH)[0]!);
  process.stdout.write(lines.map((l) => "\u001b[2J\u001b[1;1H" + l + "\u001b[6n").join(""));
  let replies: RegExpMatchArray[] = [];
  while ((replies = [...buffer.matchAll(/\[(\d+);(\d+)R/g)]).length < lines.length)
    await new Promise<void>((r) => { wake = r; });
  buffer = "";
  replies.forEach((m, k) => {
    const used = (Number(m[1]) - 1) * 80 + Number(m[2]) - 1;
    const counted = 2 + [...lines[k]!.slice(MARK.length)].reduce((sum, s) => sum + columnsOf(s), 0);
    if (used > counted || used > WIDTH) faults.push(`${cps(mine[i + k]!)}=${used}>${counted}`);
    done += 1;
  });
}
writeFileSync(fileURLToPath(new URL(`./measured-${part}.json`, import.meta.url)),
  JSON.stringify({ units: mine.length, done, faults: faults.length, first: faults.slice(0, 60) }));
process.exit(0);
