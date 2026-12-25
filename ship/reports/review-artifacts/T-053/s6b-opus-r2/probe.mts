// Single cases and time. Prints escapes and numbers only. The sweep over all code points: sweep.mts.
import { MARK, framed } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const esc = (s: string): string =>
  JSON.stringify(s).replace(/[^\x20-\x7e]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);
const show = (name: string, text: string, width = 80): void => {
  const lines = framed(text, width);
  console.log(name, `(${lines.length} lines) =>`, lines.slice(0, 4).map((l) => esc(l).slice(0, 170)).join(" | "));
};
show("interlinear only", "\ufffa\ufffa");
show("null notehead only", "\u{1d159}");
show("8 marks, FFFA, 8 marks", "a" + "\u0301".repeat(8) + "\ufffa" + "\u0301".repeat(8));
show("joiner between 8 and 9", "a" + "\u0301".repeat(8) + "\u200d\u200c\u0301\u200d\u0628");
show("joiners alone behind 8", "a" + "\u0301".repeat(8) + "\u200d\u0628");
show("one line, gap of spaces", "a" + " ".repeat(99_000) + "b");
show("one space line between", "a\n \nb");
show("joiners between", "a\n\u200d\u200c\u200d\nb");
const same = [
  "\u06a9\u06cc\u200c\u0628\u0648\u0631\u0688 \u0645\u06cc\u06ba", "\u0600\u0661\u0662", "\u06dd\u06f1",
  "\u0628\u0650\u0633\u0652\u0645\u0650 \u0627\u0644\u0644\u0651\u064e\u0647\u0650",
  "\u0928\u092e\u0938\u094d\u0924\u0947 \u0926\u094b\u0938\u094d\u0924", "\u0915\u094d\u200d\u0937\u093f",
  "\u1112\u1161\u11ab\u1100\u1173\u11af", "\u2764\ufe0f\u200d\u{1f525}", "\u{1f44d}\u{1f3fd}", "\u{1f1f5}\u{1f1f0}",
  "1\ufe0f\u20e3", "\u{1f9d1}\u{1f3fd}\u200d\u2764\ufe0f\u200d\u{1f48b}\u200d\u{1f9d1}\u{1f3fb}", "  two  spaces  ",
];
for (const s of same) if (framed(s, 80).join("") !== MARK + s) console.log("CHANGED", esc(s));
const hindi = "\u0928\u092e\u0938\u094d\u0924\u0947 \u0926\u094b\u0938\u094d\u0924 ".repeat(20);
const parts = framed(hindi, 40);
console.log("Hindi", [...hindi].length, "signs, lines at 40:", parts.length, "whole", parts.map((l) => l.slice(2)).join("") === hindi);
for (const [name, unit] of Object.entries({ jamo: "\u1161", space: " ", breakSpace: "\n ", joiner: "\u200d", small: "\ufe50", marks: "\u0301\u200d" })) {
  const t = performance.now();
  framed(unit.repeat(100_000 / unit.length) + "x", 80);
  console.log("ms", name, Math.round(performance.now() - t));
}
