// Second round. node mutants2.mjs scanA|scanB|request ; copies m-code, m-mig1, m-shared from the first round are used again.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HERE = import.meta.dirname;
const group = process.argv[2];
const SCAN = "services/backend/src/lock-sites.ts";
const TALK = "packages/shared/src/talk.ts";
const survivors = [
  ["notice job may take it", " || name === TALK_KEY || forbidden", " || forbidden"],
  ["read/terminal/report may take it", "NOTICE_KEY, TALK_KEY, \"lockMembership\"", "NOTICE_KEY, \"lockMembership\""],
  ["callees before not followed", "if (reaches(before, touchesRows))", "if (touchesRows(before))"],
  ["call key only when direct", "if (reaches(segment, (s) => calledNames(inTransaction(s.text)).includes(CALL_KEY)))", "if (calledNames(code).includes(CALL_KEY))"],
  ["aliases not followed", "if (!meanings(first[1]!).includes(TALK_KEY)) continue;", "if (first[1] !== TALK_KEY) continue;"],
  ["INSERT and DELETE not seen", "|INSERT INTO|DELETE FROM|UPDATE (?:ONLY )?[\\w.]+", "|UPDATE (?:ONLY )?[\\w.]+"],
  ["only one advisory call of the helper judged", "talkCalls === 0 || talkCalls !== (talkText.match(ZERO_SECOND_EXCLUSIVE) ?? []).length", "!talkText.match(ZERO_SECOND_EXCLUSIVE)"],
].map(([name, from, to]) => [name, SCAN, from, to]);
const reach = "        [!facts.otherReachable, \"not_reachable\"],\n";
const request = [
  ["request: after busy", TALK, (text) => moved(text, "PracticeRequestFacts.parse(input)", "        [facts.eitherInLiveCall, \"busy\"],\n", "after")],
  ["request: before the pair", TALK, (text) => moved(text, "PracticeRequestFacts.parse(input)", "        ...pairChecks(facts),\n", "before")],
  ["accept: before the pair", TALK, (text) => moved(text, "PracticeAcceptFacts.parse(input)", "        ...pairChecks(facts),\n", "before")],
];
function moved(text, stage, neighbour, side) {
  const start = text.indexOf(stage);
  const head = text.slice(0, start);
  const tail = text.slice(start).replace(reach, "");
  const at = tail.indexOf(neighbour);
  if (start < 0 || at < 0 || !text.slice(start).includes(reach)) throw new Error(stage);
  const place = side === "after" ? at + neighbour.length : at;
  return head + tail.slice(0, place) + reach + tail.slice(place);
}
const plan = { scanA: ["m-code", survivors.slice(0, 4)], scanB: ["m-mig1", survivors.slice(4)], request: ["m-shared", request] }[group];
const cwd = join(HERE, plan[0], group === "request" ? "packages/shared" : "services/backend");
const files = group === "request" ? ["src/talk.test.ts"]
  : readdirSync(join(cwd, "src")).filter((name) => /^lock-sites.*\.test\.ts$/.test(name)).map((name) => `src/${name}`);
for (const [name, file, from, to] of plan[1]) {
  const path = join(HERE, plan[0], file);
  const original = readFileSync(path, "utf8");
  const next = typeof from === "function" ? from(original) : original.replace(from, () => to);
  if (next === original) { console.log(`?? ${name}`); continue; }
  writeFileSync(path, next);
  try {
    const { status, stdout } = spawnSync(join(HERE, "m/node_modules/.bin/vitest"), ["run", "--maxWorkers=1", "--fsModuleCache=false", ...files], { cwd, encoding: "utf8", timeout: 200_000 });
    const out = stdout.replace(/\x1b\[[0-9;]*m/g, "");
    console.log(`${name}: ${status === 0 ? "SURVIVED" : "noticed"} ${/^\s*Tests\s.*$/m.exec(out)?.[0].trim()} ${/^\s*Duration.*$/m.exec(out)?.[0].trim()} ${/FAIL\s+(.*)/.exec(out)?.[1] ?? ""}`);
  } finally { writeFileSync(path, original); }
}
