// Planted faults of the T-052 F1-F6 review (opus). `from` must be in the file exactly once.
const erase = "safety/erase";
export const FAULTS = {
  appNoStart: { file: "app.ts", from: "eraseLoop?.start();", to: "" },
  appAlwaysChats: { file: "app.ts", from: "mode: config.ERASING, warn", to: "mode: \"chats\", warn" },
  appNoClose: { file: "app.ts", from: "await eraseLoop?.close();", to: "" },
  configDefaultChats: { file: "config.ts", from: "(erasing ?? \"off\")", to: "(erasing ?? \"chats\")" },
  stepAtLine: { file: `${erase}/chat-step.ts`, from: `AND f.chat_erased_at IS NULL
         AND \${endedForGoodAtSql("f")} < \${eraseLineSql}
         AND NOT EXISTS`, to: `AND f.chat_erased_at IS NULL
         AND \${endedForGoodAtSql("f")} <= \${eraseLineSql}
         AND NOT EXISTS` },
  stepDeleteAtLine: { file: `${erase}/chat-step.ts`, from: `AND \${endedForGoodAtSql("f")} < \${eraseLineSql}
         ORDER BY`, to: `AND \${endedForGoodAtSql("f")} <= \${eraseLineSql}
         ORDER BY` },
  stepNoRecount: { file: `${erase}/chat-step.ts`, from: "AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)", to: "" },
  stepNoBudget: { file: `${erase}/chat-step.ts`, from: "statementTimeoutMs: CHAT_ERASE_BUDGET_MS", to: "statementTimeoutMs: 60_000" },
  reportAfterLine: { file: "safety/routes.ts", from: "\${msgEnded} >= \${eraseLineSql}", to: "\${msgEnded} > \${eraseLineSql}" },
  callAfterLine: { file: "safety/routes.ts", from: "\${callEnded} >= \${eraseLineSql}", to: "\${callEnded} > \${eraseLineSql}" },
  forGoodNoAskedA: { file: `${erase}/ended.ts`, from: "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = \${friendship}.account_a),\n", to: "" },
  forGoodNoClosedB: { file: `${erase}/ended.ts`, from: "  (SELECT a.closed_at FROM accounts a WHERE a.id = \${friendship}.account_b),\n", to: "" },
  loopIgnoresClock: { file: `${erase}/loop.ts`, from: "emit(\"erase_waits_for_clock\");\n        return;", to: "emit(\"erase_waits_for_clock\");" },
  loopNoFailedOrder: { file: `${erase}/loop.ts`, from: "failedAt.set(id, now());", to: "" },
  loopNoExclude: { file: `${erase}/loop.ts`, from: "failedAt.set(id, now());\n        failedThisTick.add(id);", to: "failedAt.set(id, now());" },
  loopNoBudget: { file: `${erase}/loop.ts`, from: "!stopped && now() - started < budgetMs) {\n      let", to: "!stopped) {\n      let" },
  loopLate100: { file: `${erase}/loop.ts`, from: "ERASE_LATE_HOURS = 60", to: "ERASE_LATE_HOURS = 64" },
  goOnClockBehind: { file: `${erase}/line.ts`, from: "if (row.behind) {", to: "if (!options.goOn && row.behind) {" },
  loopOffErases: { file: `${erase}/loop.ts`, from: "options.mode !== \"chats\" || stopped", to: "stopped" },
  loopStopLate: { file: `${erase}/loop.ts`, from: "stopped = true;", to: "" },
  loopTicksSlow: { file: `${erase}/loop.ts`, from: "ERASE_TICK_INTERVAL_MS = 60_000", to: "ERASE_TICK_INTERVAL_MS = 3_600_000" },
  lineNoGreatest: { file: `${erase}/line.ts`, from: "GREATEST(line, $1::timestamptz)", to: "$1::timestamptz" },
  stepNoLockTimeout: { file: `${erase}/chat-step.ts`, from: "CHAT_ERASE_LOCK_TIMEOUT_MS = 250", to: "CHAT_ERASE_LOCK_TIMEOUT_MS = 5_000" },
  endedNoBarred: { file: `${erase}/ended.ts`, from: "  (SELECT a.barred_at FROM accounts a WHERE a.id = ${other})", to: "  NULL" },
  startNoSetting: { file: "index.ts", from: "if (config.erasingSettingMissing)", to: "if (false)" },
  checkNoWaiting: { file: `${erase}/main.ts`, from: "OR (now - interval '48 hours') - line > interval '24 hours' FROM state", to: "FROM state" },
};
