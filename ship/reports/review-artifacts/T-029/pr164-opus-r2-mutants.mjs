// Usage: node pr164-opus-r2-mutants.mjs <worktree> <mutant> [old:<sha>:<test> ...] <test ...>
// Copies services/backend of the worktree to <worktree>/data/r2b/<mutant>, applies the mutant, runs the named test files.
// `old:<sha>:<test>` runs that commit's version of the test file (as <test>-old) on the same mutant.
// `ext:<file>` copies an artifact test beside the sources and runs it.
import { execFileSync, spawnSync } from "node:child_process";
import { basename } from "node:path";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";

const R = "consent/routes.ts", C = "consent/confirmation.ts", D = "db.ts", V = "delivery.ts";
const EXPIRY = '  if (Date.now() >= offered.expiresAt) throw new HttpError(410, "receipt_expired");\n';
const LOCKED = 'const current = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1 FOR NO KEY UPDATE", [friendship.id]))!;\n';
const M = {
  none: [],
  // 2441: expiry judged before the row lock (lock and re-read kept)
  expiryBeforeLock: [[C, EXPIRY, ""], [C, `  ${LOCKED}`, `${EXPIRY}  ${LOCKED}`]],
  // 2441: a weaker lock, so the wait moves back into the UPDATE, after the expiry check
  weakLock: [[C, "FOR NO KEY UPDATE\", [friendship.id]", "FOR KEY SHARE\", [friendship.id]"]],
  // replay guards, one at a time and both
  noUpdateGuard: [[C, " AND consent_generation_${side} = $4", " AND $4::bigint IS NOT NULL"]],
  noReadGuard: [[C, "offered.generation !== current[", "offered.generation !== friendship["]],
  noGuards: [[C, " AND consent_generation_${side} = $4", " AND $4::bigint IS NOT NULL"], [C, "offered.generation !== current[", "offered.generation !== friendship["]],
  // 2442: warm-up taken from warmUp's own earlier read; toggles from the one statement
  getSplitWarm: [[R, "      await warmUp(db, friendship, await dbNow(db), deliver, services);\n      const facts", "      const early = await warmUp(db, friendship, await dbNow(db), deliver, services);\n      const facts"],
    [R, "facts.mine, facts.theirs, facts.warmed);\n      return v2", "facts.mine, facts.theirs, early);\n      return v2"]],
  // 2443: the event, or the returned offer, minted on the pre-wait row
  warmEventStale: [[R, "queueConsent(deliver, delivery, row, account, state);", "queueConsent(deliver, delivery, friendship, account, state);"]],
  getOfferStale: [[R, "offerFor(facts.friendship, me, state)", "offerFor(friendship, me, state)"]],
  // 2401: the mutual offer minted on the row of the friendship check
  mutualStaleRow: [[R, "          await keyedActiveFriendship(fresh, id, friend);", "          const before = await keyedActiveFriendship(fresh, id, friend);"],
    [R, "offerFor(facts.friendship, friend, friendState)", "offerFor(before, friend, friendState)"]],
  // 2444, 2445
  memberNoShare: [[D, "  await shareAccountRows(db, [a, b]);\n", ""]],
  noReadyAfterAuth: [[V, "          if (socket.readyState !== socket.OPEN) return;\n          if (socket.bufferedAmount", "          if (socket.bufferedAmount"]],
  // 2405
  queueNoPair: [[R, "= keyedAuthorize([friendship.account_a, friendship.account_b], async (db, protocol) => {", "= (async (db, protocol) => {"]],
  mutualNoPair: [[R, "const authorize = keyedAuthorize([me, friend], async (fresh, protocol) => {", "const authorize: AuthorizeDelivery = (async (fresh, protocol) => {"]],
  defaultAuthOpen: [[R, "if (protocol !== EVENT_PROTOCOL) await keyedActiveFriendship(db, friendship.id, account);", ""]],
  // D-236: legacy PUT under P shared
  putShared: [["consent/off.ts", 'friendship.account_b], "exclusive")', 'friendship.account_b], "shared")']],
  // ---- added by the reviewer that finished round 2
  // 2441: the clock is read once, before the lock (the check itself stays after it)
  clockBeforeLock: [[C, `  ${LOCKED}`, `  const arrived = Date.now();\n  ${LOCKED}`], [C, "Date.now() >= offered.expiresAt", "arrived >= offered.expiresAt"]],
  // 2442: the toggles read before the warm-up write, the warm-up after it
  getTogglesFirst: [[R, "      await warmUp(db, friendship, await dbNow(db), deliver, services);\n      const facts", "      const enabled = await consents(db, id);\n      await warmUp(db, friendship, await dbNow(db), deliver, services);\n      const facts"],
    [R, "facts.mine, facts.theirs, facts.warmed);\n      return v2", "enabled.has(me), enabled.has(otherFriend(friendship, me)), facts.warmed);\n      return v2"]],
  // 2443: only side b's warm event is stale / no warm event / the event twice
  warmEventStaleB: [[R, "queueConsent(deliver, delivery, row, account, state);", "queueConsent(deliver, delivery, account === account_b ? friendship : row, account, state);"]],
  warmEventLost: [[R, "      queueConsent(deliver, delivery, row, account, state);\n", ""]],
  warmEventTwice: [[R, "      queueConsent(deliver, delivery, row, account, state);\n", "      queueConsent(deliver, delivery, row, account, state);\n      queueConsent(deliver, delivery, row, account, state);\n"]],
  // 2401: the GET reads its facts before the friendship check instead of after the last wait
  mutualNoStamp: [[R, " || facts.friendship[stamp] !== friendship[stamp]", ""]],
  mutualNoCheck: [[R, "          await keyedActiveFriendship(fresh, id, friend);\n", ""]],
  // D-236: PUT's keys taken after the first read of the toggles is not expressible; the era fence dropped instead
  putNoEra: [[R, "      await readServingEra(db, config.CONSENT_ERA); // D-180 fence: first, so the barrier and consent writers share one lock order\n      // Legacy routes", "      // Legacy routes"]],
};
const [W, name, ...args] = process.argv.slice(2);
const from = `${W}/projects/yaarian`, dir = `${W}/data/r2b/${name}/projects/yaarian`;
if (!existsSync(dir)) {
  mkdirSync(`${dir}/services`, { recursive: true });
  if (name.startsWith("at-")) { // the sources of a commit, unmodified: at-<sha>, or with a mutant: at-<sha>+<mutant>
    const tar = execFileSync("git", ["-C", W, "archive", name.slice(3).split("+")[0], "projects/yaarian/services/backend"], { maxBuffer: 1 << 28 });
    execFileSync("tar", ["-x", "-C", `${W}/data/r2b/${name}`], { input: tar });
  } else cpSync(`${from}/services/backend`, `${dir}/services/backend`, { recursive: true });
  for (const entry of ["package.json", "tsconfig.base.json", "DEPENDENCIES.md"]) if (existsSync(`${from}/${entry}`)) cpSync(`${from}/${entry}`, `${dir}/${entry}`);
  for (const entry of ["packages", "infra", "node_modules"]) symlinkSync(`${from}/${entry}`, `${dir}/${entry}`);
  for (const [file, a, b] of M[name.split("+").at(-1)] ?? []) {
    const path = `${dir}/services/backend/src/${file}`;
    const text = readFileSync(path, "utf8");
    if (text.split(a).length !== 2) { console.log(`MUTANT ${name}: anchor count ${text.split(a).length - 1} in ${file}`); process.exit(2); }
    writeFileSync(path, text.replace(a, () => b));
  }
}
const src = `${dir}/services/backend/src`;
const only = args.filter((arg) => arg.startsWith("-t:")).flatMap((arg) => ["-t", arg.slice(3)]);
const tests = args.filter((arg) => !arg.startsWith("-t:")).map((arg) => {
  if (arg.startsWith("old:")) {
    const [, sha, test] = arg.split(":");
    const text = execFileSync("git", ["-C", W, "show", `${sha}:projects/yaarian/services/backend/src/${test}.test.ts`], { encoding: "utf8" });
    writeFileSync(`${src}/${test}-old-${sha}.test.ts`, text);
    return `${test}-old-${sha}`;
  }
  if (arg.startsWith("ext:")) { cpSync(arg.slice(4), `${src}/${basename(arg)}`); return basename(arg, ".test.ts"); }
  return arg;
});
if (!tests.length) { console.log("no test named"); process.exit(2); }
const run = spawnSync("npx", ["vitest", "run", "--no-file-parallelism", "--disableConsoleIntercept=true", ...tests.map((t) => `src/${t}.test.ts`), ...only],
  { cwd: `${dir}/services/backend`, encoding: "utf8", timeout: 540_000, env: { ...process.env, YAARIAN_DB_TESTS: "1" } });
const lines = `${run.stdout}${run.stderr}`.replace(/\x1b\[[0-9;]*m/g, "").split("\n")
  .filter((line) => /^\s*(FAIL|Tests |Test Files)|^\s*\w*Error:|PROBE/.test(line)).map((line) => line.trim().slice(0, 260));
// vitest once swallowed the first file as an option value, so the file count is checked (and an empty list would run everything).
const ran = /Test Files .*\((\d+)\)/.exec(lines.join("\n"))?.[1];
if (Number(ran) !== tests.length) console.log(`RUNNER ERROR: ${tests.length} files named, ${ran} ran`);
console.log(`=== ${name} | ${args.map((a) => basename(a)).join(" ")}\n${[...new Set(lines)].slice(0, 24).join("\n")}`);
