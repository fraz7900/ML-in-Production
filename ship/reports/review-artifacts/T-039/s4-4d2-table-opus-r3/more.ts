/** Round 3: the records that the sweep pointed to, each with its table, and two corrections. From projects/yaarian. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { showRecord } from "../../projects/yaarian/scripts/phone-show.js";
import { drop, readings, type Line } from "../../projects/yaarian/scripts/phone-world.js";
import { phase, recordOf, run } from "./records.js";

const END = 345_000;
const BLOCK = 412_000;
const row = (created: number, state = "ended") => ({ state, created, accepted: created + 5_000 });

export const more: Record<string, () => string> = {
  // The server ended the long call at 318 s; both phones talk on until End is tapped at 345 s.
  "U-server-ended-the-long-call-27s-before-End": () => recordOf(run(21, (r) => { r.server.find((f) => f.t === 345_300)!.t = 318_000; })),
  "V-server-ended-the-second-call-18s-before-Block": () => recordOf(run(22, (r) => {
    r.server.splice(-1, 0, { ...r.server.at(-1)!, t: 394_000, blocks: 0 });
  })),
  "W-both-connections-dead-9s-before-End-then-remote": () => recordOf(run(104, (r) => {
    for (const p of r.phones) {
      const held = readings(p).filter((l) => l.t < END - 9_500).at(-1)!;
      for (const l of readings(p)) if (l.t >= held.t) Object.assign(l, { bytesUp: held.bytesUp, bytesDown: held.bytesDown, energy: held.energy });
    }
  })),
  "X-no-reading-of-phone-2-for-10s-then-remote": () => recordOf(run(104, (r) => drop(r.phones[1], (l: Line) => l.k === "reading" && l.c === 1 && l.t > END - 9_500 && l.t < END))),
  // The same record with "lost" is noticed.
  "Y-as-X-but-lost": () => recordOf(run(104, (r) => {
    drop(r.phones[1], (l: Line) => l.k === "reading" && l.c === 1 && l.t > END - 9_500 && l.t < END);
    r.phones[1].lines.find((l) => l.k === "phase" && l.p === "ended" && l.c === 1)!.why = "lost";
  })),
  "Z-a-count-fell-once": () => recordOf(run(23, ({ phones: [one] }) => { for (const l of readings(one).slice(30)) l.bytesDown = (l.bytesDown as number) - 90_000; })),
  // A call accepted and lost before the long one, and the server still has the LONG call at the end.
  "AA-lost-call-first-and-the-server-never-ended-the-long-one": () => recordOf(run(24, (r) => {
    for (const [i, p] of r.phones.entries()) {
      p.lines = p.lines.map((l) => (typeof l.c === "number" ? { ...l, c: l.c + 1 } : l));
      p.lines.push(phase(18_000, i ? "ringing" : "calling", 1), phase(21_000, "connecting", 1), phase(27_000, "ended", 1, "lost"));
      p.calls = { main: 2, block: 3 };
    }
    r.server = r.server.map((f) => ({ ...f, rows: f.t < 20_000 ? [] : [row(18_000), ...f.rows.map((x) => (x.created === 30_300 && f.t > END ? { ...x, state: "accepted" } : x))] }));
  })),
};
void BLOCK;

const out = join(dirname(fileURLToPath(import.meta.url)), "out");
mkdirSync(out, { recursive: true });
for (const [name, make] of Object.entries(more)) {
  const text = make();
  writeFileSync(join(out, `${name}.json`), text);
  const lines = showRecord(text);
  const cut = lines.indexOf("");
  writeFileSync(join(out, `${name}.hint.txt`), `${lines.slice(cut + 1).join("\n")}\n`);
  const kept = lines.slice(0, cut).filter((l) => /!!|looked until {2}call 1|3 sound|energy|1 calls|5 End|6 Block|last readings|^Server|^Phone/.test(l));
  console.log(`##### ${name}\n${kept.join("\n")}\n   HINT ${lines.at(-1)}\n`);
}
