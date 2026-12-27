// My own planted faults: [text, replacement] per file. `t` is the case to run ("" = all of the file).
const J = "j5a-together.test.ts";
const startWaits = ["      await migrate(maintenancePool);\n      if (closing) return;",
  "      await migrate(maintenancePool);\n      await maintenancePool.query(\"SELECT pg_sleep(40)\");\n      if (closing) return;"];
const eraseCloseHangs = ["await loop.close(); told(\"erase loop\"); } };\n    });\n    const config",
  "await new Promise(() => undefined); } };\n    });\n    const config"];
const halfWay = ["expect((await app.inject(\"/readyz\")).statusCode).toBe(200);", "throw new Error(\"planted half-way\");"];
const closedJobs = "const closedJobs = await Promise.allSettled([smallClean?.close(), eraseLoop?.close()]);";
const keepPool = ["  return { pool, config: readConfig(", "  (globalThis as any).srv5oPools = [...((globalThis as any).srv5oPools ?? []), pool];\n  return { pool, config: readConfig("];
const late = ["  const app = Fastify<RawServerDefault>(", "  if (options.maintenance) throw new Error(\"planted in buildApp\");\n  const app = Fastify<RawServerDefault>("];
const partition = (name) => ["await Promise.all(distinctPools.map((partition) => partition.end()));",
  `await Promise.all(distinctPools.filter((p) => p !== pools.${name}).map((p) => p.end()));`];
const lateClose = ["    await readyPool.end();\n", "    await readyPool.end();\n    throw new Error(\"planted close failure\");\n"];

// Appended to the test file: after each case nothing of it may be left.
export const observer = `
import { afterEach } from "vitest";
afterEach(() => undefined);
it("observer: nothing is left behind", () => {
  expect({ fake: vi.isFakeTimers(), ping: vi.isMockFunction(Redis.prototype.ping), clean: vi.isMockFunction(smallClean.startSmallClean),
    erase: vi.isMockFunction(erasing.createEraseLoop), interval: vi.isMockFunction(globalThis.setInterval),
    openPools: (globalThis as any).srv5oPools.filter((pool: any) => !pool.ended).length })
    .toEqual({ fake: false, ping: false, clean: false, erase: false, interval: false, openPools: 0 });
});
`;

export const faults = {
  // Clean code, observer only.
  "observe-clean": { t: "", observe: true, edits: { "test-db.ts": [keepPool] } },
  // 655: a start that really holds a database connection, and an erase loop whose close never ends.
  "655-start-601": { t: "601:", edits: { "app.ts": [startWaits] } },
  "655-start-602": { t: "602:|observer", observe: true, edits: { "app.ts": [startWaits], "test-db.ts": [keepPool] } },
  "655-start-610": { t: "610:|observer", observe: true, edits: { "app.ts": [startWaits], "test-db.ts": [keepPool] } },
  "655-close-all": { t: "", observe: true, edits: { [J]: [halfWay, eraseCloseHangs], "test-db.ts": [keepPool] } },
  // 660: the construction fails.
  "660-601": { t: "601:|observer", observe: true, edits: { "app.ts": [late], "test-db.ts": [keepPool] } },
  "660-602": { t: "602:|observer", observe: true, edits: { "app.ts": [late], "test-db.ts": [keepPool] } },
  "660-610": { t: "610:|observer", observe: true, edits: { "app.ts": [late], "test-db.ts": [keepPool] } },
  // 661, and the other pools.
  "661-ready-pool": { t: "601:", edits: { "app.ts": [["    await readyPool.end();\n", "    void readyPool;\n"]] } },
  "661-one-partition": { t: "601:", edits: { "app.ts": [["await Promise.all(distinctPools.map(", "await Promise.all(distinctPools.slice(1).map("]] } },
  "pool-foreground": { t: "601:", edits: { "app.ts": [partition("foreground")] } },
  "pool-maintenance": { t: "601:", edits: { "app.ts": [partition("maintenance")] } },
  "pool-delivery": { t: "601:", edits: { "app.ts": [partition("delivery")] } },
  "pool-only-maintenance-closed": { file: "app", t: "", edits: { "app.ts": [["await Promise.all(distinctPools.map((partition) => partition.end()));", "await maintenancePool.end();"]] } },
  "pool-preAuth": { t: "601:", edits: { "app.ts": [partition("preAuth")] } },
  // 662: the hook fails after the ping, at its end.
  "662-end-of-hook": { t: "610:", edits: { "app.ts": [["        eraseLoop?.start();\n      }\n", "        eraseLoop?.start();\n      }\n      if (options.pool) throw new Error(\"planted at the end of the hook\");\n"]] } },
  // No fault: prints how long /readyz, the start and the close take in 601 (its limit is 1000 ms).
  timing: { t: "", edits: { [J]: [
    ["    await app.ready();\n    // The readiness", "    const t0 = performance.now(); await app.ready(); const t1 = performance.now();\n    // The readiness"],
    ["    expect((await app.inject(\"/readyz\")).statusCode).toBe(200);",
      "    const answer = (await app.inject(\"/readyz\")).statusCode; const t2 = performance.now();\n    process.stdout.write(`\\nTIMING ready ${Math.round(t1 - t0)} readyz ${answer} ${Math.round(t2 - t1)}\\n`);\n    expect(answer).toBe(200);"],
  ] } },
  // A close that fails: does each case say so?
  "close-fails": { t: "601:|602:|610:", edits: { "app.ts": [lateClose] } },
  // Older faults.
  "591": { file: "app", t: "591:", edits: { "app.ts": [["      if (closing) return;\n      timer = setInterval", "      timer = setInterval"],
    ["      await redis.ping().catch(", "      if (closing) return;\n      await redis.ping().catch("]] } },
  "602-first-guard": { t: "602:", edits: { "app.ts": [["      if (closing) return;\n      timer = setInterval", "      timer = setInterval"]] } },
  "602-both-guards": { t: "602:", edits: { "app.ts": [["      if (closing) return;\n      timer = setInterval", "      timer = setInterval"],
    ["      if (!closeRequested) {\n", "      if (true) {\n"]] } },
  "610-ring": { t: "610:", edits: { "app.ts": [["    clearInterval(ringTimer);\n", ""]] } },
  "610-notice": { t: "610:", edits: { "app.ts": [["    clearInterval(noticeTimer);\n", ""]] } },
  "601-in-turn": { t: "601:", edits: { "app.ts": [[closedJobs, "await smallClean?.close(); await eraseLoop?.close(); const closedJobs: PromiseSettledResult<void>[] = [];"]] } },
  "601-silent": { t: "601:", edits: { "app.ts": [["if (job.status === \"rejected\") throw job.reason;", "void job;"]] } },
};
