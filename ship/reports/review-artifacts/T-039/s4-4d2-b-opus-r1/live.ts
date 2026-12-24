/** What the person sees, second by second, in cases the tests do not hold. */
import { liveLines } from "../../projects/yaarian/scripts/phone-record-live.js";
import { newTrack, takeDump, type Track } from "../../projects/yaarian/scripts/phone-record.js";

const ON = { recording: "yes" as const, mode: "communication" as const, speakerOff: "yes" as const };
function phone(index: 1 | 2) {
  const track: Track = newTrack({ index, serial: "S", androidVersion: "14", apiLevel: "34", abi: "a" });
  track.samples.push({ at: 0, phone: 0, offset: { from: 0, to: 0 } });
  const later: Array<{ at: number; line: object }> = [];
  return {
    track,
    add: (at: number, line: object, seenAt = at) => void later.push({ at: seenAt, line: { stamp: at, arrived: seenAt, line: { v: 1, n: later.length + 1, t: at, why: null, ...line } } }),
    upTo: (now: number) => { for (const l of later.splice(0)) (l.at <= now ? track.lines.push(l.line as never) : later.push(l)); },
  };
}
type P = ReturnType<typeof phone>;
const ph = (p: P, at: number, name: string, c: number | null, seenAt?: number) => p.add(at, { k: "phase", p: name, c }, seenAt);
function play(name: string, phones: P[], until: number, dumps?: (now: number) => void) {
  console.log(`## ${name}`);
  const tell = liveLines(0);
  for (let now = 0; now <= until; now += 1000) {
    for (const p of phones) p.upTo(now);
    dumps?.(now);
    for (const line of tell(phones.map((p) => p.track), now)) console.log(`${String(now / 1000).padStart(4)} s  ${line}`);
  }
}
const longCall = (p: P) => {
  ph(p, 3_000, "ready", null); ph(p, 10_000, "connected", 1);
  for (let t = 15_000; t < 60_000; t += 5_000) p.add(t, { k: "reading", c: 1, energy: t / 1000 });
  ph(p, 60_000, "ended", 1);
};

{ // Healthy.
  const [a, b] = [phone(1), phone(2)];
  for (const p of [a, b]) { longCall(p); ph(p, 80_000, "connected", 2); ph(p, 100_000, "ended", 2); }
  ph(a, 100_200, "blocked", 2);
  play("healthy", [a, b], 130_000);
}
{ // Phone 2's log reader is out from 70 s; its lines of the second call never arrive before the message.
  const [a, b] = [phone(1), phone(2)];
  for (const p of [a, b]) longCall(p);
  ph(a, 80_000, "connected", 2); ph(a, 100_000, "ended", 2); ph(a, 100_200, "blocked", 2);
  ph(b, 80_000, "connected", 2, 150_000); ph(b, 100_000, "ended", 2, 150_000);
  play("phone 2: log not read from 70 to 150 s", [a, b], 160_000, (now) => {
    takeDump(b.track, { from: now, to: now + 50 }, now >= 70_000 && now < 150_000 ? { failed: "no answer" } : ON);
  });
}
{ // The sound stands still at 15; one reading does not know its energy.
  const [a, b] = [phone(1), phone(2)];
  for (const p of [a, b]) {
    ph(p, 3_000, "ready", null); ph(p, 10_000, "connected", 1);
    for (let t = 15_000; t <= 100_000; t += 5_000) p.add(t, { k: "reading", c: 1, energy: p === a && t === 65_000 ? null : 15 });
  }
  play("no sound after 15 s, one energy not known at 65 s on phone 1", [a, b], 100_000);
}
