const SC = "src/auth/small-clean.ts", AP = "src/app.ts", RV = "src/auth/revocations.ts", LS = "src/lock-sites.ts", ST = "src/stop-shutdown.test.ts";
const tSC = "src/auth/small-clean.test.ts", tST = "src/stop-shutdown.test.ts", tUP = "src/upgrade.test.ts", tIX = "src/index-shutdown.test.ts", tLS = "src/lock-sites.test.ts";
const TRIGGER = "inFlight = runSmallCleanOnce(pool, warn).finally(() => { inFlight = undefined; });";
const STOP = "    await smallClean?.close();";
const REMEMBER = '    upgraded.add(socket);\n    socket.once("close", () => upgraded.delete(socket));';
// [product file, from, to, test file, -t filter]
export const lanes = {
  a: {
    twoOnly: [SC, "interval = setInterval(trigger, SMALL_CLEAN_INTERVAL_MS);", "interval = setTimeout(trigger, SMALL_CLEAN_INTERVAL_MS);", tSC, "52"],
    noRepeat: [SC, "    interval = setInterval(trigger, SMALL_CLEAN_INTERVAL_MS);\n    interval.unref();", "", tSC, "52"],
    endsAfterSuccess: [SC, TRIGGER, "let bad = false; inFlight = runSmallCleanOnce(pool, (c) => { bad = true; warn(c); }).finally(() => { inFlight = undefined; if (!bad) stopped = true; });", tSC, "52"],
    endsAfterFailure: [SC, TRIGGER, "let bad = false; inFlight = runSmallCleanOnce(pool, (c) => { bad = true; warn(c); }).finally(() => { inFlight = undefined; if (bad) stopped = true; });", tSC, "52"],
    overlap: [SC, "if (stopped || inFlight) return;", "if (stopped) return;", tSC, "52"],
    closeDoesNotWait: [SC, "      await inFlight;", "", tSC, "52"],
    closeWaitsOneTick: [SC, "      await inFlight;", "      await Promise.resolve(); await Promise.resolve();", tSC, "52"],
    closeLeavesTimers: [SC, "      stopped = true;\n      clearTimeout(first);\n      clearInterval(interval);", "", tSC, "52"],
    closeLeavesInterval: [SC, "      clearInterval(interval);", "", tSC, "52"],
    appNoWait: [AP, STOP, "    void smallClean?.close();", tSC, "52"],
    appNoClose: [AP, STOP, "", tSC, "52"],
    syncThrow: [SC, "      try {\n        return await pool.connect();\n      } catch (error) {\n        connectFailed = true;\n        throw error;\n      }",
      "      return pool.connect().catch((error) => { connectFailed = true; throw error; });", tSC, "622"],
  },
  b: {
    exitLeftOut: ["index", "", "", tIX, ""],
    exitAlwaysOne: ["index", "", "", tIX, ""],
    setNeverEmptied: [AP, REMEMBER, "    upgraded.add(socket);", tUP, ""],
    setNeverEmptiedStop: [AP, REMEMBER, "    upgraded.add(socket);", tST, ""],
    defaultIs5s: [AP, "options.upgradeLimitMs ?? UPGRADE_LIMIT_MS", "options.upgradeLimitMs ?? 5_000", tUP, "471"],
    dropsUpgrade: [AP, REMEMBER, "    socket.destroy();", tST, "500"],
    noCut: [AP, "      for (const socket of upgraded) socket.destroy();", "", tST, "500"],
    oneListen: [RV, "      if (this.also) await client.query(`LISTEN ${this.also.channel}`);", "", tST, "463"],
    listenLate: [ST, "      captured.push(this);\n      const pool = (this", "      captured.push(this);\n      await pause(5_100);\n      const pool = (this", tST, "463"],
    ruleNoComment: [LS, ".test(stripSqlComments(text)) && !/^", ".test(text) && !/^", tLS, ""],
  },
};
