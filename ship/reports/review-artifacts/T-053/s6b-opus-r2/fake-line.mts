// F-T-053-176: prints a framed text whose wide signs are counted as one column.
// Run it in a terminal of 80 columns; the second screen line has no mark.
import { MARK, framed } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const kinds: Record<string, string> = { small: "\ufe50", hexagram: "\u4dc0", tangut: "\u{17000}", control: "\u4e00" };
const sign = kinds[process.argv[2] ?? "small"]!;
const lines = framed(sign.repeat(39) + "no open reports", 80);
console.log(lines.join("\n"));
console.log("lines given:", lines.length, "all marked:", lines.every((l) => l.startsWith(MARK)));
