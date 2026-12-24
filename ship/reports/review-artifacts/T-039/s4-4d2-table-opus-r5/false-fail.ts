/**
 * Which 3 phase lines of ONE call, lost on ONE phone of a good run, make rule 7 FAIL, at either head? Every choice of up
 * to 3 of the call's lines other than readings, without a ring and with an unanswered one before, between or after.
 */
import { evidenceOf as oldOf } from "./old/scripts/phone-show.js";
import { phoneVerdict as oldVerdict } from "./old/scripts/phone-verdict.js";
import { evidenceOf as newOf } from "../../projects/yaarian/scripts/phone-show.js";
import { phoneVerdict as newVerdict } from "../../projects/yaarian/scripts/phone-verdict.js";
import type { Line } from "../../projects/yaarian/scripts/phone-world.js";
import { phase, recordOf, run } from "./records.js";

const RINGS = { none: 0, first: 17_000, between: 361_500, last: 429_000 } as const;
const choices = <T>(items: T[], n: number): T[][] => (n === 0 ? [[]] : items.flatMap((x, i) => choices(items.slice(i + 1), n - 1).map((rest) => [x, ...rest])));
for (const [where, t] of Object.entries(RINGS)) {
  const c = where === "first" ? 1 : where === "between" ? 2 : 3;
  const base = JSON.parse(recordOf(run(41, (r) => {
    if (t) for (const [i, p] of r.phones.entries()) {
      p.lines = p.lines.map((l) => (typeof l.c === "number" && l.c >= c ? { ...l, c: l.c + 1 } : l)) as Line[];
      p.lines.push(phase(t, i ? "ringing" : "calling", c), phase(t + 4_000, "ended", c, "missed"));
    }
  })));
  const long = where === "first" ? 2 : 1;
  const block = where === "first" || where === "between" ? 3 : 2;
  let tried = 0;
  const count = { old: 0, new: 0 };
  for (const phone of [0, 1]) for (const call of [long, block]) {
    const lines = base.phones[phone].lines;
    const own = lines.filter((e: any) => e.line.c === call && e.line.k !== "reading");
    for (const n of [1, 2, 3]) for (const gone of choices<any>(own, n)) {
      tried += 1;
      const record = { ...base, phones: base.phones.map((p: any, i: number) => (i === phone ? { ...p, lines: lines.filter((e: any) => !gone.includes(e)) } : p)) };
      const was = oldVerdict(oldOf(record as never)).rules[7]!;
      const is = newVerdict(newOf(record as never));
      if (was.verdict === "FAIL") count.old += 1;
      if (is.rules[7]!.verdict !== "FAIL") continue;
      count.new += 1;
      console.log(`ring ${where}, phone ${phone + 1}, call ${call}, lost ${gone.map((e) => e.line.p ?? `tap ${e.line.b}`).join(" ")}: ${is.rules[7]!.open.map((o) => o.split("; next")[0]).join(" | ")}; rule 0 ${is.rules[0]!.verdict}; before: ${was.verdict}`);
    }
  }
  console.log(`ring ${where}: ${tried} choices; rule 7 FAIL at d2abdbac ${count.old}, at 7fe603b4 ${count.new}`);
}
