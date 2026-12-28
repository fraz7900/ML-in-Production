// Scratch config of the round-2 Opus review of T-052 S4. SCRATCH=1 runs the probes of this folder; FAULT=<name> plants one
// fault while the module is loaded (no source file is touched) and prints a mark that proves it was loaded.
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const STEP = "/safety/erase/consent-step.ts";
const TEST = "/safety/erase/consent-step.test.ts";
const QUESTION = "if (await one(db, `SELECT 1 FROM friendships f WHERE f.id = $1 AND ${consentEraseWorkSql(\"f\")}`, [friendshipId])) throw new Recheck();";

const faults: Record<string, { file: string; from: string; to: string }> = {
  // Control: the code of round 1, to show that the probe can see the defect.
  no_question: { file: STEP, from: QUESTION, to: "" },
  // 1. The question forgets the columns of the friendship row.
  tables_only: { file: STEP, from: QUESTION, to: "if (await one(db, `SELECT 1 FROM friendships f WHERE f.id = $1 AND (${consentEraseList.tables.map((table) => `EXISTS (SELECT 1 FROM ${table} x WHERE x.friendship_id = f.id)`).join(\" OR \")})`, [friendshipId])) throw new Recheck();" },
  // 2. The question is asked only when something was changed.
  only_if_changed: { file: STEP, from: "if (await one(db, `SELECT 1 FROM friendships f WHERE f.id = $1 AND ${consentEraseWorkSql(\"f\")}`", to: "if (changed && await one(db, `SELECT 1 FROM friendships f WHERE f.id = $1 AND ${consentEraseWorkSql(\"f\")}`" },
  // 3. Every error becomes not_due.
  swallow_all: { file: STEP, from: "error instanceof Recheck ?", to: "error instanceof Error ?" },
  // 4. The helper no longer looks whether the second session waits for the first.
  helper_one_link: { file: TEST, from: " AND $2 = ANY(pg_blocking_pids($3))`", to: " AND $3::int IS NOT NULL`" },
};
const name = process.env.FAULT;
const fault = name ? faults[name] : undefined;
if (name && !fault) throw new Error(`unknown fault ${name}`);

export default {
  root: `${yaarian}services/backend`,
  resolve: process.env.SCRATCH ? { alias: [
    { find: /^vitest$/, replacement: `${yaarian}node_modules/vitest/dist/index.js` },
    { find: /^pg$/, replacement: `${yaarian}node_modules/pg/esm/index.mjs` },
  ] } : {},
  plugins: [{
    name: "planted-fault",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      if (!fault || !id.split("?")[0]!.endsWith(fault.file)) return undefined;
      const found = code.split(fault.from).length - 1;
      if (found !== 1) throw new Error(`fault ${name}: text found ${found} times`);
      return { code: `console.info("FAULT LOADED ${name}");\n${code.replace(fault.from, () => fault.to)}`, map: null };
    },
  }],
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    ...(process.env.SCRATCH ? { dir: here, include: ["*.test.ts"] } : {}),
  },
};
