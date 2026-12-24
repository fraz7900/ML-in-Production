// Review of S6a1c: the lock scan on the real sources and on copies with one deliberate change. Nothing is written.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { s0Violations } from "@src/lock-sites.js";

const SRC = `${process.cwd()}/services/backend/src/`;
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const say = (name: string, rules: string[]) => { process.stdout.write(`PROBE ${name}: ${rules.length ? rules.join(" + ") : "-"}\n`); };
const ROUTES = "talk/routes.ts";
function changed(pairs: Array<[string, string]>): string[] {
  const all = production();
  let text = all.get(ROUTES)!;
  for (const [from, to] of pairs) {
    expect(text.split(from).length, `fits once: ${from}`).toBe(2);
    text = text.replace(from, () => to);
  }
  return s0Violations(all.set(ROUTES, text)).map(({ rule, text: where }) => `${rule} [${where}]`);
}
const KEYS = "  await lockTalkKeys(db, ask.me, ask.to);\n";
const PAIR = '  await lockPairKeys(db, [ask.me, ask.to], "shared");\n';
const STORE = "  const deadline = deadlineAfter(CREATE_BUDGET_MS);\n";
const ROUTE = "    const result = await snapshot(pool, (db) => early(db, ask, services)) ?? await storeInTime(creates, ask, services);\n";
const WRITE = '"UPDATE talk_requests SET status = \'expired\' WHERE requester = $1"';

it("the real code gives no alarm", () => {
  const rules = s0Violations(production()).map(({ rule }) => rule);
  say("real code", rules);
  expect(rules).toEqual([]);
});

it("the first commit alone (83ecec0e)", () => {
  const old = execFileSync("git", ["show", "83ecec0e:./services/backend/src/talk/routes.ts"], { encoding: "utf8" });
  const rules = (text: string) => s0Violations(production().set(ROUTES, text)).map(({ rule, text: where }) => `${rule} [${where}]`);
  say("first commit alone", rules(old));
  const from = "    const session = await requestSession(pool, http);\n";
  expect(old.split(from).length).toBe(2);
  say("first commit, a write before in the POST route", rules(old.replace(from, () => `${from}    await pool.query(${WRITE}, [session.accountId]);\n`)));
});

it.each<[string, Array<[string, string]>, boolean]>([
  ["row lock before the talk keys, in askWithinKeys", [[KEYS, `  await db.query("SELECT 1 FROM talk_requests FOR UPDATE");\n${KEYS}`]], true],
  ["talk keys before the pair keys", [[PAIR + KEYS, KEYS + PAIR]], true],
  ["pair keys left out", [[PAIR, ""]], true],
  ["a write before, in storeInTime", [[STORE, `${STORE}  void services.pool.query(${WRITE}, [ask.me]);\n`]], true],
  ["a write before, in the POST route", [[ROUTE, `    await pool.query(${WRITE}, [ask.me]);\n${ROUTE}`]], true],
  ["a call key behind, in the POST route", [[ROUTE, `${ROUTE}    await change(pool, (db) => lockCallKey(db, [ask.me, ask.to]));\n`]], true],
  ["1922: shared account key as SQL behind", [[KEYS, `${KEYS}  await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [1]);\n`]], true],
  ["1922: shared pair key as SQL behind", [[KEYS, `${KEYS}  await db.query("SELECT pg_advisory_xact_lock_shared($1, $2)", [1, 2]);\n`]], true],
  ["1922: the same as a constant of the file", [["const CREATE_PLACES = 3;", 'const CREATE_PLACES = 3;\nconst SHARE = "SELECT pg_advisory_xact_lock_shared(0, $1)";'],
    [KEYS, `${KEYS}  await db.query(SHARE, [1]);\n`]], true],
  ["1923: an unused constant between early and askWithinKeys", [["// Steps 2 to 6 of section 8.", `const MARK = ${WRITE};\n// Steps 2 to 6 of section 8.`]], false],
  ["1923: the same over several lines, with a template", [["// Steps 2 to 6 of section 8.", "const MARK = `UPDATE talk_requests\n  SET status = 'expired'\n  WHERE id = $1`;\n// Steps 2 to 6 of section 8."]], false],
  ["1923: with a type or a call around it (no plain literal)", [["// Steps 2 to 6 of section 8.", `const MARK: string = ${WRITE};\n// Steps 2 to 6 of section 8.`]], false],
  ["1923: the constant is used before the keys", [["// Steps 2 to 6 of section 8.", `const MARK = ${WRITE};\n// Steps 2 to 6 of section 8.`],
    [KEYS, `  await db.query(MARK, [ask.me]);\n${KEYS}`]], true],
  ["helper back inside registerTalk (the fault of the first commit)", [["function storeInTime(creates: Admission, ask: Ask, services: Services) {", "const unused = 0;\nconst storeInTime = (creates: Admission, ask: Ask, services: Services) => {"]], false],
])("%s", (name, pairs) => { say(name, changed(pairs)); });
