// node data/srv5/clean/proto.mjs [signs-index...]: the planned measurement, in one fresh process.
import { loadavg } from "node:os";
const { framed } = await import(process.env.SRV5_MODULE ?? "../../../projects/yaarian/services/backend/src/staff/clean-text.ts");

export const cases = [["a", 10_000], ["\n", 60_000], ["\u0301", 80_000], ["\u200d", 200_000], ["\u202e", 2_000],
  ["\ud800", 2_000], ["\u1100", 200_000], ["\u{1f1f5}", 60_000]];
const cpu = (run) => {
  const before = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
};
const wanted = process.argv.slice(2).map(Number);
const started = performance.now();
const rows = [];
for (const [index, [sign, length]] of cases.entries()) {
  if (wanted.length && !wanted.includes(index)) continue;
  const long = sign.repeat(length / sign.length);
  const short = sign.repeat(length / 10 / sign.length);
  framed(short, 80);
  const tenShort = cpu(() => { for (let i = 0; i < 10; i += 1) framed(short, 80); });
  const one = cpu(() => framed(long, 80));
  rows.push({ sign: `U+${sign.codePointAt(0).toString(16).padStart(4, "0")}`, tenShort, one, ratio: (10 * one) / tenShort });
}
console.log(rows.map((r) => `${r.sign} ${r.tenShort.toFixed(0)}/${r.one.toFixed(0)}/${r.ratio.toFixed(1)}`).join("  ")
  + `  | ${(performance.now() - started).toFixed(0)} ms wall, load ${loadavg()[0].toFixed(1)}`);
