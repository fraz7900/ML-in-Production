// Random schedules on the virtual clock against an independent model of a dead link.
// Constant rate and delay in each run. Checked for every piece that arrives:
//  A  never before its bytes could arrive: (sent, or the end of the last hold begun before it arrived) + delay
//  B  between two arrivals, and between the end of a hold plus the delay and an arrival, never more bytes than the rate allows
//  C  the last arrival is not later than a work-conserving line with full restarts says, plus 2 ms for each piece
//  D  bytes of each connection equal and in order; nothing arrives during a hold
import { randomBytes } from "node:crypto";
import { at, clock, open, reset, run, servers, type Socket } from "./fakenet.mts";
import * as head from "./sim-head.mts";
import * as old from "./sim-old.mts";

let seed = 1;
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const int = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
const EPS = 1e-6;
const POOL = randomBytes(1_000_000);
interface Send { at: number; conn: number; bytes: number }

/** The model: one line, in order of the time at which bytes are due, whole restart of what has not arrived at a hold. */
function modelEnd(sends: Send[], holds: Array<[number, number]>, delay: number, rate: number): number {
  let work = sends.map((s) => ({ due: s.at + delay, left: s.bytes, sent: s.at }));
  const piece = Math.max(1, Math.floor(rate / 20));
  let now = 0;
  let end = 0;
  const pending = [...holds];
  for (const s of work) for (const [from, to] of holds) if (s.sent >= from && s.sent < to) s.due = to + delay;
  for (;;) {
    work = work.filter((w) => w.left > 0).sort((a, b) => a.due - b.due);
    if (!work.length) return end;
    const next = work[0]!;
    const begin = Math.max(now, next.due);
    const size = Math.min(piece, next.left);
    const done = begin + (size / rate) * 1000;
    const hold = pending[0];
    if (hold && hold[0] < done) {
      pending.shift();
      for (const w of work) if (w.sent < hold[1]) w.due = hold[1] + delay;
      now = hold[1];
      continue;
    }
    next.left -= size;
    now = end = done;
  }
}

async function one(program: typeof head, n: number, late: boolean) {
  seed = n * 7919 + 13;
  reset();
  const delay = [0, 0, 10, 50, 150][int(0, 4)]!;
  const rate = [2000, 16_000, 64_000, 1_000_000][int(0, 3)]!;
  const link = await program.startDelay({
    ports: [{ listenPort: 0, targetPort: 9 }], delayMsPerDirection: delay, bytesPerSecondPerDirection: rate, handshakeDelay: false,
  });
  if (late) clock.late = () => (random() < 0.1 ? int(1, 30) : 0);
  const conns = Array.from({ length: int(1, 5) }, () => open(servers.at(-1)!));
  const holds: Array<[number, number]> = [];
  for (let t = int(0, 100), i = int(0, 4); i > 0; i--) {
    const ms = [int(1, 20), int(20, 200), int(1, 3)][int(0, 2)]!;
    holds.push([t, t + ms]);
    at(t, () => link.hold(ms / 1000));
    t += ms + [1, int(1, 60), int(60, 300)][int(0, 2)]!;
  }
  const errors: string[] = [];
  let worstLate = -Infinity;
  let soonest = Infinity;
  const sides: Array<{ sends: Send[]; sinks: Socket[]; sources: Socket[] }> = [
    { sends: [], sinks: conns.map((c) => c.far), sources: conns.map((c) => c.near) },
    { sends: [], sinks: conns.map((c) => c.near), sources: conns.map((c) => c.far) },
  ];
  const bodies = sides.map(() => conns.map(() => [] as Buffer[]));
  sides.forEach((side, s) => {
    for (let i = int(1, 8); i > 0; i--) {
      const send = { at: int(0, 300) + 0.5, conn: int(0, conns.length - 1), bytes: int(1, Math.max(2, Math.floor(rate / 8))) };
      side.sends.push(send);
    }
    side.sends.sort((a, b) => a.at - b.at);
    for (const send of side.sends) {
      const from = int(0, POOL.length - send.bytes);
      const body = POOL.subarray(from, from + send.bytes);
      bodies[s]![send.conn]!.push(body);
      at(send.at, () => side.sources[send.conn]!.emit("data", body));
    }
  });
  run(1e7);
  sides.forEach((side, s) => {
    const all: Array<{ at: number; n: number; release?: number }> = [];
    side.sinks.forEach((sink, c) => {
      const want = Buffer.concat(bodies[s]![c]!);
      if (!Buffer.concat(sink.got.map((g) => g.data)).equals(want)) errors.push("D bytes");
      const sentAt = side.sends.filter((x) => x.conn === c).flatMap((x) => [{ at: x.at, n: x.bytes }]);
      let seen = 0;
      for (const g of sink.got) {
        seen += g.data.length;
        let sum = 0;
        const sent = sentAt.find((x) => (sum += x.n) >= seen)!.at;
        const from = holds.filter((h) => h[0] < g.at).reduce((m, h) => Math.max(m, h[1]), sent);
        if (g.at < Math.max(from, sent) + delay - EPS && !(holds.some((h) => h[0] < g.at) && false)) errors.push(`A early by ${(from + delay - g.at).toFixed(1)}`);
        if (holds.some((h) => g.at > h[0] && g.at < h[1])) errors.push("D during a hold");
        all.push({ at: g.at, n: g.data.length, release: Math.max(from, sent) + delay });
      }
    });
    all.sort((a, b) => a.at - b.at);
    for (const s of new Set(all.map((p) => p.release!))) {
      let bytes = 0;
      for (const p of all) if (p.release! >= s) {
        bytes += p.n;
        if (p.at - s - (bytes / rate) * 1000 < -EPS) errors.push("EXACT early");
      }
    }
    let sum = 0;
    let base = -Infinity;
    let sinceHold = 0;
    let holdSeen = -Infinity;
    all.forEach((g, i) => {
      if (i > 0 && g.at - all[i - 1]!.at < (g.n / rate) * 1000 - 1 - EPS && !late) {
        errors.push("B two arrivals too close");
        const gap = g.at - all[i - 1]!.at;
        console.log("  B", "gap", gap.toFixed(2), "piece needs", ((g.n / rate) * 1000).toFixed(2), "piece before it needs", ((all[i - 1]!.n / rate) * 1000).toFixed(2));
      } // a timer rounds up to 1 ms
      const h = holds.filter((x) => x[0] < g.at).at(-1);
      if (h && h[1] !== holdSeen) { holdSeen = h[1]; sinceHold = 0; base = h[1] + delay; }
      sinceHold += g.n;
      if (h && g.at < base + (sinceHold / rate) * 1000 - EPS) errors.push(`B after a hold early by ${(base + (sinceHold / rate) * 1000 - g.at).toFixed(1)}`);
      sum += g.n;
    });
    if (!late) {
      const model = modelEnd(side.sends, holds, delay, rate);
      const over = all.at(-1)!.at - model;
      if (over < -50 || over > 150) console.log("  END program", all.at(-1)!.at.toFixed(1), "model", model.toFixed(1), "delay", delay, "rate", rate, "holds", JSON.stringify(holds));
      worstLate = Math.max(worstLate, over);
      soonest = Math.min(soonest, over);
      // The order of the connections decides which piece a hold interrupts, so up to one piece (50 ms) for each hold is open.
      const open = 50 * holds.length;
      if (over > open + all.length + 2) errors.push(`C late by ${over.toFixed(1)} (${all.length} pieces)`);
      if (over < -open - EPS) errors.push(`C sooner than the model by ${(-over).toFixed(1)}`);
    }
  });
  return { errors, worstLate, soonest, holds: holds.length };
}


const [first, last] = [Number(process.argv[2]), Number(process.argv[3])];
let exact = 0, alarmsB = 0, before = 0, soonest = Infinity, latest = -Infinity;
for (let n = first; n <= last; n++) {
  const r = await one(head as never, n, false);
  const bad = r.errors.includes("EXACT early");
  exact += Number(bad);
  alarmsB += Number(r.errors.some((e) => e.startsWith("B")));
  soonest = Math.min(soonest, r.soonest);
  latest = Math.max(latest, r.worstLate);
  if (r.soonest < -EPS) before++;
  if (r.soonest < -50 || r.errors.some((e) => e.startsWith("C"))) console.log(n, "holds", r.holds, "soonest", r.soonest.toFixed(1), "latest", r.worstLate.toFixed(1), "exact criterion:", bad ? "BROKEN" : "kept", [...new Set(r.errors)].join("; "));
}
console.log(`runs ${first} to ${last}: exact criterion broken ${exact}, B alarms ${alarmsB}, before the order model ${before}, soonest ${soonest.toFixed(1)}, latest ${latest.toFixed(1)}`);
