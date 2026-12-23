// Random schedules with changing settings on the virtual clock, against an exact criterion.
// For every piece that arrives: release = when it set out (sent, or the end of the last hold that began before it
// arrived; not before the handshake is over) + the delay valid then. A link with this rate can have carried the pieces
// exactly if for every release s and arrival t the bytes with release >= s and arrival <= t need no more than t - s
// (Horn's condition for one machine). No tolerance is needed and the order of the connections does not matter.
// Usage: feasible.mts <program> <holds|always> <runs>
//   holds: settings change only from just before a hold to its end; always: at any time (raises only count, see below)
import { randomBytes } from "node:crypto";
import { at, clock, open, reset, run, servers, type Socket } from "./fakenet.mts";

const [, , which = "head", mode = "holds", runsText = "2000"] = process.argv;
const program = await import(`./sim-${which}.mts`);
const RUNS = Number(runsText);
let seed = 1;
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const int = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
const pick = <T,>(list: T[]): T => list[int(0, list.length - 1)]!;
const POOL = randomBytes(1_000_000);
const EPS = 1e-6;
const RATES = [2000, 16_000, 64_000, 1_000_000, null];
const DELAYS = [0, 0, 10, 50, 150, 500];

interface Setting { at: number; delay: number; rate: number | null; shake: boolean }
interface Conn { near: Socket; far: Socket; openedAt: number; cutAt: number }
interface Send { at: number; body: Buffer }

async function one(n: number, late: boolean) {
  seed = n * 7919 + 13;
  for (let i = 0; i < 5; i++) random();
  reset();
  const first: Setting = { at: -1, delay: pick(DELAYS), rate: pick(RATES), shake: random() < 0.5 };
  const link = await program.startDelay({
    ports: [{ listenPort: 0, targetPort: 9 }], delayMsPerDirection: first.delay,
    bytesPerSecondPerDirection: first.rate, handshakeDelay: first.shake,
  });
  if (late) clock.late = () => (random() < 0.1 ? int(1, 30) : 0);
  const settings = [first];
  const server = servers.at(-1)!;
  const change = (time: number) => {
    const last = settings.at(-1)!;
    const next = { at: time, delay: random() < 0.5 ? pick(DELAYS) : last.delay, rate: random() < 0.7 ? pick(RATES) : last.rate, shake: random() < 0.8 ? last.shake : !last.shake };
    settings.push(next);
    at(time, () => link.set({ delayMsPerDirection: next.delay, bytesPerSecondPerDirection: next.rate, handshakeDelay: next.shake }));
  };
  const holds: Array<[number, number]> = [];
  for (let t = int(1, 200), i = int(1, 4); i > 0; i--) {
    const ms = pick([int(2, 20), int(20, 300), int(2, 4)]);
    if (mode === "always" && random() < 0.5) change(t - 0.7);
    if (random() < 0.4) change(t - 1e-4); // just before: nothing can be booked or arrive between
    holds.push([t, t + ms]);
    at(t, () => link.hold(ms / 1000));
    if (random() < 0.3) change(t + 1e-4); // at its start
    if (random() < 0.4) change(t + ms / 2 + 0.01); // during
    if (random() < 0.3) change(t + ms - 1e-4); // at its end
    t += ms + pick([1, int(1, 60), int(60, 600)]);
  }
  const conns: Conn[] = [];
  const count = int(1, 5);
  const sends: Send[][][] = [[], []];
  for (let c = 0; c < count; c++) {
    const conn = { openedAt: int(0, 200) + 0.3 + c / 100, cutAt: random() < 0.2 ? int(200, 700) + 0.4 : Infinity } as Conn;
    conns.push(conn);
    at(conn.openedAt, () => Object.assign(conn, open(server)));
    if (conn.cutAt < Infinity) at(conn.cutAt, () => conn.near.emit("error", new Error("reset")));
    for (const side of [0, 1]) {
      const list: Send[] = [];
      for (let i = int(0, 4); i > 0; i--) {
        const bytes = int(1, Math.max(2, Math.floor((first.rate ?? 100_000) / 8)));
        const from = int(0, POOL.length - bytes);
        list.push({ at: conn.openedAt + int(0, 500) + 0.2, body: POOL.subarray(from, from + bytes) });
      }
      list.sort((a, b) => a.at - b.at);
      for (const send of list) at(send.at, () => { if (clock.now < conn.cutAt) (side ? conn.far : conn.near).emit("data", send.body); });
      sends[side]![c] = list;
    }
  }
  run(1e8);
  const valid = (time: number) => settings.filter((s) => s.at < time).at(-1)!;
  const errors: string[] = [];
  let tight = Infinity; // smallest reserve in ms
  let pieces = 0;
  for (const side of [0, 1]) {
    const all: Array<{ release: number; at: number; n: number; out: number }> = [];
    conns.forEach((conn, c) => {
      const sink = side ? conn.near : conn.far;
      const list = sends[side]![c]!;
      const want = Buffer.concat(list.map((s) => s.body));
      const got = Buffer.concat(sink.got.map((g) => g.data));
      const whole = conn.cutAt === Infinity ? got.equals(want) : got.equals(want.subarray(0, got.length));
      if (!whole) errors.push("bytes differ");
      let seen = 0;
      for (const g of sink.got) {
        seen += g.data.length;
        let sum = 0;
        const send = list.find((s) => (sum += s.body.length) >= seen)!;
        const hold = holds.filter((h) => h[0] < g.at).at(-1);
        if (hold && g.at < hold[1]) errors.push("arrives during a hold");
        const again = hold && send.at < hold[1];
        const set = valid(again ? hold[1] : send.at);
        let out = again ? hold[1] : send.at;
        if (side === 0) {
          // the handshake: starts at the opening or at the end of the hold that met it
          let begin = conn.openedAt;
          let over = begin + (valid(begin).shake ? 2 * valid(begin).delay : 0);
          for (const h of holds) if (h[0] < g.at && over > h[0] && begin < h[1]) {
            begin = h[1];
            over = begin + (valid(begin).shake ? 2 * valid(begin).delay : 0);
          }
          out = Math.max(out, over);
        }
        all.push({ release: out + set.delay, at: g.at, n: g.data.length, out });
      }
    });
    pieces += all.length;
    for (const p of all) if (p.at < p.release - EPS) errors.push(`delay: early by ${(p.release - p.at).toFixed(2)}`);
    // The highest rate valid at any moment from s to t, so a raise outside a hold is not counted here (point 4).
    const time = (s: number, t: number, bytes: number) => {
      let best = valid(s + 2e-9).rate;
      for (const x of settings) if (x.at > s && x.at < t && best !== null) best = x.rate === null ? null : Math.max(best, x.rate);
      return best === null ? 0 : (bytes / best) * 1000;
    };
    for (const s of new Set(all.map((p) => p.release))) {
      const later = all.filter((p) => p.release >= s).sort((a, b) => a.at - b.at);
      let bytes = 0;
      for (const p of later) {
        bytes += p.n;
        // Constant rate since the start of this stretch only: settings changed in between are judged by the best rate.
        const reserve = p.at - s - time(Math.min(s, ...later.map((q) => q.out)), p.at, bytes);
        tight = Math.min(tight, reserve);
        if (reserve < -EPS) errors.push(`rate: early by ${(-reserve).toFixed(2)}`);
      }
    }
  }
  return { errors, tight, pieces };
}

for (const late of [false, true]) {
  const kinds = new Map<string, number>();
  const examples: string[] = [];
  let bad = 0;
  let tight = Infinity;
  let pieces = 0;
  let worst = 0;
  for (let n = 1; n <= RUNS; n++) {
    const r = await one(n, late);
    tight = Math.min(tight, r.tight);
    pieces += r.pieces;
    if (!r.errors.length) continue;
    bad++;
    for (const e of r.errors) worst = Math.max(worst, Number(/by ([\d.]+)/.exec(e)?.[1] ?? 0));
    if (examples.length < 4) examples.push(`${n}: ${[...new Set(r.errors)].slice(0, 2).join("; ")}`);
    for (const kind of new Set(r.errors.map((e) => e.replace(/ by .*/, "")))) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  console.log(`${which} ${mode} ${late ? "late" : "exact"} timers: runs ${RUNS}, pieces ${pieces}, bad runs ${bad}, worst early ${worst} ms, smallest reserve ${tight.toFixed(4)} ms`);
  if (bad) console.log("  ", Object.fromEntries(kinds), examples);
}
