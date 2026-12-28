import config from "../../projects/yaarian/services/backend/vitest.config.ts";

export default {
  ...config,
  plugins: [{
    name: "s4-test-trace",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/safety/erase/consent-step.test.ts")) return;
      return source.replace("await expect.poll(() => chained(...pids), { interval: 5 }).toBeGreaterThan(0);", `
        let previous = "";
        await expect.poll(async () => {
          const waits = await sql(` + "`SELECT pid, pg_blocking_pids(pid) AS blockers, left(query, 85) AS query FROM pg_stat_activity WHERE application_name = $1 AND cardinality(pg_blocking_pids(pid)) > 0`" + `, [suite.redisPrefix]);
          const now = JSON.stringify({ hold, pids, waits });
          if (now !== previous) console.info(now);
          previous = now;
          return chained(...pids);
        }, { interval: 5 }).toBeGreaterThan(0);
      `);
    },
  }],
};
