// Usage: node mutate.mjs <file> <pristine> <mutant>. Rewrites <file> from <pristine> with one mutant applied.
import { readFileSync, writeFileSync } from "node:fs";

const [file, pristine, name] = process.argv.slice(2);
const src = readFileSync(pristine, "utf8");
const keys = 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");';
const share = "await shareAccountRows(db, [initial.caller, initial.callee]);";
const row = 'const call = (await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1 FOR UPDATE", [id]))!;';
const fu = "await db.query('SELECT 1 FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE \"C\" FOR UPDATE', [[initial.caller, initial.callee]]);";
const ring = "keyedAuthorize([ring.caller, ring.callee], async (db) => !!await eligibleRing(db)));";
const mutants = {
  none: [],
  accountFU: [[share, fu]],
  ksRemoved: [[`  ${share}\n`, ""]],
  ksAfterFU: [[`${share}\n  ${row}`, `${row}\n  ${share}`]],
  pExclusive: [[keys, keys.replace('"shared"', '"exclusive"')]],
  rowFirst: [[`${keys}\n  ${share}\n  ${row}`, `${row}\n  ${keys}\n  ${share}`]],
  rowNoKey: [[row, row.replace("FOR UPDATE", "FOR NO KEY UPDATE")]],
  rowPlain: [[row, row.replace(" FOR UPDATE", "")]],
  plainRing:[[ring, "async (db) => !!await eligibleRing(db));"]],
};
let out = src;
for (const [from, to] of mutants[name]) {
  if (!out.includes(from)) throw new Error(`anchor missing for ${name}: ${from.slice(0, 60)}`);
  out = out.replace(from, to);
}
writeFileSync(file, out);
console.log(`applied ${name}`);
