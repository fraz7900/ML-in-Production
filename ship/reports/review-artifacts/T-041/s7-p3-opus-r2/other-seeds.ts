// The builder's simulation (test-support/askSim.ts) on other seeds, and twice on the test's own: the same result each time?
import { simulate } from "../../projects/yaarian/apps/mobile/test-support/askSim";

const [first, runs] = process.argv.slice(2).map(Number);
const go = (from: number, count: number) => {
  const broken = new Map<string, number>();
  const happened = new Map<string, number>();
  const start = performance.now();
  for (let seed = from; seed < from + count; seed += 1) simulate(seed, broken, happened);
  return `${JSON.stringify([...broken])} ${JSON.stringify([...happened])} | ${Math.round(performance.now() - start)} ms`;
};
console.log("test's seeds, twice:", go(1, 400), "//", go(1, 400));
console.log(`seeds ${first} to ${first! + runs! - 1}:`, go(first!, runs!));
