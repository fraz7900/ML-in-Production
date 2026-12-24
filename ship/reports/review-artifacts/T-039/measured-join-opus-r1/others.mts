// What --show says for the other points that can look good, on records with the fault.
import { readFileSync, writeFileSync } from "node:fs";
import { showRecord } from "../../projects/yaarian/scripts/phone-show.ts";

const DIR = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039/s4-4d2-whole-astra-r1/";
const load = (name: string) => JSON.parse(readFileSync(`${DIR}${name}.json`, "utf8"));
const show = (name: string, r: any, keep: RegExp) => {
  writeFileSync(new URL(`${name}.json`, import.meta.url), JSON.stringify(r));
  console.log(`\n== ${name}`);
  for (const l of (showRecord(JSON.stringify(r)) as string[]).slice(1)) if (keep.test(l)) console.log("  ", l.slice(0, 330));
};
const readings = (p: any, c: number) => p.lines.filter((l: any) => l.line.k === "reading" && l.line.c === c);

// 1921: sent bytes stand at the End tap, received bytes not known there.
const up = load("H");
const last = readings(up.phones[0], 1).slice(-2);
last[1].line.bytesUp = last[0].line.bytesUp;
last[1].line.bytesDown = null;
show("sent-stand", up, /!!|overall|last readings before/);

// The good reading, but the sound energy stands in the last two readings only.
const quiet = load("H");
const q = readings(quiet.phones[0], 1).slice(-2);
q[1].line.energy = q[0].line.energy;
show("energy-stands-at-end", quiet, /!!|overall|last readings before/);

show("D-shown", load("D"), /!!|overall|energy /);
show("same-shown", load("same"), /!!|overall|0 record|reading/);
show("coverage-shown", load("coverage"), /!!|overall|outside calls/);
show("clock-shown", load("clock"), /drifted/);

// 1802: "blocked" with the number of call 1 on the phone that tapped Block in call 2.
const wrong = load("H");
const p = wrong.phones[0];
const n = p.lines.length + 1;
p.lines.push({ at: { from: 431.4, to: 431.49 }, stamp: 431.47, arrived: 431.49, line: { v: 1, n, t: 431470, k: "phase", p: "blocked", c: 1, why: null } });
p.log.readers[0].lines = n;
show("blocked-wrong-call", wrong, /!!|overall|0 record|6 Block|^Server|blocked/);
