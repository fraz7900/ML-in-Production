/** Makes records with the program's own test world and prints the table; the hint goes to a file of its own. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { newTrack, recordText, takeDump, takeServerRead, type Server } from "../../projects/yaarian/scripts/phone-record.js";
import { showRecord } from "../../projects/yaarian/scripts/phone-show.js";
import { CLOCK, OFF, ON, dumpsIn, find, good, readings, type World } from "../../projects/yaarian/scripts/phone-world.js";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "out");
mkdirSync(out, { recursive: true });

function recordOf(world: World, asked = 445_000, api = "34", blocks = 1): any {
  const tracks = world.phones.map((phone, i) => {
    const track = newTrack({ index: (i + 1) as 1 | 2, serial: "SERIAL", androidVersion: api === "34" ? "14" : "11", apiLevel: api, abi: "arm64-v8a" });
    track.uid = 10_234;
    track.samples.push({ at: 0, phone: 0, offset: { from: 0, to: 0 } }, { at: CLOCK * 2, phone: CLOCK * 2, offset: { from: 0, to: 0 } });
    for (const [n, line] of [...phone.lines].sort((a, b) => a.t - b.t).entries()) {
      track.lines.push({ stamp: CLOCK + line.t, arrived: CLOCK + line.t, line: { v: 1, n: n + 1, ...line, ...(line.k === "phase" ? { why: line.why ?? null } : {}) } as never });
    }
    for (const { from, to, audio } of phone.dumps) takeDump(track, { from, to }, audio);
    track.readers.push({ from: CLOCK, to: CLOCK + 450_000, lines: phone.lines.length, end: "ended by us" });
    return track;
  });
  const server: Server = { reason: "not read yet", lastRead: null, changes: [] };
  const call = (at: number, state = "ended") => ({ state, created_at: new Date(CLOCK + at), accepted_at: new Date(CLOCK + at + 1_000) });
  const read = (t: number, rows: object[], b: number) => { if (t <= asked) takeServerRead(server, { from: CLOCK + t, to: CLOCK + t + 10 }, rows as never, b); };
  read(5_000, [], 0);
  read(12_000, [call(9_000, "accepted")], 0);
  read(317_000, [call(9_000)], 0);
  read(402_000, [call(9_000), call(399_000, "accepted")], 0);
  read(432_000, [call(9_000), call(399_000)], blocks);
  read(445_000, [call(9_000), call(399_000)], blocks);
  return JSON.parse(recordText({ startWall: 0, start: 0, commit: "abc1234", proof: "b", tracks, server, now: CLOCK * 2, nowWall: CLOCK * 2 }, "ended by hand"));
}

const cases: Record<string, () => any> = {
  "1-good": () => recordOf(good(7)),
  // Energy flat for the last 40 s, silence still sends bytes.
  "2-sound-died-40s": () => {
    const w = good(7);
    for (const r of readings(w.phones[1]!)) if (r.t > 275_000) r.energy = 265;
    return recordOf(w);
  },
  "3-cable-20s": () => {
    const w = good(7);
    const [one] = w.phones;
    for (const p of w.phones) for (const r of readings(p)) if (r.t > 150_000 && r.t < 172_000) Object.assign(r, { bytesUp: 14_000, bytesDown: 14_000, energy: 140 });
    dumpsIn(one!, 150_000, 170_000, null);
    const rec = recordOf(w);
    rec.phones[0].dumps.push({ from: 1150, to: 1170, failed: "no answer", times: 80 });
    rec.phones[0].portsLost.push(1175.2);
    rec.phones[0].log.readers = [{ from: 1000, to: 1150, lines: 40, end: "cable" }, { from: 1171, to: 1450, lines: 60, end: "ended by us" }];
    return rec;
  },
  // The app stops writing readings 50 s before End: no number is missing.
  "4-readings-stop-50s-before-End": () => {
    const w = good(7);
    const p = w.phones[1]!;
    p.lines = p.lines.filter((l) => !(l.k === "reading" && l.c === 1 && l.t > 265_000));
    return recordOf(w);
  },
  // A healthy run with energies of the size in the locked line format's example (0.0132 at 5 s).
  "5-good-real-energy": () => {
    const w = good(7);
    for (const p of w.phones) for (const c of [1, 2]) for (const r of readings(p, c)) r.energy = Number(((r.s as number) * 0.00264).toFixed(4));
    return recordOf(w);
  },
  // Off 1.5 s after End, on again from 2.5 to 4.6 s, then off.
  "6-on-again-within-5s": () => {
    const w = good();
    dumpsIn(w.phones[0]!, 317_400, 319_400, ON);
    return recordOf(w);
  },
  // The app says its microphone is off in the call with Block.
  "7-mic-off-in-call-2": () => {
    const w = good(7);
    for (const r of readings(w.phones[0]!, 2)) r.mic = false;
    return recordOf(w);
  },
  // 296.5 s to the End tap, "ended" 4 s later.
  "8-296s-to-tap": () => {
    const w = good();
    for (const p of w.phones) {
      p.lines = p.lines.filter((l) => !(l.k === "reading" && l.c === 1 && l.t > 306_500));
      for (const l of p.lines) if (l.c === 1 && l.b === "end") l.t = 306_500; else if (l.c === 1 && l.p === "ended") l.t = 310_500;
      dumpsIn(p, 310_400, 330_000, OFF);
    }
    return recordOf(w);
  },
  // No dump for 20 s before the Block tap.
  "9-no-look-before-block": () => {
    const w = good(7);
    dumpsIn(w.phones[0]!, 409_000, 430_000, null);
    return recordOf(w);
  },
  // Android 11: recording is read, mode and speaker are not reported.
  "10-android-11": () => {
    const w = good(7);
    for (const p of w.phones) dumpsIn(p, 0, 450_000, { mode: "unknown", speakerOff: "unknown" });
    return recordOf(w, 445_000, "30");
  },
  // The database was last read before the Block tap.
  "11-server-last-read-early": () => recordOf(good(7), 405_000),
  // Limits just missed: 297.96 s and 299.96 s to "ended"; ended 5.04 s after the tap.
  "12-rounding": () => {
    const w = good();
    const [one, two] = w.phones;
    for (const p of w.phones) p.lines = p.lines.filter((l) => !(l.k === "reading" && l.c === 1 && l.t > 304_900));
    find(one!, "end").t = 304_920; find(one!, "ended").t = 309_960;
    find(two!, "connected").t = 12_000; find(two!, "ended").t = 309_960;
    return recordOf(w);
  },
  // The counts fall in the middle of the call and grow on from there.
  "14-counts-fall": () => {
    const w = good(7);
    for (const r of readings(w.phones[1]!)) if ((r.s as number) >= 150) Object.assign(r, { bytesDown: (r.s as number) * 100 - 14_900, energy: (r.s as number) - 149 });
    return recordOf(w);
  },
  // Four lines lost before the first call, none in a call.
  "13-lost-outside-calls": () => {
    const rec = recordOf(good(7));
    for (const l of rec.phones[0].lines) l.line.n += 5;
    rec.phones[0].lines.unshift({ at: { from: 1005, to: 1005 }, line: { v: 1, n: 1, t: 5000, k: "phase", p: "start", c: null, why: null } });
    return rec;
  },
};

const only = process.argv.slice(2);
for (const [name, make] of Object.entries(cases)) {
  if (only.length && !only.some((o) => name.startsWith(`${o}-`))) continue;
  const text = JSON.stringify(make());
  writeFileSync(join(out, `${name}.json`), text);
  const lines = showRecord(text);
  const cut = lines.indexOf("");
  writeFileSync(join(out, `${name}.hint.txt`), lines.slice(cut + 1).join("\n") + "\n");
  console.log(`##### ${name}\n${lines.slice(0, cut).join("\n")}\n`);
}
