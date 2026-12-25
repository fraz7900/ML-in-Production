// One vitest run, one project for each fault of the reviewer; the tracked files stay as they are.
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../projects/yaarian/services/backend");
const ready = "src/ready.ts";
const app = "src/app.ts";
export const faults = {
  none: [],
  noKeptResult: [[ready, "if (now() - last.at < READY_RESULT_MS) return last.ready;", ""]],
  askAgainWhileHanging: [[ready, "pending ??= Promise", "pending = Promise"]],
  eachCallerItsOwnLook: [[ready, "asking ??= look()", "asking = look()"]],
  peoplesPool: [[app, "readyPool.query(\"SELECT 1\")", "pool.query(\"SELECT 1\")"]],
  redisForgotten: [[app, "redis: () => redis.ping()", "redis: async () => \"PONG\""]],
  alwaysMigrated: [[app, "let migrated = false;", "let migrated = true;"]],
  migratedBeforeStart: [[app, "await migrate(maintenancePool);", "migrated = true; await migrate(maintenancePool);"]],
  namesTheFailure: [[app, "send({ error: \"not_ready\" })", "send({ error: \"not_ready\", migrated })"]],
  accessLogLine: [[app, " || route === \"/readyz\"", ""]],
  logsEveryLook: [[ready, "if (ready !== last.ready) changed(ready);", "changed(ready);"]],
  poolNeverClosed: [[app, "await readyPool.end();", ""]],
  noTimeouts: [[ready, "connectionTimeoutMillis: READY_LIMIT_MS,", ""], [ready, "statement_timeout: READY_LIMIT_MS, query_timeout: READY_LIMIT_MS,", ""]],
  twoConnections: [[ready, "max: 1,", "max: 5,"]],
};
const plugin = (name) => ({
  name: `t051-h2-${name}`,
  enforce: "pre",
  transform(code, id) {
    const mine = faults[name].filter(([file]) => id.split("?")[0] === join(root, file));
    if (!mine.length) return undefined;
    let out = code;
    for (const [file, from, to] of mine) {
      if (!out.includes(from)) throw new Error(`fault ${name}: text not found in ${file}`);
      out = out.replace(from, () => to);
    }
    appendFileSync(join(here, "faults-applied.log"), `${name} ${id}\n`);
    return { code: out, map: null };
  },
});
export default {
  root,
  test: {
    maxWorkers: 4,
    projects: Object.keys(faults).map((name) => ({
      root,
      plugins: [plugin(name)],
      test: { name, include: ["src/ready.test.ts"], testTimeout: 25_000, hookTimeout: 25_000 },
    })),
  },
};
