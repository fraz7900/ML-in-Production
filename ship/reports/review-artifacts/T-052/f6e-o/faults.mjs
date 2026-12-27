// id: [file, from, to]. None of these is one of the builder's or of Astra's F6d faults.
const L = "safety/erase/loop", S = "safety/erase/chat-step", E = "safety/erase/ended", N = "safety/erase/line", M = "safety/erase/main";
export const faults = {
  hourEarly: [E, "statement_timestamp() - interval '48 hours'", "statement_timestamp() - interval '47 hours'"],
  barredErased: [E, "(SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_b)\n)", "(SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_b),\n  (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_b)\n)"],
  closedBForgotten: [E, "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),\n", ""],
  askedAForgotten: [E, "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_a),\n", ""],
  lineBack: [N, "GREATEST(j.line, j.target)", "j.target"],
  lineStops: [N, "NOT j.behind AND ($2::boolean OR NOT j.ahead)", "NOT j.behind AND NOT j.ahead AND $2::boolean IS NOT NULL"],
  markOnTimeUp: [L, "      if (stopped || now() - started >= budgetMs) break;\n    }", "      mark = { ended: candidate.ended, id: candidate.id };\n      if (stopped || now() - started >= budgetMs) break;\n    }"],
  markStaysOnError: [L, "          mark = { ended: candidate.ended, id: candidate.id };\n          break;\n        }\n      }", "          break;\n        }\n      }"],
  lateSilentWhileWaiting: [L, "try { if (await hasLateChat()) emit(\"erase_late\"); } catch { emit(\"erase_failed\"); }", ""],
  listFailureSilent: [L, "    } catch {\n      emit(\"erase_failed\");\n      return;\n    }\n    if (stopped", "    } catch {\n      return;\n    }\n    if (stopped"],
  wrongErrorOut: ["db", "        if (!expiry && !discard) await rollbackBeforeCommit();\n        throw error;", "        if (!expiry && !discard) await rollbackBeforeCommit();\n        throw new Error(QUERY_EXPIRY_MESSAGE);"],
  rollbackFailHealthy: ["db", "    } catch (rbError) {\n      markDiscard(rbError);\n    }", "    } catch (rbError) {\n    }"],
  appNeverStarts: ["app", "        eraseLoop?.start();\n", ""],
  appNeverCloses: ["app", "    await eraseLoop?.close();\n", ""],
  offErases: [L, "if (options.mode !== \"chats\" || stopped) return;", "if (stopped) return;"],
  noRecount: [S, "\n         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)", ""],
  openerLeft: [S, "           opener_interest = NULL,\n", ""],
  checkMissingGreen: [M, "old_hashes=${oldHashes} oldest_hours=${oldest}`);\n      return 1;", "old_hashes=${oldHashes} oldest_hours=${oldest}`);\n      return 0;"],
  checkLateGreen: [M, "return late > 0 || oldHashes > 0 ? 1 : 0;", "return oldHashes > 0 ? 1 : 0;"],
};
