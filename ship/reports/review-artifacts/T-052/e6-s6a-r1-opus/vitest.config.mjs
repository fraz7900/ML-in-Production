// Fresh Opus (O), T-052 S6a round 1. Faults are planted in memory while a module loads or a migration is read; no tracked
// file changes. FAULT names one of faults.mjs; PROBE names one <name>.probe.test.ts of this folder.
import { faults } from "./faults.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const name = process.env.FAULT;
const fault = name ? faults[name] : undefined;
if (name && !fault) throw new Error(`no fault ${name}`);
const READ = 'await db.query(await readFile(new URL(file, directory), "utf8"));';

const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
  return source.replace(from, () => to);
};
const plant = {
  name: "s6ao-fault", enforce: "pre",
  transform(source, id) {
    if (!fault) return undefined;
    const file = id.split("?")[0];
    if (fault.sql && file === `${BACKEND}/src/db.ts`) {
      return { code: swap(source, READ, `{ let text = await readFile(new URL(file, directory), "utf8");
        if (file === ${JSON.stringify(fault.sql)}) {
          if (text.split(${JSON.stringify(fault.from)}).length !== 2) throw new Error("fault does not fit the migration");
          text = text.replace(${JSON.stringify(fault.from)}, () => ${JSON.stringify(fault.to)});
          process.stderr.write("APPLIED ${name} in " + file + "\\n");
        }
        await db.query(text); }`), map: null };
    }
    if (fault.file && file === `${BACKEND}/src/${fault.file}`) {
      return { code: `${swap(source, fault.from, fault.to)}\nprocess.stderr.write("APPLIED ${name} in ${fault.file}\\n");`, map: null };
    }
    return undefined;
  },
};
const packages = {
  name: "s6ao-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const probe = process.env.PROBE;
export default {
  root: BACKEND, cacheDir: `${HERE}cache`, plugins: [plant, packages],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: { maxWorkers: 1, testTimeout: probe ? 240_000 : 15_000, hookTimeout: probe ? 60_000 : 15_000,
    ...(probe ? { dir: HERE, include: [`${HERE}${probe}.probe.test.ts`] } : {}) },
};
