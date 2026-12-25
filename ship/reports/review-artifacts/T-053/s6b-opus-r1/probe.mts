// Prints escapes and numbers only, never the signs themselves.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MARK, framed } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const esc = (s: string): string =>
  JSON.stringify(s).replace(/[^\x20-\x7e]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);
const show = (name: string, text: string, width = 80): void =>
  console.log(name, "=>", framed(text, width).slice(0, 5).map(esc).join(" | "));

// 1. every code point alone, and in pairs with the dangerous ones
const bad = /[\p{Cc}\p{Cs}\u2028\u2029\p{Bidi_Control}]/u;
const hidden = /(?!\u200c|\u200d|\ufe0e|\ufe0f)\p{Default_Ignorable_Code_Point}/u;
const partners = [0x1b, 0x9b, 0x0a, 0x0d, 0x85, 0x2028, 0x202e, 0xd83d, 0xde00, 0x200d, 0x301, 0xe0041, 0x61, 0x628];
const faults: string[] = [];
const counted: Record<string, number> = {};
for (let cp = 0; cp <= 0x10ffff; cp += 1) {
  const sign = String.fromCodePoint(cp);
  const texts = [sign];
  if (cp < 0x3100 || (cp >= 0xd800 && cp < 0xe000) || (cp >= 0xfe00 && cp < 0x10000) || (cp >= 0xe0000 && cp < 0xe0200))
    for (const p of partners) texts.push(sign + String.fromCodePoint(p), String.fromCodePoint(p) + sign);
  for (const text of texts) {
    const lines = framed(text, 24);
    const unmarked = lines.some((l) => !l.startsWith(MARK)) && !(lines.length === 1 && lines[0] === "(no text)");
    if (unmarked || lines.some((l) => bad.test(l) || hidden.test(l))) faults.push(esc(text));
  }
  if (/[\p{L}\p{N}\p{P}\p{S}\p{Zs}\p{Cf}]/u.test(sign) && !hidden.test(sign)) {
    const first = framed(sign.repeat(60), 24)[0]!.slice(MARK.length);
    counted[cp] = 22 / Math.max(1, [...first].length);
  }
}
console.log("sweep faults", faults.length, faults.slice(0, 5));
writeFileSync(fileURLToPath(new URL("./counted.json", import.meta.url)), JSON.stringify(counted));

// 2. single cases
show("joiners only", "\u200d\u200c\u200d");
show("space only", " \t ");
show("blank lines with a space", "a" + "\n ".repeat(6) + "\nb");
show("braille blank lines", "a" + "\n\u2800".repeat(4) + "\nb");
show("marks at the start", "\u20dd\u0301".repeat(3));
show("8 marks, U+FFFA, 8 marks", "a" + "\u0301".repeat(8) + "\ufffa" + "\u0301".repeat(8));
show("joiner behind the 9th mark", "a" + "\u0301".repeat(9) + "\u200d\u0628");
show("typed notes", "(9 empty lines)\n<+3 marks>\n<U+202E>");
const same = [
  "\u06a9\u06cc\u200c\u0628\u0648\u0631\u0688", "\u0600\u0661\u0662\u0663", "\u06dd\u06f1\u06f2",
  "\u0915\u094d\u200d\u0937\u093f \u0c15\u0c4d\u0c37\u0c4d\u0c2e", "\u0e01\u0e33\u0e49", "\u0f66\u0f92\u0fb2\u0f74\u0f56",
  "\u2764\ufe0f\u200d\u{1f525}", "\u{1f3f3}\ufe0f\u200d\u{1f308}", "\u{1f44d}\u{1f3fd}", "\u{1f1f5}\u{1f1f0}", "1\ufe0f\u20e3",
  "\u{1f9d1}\u{1f3fd}\u200d\u2764\ufe0f\u200d\u{1f48b}\u200d\u{1f9d1}\u{1f3fb}",
];
for (const s of same) if (framed(s, 80).join("") !== MARK + s) console.log("CHANGED", esc(s));
const word = "\u0628\u0627\u062a".repeat(5000);
console.log("long word whole", framed(word, 40).map((l) => l.slice(2)).join("") === word);

// 3. time
const kinds: Record<string, string> = {
  marks: "\u0301", "letter and 9 marks": "a" + "\u0301".repeat(9), "joined emoji": "\u{1f468}\u200d", breaks: "\n",
  "break and space": "\n ", tags: "\u{e0041}", joiners: "\u200d", "number signs": "\u0600", jamo: "\u1100",
  "indic conjunct": "\u0915\u094d", flags: "\u{1f1f5}", "crlf": "\r\n", controls: "\u001b", halves: "\ud83d",
};
for (const [name, unit] of Object.entries(kinds)) {
  const times = [50_000, 100_000].map((n) => {
    const text = unit.repeat(Math.floor(n / unit.length));
    const t = performance.now();
    framed(text, 80);
    return Math.round(performance.now() - t);
  });
  console.log("time ms 50k/100k", name, times.join("/"), "lines", framed(unit.repeat(Math.floor(1e5 / unit.length)), 80).length);
}
