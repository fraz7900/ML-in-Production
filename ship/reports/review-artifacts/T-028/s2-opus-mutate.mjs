// T-028 slice 2 round-1 Opus review: mutation run over the revision backend (head c71c45b).
// Run from projects/yaarian/services/backend in a clean review worktree:
//   YAARIAN_DB_TESTS=1 node <path>/s2-opus-mutate.mjs [mutant-id ...]
// Each mutant edits one source file in place, runs `npx vitest run src/revision.test.ts` (plus backend.test.ts where
// noted), records killed/survived, and restores the file from the original bytes it read. The worktree must be clean.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const ROUTES = "src/consent/routes.ts";
const REVISION = "src/consent/revision.ts";

const MUTANTS = [
  { id: "m01", what: "friend job ignores the subscribed-socket check (model check 1b)", file: ROUTES,
    from: "if (!delivery.isSubscribed(friend)) return undefined;", to: "" },
  { id: "m02", what: "friend event sent without marking (derived revision, no UPDATE)", file: ROUTES,
    from: "return await servedConsentState(db, friendship, friend, true, true, warmed);",
    to: `{ const side = friendship.account_a === friend ? "a" : "b";
      const row = (await db.query(\`SELECT consent_served_revision_\${side} AS r, consent_served_value_\${side} AS v FROM friendships WHERE id = $1\`, [friendshipId])).rows[0];
      return projectConsentState(friendship.id as FriendshipId, true, true, warmed, row.v === consentBits(sent) ? row.r : row.r + 1); }` },
  { id: "m03", what: "friend job marks a stale pair (no still-mutual check)", file: ROUTES,
    from: "if (!enabled.has(sender) || !enabled.has(friend)) return undefined;", to: "void enabled;" },
  { id: "m04", what: "consent GET returns the derived revision without marking", file: ROUTES,
    from: "return servedConsentState(db, friendship, me, enabled.has(me), enabled.has(otherFriend(friendship, me)), warmed);",
    to: `{ const st = projectConsentState(id, enabled.has(me), enabled.has(otherFriend(friendship, me)), warmed);
      const side = friendship.account_a === me ? "a" : "b";
      const row = (await db.query(\`SELECT consent_served_revision_\${side} AS r, consent_served_value_\${side} AS v FROM friendships WHERE id = $1\`, [id])).rows[0];
      return projectConsentState(id, st.mine, enabled.has(otherFriend(friendship, me)), warmed, row.v === consentBits(st) ? row.r : row.r + 1); }` },
  { id: "m05", what: "markServed bumps on every mark (counter, scheme A-like)", file: REVISION,
    from: "if (row.value === value) return row.revision;", to: "void row;" },
  { id: "m06", what: "markServed never falls back: compares to value 0 instead of the served value", file: REVISION,
    from: "if (row.value === value) return row.revision;", to: "if (value === 0) return row.revision;" },
  { id: "m07", what: "settings PUT bumps on an identical write", file: ROUTES,
    from: "WHERE id = $1 AND (receive_calls IS DISTINCT FROM $2 OR quiet_hours IS DISTINCT FROM $3::jsonb)", to: "WHERE id = $1" },
  { id: "m08", what: "settings PUT parses the body with CallSettings (F-T-028-101 reopened)", file: ROUTES,
    from: "parse(CallSettingsUpdate, request.body)", to: "parse(CallSettings.omit({ revision: true }).strip(), request.body)" },
  { id: "m09", what: "settings event sent on an identical PUT too", file: ROUTES,
    from: "if (!changed) return CallSettings.parse(await one(db, `SELECT ${SETTINGS_COLUMNS} FROM accounts WHERE id = $1`, [me]));",
    to: "if (!changed) { const same = CallSettings.parse(await one(db, `SELECT ${SETTINGS_COLUMNS} FROM accounts WHERE id = $1`, [me])); deliver([me], (account) => delivery.event([account], { type: \"call_settings.updated\", settings: same })); return same; }" },
  { id: "m10", what: "settings event sent to every subscriber of the friend's account too (wrong recipient: none available; send to me twice)", file: ROUTES,
    from: "deliver([me], (account) => delivery.event([account], { type: \"call_settings.updated\", settings: updated }));",
    to: "deliver([me, me], (account) => delivery.event([account], { type: \"call_settings.updated\", settings: updated }));" },
  { id: "m11", what: "warm-up events carry the unmarked projection (no revision)", file: ROUTES,
    from: "const state = await servedConsentState(db, friendship, account, enabled.has(account), enabled.has(friend), true);",
    to: "void friend; const state = projectConsentState(id, enabled.has(account), false, true);" },
  { id: "m12", what: "friend event sent without the send-time authorize", file: ROUTES,
    from: "{ type: \"consent.updated\", state: friendState }, authorize);", to: "{ type: \"consent.updated\", state: friendState }); void authorize;" },
  { id: "m13", what: "consent PUT reply unmarked (derived +1 always)", file: REVISION,
    from: "return updated!.revision;", to: "return updated!.revision + 1;" },
  { id: "m14", what: "settings PUT without the account lock (bare UPDATE)", file: ROUTES,
    from: "const accounts = await lockAccounts(db, me);\n      if (accounts.get(me)?.status !== \"active\") throw new HttpError(401, \"unauthorized\");",
    to: "const accounts = new Map([[me, { status: \"active\" }]]); if (accounts.get(me)?.status !== \"active\") throw new HttpError(401, \"unauthorized\");" },
];

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

if (git("status", "--porcelain", "--", "src").trim()) throw new Error("src is not clean; refusing to mutate");
const wanted = new Set(process.argv.slice(2));
const results = [];
for (const mutant of MUTANTS) {
  if (wanted.size && !wanted.has(mutant.id)) continue;
  const source = readFileSync(mutant.file, "utf8");
  if (!source.includes(mutant.from)) {
    results.push({ ...mutant, outcome: "NOT_APPLIED" });
    continue;
  }
  writeFileSync(mutant.file, source.replace(mutant.from, mutant.to));
  try {
    const tests = (process.env.MUTATE_TESTS ?? "src/revision.test.ts src/backend.test.ts").split(" ");
    const run = spawnSync("npx", ["vitest", "run", ...tests], {
      encoding: "utf8", env: { ...process.env, YAARIAN_DB_TESTS: "1" }, timeout: 600_000,
    });
    const output = `${run.stdout}\n${run.stderr}`;
    const failed = [...new Set([...output.matchAll(/^\s*(?:[×✗]|FAIL) (.+)$/gm)].map((match) => match[1].trim()))].slice(0, 6);
    const typeError = /error TS|SyntaxError|Transform failed/.test(output);
    const result = { id: mutant.id, what: mutant.what, outcome: run.status === 0 ? "SURVIVED" : "KILLED",
      exit: run.status, typeError, failed };
    results.push(result);
    console.log(`${result.id} ${result.outcome} (exit ${result.exit ?? "-"}, typeError ${typeError}) ${result.what}`);
    for (const name of failed) console.log(`    x ${name}`);
  } finally {
    writeFileSync(mutant.file, source); // restore the original bytes read above
  }
  if (git("status", "--porcelain", "--", "src").trim()) throw new Error(`restore failed after ${mutant.id}`);
}
