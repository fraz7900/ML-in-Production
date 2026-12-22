// Usage: node mut.mjs <mutant> <base|head> <test files...>
// Copies services/backend of data/<base|head> to data/mut-<mutant>, applies the mutant, runs the named tests, prints a summary.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";

const W = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-029-s5b-review-opus";
const R = "consent/routes.ts", C = "consent/confirmation.ts", F = "friends.ts", D = "db.ts";
const reportShare = "await shareAccountRows(db, [me, target]);";
const memberShare = "  await shareAccountRows(db, [a, b]);\n";
const importLegacy = [R, 'import { keyedActiveFriendship, otherFriend', 'import { activeFriendship, keyedActiveFriendship, otherFriend'];
const M = {
  none: [],
  confirmGuard: [[C, " AND consent_generation_${side} = $4", " AND $4::bigint IS NOT NULL"]],
  confirmSilent: [[C, 'if (written.rowCount !== 1) throw new HttpError(409, "conflict");', ""]],
  getLegacy: [importLegacy, [R, "const friendship = await keyedActiveFriendship(db, id, me);\n      const warmed", "const friendship = await activeFriendship(db, id, me);\n      const warmed"]],
  confirmLegacy: [importLegacy, [R, "const friendship = await keyedActiveFriendship(db, id, me);\n      return CallConsentConfirmed", "const friendship = await activeFriendship(db, id, me);\n      return CallConsentConfirmed"]],
  sweepNoKeys: [[R, 'await lockPairKeys(db, [row.account_a, row.account_b], "shared");', ""]],
  warmNoGuard: [[R, "WHERE id = $1 AND warmed_up_at IS NULL RETURNING id", "WHERE id = $1 RETURNING id"]],
  keyedNoKeys: [[F, 'await lockPairKeys(db, [initial.account_a, initial.account_b], "shared");\n  return checked', "return checked"]],
  confirmNoTimeout: [[R, `async db => {\n      await db.query("SET LOCAL lock_timeout = '3s'");\n      await readServingEra`, "async db => {\n      await readServingEra"]],
  confirmNoTimeout2: [[R, `async db => {\n      await db.query("SET LOCAL lock_timeout = '3s'");\n      await readServingEra`, "async db => {\n      await readServingEra"]],
  defaultAuthOpen: [[R, "if (protocol !== EVENT_PROTOCOL) await keyedActiveFriendship(db, friendship.id, account);", ""]],
  mutualAlways: [[R, "if (consentValue(currentState) !== consentValue(friendState) || current[stamp] !== friendship[stamp]) return false;", ""]],
  mutualStale: [[R, "return { offer: offerFor(current, friend, friendState) };", "return true;"]],
  queueNoPair: [[R, "= keyedAuthorize([friendship.account_a, friendship.account_b], async (db, protocol) => {", "= (async (db, protocol) => {"]],
  mutualNoPair: [[R, "const authorize = keyedAuthorize([me, friend], async (fresh, protocol) => {", "const authorize: AuthorizeDelivery = (async (fresh, protocol) => {"]],
  baseAuthOpen: [[R, "if (protocol !== EVENT_PROTOCOL) await activeFriendship(db, friendship.id, account);", ""]],
  noAuthPair: [["delivery.ts", "return Object.assign(authorize, { pair });", "return authorize;"]],
  lockCallNoShare: [["calls/routes.ts", "await shareAccountRows(db, [initial.caller, initial.callee]);", ""]],
  memberNoShare: [[D, memberShare, ""]],
  reportFU: [["safety/routes.ts", reportShare, 'await db.query(\'SELECT 1 FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE "C" FOR UPDATE\', [[me, target]]);']],
  reportFUmemberNoShare: [["safety/routes.ts", reportShare, 'await db.query(\'SELECT 1 FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE "C" FOR UPDATE\', [[me, target]]);'], [D, memberShare, ""]],
  reportNoShare: [["safety/routes.ts", reportShare, ""]],
  memberDescFU: [[D, memberShare, "  for (const id of [a, b].sort().reverse()) await db.query('SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE', [id]);\n"]],
};
const [name, from, ...tests] = process.argv.slice(2);
const dir = `${W}/data/mut-${name}-${from}`;
const app = `${dir}/projects/yaarian`;
if (!existsSync(dir)) {
  mkdirSync(`${app}/services`, { recursive: true });
  cpSync(`${W}/data/${from}/projects/yaarian/services/backend`, `${app}/services/backend`, { recursive: true });
  for (const entry of ["package.json", "tsconfig.json", "tsconfig.base.json"]) {
    if (existsSync(`${W}/data/${from}/projects/yaarian/${entry}`)) cpSync(`${W}/data/${from}/projects/yaarian/${entry}`, `${app}/${entry}`);
  }
  symlinkSync(`${W}/projects/yaarian/node_modules`, `${app}/node_modules`);
  for (const [file, a, b] of M[name]) {
    const path = `${app}/services/backend/src/${file}`;
    const text = readFileSync(path, "utf8");
    if (text.split(a).length !== 2) { console.log(`MUTANT ${name}: anchor count ${text.split(a).length - 1} in ${file}`); process.exit(2); }
    writeFileSync(path, text.replace(a, () => b));
  }
}
const run = spawnSync("npx", ["vitest", "run", ...tests.map((t) => `src/${t}.test.ts`)], { cwd: `${app}/services/backend`, encoding: "utf8", timeout: 240_000 });
const lines = `${run.stdout}${run.stderr}`.replace(/\x1b\[[0-9;]*m/g, "").split("\n")
  .filter((line) => /^\s*(FAIL|Tests |Test Files)|^\w*Error:|PROBE/.test(line)).map((line) => line.trim().slice(0, 230));
console.log(`=== ${name} (${from}) ${tests.join(" ")}\n${[...new Set(lines)].slice(0, 16).join("\n")}`);
