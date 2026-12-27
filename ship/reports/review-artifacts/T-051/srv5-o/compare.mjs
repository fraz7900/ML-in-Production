// node compare.mjs <seed> <rounds>: old and new scan on inputs of my own, in one process, so the new one's memory fills up.
// Each round changes one to four files of the production set at random; every third round goes back to an earlier input.
import { isDeepStrictEqual } from "node:util";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as before from "./old-lock-sites.ts";
import * as after from "./new-lock-sites.ts";

let state = Number(process.argv[2] ?? 1);
const rounds = Number(process.argv[3] ?? 100);
const random = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
const pick = (list) => list[Math.floor(random() * list.length)];

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const production = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")]));

const SQL = [
  "SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", "SELECT 1 FROM calls c JOIN accounts AS a ON a.id = c.caller FOR SHARE OF a",
  "SELECT 1 FROM friendships f, public.accounts x FOR NO KEY UPDATE OF x", "LOCK TABLE accounts IN EXCLUSIVE MODE",
  "UPDATE calls SET state = 'ended' WHERE id = $1", "UPDATE calls SET state = 'ended' WHERE id = $1 AND state = 'ringing'",
  "INSERT INTO calls (id) VALUES ($1)", "DELETE FROM accounts WHERE id = $1", "SELECT pg_advisory_xact_lock(0, $1)",
  "SELECT pg_advisory_xact_lock($1, 0)", "SELECT pg_advisory_xact_lock(-$1::int, $2)", "SELECT pg_advisory_xact_lock_shared(0, 0)",
  "SELECT pg_advisory_lock($1)", "SELECT 1 FROM reports WHERE id = $1 FOR UPDATE", "UPDATE account_erasures SET done = true",
  "SELECT 1 FROM invitations -- note\n FOR UPDATE", "SELECT '/*' FROM invitations", "SELECT 1 /* ; */ FROM \"accounts\"\nFOR\n UPDATE",
  "SELECT 1 FROM calls\\n -- x\\nFOR UPDATE", "WITH x AS (UPDATE calls SET state = 'ended' RETURNING id) SELECT 1; SELECT 2 FROM accounts FOR KEY SHARE",
];
const CODE = ["await lockCall(db, id);", "await lockAccounts(db, [a, b]);", "await lockTalkKeys(db, a, b);", "await lockPairKeys(db, [a, b], \"shared\");",
  "await lockPairKeys(db, [a, b], \"exclusive\");", "await lockCallKey(db, a, b);", "await lockNoticeKey(db, a, b);",
  "await lockAccountForStatus(db, a);", "const again = lockAccounts;", "import { lockAccounts as hold } from \"./db.js\";",
  "deliver(a, async () => { await lockCall(db, id); });", "// it's a note with one quote", "/* open", "const q = /[\"'`]/;", "const k = x as AccountKey;",
  "whileRunning(db);", "claimInvitation(db);", "shareAccountRows(db, a);", "`", "\"", "'", "\\", "constructor(); toString(); __proto__();"];
const statement = () => { const q = pick(["`", "\"", "'", "`"]); return `  await db.query(${q}${pick(SQL)}${q}, [a]);`; };

function change(source) {
  const lines = source.split("\n");
  const at = Math.floor(random() * lines.length);
  const kind = Math.floor(random() * 7);
  if (kind <= 1) lines.splice(at, 0, statement());
  else if (kind === 2) lines.splice(at, 0, pick(CODE));
  else if (kind === 3) lines.splice(at, 1 + Math.floor(random() * 4));
  else if (kind === 4) lines.splice(at, 0, ...lines.splice(Math.floor(random() * lines.length), 1 + Math.floor(random() * 6)));
  else if (kind === 5) lines.splice(at, 0, ...lines.slice(Math.floor(random() * lines.length)).slice(0, 12));
  else {
    const locks = lines.flatMap((line, index) => (/\block[A-Z]\w*\(|FOR (?:NO KEY )?UPDATE|advisory/.test(line) ? [index] : []));
    if (locks.length) { const one = pick(locks); lines.splice(at, 0, ...lines.splice(one, 1)); }
  }
  return lines.join("\n");
}

const names = [...production.keys()];
const lockers = names.filter((name) => /lock[A-Z]|FOR UPDATE|advisory/.test(production.get(name)));
const seen = [production];
let results = 0; let red = 0; let differ = 0;
const ruleNames = new Set();
function check(sources) {
  const old = before.s0Violations(sources);
  const now = after.s0Violations(sources);
  if (!isDeepStrictEqual(old, now)) { differ++; console.log("DIFFERENT", JSON.stringify(old).slice(0, 300), JSON.stringify(now).slice(0, 300)); }
  results += now.length; if (now.length) red++;
  for (const { rule } of now) ruleNames.add(rule);
  return now;
}
if (check(production).length) console.log("production is not clean");
for (let round = 0; round < rounds; round++) {
  if (round % 3 === 2) { check(pick(seen)); continue; }
  const next = new Map(random() < 0.5 ? production : pick(seen));
  for (let count = 1 + Math.floor(random() * 4); count > 0; count--) {
    const file = pick(random() < 0.7 ? lockers : names);
    next.set(file, change(next.get(file)));
  }
  if (random() < 0.1) next.delete(pick(names));
  check(next);
  seen.push(next);
}
if (check(production).length) console.log("production is not clean at the end");

// Every remembered result against a fresh reading of its text: a caller that changed one, or a reader with a state, shows here.
let texts = 0; let stale = 0;
for (const { results: memory, read } of globalThis.memories) for (const [text, result] of memory) {
  texts++; if (!isDeepStrictEqual(read(text), result)) stale++;
}
console.log(`seed ${process.argv[2]}: rounds ${rounds}, red inputs ${red}, violations ${results}, rules seen ${ruleNames.size}, `
  + `different ${differ}, memories ${globalThis.memories.length}, texts ${texts}, stale ${stale}`);
