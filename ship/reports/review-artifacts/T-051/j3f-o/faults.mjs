const SC = "src/auth/small-clean.ts", AP = "src/app.ts", FR = "src/friends.ts", LS = "src/lock-sites.ts";
const tSC = "src/auth/small-clean.test.ts", tFR = "src/friend-request-answer.test.ts", tLS = "src/lock-sites.test.ts";
const START = "smallClean = startSmallClean(maintenancePool, logging.warnNotice);";
const STOP = "    await smallClean?.close();";
const TRIGGER = "inFlight = runSmallCleanOnce(pool, warn).finally(() => { inFlight = undefined; });";
const RETURN = "  if (connectFailed) return;";
const LOCKED = '{ text }) => /\\b(?:UPDATE|DELETE\\s+FROM)\\s+account_erasures\\b/i.test(text)';
export const faults = {
  notWired: [AP, START, "", tSC],
  wiredAlways: [AP, '  app.addHook("onClose", async () => {\n    closing = true;',
    `  if (!options.maintenance) app.addHook("onReady", async () => { ${START} });\n  app.addHook("onClose", async () => {\n    closing = true;`, tSC],
  appStopDoesNotWait: [AP, STOP, "    void smallClean?.close();", tSC],
  appStopDoesNotClose: [AP, STOP, "", tSC],
  noRepeat: [SC, "    interval = setInterval(trigger, SMALL_CLEAN_INTERVAL_MS);\n    interval.unref();", "", tSC],
  onePassOnly: [SC, TRIGGER, "inFlight = runSmallCleanOnce(pool, warn);", tSC],
  endsAfterFailure: [SC, TRIGGER,
    "let bad = false; inFlight = runSmallCleanOnce(pool, (c) => { bad = true; warn(c); }).finally(() => { inFlight = undefined; if (bad) clearInterval(interval); if (bad) stopped = true; });", tSC],
  endsAfterSuccess: [SC, TRIGGER,
    "let bad = false; inFlight = runSmallCleanOnce(pool, (c) => { bad = true; warn(c); }).finally(() => { inFlight = undefined; if (!bad) stopped = true; });", tSC],
  closeDoesNotWait: [SC, "      await inFlight;", "", tSC],
  closeWaitsOneTick: [SC, "      await inFlight;", "      await Promise.resolve(); await Promise.resolve();", tSC],
  closeLeavesTimers: [SC, "      stopped = true;\n      clearTimeout(first);\n      clearInterval(interval);", "", tSC],
  overlap: [SC, "if (stopped || inFlight) return;", "if (stopped) return;", tSC],
  secondAfterFullPool: [SC, RETURN, "", tSC],
  anyFailureEndsPass: [SC, '  } catch {\n    warn("small_clean_failed");\n  }\n  if (connectFailed) return;',
    '  } catch {\n    warn("small_clean_failed");\n    return;\n  }', tSC],
  secondFailureSilent: [SC, 'SMALL_CLEAN_BUDGET_MS);\n  } catch {\n    warn("small_clean_failed");', "SMALL_CLEAN_BUDGET_MS);\n  } catch {", tSC],
  fullPoolSilent: [SC, 'await cleanExpiredErasureHashes(checked);\n  } catch {\n    warn("small_clean_failed");',
    'await cleanExpiredErasureHashes(checked);\n  } catch {\n    if (!connectFailed) warn("small_clean_failed");', tSC],
  sinceEpoch: [FR, "since: since.toISOString()", 'since: "1970-01-01T00:00:00.000Z"', tFR],
  sinceNoMillis: [FR, "since: since.toISOString()", 'since: since.toISOString().replace(/\\.\\d+Z/, ".000Z")', tFR],
  sinceFromClock: [FR, "friendshipView({ ...inserted, friend: row.sender", "friendshipView({ ...inserted, since: new Date(), friend: row.sender", tFR],
  hashNoSkip: [SC, "FOR UPDATE SKIP LOCKED", "FOR UPDATE", tSC],
  hashOneSecondEarly: [SC, "sign_in_kept_until <= clock_timestamp()", "sign_in_kept_until <= clock_timestamp() + interval '1 second'", tSC],
  ruleGone: [LS, LOCKED, "{ text }) => text === 'never'", tLS],
  ruleNoOutside: [LS, 'if (file !== "auth/small-clean.ts") {\n', 'if (file !== "auth/small-clean.ts") {\n      continue;\n', tLS],
  ruleNoLock: [LS, "} else if (!/FOR\\s+UPDATE\\s+SKIP\\s+LOCKED/i.test(code)) {", "} else if (Date.now() < 0) {", tLS],
  ruleNoDelete: [LS, "UPDATE|DELETE\\s+FROM)\\s+account_erasures", "UPDATE)\\s+account_erasures", tLS],
};
