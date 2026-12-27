// node data/srv5/clean/measure.mjs [lengths...]: CPU ms of framed() for each sign at each length, in one fresh process.
import { loadavg } from "node:os";
const { framed } = await import(process.env.SRV5_MODULE ?? "../../../projects/yaarian/services/backend/src/staff/clean-text.ts");

const signs = ["a", "\n", "\u0301", "\u200d", "\u202e", "\ud800", "\u1100", "\u{1f1f5}"];
const lengths = process.argv.slice(2).map(Number);
const cpu = (text) => {
  const before = process.cpuUsage();
  framed(text, 80);
  const used = process.cpuUsage(before);
  return (used.user + used.system) / 1000;
};
for (const sign of signs) cpu(sign.repeat(2_000));
console.log(`load ${loadavg()[0].toFixed(1)}`);
let totals = lengths.map(() => 0);
for (const sign of signs) {
  const times = lengths.map((length) => cpu(sign.repeat(length / sign.length)));
  totals = totals.map((total, i) => total + times[i]);
  console.log(`U+${sign.codePointAt(0).toString(16).padStart(4, "0")} ${times.map((t, i) => `${lengths[i]}: ${t.toFixed(1)}`).join("  ")}`);
}
console.log(`all eight ${totals.map((t, i) => `${lengths[i]}: ${t.toFixed(0)} ms`).join("  ")}`);
