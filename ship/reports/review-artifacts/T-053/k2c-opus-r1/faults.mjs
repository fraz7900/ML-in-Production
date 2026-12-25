// Faults of T-053 K2c, K2d and K2e: the tests that should see each, and [file, text, planted text].
const TELL = ["src/staff/nobody-can-tell.test.ts", "src/staff/tell.test.ts"];
const COMMAND = ["src/staff/command.test.ts", "src/staff/decide.test.ts", "src/staff/store.test.ts"];
const SCAN = ["src/lock-sites.staff.test.ts"];
const NAME = ["src/test-db-name.test.ts"];
const one = (tests, file, from, to) => ({ tests, edits: [[file, from, to]] });

export const FAULTS = {
  // K2c.
  "warm-list-free": one(TELL, "consent/routes.ts", "AND warmed_up_at IS NULL AND ${BOTH_ACTIVE} AND", "AND warmed_up_at IS NULL AND"),
  "warm-keys-free": one(TELL, "consent/routes.ts", "WHERE id = $1 AND ${BOTH_ACTIVE}`", "WHERE id = $1`"),
  "warm-one-side": one(TELL, "consent/routes.ts", "WHERE a.id = f.account_a AND a.status = 'active' AND b.status = 'active')", "WHERE a.id = f.account_a AND a.status = 'active')"),
  "warm-other-side": one(TELL, "consent/routes.ts", "WHERE a.id = f.account_a AND a.status = 'active' AND b.status = 'active')", "WHERE a.id = f.account_a AND b.status = 'active')"),
  "decided-not-wired": one(TELL, "app.ts", ", () => mustEnd?.now())", ")"),
  "now-does-nothing": one(TELL, "calls/must-end.ts", "      if (running) again = true;\n      else run();", "      void again;"),
  "no-second-pass": one(TELL, "calls/must-end.ts", "      if (running) again = true;\n      else run();", "      run();"),
  "again-for-ever": one(TELL, "calls/must-end.ts", "      again = false;\n      run();", "      run();"),
  "ordinary-turn-gone": one(TELL, "calls/must-end.ts", "const timer = setInterval(run, MUST_END_INTERVAL_MS);", "const timer = setInterval(() => undefined, MUST_END_INTERVAL_MS);"),
  "decided-not-said": one(TELL, "staff/tell.ts", `  await db.query("SELECT pg_notify($1, $2)", [ENDED_CHANNEL, DECIDED]);\n`, ""),
  "decided-out-of-order": one(TELL, "staff/tell.ts", "return last = last.then(decided);", "{ decided(); return last; }"),
  "one-try": one(TELL, "staff/tell.ts", "const RETRY_PAUSES_MS = [200, 1_000];", "const RETRY_PAUSES_MS = [];"),
  "two-tries": one(TELL, "staff/tell.ts", "const RETRY_PAUSES_MS = [200, 1_000];", "const RETRY_PAUSES_MS = [200];"),
  "no-pause": one(TELL, "staff/tell.ts", "await delay(pause, undefined, { ref: false });", "void pause;"),
  "long-pause": one(TELL, "staff/tell.ts", "const RETRY_PAUSES_MS = [200, 1_000];", "const RETRY_PAUSES_MS = [200, 60_000];"),
  "refused-row-throws": one(TELL, "friends.ts", "  } catch {\n    delivery.warnEventRefused();\n    return;", "  } catch (error) {\n    delivery.warnEventRefused();\n    throw error;"),
  "refused-row-silent": one([...TELL, "src/friends.test.ts"], "friends.ts", "    delivery.warnEventRefused();\n    return;", "    return;"),
  // K2d.
  "wrote-never": one(COMMAND, "staff/decide.ts", `wrote = decision.answer === "done";`, ""),
  "wrote-always": one(COMMAND, "staff/decide.ts", `wrote = decision.answer === "done";`, "wrote = true;"),
  "wrote-from-the-start": one(COMMAND, "staff/decide.ts", "let wrote = false;", "let wrote = true;"),
  "busy-is-not-stored": one(COMMAND, "staff/decide.ts", `error.status === 503 ? "busy" : "not_stored"`, `error.status === 503 ? "not_stored" : "not_stored"`),
  "failure-is-busy": one(COMMAND, "staff/decide.ts", `error.status === 503 ? "busy" : "not_stored"`, `error.status === 503 ? "busy" : "busy"`),
  "same-again-done": one(COMMAND, "staff/decide.ts", `return same ? "already" : undefined;`, "return undefined;"),
  "same-ignores-reason": one(COMMAND, "staff/decide.ts", "AND COALESCE(status_reason, 'rules') = $2 AND suspended_until", "AND $2::text IS NOT NULL AND suspended_until"),
  "same-ignores-end": one(COMMAND, "staff/decide.ts", "AND suspended_until IS NOT DISTINCT FROM $3`", "AND ($3::timestamptz IS NULL OR true)`"),
  "same-empty-reason": one(COMMAND, "staff/decide.ts", "COALESCE(status_reason, 'rules') = $2", "status_reason = $2"),
  "account-id-any": one(COMMAND, "staff/decide.ts", `if (!AccountId.safeParse(id).success) return "not_found";`, ""),
  "report-id-any": one(COMMAND, "staff/decide.ts", `if (!ReportId.safeParse(reportId).success) return { answer: "not_found" };`, ""),
  "own-clock": one(COMMAND, "staff/decide.ts", "end <= await dbNow(db)", "end <= new Date()"),
  "two-moves": one(COMMAND, "staff/decide.ts", "const MAX_MOVES = 3;", "const MAX_MOVES = 2;"),
  "no-client-listener": one([...COMMAND, "src/app.test.ts"], "app.ts", `pool.on("connect", (client) => client.on("error", () => undefined));`, ""),
  "no-pool-listener": one([...COMMAND, "src/app.test.ts"], "app.ts", `  pool.on("error", () => undefined);\n`, ""),
  "budget-swallowed": one(COMMAND, "staff/store.ts", "    if (error instanceof HttpError) throw error;\n", ""),
  "note-unchecked": one(COMMAND, "staff/store.ts", `(note === "" || [...note].length > NOTE_MAX)`, "false"),
  "note-by-units": one(COMMAND, "staff/store.ts", "[...note].length > NOTE_MAX", "note.length > NOTE_MAX"),
  "note-499": one(COMMAND, "staff/store.ts", "[...note].length > NOTE_MAX", "[...note].length >= NOTE_MAX"),
  "outcome-unchecked": one(COMMAND, "staff/store.ts", `if (!REPORT_OUTCOMES.includes(outcome)) return Promise.resolve("bad_outcome");`, ""),
  "scan-from": one(SCAN, "lock-sites.ts", "SELECT|FROM)", "SELECT)"),
  "scan-comments": one(SCAN, "lock-sites.ts", "const sql = stripSqlComments(text).trim();", "const sql = text.trim();"),
  "scan-advisory": one(SCAN, "lock-sites.ts", "/\\bpg_(?:try_)?advisory|\\bpreserveReport", "/\\bpreserveReport"),
  // The faults of F-T-053-242, 259 and 229 that stayed green before.
  "old-ban-signs-out": one(COMMAND, "staff/decide.ts", `await setStatus(db, key, "banned", reason, null);`, `await setStatus(db, key, "banned", reason, null);\n      await db.query("DELETE FROM sessions WHERE account_id = $1", [key.accountId]);`),
  "old-line-without-end": one(COMMAND, "staff/decide.ts", ", ...(end && { suspendedUntil: end }) });", " });"),
  "old-line-wrong-reason": one(COMMAND, "staff/decide.ts", `action: "ban", accountId: key.accountId, reason }`, `action: "ban", accountId: key.accountId, reason: "rules" }`),
  "old-asked-side-told": one([...COMMAND, ...TELL], "staff/tell.ts", " WHEN b.status <> 'active' THEN r.${to}", ""),
  "old-chain-stops": one(TELL, "staff/tell.ts", ".catch(() => delivery.warnDropped());", ";"),
  "old-not-warned": one(TELL, "staff/tell.ts", ".catch(() => delivery.warnDropped());", ".catch(() => undefined);"),
  "old-scan-end-open": one(SCAN, "lock-sites.ts", "VALUES \\([$\\d, ]+\\))$/i;", "VALUES \\([$\\d, ]+\\))/i;"),
  // K2e.
  "name-free": one(NAME, "test-db.ts", "/^yaarian_[a-z0-9_]{1,55}$/", "/^yaarian_/"),
  "name-longer": one(NAME, "test-db.ts", "{1,55}$/", "{1,56}$/"),
  "name-no-prefix": one(NAME, "test-db.ts", "/^yaarian_[a-z0-9_]{1,55}$/", "/^[a-z0-9_]{1,63}$/"),
  "name-any-case": one(NAME, "test-db.ts", "{1,55}$/", "{1,55}$/i"),
  "name-other-default": one(NAME, "test-db.ts", `?? "yaarian_t009_test"`, `?? "yaarian_test"`),
  "name-empty-is-default": one(NAME, "test-db.ts", `env.YAARIAN_TEST_DATABASE ??`, `env.YAARIAN_TEST_DATABASE ||`),
  "name-ignored": one(NAME, "test-db.ts", "const database = testDatabaseName();", `const database = "yaarian_k2c_opus";`),
};
