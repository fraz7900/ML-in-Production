// node many.mjs <fault prefix or a,b,c> <pattern> [first] [count]: ONE jest run, one project (own cache) for each fault.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "../../projects/yaarian/apps/mobile");
const all = Object.keys(createRequire(import.meta.url)("./faults.cjs"));
const [which, pattern, first = "0", count = "99"] = process.argv.slice(2);
const wanted = which.includes(",") ? which.split(",") : all.filter((name) => name.startsWith(which));
const names = wanted.slice(Number(first), Number(first) + Number(count));
const { stderr } = spawnSync(join(app, "../../node_modules/.bin/jest"), ["--config", join(here, "jest.config.cjs"), "--maxWorkers=6", pattern], {
  cwd: app, encoding: "utf8", maxBuffer: 1e9, env: { ...process.env, FAULTS: names.join(",") },
});
writeFileSync(join(here, "logs", `many-${names[0]}.log`), stderr);
const red = new Map(names.map((name) => [name, new Set()]));
for (const block of stderr.split(/^(?=(?:PASS|FAIL) )/m)) {
  const name = names.find((item) => /^FAIL /.test(block) && block.split("\n")[0].split(/\s+/).includes(item));
  if (name === undefined) continue;
  for (const [, title] of block.matchAll(/^\s+● (.*)$/gm)) red.get(name).add(title);
}
for (const [name, titles] of red) {
  const applied = stderr.includes(`FAULT APPLIED ${name}\n`) ? "" : "NOT APPLIED ";
  console.log(`${name}: ${applied}${titles.size === 0 ? "ALL GREEN" : `red ${titles.size}: ${[...titles][0].slice(0, 130)}`}`);
}
console.log(/^Test Suites:.*$/m.exec(stderr)?.[0], /^Tests:.*$/m.exec(stderr)?.[0]);
