/** A healthy end: phone 2 hears of the Block a moment after phone 1's "blocked". What is the person told, second by second? */
import { liveLines } from "../../projects/yaarian/scripts/phone-record-live.js";
import { newTrack, type Track } from "../../projects/yaarian/scripts/phone-record.js";

function phone(index: 1 | 2): Track {
  const track = newTrack({ index, serial: "S", androidVersion: "14", apiLevel: "34", abi: "a" });
  track.samples.push({ at: 0, phone: 0, offset: { from: 0, to: 0 } });
  return track;
}
const phases = (track: Track, ...all: Array<[number, string, number]>) => {
  for (const [t, p, c] of all) track.lines.push({ stamp: t, arrived: t, line: { v: 1, n: track.lines.length + 1, t, k: "phase", p, c, why: null } } as never);
};

let alarms = 0;
const LATER = [100, 300, 600, 900, 1_500];
const STARTS = 10;
for (const later of LATER) {
  for (let start = 0; start < 1_000; start += 1_000 / STARTS) {
    const [one, two] = [phone(1), phone(2)];
    phases(one, [10_000, "connected", 1], [60_000, "ended", 1], [80_000, "connected", 2], [100_000, "ended", 2], [100_200, "blocked", 2]);
    phases(two, [10_000, "connected", 1], [60_000, "ended", 1], [80_000, "connected", 2], [100_200 + later, "ended", 2]);
    const tell = liveLines(0);
    const said: string[] = [];
    for (let now = 103_000 + start; now < 125_000; now += 1_000) said.push(...tell([one, two], now).filter((line) => !line.startsWith("Call")).map((line) => `${now / 1000} s ${line}`));
    if (said.some((line) => line.includes("Not complete"))) alarms += 1;
    if (later === 900 && start === 0) console.log(said.join("\n"));
  }
  console.log(`phone 2 ended ${later} ms after "blocked": so far ${alarms} false alarms`);
}
