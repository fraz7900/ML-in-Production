// Puts switchable faults (F=a,b) and delays (D=name:ms,...; first round only unless ALL=1) into the scratch copies m (head) and p (parent).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const HELPER = `
import type { Pool } from "pg";
export const fault = (name: string) => (process.env.F ?? "").split(",").includes(name);
export const round = { n: 1, armed: false };
export const ms = (name: string): number => {
  if (round.n > 1 && !process.env.ALL) return 0;
  const hit = (process.env.D ?? "").split(",").map((part) => part.split(":")).find(([key]) => key === name);
  return Number(hit?.[1] ?? 0);
};
export const late = async (name: string) => { const wait = ms(name); if (wait) await new Promise((resolve) => setTimeout(resolve, wait)); };
export const stand = (name: string) => { const wait = ms(name); const until = Date.now() + wait; while (wait && Date.now() < until); };
export const note = (...what: unknown[]) => { process.stderr.write(\`NOTE \${what.map(String).join(" ")}\\n\`); };
/** D=co1:MS, co2:MS delay the n-th checkout; D=begin:MS delays the reply to every BEGIN. */
export function slow(pool: Pool): Pool {
  let n = 0;
  return new Proxy(pool, { get(target, property) {
    if (property === "connect") return async () => {
      await late("co" + String(++n));
      const client = await target.connect();
      return new Proxy(client, { get(inner, key) {
        if (key === "query") return async (...args: unknown[]) => {
          const reply = await (inner.query as (...a: unknown[]) => Promise<unknown>).apply(inner, args);
          const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
          if (text === "BEGIN") await late("begin");
          return reply;
        };
        const value: unknown = Reflect.get(inner, key);
        return typeof value === "function" ? value.bind(inner) : value;
      } });
    };
    const value: unknown = Reflect.get(target, property);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}
`;
const IMPORT = 'import * as zz from "./zz.js";\n';

for (const tree of ["m"]) {
  const src = join(here, tree, "services/backend/src");
  const read = (name) => readFileSync(join(src, name), "utf8");
  const patch = (name, pairs) => {
    let text = read(name);
    if (text.includes("zz.js")) throw new Error(`${tree}/${name} is patched already`);
    for (const [old, next, count = 1] of pairs) {
      const found = text.split(old).length - 1;
      if (found !== count) throw new Error(`${tree}/${name}: ${found} matches for ${old.slice(0, 70)}`);
      text = text.replaceAll(old, () => next);
    }
    writeFileSync(join(src, name), text);
  };
  writeFileSync(join(src, "zz.ts"), HELPER);

  patch("judged-rounds.ts", [
    ["export const ROUNDS = 3;", `${IMPORT}export const ROUNDS = 3;`],
    ["    const result = await round();\n", "    zz.round.n = late.length + 1;\n    const result = await round();\n    zz.note(`round ${late.length + 1} late=${result.late}`);\n"],
  ]);
  patch("pr139-lock-wait.ts", [
    ['import type { PoolClient } from "pg";\n', `import type { PoolClient } from "pg";\n${IMPORT}`],
    ["  let asked = since;\n", '  let asked = since;\n  await zz.late("look");\n'],
    ['  await connection.query("COMMIT");\n', '  await connection.query("COMMIT");\n  await zz.late("ack");\n'],
    ["  return { seen: waited !== undefined, began: asked - (waited ?? 0), commitAsked, letGo: Date.now(), gapMs };",
      '  const letGo = Date.now();\n  zz.stand("after");\n  return { seen: waited !== undefined, began: asked - (waited ?? 0), commitAsked, letGo, gapMs };'],
  ]);
  patch("recording-pool.ts", [
    ['import { expect } from "vitest";\n', `import { expect } from "vitest";\n${IMPORT}`],
    ["export function expectEraLimitsWithin(checkouts: string[][], budgetMs: number): void {\n",
      "export function expectEraLimitsWithin(checkouts: string[][], budgetMs: number): void {\n"
      + "  zz.note(`budget ${budgetMs}`, JSON.stringify(checkouts.map((log) => ({"
      + (tree === "m" ? " passed: surelyPassedMs.get(log)," : "")
      + " limits: log.flatMap((sql) => /\\[\"(\\d+)ms\",\"(\\d+)ms\"\\]$/.exec(sql)?.[1] ?? []) }))));\n"],
  ]);
  patch("pr139-r2-repro.test.ts", [
    ['import { isolatedDatabase, skipDbTests } from "./test-db.js";\n', `import { isolatedDatabase, skipDbTests } from "./test-db.js";\n${IMPORT}`],
    ["recordingPool(suite.pool)", "recordingPool(zz.slow(suite.pool))"],
  ]);
  patch("pr139-r3-repro.test.ts", [
    ['import { isolatedDatabase, skipDbTests } from "./test-db.js";\n', `import { isolatedDatabase, skipDbTests } from "./test-db.js";\n${IMPORT}`],
    ["recordingPool(suite.pool)", "recordingPool(zz.slow(suite.pool))"],
    ["recordingPool(own.pool)", "recordingPool(zz.slow(own.pool))"],
  ]);
  patch("consent/era.ts", [
    ['import { HttpError } from "../http.js";\n', 'import { HttpError } from "../http.js";\nimport * as zz from "../zz.js";\n'],
    ["  const deadline = Date.now() + lockTimeoutMs;\n", "  let deadline = Date.now() + lockTimeoutMs;\n"
      + "  // A server that throws its first checkout away and tries again: right (one deadline) or wrong (a new one).\n"
      + '  if (zz.fault("retry") || zz.fault("retryFresh")) {\n    (await pool.connect()).release();\n    if (zz.fault("retryFresh")) deadline = Date.now() + lockTimeoutMs;\n  }\n'],
    ["readStoredEra(pool, deadline);", 'readStoredEra(pool, deadline + (zz.fault("extraFirst") ? 1_000 : 0));'],
    ["runBarrier(pool, configured, deadline);", 'runBarrier(pool, configured, zz.fault("barrierFresh") ? Date.now() + lockTimeoutMs : deadline);'],
    ["  const remaining = Math.ceil(deadline - Date.now());", '  const remaining = zz.fault("waitFresh") ? Number(process.env.BUD) : Math.ceil(deadline - Date.now());'],
  ]);
  patch("consent/v3.ts", [
    ['import type { Services } from "../services.js";\n', 'import type { Services } from "../services.js";\nimport * as zz from "../zz.js";\n'],
    ["  const { receipt } = issueOffer(state, scope.account, generation, scope.era, arrivedAt);",
      '  const { receipt } = issueOffer(state, scope.account, generation, scope.era, zz.fault("sealLate") ? Date.now() : arrivedAt);'],
    ["  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n",
      '  if (zz.fault("put500")) throw new HttpError(500, "internal");\n  if (zz.fault("spin")) { const until = Date.now() + 700; while (Date.now() < until); }\n'
      + "  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n"
      + '  if (zz.fault("sealAfterWait")) request.arrivedAt = Date.now();\n'],
  ]);
  // The checkout of the PUT's transaction is late, only once the test has taken `before`.
  patch("budget.ts", [
    ['import { HttpError } from "./http.js";\n', `import { HttpError } from "./http.js";\n${IMPORT}`],
    ["within(pool.connect().then((granted) => {", 'within((zz.round.armed ? zz.late("conn") : Promise.resolve()).then(() => pool.connect()).then((granted) => {'],
  ]);
  // The parent's versions, under new names: old-routes.test.ts and old-r3.test.ts (which uses old-recording-pool.ts).
  for (const name of ["consent-v3-routes.test.ts", "old-routes.test.ts"]) patch(name, [
    ['import { isolatedDatabase, skipDbTests } from "./test-db.js";\n', `import { isolatedDatabase, skipDbTests } from "./test-db.js";\n${IMPORT}`],
    ["        const held = await holdWait(holder, 100, () => !settled, before);\n        const response = await running;\n",
      "        zz.round.armed = true;\n        const held = await holdWait(holder, 100, () => !settled, before);\n        const response = await running;\n        zz.round.armed = false;\n"
      + "        zz.note(`status ${response.statusCode} seen ${held.seen} gap ${held.gapMs} letGo ${held.letGo - before}`);\n"],
  ]);
  writeFileSync(join(src, "old-r3.test.ts"), read("pr139-r3-repro.test.ts").replace("./recording-pool.js", "./old-recording-pool.js"));
}
console.log("patched");
