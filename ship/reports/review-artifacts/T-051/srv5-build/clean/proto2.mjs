// node data/srv5/clean/proto2.mjs <factor>: all eight signs together, ten short rounds against one long round.
import { loadavg } from "node:os";
const { framed } = await import(process.env.SRV5_MODULE ?? "../../../projects/yaarian/services/backend/src/staff/clean-text.ts");

const factor = Number(process.argv[2] ?? 1);
const lengths = [["a", 20_000], ["\n", 30_000], ["\u0301", 40_000], ["\u200d", 200_000], ["\u202e", 1_000],
  ["\ud800", 1_000], ["\u1100", 200_000], ["\u{1f1f5}", 60_000]];
const texts = (part) => lengths.map(([sign, length]) => sign.repeat((length * factor * part) / sign.length));
const short = texts(0.1);
const long = texts(1);
const cpu = (run) => {
  const before = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
};
const started = performance.now();
for (const text of short) framed(text, 80);
const tenShort = cpu(() => { for (let i = 0; i < 10; i += 1) for (const text of short) framed(text, 80); });
const one = cpu(() => { for (const text of long) framed(text, 80); });
console.log(`ten short ${tenShort.toFixed(0)} ms, one long ${one.toFixed(0)} ms, ratio ${((10 * one) / tenShort).toFixed(1)}, `
  + `${(performance.now() - started).toFixed(0)} ms wall, load ${loadavg()[0].toFixed(1)}`);
