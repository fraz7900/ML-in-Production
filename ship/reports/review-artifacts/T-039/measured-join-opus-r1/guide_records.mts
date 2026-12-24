// Records made from the reviewers' good record H.json: what the guide's steps, and small slips, give in the table.
import { readFileSync, writeFileSync } from "node:fs";
import { showRecord } from "../../projects/yaarian/scripts/phone-show.ts";

const H = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039/s4-4d2-whole-astra-r1/H.json";
type Row = any;
const base = () => JSON.parse(readFileSync(H, "utf8"));
const renumber = (r: Row) => {
  for (const p of r.phones) {
    p.lines.sort((a: Row, b: Row) => a.stamp - b.stamp);
    p.lines.forEach((l: Row, i: number) => { l.line.n = i + 1; l.line.t = Math.round(l.stamp * 1000); });
    p.log.readers[0].lines = p.lines.length;
  }
  return r;
};
const put = (l: Row, s: number) => { l.at = { from: s - 0.062, to: s + 0.025 }; l.stamp = s; l.arrived = s + 0.025; };
const row = (s: number, line: Row): Row => ({ at: { from: s - 0.062, to: s + 0.025 }, stamp: s, arrived: s + 0.025, line: { v: 1, n: 0, t: 0, ...line } });
const hears = (p: Row) => p.lines.filter((l: Row) => l.line.b === "hear");
const show = (name: string, r: Row, keep = /!!|overall|rule 3|rule 7|not clear|I hear|3 sound/i) => {
  renumber(r);
  writeFileSync(new URL(`${name}.json`, import.meta.url), JSON.stringify(r));
  const lines = showRecord(JSON.stringify(r)) as string[];
  console.log(`\n== ${name}`);
  for (const l of lines.slice(1)) if (keep.test(l) && !l.startsWith("First the lines")) console.log("  ", l.slice(0, 260));
};

// 1. The guide exactly: second hear tap at 4:35 to 4:50 on the call's clock (H has 4:50 after connected at 10 s).
show("guide-exact", base());

// 2. A person follows the screen: "Tap once more" comes back at 4:00; tapped at 4:04. End at 5:05 as in H, and at 5:15.
const early = base();
for (const p of early.phones) put(hears(p)[1], 10 + 244);
show("hear-at-4-04", early);

// 3. The same with only one of the two phones early.
const one = base();
put(hears(one.phones[1])[1], 10 + 244);
show("hear-at-4-04-one-phone", one);

// 4. The guide with a ring that nobody answered between the calls (60 s), as after a missed Accept.
const ring = base();
const end = 316;
for (const [i, p] of ring.phones.entries()) {
  for (const l of p.lines) if (l.line.c === 2) l.line.c = 3;
  p.lines.push(
    row(end + 16, { k: "phase", p: i === 0 ? "calling" : "ringing", c: 2, why: null }),
    row(end + 76, { k: "phase", p: "ended", c: 2, why: "missed" }),
  );
}
const at = (s: number) => ({ from: s, to: s + 0.01 });
const [none, live, ended, , blocked] = ring.server.changes;
const rungCall = { call: 2, state: "ringing", createdWall: end + 16, acceptedWall: null };
const second = (state: string) => ({ call: 3, state, createdWall: 398, acceptedWall: 399 });
ring.server.changes = [
  none, live, ended,
  { blockStands: false, at: { from: end + 15, to: end + 16.01 }, calls: [ended.calls[0], rungCall] },
  { blockStands: false, at: { from: end + 75, to: end + 76.01 }, calls: [ended.calls[0], { ...rungCall, state: "missed" }] },
  { blockStands: false, at: at(399.5), calls: [ended.calls[0], { ...rungCall, state: "missed" }, second("accepted")] },
  { ...blocked, calls: [ended.calls[0], { ...rungCall, state: "missed" }, second("ended")] },
];
show("ring-between", ring, /!!|overall|outside|rule 7|^Server|Both phones/i);

// 5. Block on the other phone than in H, as the guide has it (A ends, B blocks).
const b = base();
const [pa, pb] = b.phones;
const tap = pa.lines.find((l: Row) => l.line.b === "block");
pa.lines = pa.lines.filter((l: Row) => l !== tap);
pb.lines.push(tap);
for (const [p, why] of [[pa, "remote"], [pb, "local"]] as const) p.lines.findLast((l: Row) => l.line.p === "ended").line.why = why;
show("b-blocks", b);

// 6. Smaller known points that can look good.
const wrong = base(); // 1802: the word "blocked" written for call 1 while Block was tapped in call 2; server has no block.
wrong.server.changes.at(-1).blockStands = false;
show("no-block-on-server", wrong, /!!|overall|server|block/i);
