// Opus round 2 of T-041 S6d4 at 10c9219c: one vitest project for each planted fault; faults are planted while a module loads.
const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";
const HERE = new URL(".", import.meta.url).pathname;

// The fault of round 1: the yes answers 503, in two of three cases, when a closing already waits behind it.
const START = "const call = await startPracticeCall(db, services, accept, read.now, kept);";
const GIVES_UP = `const call = await startPracticeCall(db, services, accept, read.now, kept);
  const behind = await one<{ n: number }>(db, "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'advisory' AND mode = 'ExclusiveLock' AND classid = 0 AND objid <> 0");
  const seen = globalThis as unknown as { reviewTries?: number };
  if (behind!.n > 0) { seen.reviewTries = (seen.reviewTries ?? 0) + 1; if (seen.reviewTries % 3 !== 0) throw new HttpError(503, "internal"); }`;
const HIDES = ["talk/accept.ts", START, GIVES_UP];
// Somebody from outside takes the key of all closings for `hold` ms and leaves it for `rest` ms, again and again.
const FOREIGN = (hold, rest) => ["talk/accept-beside.test.ts", "  let scenarios = 0;", `  let scenarios = 0;
  let pulsing = true;
  let pulses: Promise<void>;
  beforeAll(() => { pulses = (async () => {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: suite.config.DATABASE_URL, application_name: "review_foreign", max: 1 });
    while (pulsing) {
      const client = await pool.connect();
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(0, 0)");
      await delay(${hold});
      await client.query("COMMIT");
      client.release();
      await delay(${rest});
    }
    await pool.end();
  })(); });
  afterAll(async () => { pulsing = false; await pulses; });`];
const readme = (name) => ["talk/readme.test.ts", `new URL("../../README.md", import.meta.url)`, JSON.stringify(`${HERE}${name}`)];

const BESIDE = ["src/talk/accept-beside.test.ts"];
const README = ["src/talk/readme.test.ts"];
const FAULTS = {
  "503-two-of-three-alone": { tests: BESIDE, edits: [HIDES] },
  "503-two-of-three-short-foreign-holds": { tests: BESIDE, edits: [HIDES, FOREIGN(60, 400)] },
  "503-two-of-three-frequent-foreign-holds": { tests: BESIDE, edits: [HIDES, FOREIGN(20, 40)] },
  "long-foreign-holds-never-noted": { tests: BESIDE, edits: [FOREIGN(3300, 9000),
    ["talk/accept-beside.test.ts", "held = await heldElsewhere() || held;", "await heldElsewhere();"]] },
  "right-code-long-foreign-holds": { tests: BESIDE, edits: [FOREIGN(3300, 9000)] },
  "right-code-short-foreign-holds": { tests: BESIDE, edits: [FOREIGN(60, 400)] },
  "switch-reads-as-not-available": { tests: ["src/talk/whole-way.test.ts"], edits: [["talk/facts.ts",
    "const bar = ownBar(read.kindEnabled, read);", "const bar = read.restricted || !read.kindEnabled ? undefined : ownBar(read.kindEnabled, read);"]] },
  "readme-wrong-switch": { tests: README, edits: [readme("README.wrong-switch.md")] },
  "readme-sql-added-in-the-middle": { tests: README, edits: [readme("README.added-sql.md")] },
  "readme-row-6-lost": { tests: README, edits: [readme("README.row-lost.md")] },
};

const plant = (name) => ({
  // Vitest 5 keeps transformed files on disk under the NAMES of the plugins: one name for all faults mixes them up.
  name: `planted-fault-${name}`, enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    let changed = code;
    for (const [target, from, to] of FAULTS[name].edits) {
      if (target !== file) continue;
      if (changed.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    if (changed === code) return undefined;
    process.stderr.write(`APPLIED ${name} ${file}\n`);
    return { code: changed, map: null };
  },
});
const packages = {
  name: "packages-of-the-backend", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const limits = { testTimeout: 120_000, hookTimeout: 90_000, fsModuleCache: false };

export default {
  root: BACKEND,
  test: {
    projects: [
      { root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [packages],
        test: { ...limits, name: "probe", dir: HERE, include: [`${HERE}*.probe.test.ts`] } },
      ...Object.entries(FAULTS).map(([name, { tests }]) =>
        ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name, include: tests } })),
    ],
  },
};
