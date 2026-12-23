// 1. one218.mts: feasible.mts for one run in mode "always", with everything about the early piece printed.
// 2. sim-m-olddelay.mts: waiting bytes keep their old delay (the changed copy that the author's tests let pass).
// 3. t-gap/ and t-gap-m/: the author's "raised delay" test with 20 ms between the write and set(), on the head and on 2.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/";
const here = `${root}data/s4-6-opus-r4/`;
const scripts = `${root}projects/yaarian/scripts/`;
const swap = (text, from, to) => {
  if (!text.includes(from)) throw new Error(`not found: ${from}`);
  return text.replace(from, () => to);
};
let one = readFileSync(`${here}feasible.mts`, "utf8");
one = swap(one, "if (reserve < -EPS) errors.push(", `if (reserve < -EPS) console.log("side", side, "s", s, "arrival", p.at, "bytes", bytes, "early", (-reserve).toFixed(2), "pieces", JSON.stringify(later.slice(0, later.indexOf(p) + 1).slice(-4)));
        if (reserve < -EPS) errors.push(`);
one = swap(one, "  return { errors, tight, pieces };", `  console.log("holds", JSON.stringify(holds)); for (const s of settings) console.log(JSON.stringify(s));
  conns.forEach((c, i) => console.log("conn", i, "opened", c.openedAt, "cut", c.cutAt, "up", JSON.stringify(sends[0]![i]!.map((s) => [s.at, s.body.length])), "down", JSON.stringify(sends[1]![i]!.map((s) => [s.at, s.body.length]))));
  return { errors, tight, pieces };`);
one = one.slice(0, one.indexOf("for (const late of [false, true])")) + "await one(RUNS, false);\n";
writeFileSync(`${here}one218.mts`, one);

const from = "head.sentAt < shared.holdUntil ? shared.holdDelayMs : head.delayMs";
writeFileSync(`${here}sim-m-olddelay.mts`, swap(readFileSync(`${here}sim-head.mts`, "utf8"), from, "head.delayMs"));
const program = readFileSync(`${scripts}phone-test-delay.ts`, "utf8");
const test = swap(readFileSync(`${scripts}phone-test-delay.test.ts`, "utf8"),
  'near.write("x");\n    running.set({ delayMsPerDirection: 200 });',
  'near.write("x");\n    await sleep(20);\n    running.set({ delayMsPerDirection: 200 });');
for (const [name, text] of [["t-gap", program], ["t-gap-m", swap(program, from, "head.delayMs")]]) {
  mkdirSync(`${here}${name}`, { recursive: true });
  writeFileSync(`${here}${name}/package.json`, '{"type":"module"}');
  writeFileSync(`${here}${name}/phone-test-delay.ts`, text);
  writeFileSync(`${here}${name}/phone-test-delay.test.ts`, test);
}
console.log("ok");
