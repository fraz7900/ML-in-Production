// F-T-053-191 again: 39 signs and "no open reports", for a terminal of 80 columns (tmux).
import { MARK, framed } from "../../projects/yaarian/services/backend/src/staff/clean-text.ts";

const sign = String.fromCodePoint(Number.parseInt(process.argv[2]!, 16));
const lines = framed(sign.repeat(39) + "no open reports", 80);
console.log(lines.join("\n"));
console.log("lines given:", lines.length, "all marked:", lines.every((l) => l.startsWith(MARK)));
