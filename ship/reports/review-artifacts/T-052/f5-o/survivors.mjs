// Review only: do the surviving faults change behaviour at all? Each alone, against my own probes (drafts model, asked walk).
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [probe, ...names] = process.argv.slice(2);
for (const name of names) {
  const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), ["--config", path.join(here, "jest.config.js"), "--runInBand", "--no-cache", "--forceExit", "--testTimeout=60000", `--testPathPatterns=f5-o/${probe}`], { cwd: app, encoding: "utf8", env: { ...process.env, FAULT: name, SEEDS: "25" }, maxBuffer: 1 << 28 });
  const all = `${done.stdout}\n${done.stderr}`;
  writeFileSync(path.join(here, `probe-${probe}-${name}.txt`), all.slice(0, 200000));
  console.log(name, "loaded", /fault \w+ put in/.test(all), "exit", done.status, all.match(/^Tests: .*$/m)?.[0], (all.match(/^\s+● .*$/gm) ?? []).slice(0, 2).join("|").slice(0, 200), (all.match(/wrong.{0,160}/g) ?? []).slice(0, 2).join(" / "));
}
