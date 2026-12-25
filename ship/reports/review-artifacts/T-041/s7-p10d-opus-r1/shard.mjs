// Four shards of the fitted driver, so that one jest run uses its workers. Usage: node shard.mjs APP_COPY
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const tests = join(here, "copies", process.argv[2], "apps/mobile/__tests__");
const text = readFileSync(join(here, "copies/app/apps/mobile/__tests__/random2.test.ts"), "utf8");
const swap = (all, from, to) => {
  if (all.split(from).length !== 2) throw new Error(`not once: ${from}`);
  return all.replace(from, () => to);
};
for (const k of [0, 1, 2, 3]) {
  writeFileSync(join(tests, `shard${k}.test.ts`),
    swap(text, "const FIRST = Number(process.env.SEED ?? 1);", `const FIRST = Number(process.env.SEED ?? 1) + ${k} * RUNS;`));
}
// Named seeds with a trace, one file each: SEEDS=a,b,c,d
for (const k of [0, 1, 2, 3]) {
  let one = swap(text, "const FIRST = Number(process.env.SEED ?? 1);", `const FIRST = Number((process.env.SEEDS ?? "1,1,1,1").split(",")[${k}]);`);
  one = swap(one, "const RUNS = Number(process.env.RUNS ?? 1500);", "const RUNS = 1;");
  one = one.replaceAll("process.stdout.write(`", "process.stdout.write(`#${FIRST} ");
  writeFileSync(join(tests, `named${k}.test.ts`), one);
}
process.stdout.write("sharded\n");
