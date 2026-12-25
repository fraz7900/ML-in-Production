// Is anything lost, broken apart or endless at small widths? Prints only numbers and names.
import { MARK, MIN_WIDTH, columnsOf, framed } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const wide = (s: string): number => [...s].reduce((sum, c) => sum + columnsOf(c), 0);
const samples: Record<string, string> = {
  urdu: "\u0645\u06cc\u06ba \u0622\u067e \u0633\u06d2 \u0628\u0627\u062a \u06a9\u0631\u0646\u0627 \u0686\u0627\u06c1\u062a\u0627 \u06c1\u0648\u06ba\u06d4 \u0646\u06c1\u06cc\u06ba\u200c\u06c1\u06d2\u060c \u0634\u06a9\u0631\u06cc\u06c1\u061f",
  urduForms: "\ufef3\ufeee\ufee7\ufbfe \ufdfa \ufdf2",
  hindi: "\u092e\u0948\u0902 \u0906\u092a\u0938\u0947 \u092c\u093e\u0924 \u0915\u0930\u0928\u093e \u091a\u093e\u0939\u0924\u093e \u0939\u0942\u0901\u0964 \u0915\u094d\u0937\u0947\u0924\u094d\u0930 \u0936\u094d\u0930\u0940 \u20b9500",
  quotes: "\u201cHello\u201d \u2013 it\u2019s fine\u2026 \u2022 5\u20ac",
  family: "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200d\u{1f466}",
  kissTones: "\u{1f469}\u{1f3fd}\u200d\u2764\ufe0f\u200d\u{1f48b}\u200d\u{1f468}\u{1f3ff}",
  heart: "\u2764\ufe0f",
  flag: "\u{1f1f5}\u{1f1f0}",
  keycap: "1\ufe0f\u20e3",
};
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
for (const [name, sample] of Object.entries(samples)) {
  let lost = 0;
  let tooWide = 0;
  let split = 0;
  let most = 0;
  for (let width = MIN_WIDTH; width <= 80; width += 1) {
    const text = "ab".slice(0, width % 3) + sample.repeat(30);
    const lines = framed(text, width).map((l) => l.slice(MARK.length));
    if (lines.join("") !== text) lost += 1;
    if (lines.some((l) => wide(l) > width - MARK.length)) tooWide += 1;
    const ends = new Set([...segmenter.segment(text)].map((g) => g.index));
    let at = 0;
    for (const l of lines.slice(0, -1)) { at += l.length; if (!ends.has(at)) split += 1; }
  }
  for (const g of segmenter.segment(sample)) most = Math.max(most, wide(g.segment));
  console.log(name, { columns: wide(sample), widestLetter: most, lost, tooWide, split });
}
console.log("urdu at 24:", framed(samples.urdu, 24).length, "lines; at 80:", framed(samples.urdu, 80).length);
const worst: Record<string, string> = {
  joinedForever: "\u{1f468}\u200d".repeat(33_333), hearts: "\u2764\ufe0f".repeat(50_000), selectors: "\ufe0f".repeat(99_999) + "a",
  marks: "\u0301".repeat(100_000), conjuncts: "\u0915\u094d".repeat(50_000), dingbats: "\u2776".repeat(100_000),
};
for (const [name, text] of Object.entries(worst)) {
  const from = performance.now();
  const lines = framed(text, MIN_WIDTH);
  console.log(name, lines.length, "lines", Math.round(performance.now() - from), "ms",
    "widest", Math.max(...lines.map((l) => wide(l.slice(2)))));
}
