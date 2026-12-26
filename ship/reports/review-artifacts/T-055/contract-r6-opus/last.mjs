// The two faults without a random witness, and the proposal "no point before the host" on the texts of F-T-055-276.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { FAULTS } from "./fault-list.mjs";
import { load } from "./load.mjs";
const head = (await load("4967cfd0")).bioProblem;
const text = execFileSync("git", ["show", "4967cfd0:projects/yaarian/packages/shared/src/bio.ts"], { encoding: "utf8" });
const TEXTS = {
  v6SevenGroups: ["a1:b:c:d:e:f:a", "B2:a:b:c:d:e:f"], v6EightOrMore: ["a1:b:c:d:e:f:a:b:c"],
  ideaNoPoint: ["I sleep at 11 p.m.Me and my cat", "Up at 5 a.m.Me time then tea", "m.Me/name", "see M.Me", "(m.Me/name", "www.m.Me/name", "www.m.me/name", "https://m.Me/name", "x.m.me/name", "look...m.Me/name", "T.me/chai", "a.t.me"],
};
for (const [name, list] of Object.entries(TEXTS)) {
  const [, old, other] = FAULTS[name];
  const planted = text.replace(old, () => other);
  const file = new URL(`./last-${name}.mjs`, import.meta.url);
  writeFileSync(file, stripTypeScriptTypes(planted.slice(0, planted.indexOf("/** A bio as it is written")).replace('import { z } from "zod";', "")));
  const { bioProblem } = await import(file);
  for (const one of list) console.log(name.padEnd(15), JSON.stringify(one).padEnd(40), "head", (head(one) ?? "ok").padEnd(8), "changed", bioProblem(one) ?? "ok");
}
