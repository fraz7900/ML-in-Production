const T = ["src/auth/small-clean.test.ts"];
const one = (file, from, to) => ({ tests: T, edits: [[file, from, to]] });
const CLEAN = "auth/small-clean.ts";
const CODES = "auth/invitations.ts";
export const FAULTS = {
  // Not a fault: the first pass after one second, for f4app.probe.test.ts.
  quick: one(CLEAN, "SMALL_CLEAN_FIRST_DELAY_MS = 60_000", "SMALL_CLEAN_FIRST_DELAY_MS = 1_000"),
  hash23: one(CLEAN, "AND sign_in_kept_until <= clock_timestamp()", "AND sign_in_kept_until <= clock_timestamp() + interval '1 hour'"),
  hashOneSecondEarly: one(CLEAN, "AND sign_in_kept_until <= clock_timestamp()", "AND sign_in_kept_until <= clock_timestamp() + interval '1 second'"),
  hashLate: one(CLEAN, "AND sign_in_kept_until <= clock_timestamp()", "AND sign_in_kept_until <= clock_timestamp() - interval '1 hour'"),
  rowGone: one(CLEAN, `UPDATE account_erasures e
       SET sign_in_hash = NULL, sign_in_kept_until = NULL
       FROM victim`, "DELETE FROM account_erasures e USING victim"),
  dueAtGone: one(CLEAN, "SET sign_in_hash = NULL,", "SET due_at = clock_timestamp(), sign_in_hash = NULL,"),
  hashNoSkip: one(CLEAN, "FOR UPDATE SKIP LOCKED", "FOR UPDATE"),
  code23: one(CODES, "interval '24 hours'", "interval '23 hours'"),
  codeAtItsEnd: one(CODES, "clock_timestamp() - interval '24 hours'", "clock_timestamp()"),
  codeBeforeItsEnd: one(CODES, "clock_timestamp() - interval '24 hours'", "clock_timestamp() + interval '2 hours'"),
  codeNoSkip: one(CODES, `LIMIT $1
         FOR UPDATE SKIP LOCKED`, `LIMIT $1
         FOR UPDATE`),
  notLinked: one(CODES, "WHERE expires_at <= clock_timestamp() - interval '24 hours'", "WHERE after_account_id IS NULL AND expires_at <= clock_timestamp() - interval '24 hours'"),
  firstFailureEndsPass: one(CLEAN, `  } catch {
    warn("small_clean_failed");
  }
  try {`, `  } catch {
    warn("small_clean_failed");
    return;
  }
  try {`),
  secondFailureSilent: one(CLEAN, `SMALL_CLEAN_BUDGET_MS);
  } catch {
    warn("small_clean_failed");`, `SMALL_CLEAN_BUDGET_MS);
  } catch {
    `),
  onePassOnly: one(CLEAN, ".finally(() => { inFlight = undefined; })", ""),
  neverRepeats: one(CLEAN, "interval = setInterval(trigger, SMALL_CLEAN_INTERVAL_MS);", "interval = setInterval(() => undefined, SMALL_CLEAN_INTERVAL_MS);"),
  neverStarts: one(CLEAN, `    if (stopped) return;
    trigger();`, "    if (stopped) return;"),
  atOnce: one(CLEAN, "  const first = setTimeout(", "  trigger();\n  const first = setTimeout("),
  notWired: one("app.ts", "        smallClean = startSmallClean(maintenancePool, logging.warnNotice);\n", ""),
  stopDoesNotWait: one("app.ts", "    await smallClean?.close();\n", ""),
  closeDoesNotWait: one(CLEAN, "      await inFlight;\n", ""),
  wordUnknown: one("logging.ts", `"friend_event_failed", "small_clean_failed",`, `"friend_event_failed",`),
};
