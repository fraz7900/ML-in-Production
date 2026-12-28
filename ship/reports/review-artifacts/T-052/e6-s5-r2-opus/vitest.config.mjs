// Second Opus, T-052 S5 round 2. Faults are planted in memory while a module loads; no tracked file changes.
import { readFileSync } from "node:fs";

const HERE = new URL(".", import.meta.url).pathname;
const ROOT = new URL("../../", import.meta.url).pathname;
const BACKEND = `${ROOT}projects/yaarian/services/backend`;
const ARTIFACTS = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s5-r1-opus/";
const fault = process.env.FAULT ?? "none";
const probe = process.env.PROBE;

const faults = {
  // The rule asks for a call of the helper, not for its name.
  onlyCalls: ["lock-sites.ts", "/\\blockErasePair\\b/.test(stripComments(source))", "/\\blockErasePair\\s*\\(/.test(stripComments(source))"],
  // All of safety/ may name the helper, not only the step.
  allOfSafety: ["lock-sites.ts", 'file !== "safety/erase/call-step.ts" && /\\blockErasePair\\b/', '!file.startsWith("safety/") && /\\blockErasePair\\b/'],
  // The product: both ends of the key are account_a, a way round that the text rule cannot see in the statement's first line.
  sameAccountTwice: ["db.ts", "JOIN accounts b ON b.id = f.account_b WHERE f.id = $1`, [friendshipId]);\n  return rowCount === 1;",
    "JOIN accounts b ON b.id = f.account_a WHERE f.id = $1`, [friendshipId]);\n  return rowCount === 1;"],
};
if (fault !== "none" && fault !== "baseDoor" && !faults[fault]) throw new Error(`no fault ${fault}`);

const plant = {
  name: "s5o2-fault", enforce: "pre",
  transform(source, id) {
    const path = id.split("?")[0];
    if (fault === "baseDoor") {
      const file = ["mint-precheck", "mint-snapshot"].find((one) => path === `${BACKEND}/src/rooms/${one}.ts`);
      if (!file) return undefined;
      process.stderr.write(`APPLIED base ${file}\n`);
      return { code: readFileSync(`${ARTIFACTS}base-${file}.ts.txt`, "utf8"), map: null };
    }
    if (fault === "none" || path !== `${BACKEND}/src/${faults[fault][0]}`) return undefined;
    const [, from, to] = faults[fault];
    if (source.split(from).length !== 2) throw new Error(`fault ${fault} does not fit`);
    process.stderr.write(`APPLIED ${fault}\n`);
    return { code: source.replace(from, () => to), map: null };
  },
};
const packages = {
  name: "s5o2-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};

export default {
  root: BACKEND, cacheDir: `${HERE}cache`, plugins: [plant, packages],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: {
    maxWorkers: 1, reporters: ["verbose"], testTimeout: probe ? 240_000 : 15_000, hookTimeout: probe ? 60_000 : 15_000,
    ...(probe ? { dir: HERE, include: [`${HERE}${probe}.probe.test.ts`] } : {}),
  },
};
