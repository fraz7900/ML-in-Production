/** p9 put right (both taps on phone 2, phone 1 ends 0.4 s after it), and a "lost" at the Block tap with one reading. */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { showRecord } from "../../projects/yaarian/scripts/phone-show.js";
import { drop, dumpsIn, find, readings } from "../../projects/yaarian/scripts/phone-world.js";
import { recordOf, run, tap } from "./records.js";

const END = 345_000;
const [BLOCK, EARLY] = [412_000, 388_000];
const all: Record<string, (seed: number) => string> = {
  "p9-good-End-and-Block-on-phone-2": (s) => recordOf(run(s, ({ phones: [one, two] }) => {
    drop(one, (l) => l.b === "end");
    drop(two, (l) => l.k === "reading" && l.c === 1 && l.t > END);
    const ended = find(two, "ended");
    ended.why = "local";
    two.lines.push(tap(ended.t - 40, "end", 1));
    Object.assign(find(one, "ended"), { why: "remote", t: ended.t + 400 });
    readings(one).at(-1)!.t = ended.t + 415;
  })),
  "r-Block-after-8s-other-phone-lost": (s) => recordOf(run(s, (r) => {
    for (const p of r.phones) {
      drop(p, (l) => l.k === "reading" && l.c === 2 && l.t > EARLY && l.t < BLOCK);
      for (const l of p.lines) if (l.c === 2 && l.t >= BLOCK) l.t -= BLOCK - EARLY;
      dumpsIn(p, EARLY + 900, 445_000, { recording: "no", mode: "normal", speakerOff: "unknown" });
    }
    find(r.phones[0], "ended", 2).why = "lost";
    r.server.at(-1)!.t = EARLY + 300;
  })),
};
for (const [name, make] of Object.entries(all)) {
  writeFileSync(join(dirname(fileURLToPath(import.meta.url)), "out", `${name}.json`), make(38));
  const kinds = new Map<string, number>();
  for (let seed = 1; seed <= 40; seed++) {
    const marks = showRecord(make(seed)).filter((l) => /^\s*!!/.test(l)).map((l) => l.trim());
    for (const kind of marks.length ? marks : ["no mark"]) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  console.log(name, [...kinds]);
}
