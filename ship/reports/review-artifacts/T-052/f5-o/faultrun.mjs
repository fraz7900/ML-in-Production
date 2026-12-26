// Review only: node faultrun.mjs near|wide <fault> ... ; one fault after another, each in a jest of its own, one worker, --no-cache.
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [how, ...names] = process.argv.slice(2);
const NEAR = "f5App|l6AskedAlready|a7uRound2|a7sRound2|a7sRefusalAndOutbox|a7uLastSmall|deletionFarewell|deleteAccount|blockConfirmSpoken|a7bFixes";
const WIDE = "a7Fixes|a7fGuards|a7jReport|a7kGuards|a7nReport|a7rSearch|a7sFinal|b10Late|b8Guards|b9|callLayer|deleteScreen|h11b|l5Held|lookL4|lookPeople|openChatGone|practiceAsk|questionGuards|reportWords|t033-s3|t041-s5e-block|t041-s7-p10|t041-s7-p8b|walk";
for (const name of names) {
  const begun = Date.now();
  const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), ["--config", path.join(here, "jest.config.js"), "--runInBand", "--no-cache", "--forceExit", `--testPathPatterns=__tests__/(${how === "near" ? NEAR : WIDE})`], { cwd: app, encoding: "utf8", env: { ...process.env, APPSIDE: "1", FAULT: name }, maxBuffer: 1 << 28 });
  const all = `${done.stdout}\n${done.stderr}`;
  writeFileSync(path.join(here, `fault-${how}-${name}.txt`), all.slice(0, 200000));
  const loaded = new Set(all.match(/fault \w+ put in \S+/g) ?? []).size;
  const red = [...new Set(all.match(/^\s+● .*$/gm) ?? [])].map((l) => l.trim().slice(2, 110));
  const line = `${name} loaded ${loaded} exit ${done.status} ${all.match(/^Tests: .*$/m)?.[0] ?? "no tests ran"} ${Math.round((Date.now() - begun) / 1000)}s | ${red.slice(0, 4).join(" | ")}`;
  appendFileSync(path.join(here, `faults-${how}.txt`), `${line}\n`);
  console.log(line);
}
