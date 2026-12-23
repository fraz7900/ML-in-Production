// The clock moves a little at every look at it, so that a hold can end in the middle of set(), hold() or a cut-off.
// Checked: every byte arrives once and in order, nothing hangs, nothing throws, no timer is left over.
import { randomBytes } from "node:crypto";
import { at, clock, open, reset, run, servers } from "./fakenet.mts";
import * as head from "./sim-head.mts";

let seed = 1;
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const int = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
const pick = <T,>(list: T[]): T => list[int(0, list.length - 1)]!;
let creep = 0;
globalThis.performance = { now: () => (clock.now += creep) } as never;
let bad = 0;
let crossed = 0;
const RUNS = 3000;
for (let n = 1; n <= RUNS; n++) {
  seed = n * 104729 + 7;
  for (let i = 0; i < 5; i++) random();
  reset();
  creep = pick([1e-5, 1e-4, 1e-3]);
  const link = await head.startDelay({ ports: [{ listenPort: 0, targetPort: 9 }], delayMsPerDirection: pick([0, 0, 5]), bytesPerSecondPerDirection: pick([16_000, 1e6, 5e8]), handshakeDelay: false });
  const conns = Array.from({ length: int(2, 8) }, () => open(servers.at(-1)!));
  const sent = conns.map(() => [randomBytes(int(1, 5000)), randomBytes(int(1, 5000))]);
  conns.forEach((c, i) => { at(i / 10, () => c.near.emit("data", sent[i]![0])); at(i / 10, () => c.far.emit("data", sent[i]![1])); });
  const cut = random() < 0.4;
  let end = Infinity;
  at(3, () => { link.hold(0.02); end = clock.now + 20; });
  const time = 23 + random() * creep * 40 - creep * 20;
  at(time, () => {
    const inside = clock.now < end;
    if (cut) conns[0]!.near.emit("error", new Error("reset"));
    else link.set({ bytesPerSecondPerDirection: pick([null, 5e8, 1e6, 1000]), delayMsPerDirection: pick([0, 0, 20]) });
    if (inside && clock.now >= end) crossed++;
  });
  try {
    run(1e7);
    const ok = conns.every((c, i) => (cut && i === 0) || (Buffer.concat(c.far.got.map((g) => g.data)).equals(sent[i]![0]!) && Buffer.concat(c.near.got.map((g) => g.data)).equals(sent[i]![1]!)));
    if (!ok || clock.timers.length) { bad++; console.log("bad run", n, "timers", clock.timers.length); }
  } catch (error) { bad++; console.log("threw in run", n, error); }
}
console.log(`runs ${RUNS}, the hold ended inside the call in ${crossed}, bad ${bad}`);
