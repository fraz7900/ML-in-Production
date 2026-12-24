/** Round 5: records of my own, shown by both heads. From projects/yaarian: node --import tsx ../../data/s4-4d2-table-opus-r5/mine5.ts */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { showRecord as oldShow } from "./old/scripts/phone-show.js";
import { showRecord as newShow } from "../../projects/yaarian/scripts/phone-show.js";
import { drop, dumpsIn, find, readings, type Line } from "../../projects/yaarian/scripts/phone-world.js";
import { phase, recordOf, run, tap, type Run } from "./records.js";

const END = 345_000;
const BLOCK = 412_000;
/** One more call that takes the number `c`, on both phones. */
const extra = (r: Run, c: 1 | 2, lines: (i: number) => Line[]) => {
  for (const [i, p] of r.phones.entries()) {
    p.lines = p.lines.map((l) => (typeof l.c === "number" && l.c >= c ? { ...l, c: l.c + 1 } : l)) as Line[];
    p.lines.push(...lines(i));
    p.calls = c === 1 ? { main: 2, block: 3 } : { main: 1, block: 3 };
  }
};
const lose = (phone: number, match: (l: any) => boolean) => (record: any) => {
  record.phones[phone].lines = record.phones[phone].lines.filter((e: any) => !match(e.line));
};
const missed = (r: Run, t = 360_500) => extra(r, 2, (i) => [phase(t, i ? "ringing" : "calling", 2), phase(t + 4_000, "ended", 2, "missed")]);
/** From `t` on the last known sent bytes stand; what was received is not known in the last two readings. */
const sendingDead = (receivedKnown: boolean) => (r: Run) => {
  const own = readings(r.phones[0]).filter((l) => l.t < END);
  const [held, ...last] = own.slice(-3);
  for (const l of last) Object.assign(l, { bytesUp: held!.bytesUp }, receivedKnown ? {} : { bytesDown: null, energy: null, down: null });
  const after = readings(r.phones[0]).at(-1)!;
  if (after.t > END) after.bytesUp = held!.bytesUp;
};

const records: Record<string, [builtIn: string, make: () => string]> = {
  "p1-short-accepted-call-wholly-lost": ["GOOD but for a third call, accepted for 5 s before the long one; all 3 lines of it (and no other) lost on phone 1", () => recordOf(run(31, (r) => {
    extra(r, 1, (i) => [phase(17_000, i ? "ringing" : "calling", 1), phase(20_000, "connecting", 1), phase(25_000, "ended", 1, "lost")]);
    for (const p of r.phones) dumpsIn(p, 21_000, 25_300, { recording: "yes" });
  }), lose(0, (l) => l.c === 1 && l.k === "phase"))],
  "p2-sending-dead-9s-received-not-known": ["phone 1 sends nothing more for the last two readings; what it received is not known there", () => recordOf(run(32, sendingDead(false)))],
  "p3-sending-dead-9s-received-known": ["as p2, but the received bytes are known and rise", () => recordOf(run(32, sendingDead(true)))],
  "p4-ring-between-then-3-lines-lost": ["GOOD; an unanswered ring between, then calling, connecting and connected of the call with Block lost on phone 1", () =>
    recordOf(run(33, (r) => missed(r)), lose(0, (l) => l.c === 3 && ["calling", "connecting", "connected"].includes(l.p)))],
  "p5-no-ring-3-lines-lost-of-Block": ["GOOD; calling, connecting and connected of the call with Block lost on phone 1", () =>
    recordOf(run(34), lose(0, (l) => l.c === 2 && ["calling", "connecting", "connected"].includes(l.p)))],
  "p6-ended-lost-and-on-20s-after-End": ["phone 2's microphone on from 14 s to 22 s after End; its 'ended' line lost", () =>
    recordOf(run(35, (r) => dumpsIn(r.phones[1], END + 14_000, END + 22_000, { recording: "yes" })), lose(1, (l) => l.c === 1 && l.p === "ended"))],
  "p7-on-after-a-ring-after-Block": ["phone 1's microphone on from the end of an unanswered ring after Block", () => recordOf(run(36, (r) => {
    for (const [i, p] of r.phones.entries()) p.lines.push(phase(428_000, i ? "calling" : "ringing", 3), phase(433_000, "ended", 3, "missed"));
    dumpsIn(r.phones[0], 433_500, 443_000, { recording: "yes" });
  }))],
  "p8-connecting-lost-and-on-while-ringing": ["phone 2's microphone on while the long call rings; 'connecting' lost", () =>
    recordOf(run(37, (r) => dumpsIn(r.phones[1], 30_700, 35_000, { recording: "yes" })), lose(1, (l) => l.c === 1 && l.p === "connecting"))],
  "p9-good-End-and-Block-on-phone-2": ["GOOD; both taps on phone 2", () => recordOf(run(38, ({ phones: [one, two] }) => {
    drop(one, (l) => l.b === "end");
    find(one, "ended").why = "remote"; find(one, "ended").t = END + 600; readings(one).at(-1)!.t = END + 615;
    find(two, "ended").why = "local"; two.lines.push(tap(find(two, "ended").t - 40, "end", 1));
  }))],
};
void BLOCK;
const out = join(dirname(fileURLToPath(import.meta.url)), "out");
mkdirSync(out, { recursive: true });
for (const [name, [builtIn, make]] of Object.entries(records)) {
  const text = make();
  writeFileSync(join(out, `${name}.json`), text);
  console.log(`\n##### ${name}\nBUILT IN: ${builtIn}`);
  for (const [head, show] of [["d2abdbac", oldShow], ["7fe603b4", newShow]] as const) {
    const lines = show(text);
    const table = lines.slice(0, lines.indexOf(""));
    const wanted = head === "7fe603b4" ? /^\s*!!|0 record|1 calls|last readings before the End|7 after|outside calls/ : /^\s*!!/;
    console.log(`  -- ${head} --${lines.at(-1)!.replace("  overall", " hint overall")}`);
    for (const l of table) if (wanted.test(l) && !l.startsWith("First")) console.log(`  ${l.slice(0, 250)}`);
  }
}
