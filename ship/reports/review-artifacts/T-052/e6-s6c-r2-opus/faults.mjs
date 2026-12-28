// Fresh second Opus (D), T-052 S6c delta. [file under src/, exact text (once), replacement]. Planted in memory only.
const CALL = "safety/erase/call-step.ts";
const CONSENT = "safety/erase/consent-step.ts";
const SCAN = "lock-sites.ts";
const BOTH = "statementTimeoutMs: CONSENT_ERASE_BUDGET_MS, transactionTimeoutMs: CONSENT_ERASE_BUDGET_MS";
const RETRY = "        batchSize = 1;\n        continue;";
const WHOLE = "transactionTimeoutMs: CONSENT_ERASE_BUDGET_MS";
const GUARD = `if (sources.has("safety/erase/call-step.ts") && !eraseKey) {`;
export const faults = {
  // 1601: named by the finding
  c_limit_1500: [[CONSENT, WHOLE, "transactionTimeoutMs: 1_500"]],
  c_limit_1900: [[CONSENT, WHOLE, "transactionTimeoutMs: 1_900"]],
  c_statement_only_300: [[CONSENT, BOTH, "statementTimeoutMs: 300"]],
  // 1601: mine
  c_no_whole_limit: [[CONSENT, BOTH, "statementTimeoutMs: CONSENT_ERASE_BUDGET_MS"]],
  c_limit_1250: [[CONSENT, WHOLE, "transactionTimeoutMs: 1_250"]],
  c_limit_1350: [[CONSENT, WHOLE, "transactionTimeoutMs: 1_350"]],
  // For the measurement: no limit is near.
  c_measure: [[CONSENT, BOTH, "statementTimeoutMs: 9_000"]],
  // 1603: named by the finding
  k_counts_as_lock: [[CALL, RETRY, "        batchSize = 1;\n        lockFailures++;\n        continue;"]],
  k_reset: [[CALL, RETRY, "        batchSize = 1;\n        lockFailures = 0;\n        continue;"]],
  k_after_lock_no_try: [[CALL, `error.code === "57014" && batchSize > 1`, `error.code === "57014" && batchSize > 1 && lockFailures === 0`]],
  // 1603: mine
  k_gives_one_back: [[CALL, RETRY, "        batchSize = 1;\n        lockFailures = Math.max(0, lockFailures - 1);\n        continue;"]],
  k_three_locks: [[CALL, "const ATTEMPTS = 2;", "const ATTEMPTS = 3;"]],
  k_timeout_ends_later: [[CALL, RETRY, `        if (lockFailures > 0) return result("retry_later");\n        batchSize = 1;\n        continue;`]],
  // 1604: the guard gone; the guard asked only when some other helper is missing too
  s_no_guard: [[SCAN, GUARD, "if (false) {"]],
  s_guard_on_name: [[SCAN, GUARD, `if (!sources.get("db.ts")?.includes("lockErasePair") && !eraseKey) {`]],
};
