// Runs F-T-053-206.test.ts from this folder as if it lay in services/backend/src/staff/. FIXED=1 adds the missing condition.
const here = import.meta.dirname;
const backend = `${here}/../../projects/yaarian/services/backend`;
const READ = 'await db.query(await readFile(new URL(file, directory), "utf8"));';
export default {
  root: backend,
  cacheDir: `${here}/cache/repro`,
  plugins: [{
    name: "k1-opus-repro",
    enforce: "pre",
    resolveId(this: any, source: string, importer?: string) {
      if (importer?.endsWith("F-T-053-206.test.ts")) return this.resolve(source, `${backend}/src/staff/store.test.ts`, { skipSelf: true });
    },
    transform(code: string, id: string) {
      if (!process.env.FIXED || !id.endsWith("/src/db.ts")) return;
      if (!code.includes(READ)) throw new Error("NOT APPLIED");
      return { code: code.replace(READ, () => `await db.query((await readFile(new URL(file, directory), "utf8"))
        .replace("THEN account_id IS NOT NULL\\n", "THEN account_id IS NOT NULL AND report_id IS NULL\\n"));`), map: null };
    },
  }],
  server: { fs: { strict: false } },
  test: { include: [`${here}/F-T-053-206.test.ts`], dir: here, testTimeout: 15_000, hookTimeout: 40_000 },
};
